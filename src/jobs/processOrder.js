const { Op, fn, col, where } = require('sequelize');
const { OrderLine, Customer, Product, ProductMap } = require('../models');
const { calculateBand, lineWeightKg } = require('../services/pricing');
const erp = require('../services/erpClient');
const { sendReply } = require('../services/mailer');

const MAX_TONNES_PER_LOAD = 28;
// Unexpected errors (ERP down, bad data) are retried a few times with a growing delay, then left for staff.
const MAX_ATTEMPTS = Number(process.env.MAX_ATTEMPTS || 5);
const RETRY_DELAY_MS = Number(process.env.RETRY_DELAY_MS || 60 * 1000);

// Case and leading/trailing spaces don't matter (rule 3, and email addresses).
function normalise(value) {
  return String(value || '').trim().toLowerCase();
}

function sameNormalised(column, value) {
  return where(fn('lower', fn('trim', col(column))), normalise(value));
}

// One UPDATE for all lines of the email, so they always end up with the same status.
async function setStatus(lines, status, extra = {}) {
  await OrderLine.update(
    { status, last_error: null, next_attempt_at: null, ...extra },
    { where: { id: lines.map((l) => l.id) } },
  );
}

async function findProduct(customerCode) {
  const map = await ProductMap.findOne({ where: sameNormalised('customer_code', customerCode) });
  if (!map) return null;
  return Product.findOne({ where: { variant_code: map.variant_code } });
}

// Rule 9: this customer already had this PO number created in the ERP from an earlier email.
async function alreadyProcessed(customer, orderNumber, emailId) {
  const count = await OrderLine.count({
    where: {
      [Op.and]: [
        sameNormalised('customer_email', customer.email),
        { order_number: orderNumber, status: 'Processed', email_id: { [Op.ne]: emailId } },
      ],
    },
  });
  return count > 0;
}

// Oldest unprocessed line that is not waiting for a retry and has not used up its attempts.
function nextLine() {
  return OrderLine.findOne({
    where: {
      status: null,
      attempts: { [Op.lt]: MAX_ATTEMPTS },
      [Op.or]: [{ next_attempt_at: null }, { next_attempt_at: { [Op.lte]: new Date() } }],
    },
    order: [['id', 'ASC']],
  });
}

// Picks the next unprocessed order (one customer email) and tries to create it in the ERP.
// Returns the order number it worked on, or null if there was nothing to do.
async function processNextOrder() {
  const first = await nextLine();
  if (!first) return null;

  const orderNumber = first.order_number;
  // Rule 1: one email = one order.
  const lines = await OrderLine.findAll({ where: { email_id: first.email_id, status: null }, order: [['id', 'ASC']] });

  try {
    const customer = await Customer.findOne({ where: sameNormalised('email', first.customer_email) });
    if (!customer) {
      await setStatus(lines, 'Customer_not_found');
      return orderNumber;
    }

    // Re-sent email: no ERP create and no new acknowledgement.
    if (await alreadyProcessed(customer, orderNumber, first.email_id)) {
      await setStatus(lines, 'Duplicate');
      return orderNumber;
    }

    // The ERP is the source of truth for "already created" (rule 9 / 10).
    const inErp = await erp.findSalesOrder(customer.erp_customer_id, orderNumber);
    if (inErp) {
      if (first.erp_sent_at) {
        // We sent this email to the ERP on an earlier try (e.g. it saved, then answered 502). Finish it.
        await setStatus(lines, 'Processed', { erp_order_id: inErp.id });
        await sendReply(first.customer_email, orderNumber, 'acknowledgement', `Your order is ${inErp.id}`);
      } else {
        // Never sent from this email, but the PO is already in the ERP: it came from another email.
        await setStatus(lines, 'Duplicate');
      }
      return orderNumber;
    }

    // Match every line to one of our products
    const matched = [];
    for (const line of lines) {
      const product = await findProduct(line.customer_code);
      if (!product) {
        await setStatus(lines, 'Unidentified_products');
        return orderNumber;
      }
      matched.push({ line, product });
    }

    // Weight and price band
    let totalKg = 0;
    for (const m of matched) {
      const kg = lineWeightKg(m.line, m.product);
      // e.g. an M2 line for a product with no kg_per_m2. Don't guess a band: fail so it shows in last_error.
      if (!Number.isFinite(kg)) throw new Error(`missing weight data for ${m.product.variant_code} (unit ${m.line.unit})`);
      totalKg += kg;
    }
    const totalTonnes = totalKg / 1000;

    if (totalTonnes > MAX_TONNES_PER_LOAD) {
      await setStatus(lines, 'Overweight_order');
      await sendReply(first.customer_email, orderNumber, 'overweight', `Order is ${totalTonnes.toFixed(2)} t`);
      return orderNumber;
    }

    const band = calculateBand(totalTonnes);
    for (const m of matched) {
      const expected = Number(m.product[band]);
      // Rule 7: ±0.01 allowed. Compare in whole cents to avoid float noise (e.g. 0.010000000000000009).
      const diffCents = Math.abs(Math.round(expected * 100) - Math.round(Number(m.line.unit_price) * 100));
      if (!(diffCents <= 1)) {
        await setStatus(lines, 'Price_error');
        await sendReply(first.customer_email, orderNumber, 'price_query',
          `${m.line.customer_code}: you sent ${m.line.unit_price}, list price is ${expected} (${band})`);
        return orderNumber;
      }
    }

    // Stock
    for (const m of matched) {
      if (Number(m.line.qty) > Number(m.product.free_stock)) {
        await setStatus(lines, 'Stock_unavailable');
        await sendReply(first.customer_email, orderNumber, 'stock_unavailable', `${m.product.variant_code} short`);
        return orderNumber;
      }
    }

    // Mark before calling the ERP. If the process dies after the ERP saved the order,
    // erp_sent_at tells the next run this email may already be in the ERP (see the check above).
    if (!first.erp_sent_at) {
      await OrderLine.update({ erp_sent_at: new Date() }, { where: { id: lines.map((l) => l.id) } });
    }

    // Create in ERP (checks for an existing order first and again after a 502)
    const created = await erp.createSalesOrder({
      customerId: customer.erp_customer_id,
      customerRef: orderNumber,
      deliveryPostcode: first.delivery_postcode,
      lines: matched.map((m) => ({
        variantCode: m.product.variant_code,
        qty: Number(m.line.qty),
        unitPrice: Number(m.line.unit_price),
      })),
    });

    await setStatus(lines, 'Processed', { erp_order_id: created.id });
    await sendReply(first.customer_email, orderNumber, 'acknowledgement', `Your order is ${created.id}`);
    return orderNumber;
  } catch (err) {
    // Rule 12: keep the status empty (not processed) but push the order back, so the next ones still run.
    const attempts = (first.attempts || 0) + 1;
    await OrderLine.update(
      {
        attempts,
        last_error: String(err.message || err).slice(0, 1000),
        next_attempt_at: new Date(Date.now() + RETRY_DELAY_MS * attempts),
      },
      { where: { id: lines.map((l) => l.id) } },
    );
    const giveUp = attempts >= MAX_ATTEMPTS ? ' – giving up, needs manual check' : '';
    console.error(`[processNextOrder] ${orderNumber} (email ${first.email_id}) failed, attempt ${attempts}: ${err.message}${giveUp}`);
    return orderNumber;
  }
}

module.exports = { processNextOrder };
