const express = require('express');
const { Op } = require('sequelize');
const { sequelize, OrderLine } = require('../models');
const { requireApiKey } = require('../middleware/apiKey');

const router = express.Router();

// Express 4 doesn't catch rejected promises, so pass async errors on to the error handler.
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Public: only says the service is up, no data.
router.get('/health', (req, res) => res.json({ ok: true }));

// Everything below needs the staff API key.
router.use(requireApiKey);

// Dashboard: orders, optionally filtered by customer email
router.get('/orders', wrap(async (req, res) => {
  let sql = 'SELECT email_id, order_number, customer_email, status, erp_order_id, COUNT(*) AS line_count FROM order_lines';
  const replacements = {};
  if (req.query.customer) {
    // bound parameter, never pasted into the SQL string
    sql += ' WHERE customer_email = :customer';
    replacements.customer = String(req.query.customer);
  }
  sql += ' GROUP BY email_id, order_number, customer_email, status, erp_order_id ORDER BY email_id';
  const [rows] = await sequelize.query(sql, { replacements });
  res.json(rows);
}));

// Statuses staff can send back for another try after fixing a mapping, price or stock.
// Processed and Duplicate are never reset: that would create the order in the ERP again.
const REPROCESSABLE = ['Customer_not_found', 'Unidentified_products', 'Overweight_order', 'Price_error', 'Stock_unavailable'];

// Staff use this to re-run an order after fixing a mapping or price.
// Optional body { "customer": "<email>" } limits it to one customer, since PO numbers are only unique per customer.
router.post('/orders/:orderNumber/reprocess', wrap(async (req, res) => {
  const where = {
    order_number: req.params.orderNumber,
    // rejected lines, or lines stuck after too many failed attempts
    [Op.or]: [{ status: { [Op.in]: REPROCESSABLE } }, { status: null }],
  };
  if (req.body && req.body.customer) where.customer_email = String(req.body.customer);

  const [count] = await OrderLine.update(
    { status: null, erp_order_id: null, attempts: 0, next_attempt_at: null, last_error: null },
    { where },
  );
  if (count === 0) return res.status(404).json({ error: 'no lines that can be reprocessed for this order' });
  res.json({ reset: count });
}));

// The old GET /admin/erp-token endpoint is removed: it handed out the live ERP token.

module.exports = router;
