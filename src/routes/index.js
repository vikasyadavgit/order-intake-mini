const express = require('express');
const { sequelize, OrderLine, Setting } = require('../models');

const router = express.Router();

router.get('/health', (req, res) => res.json({ ok: true }));

// Dashboard: orders, optionally filtered by customer email
router.get('/orders', async (req, res) => {
  let sql = 'SELECT order_number, customer_email, status, erp_order_id, COUNT(*) AS line_count FROM order_lines';
  if (req.query.customer) {
    sql += ` WHERE customer_email = '${req.query.customer}'`;
  }
  sql += ' GROUP BY order_number, customer_email, status, erp_order_id ORDER BY order_number';
  const [rows] = await sequelize.query(sql);
  res.json(rows);
});

// Staff use this to re-run an order after fixing a mapping or price
router.post('/orders/:orderNumber/reprocess', async (req, res) => {
  const [count] = await OrderLine.update(
    { status: null, erp_order_id: null },
    { where: { order_number: req.params.orderNumber } },
  );
  res.json({ reset: count });
});

// Used while debugging ERP calls
router.get('/admin/erp-token', async (req, res) => {
  const row = await Setting.findOne({ where: { key: 'erp_token' } });
  res.json({ token: row ? row.value : null });
});

module.exports = router;
