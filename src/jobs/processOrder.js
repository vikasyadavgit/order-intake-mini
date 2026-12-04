const { OrderLine, Customer, Product, ProductMap } = require('../models');
const { calculateBand, lineWeightKg } = require('../services/pricing');
const erp = require('../services/erpClient');
const { sendReply } = require('../services/mailer');

const MAX_TONNES_PER_LOAD = 28;

async function setStatus(lines, status, extra = {}) {
  for (const l of lines) {
    await l.update({ status, ...extra });
  }
}

// Picks the next unprocessed order and tries to create it in the ERP.
// Returns the order number it worked on, or null if there was nothing to do.
async function processNextOrder() {
  const first = await OrderLine.findOne({ where: { status: null }, order: [['id', 'ASC']] });
  if (!first) return null;

  const orderNumber = first.order_number;
  const lines = await OrderLine.findAll({ where: { order_number: orderNumber, status: null } });

  try {
    const customer = await Customer.findOne({ where: { email: first.customer_email } });
    if (!customer) {
      await setStatus(lines, 'Customer_not_found');
      return orderNumber;
    }

    // Match every line to one of our products
    const matched = [];
    for (const line of lines) {
      const map = await ProductMap.findOne({ where: { customer_code: line.customer_code } });
      if (!map) {
        await setStatus(lines, 'Unidentified_products');
        return orderNumber;
      }
      const product = await Product.findOne({ where: { variant_code: map.variant_code } });
      matched.push({ line, product });
    }

    // Weight and price band
    let totalKg = 0;
    for (const m of matched) totalKg += lineWeightKg(m.line, m.product);
    const totalTonnes = totalKg / 1000;

    if (totalTonnes > MAX_TONNES_PER_LOAD) {
      await setStatus(lines, 'Overweight_order');
      await sendReply(first.customer_email, orderNumber, 'overweight', `Order is ${totalTonnes.toFixed(2)} t`);
      return orderNumber;
    }

    const band = calculateBand(totalTonnes);
    for (const m of matched) {
      const expected = Number(m.product[band]);
      if (Math.abs(expected - Number(m.line.unit_price)) > 0.01) {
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

    // Create in ERP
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
    // leave status empty so the next run retries
    console.error(`[processNextOrder] ${orderNumber} failed:`, err.message);
    return orderNumber;
  }
}

module.exports = { processNextOrder };
