const { DataTypes } = require('sequelize');
const sequelize = require('../db');

// One row per line on a customer's purchase order (written by the email/PDF extractor upstream).
const OrderLine = sequelize.define('OrderLine', {
  email_id: { type: DataTypes.INTEGER, allowNull: false },
  order_number: { type: DataTypes.STRING, allowNull: false }, // customer's PO number
  customer_email: { type: DataTypes.STRING, allowNull: false },
  delivery_postcode: DataTypes.STRING,
  customer_code: DataTypes.STRING, // product code as written on the customer's PO
  description: DataTypes.STRING,
  qty: DataTypes.DECIMAL(10, 3),
  unit: DataTypes.STRING, // EA | PACK | M2
  unit_price: DataTypes.DECIMAL(10, 2),
  status: { type: DataTypes.STRING, allowNull: true }, // null = not processed yet
  erp_order_id: DataTypes.STRING,
  // Retry tracking for unexpected errors (ERP down etc.), so one failing order can't block the rest.
  attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  next_attempt_at: { type: DataTypes.DATE, allowNull: true },
  last_error: { type: DataTypes.TEXT, allowNull: true },
  // Set just before the ERP create call and never cleared: "this email may already be in the ERP".
  erp_sent_at: { type: DataTypes.DATE, allowNull: true },
}, { tableName: 'order_lines', underscored: true });

const Customer = sequelize.define('Customer', {
  email: { type: DataTypes.STRING, unique: true },
  erp_customer_id: DataTypes.STRING,
  name: DataTypes.STRING,
}, { tableName: 'customers', underscored: true });

const Product = sequelize.define('Product', {
  variant_code: { type: DataTypes.STRING, unique: true },
  name: DataTypes.STRING,
  kg_per_unit: DataTypes.DECIMAL(10, 3), // weight of one EA / one PACK
  kg_per_m2: DataTypes.DECIMAL(10, 3),   // weight of one square metre (paving sold by area)
  price_1_5: DataTypes.DECIMAL(10, 2),
  price_6_13: DataTypes.DECIMAL(10, 2),
  price_14_27: DataTypes.DECIMAL(10, 2),
  price_full_load: DataTypes.DECIMAL(10, 2),
  free_stock: DataTypes.DECIMAL(10, 3),
}, { tableName: 'products', underscored: true });

// Customer's own product code -> our variant code
const ProductMap = sequelize.define('ProductMap', {
  customer_code: DataTypes.STRING,
  variant_code: DataTypes.STRING,
}, { tableName: 'product_map', underscored: true });

const Setting = sequelize.define('Setting', {
  key: { type: DataTypes.STRING, unique: true },
  value: DataTypes.TEXT,
}, { tableName: 'settings', underscored: true });

// Instead of sending real mail, replies are written here.
const OutboundEmail = sequelize.define('OutboundEmail', {
  to: DataTypes.STRING,
  order_number: DataTypes.STRING,
  template: DataTypes.STRING,
  body: DataTypes.TEXT,
}, { tableName: 'outbound_emails', underscored: true });

module.exports = { sequelize, OrderLine, Customer, Product, ProductMap, Setting, OutboundEmail };
