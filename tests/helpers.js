// Shared setup for the integration tests: in-memory DB, a real mock ERP on a test port, small data builders.
// Env vars must be set before any src/ module is required (db.js and erpClient.js read them on load).
const ERP_TEST_PORT = 4555;
process.env.DB_FILE = ':memory:';
process.env.ERP_URL = `http://localhost:${ERP_TEST_PORT}`;

const axios = require('axios');
const { sequelize, OrderLine, Customer, Product, ProductMap, OutboundEmail } = require('../src/models');
const erp = require('../src/services/erpClient');

const HB = 'buyer@hillsidebuilders.example';
const RB = 'purchasing@redbrick.example';

async function resetDb() {
  await sequelize.sync({ force: true });
  await Customer.bulkCreate([
    { email: HB, erp_customer_id: 'C1001', name: 'Hillside Builders' },
    { email: RB, erp_customer_id: 'C1003', name: 'Redbrick Supplies' },
  ]);
  await Product.bulkCreate([
    // sold per m2: 30 kg/m2, but one 20 m2 crate weighs 600 kg (the old code used the crate weight)
    { variant_code: 'PORC-GREY-600', name: 'Grey porcelain', kg_per_unit: 600, kg_per_m2: 30,
      price_1_5: 32.0, price_6_13: 31.0, price_14_27: 30.0, price_full_load: 29.0, free_stock: 70 },
    { variant_code: 'KERB-CONC-915', name: 'Concrete kerb', kg_per_unit: 70, kg_per_m2: null,
      price_1_5: 6.2, price_6_13: 5.9, price_14_27: 5.6, price_full_load: 5.3, free_stock: 5000 },
    { variant_code: 'SAND-BULK', name: 'Sharp sand 1 t bag', kg_per_unit: 1000, kg_per_m2: null,
      price_1_5: 55.0, price_6_13: 52.0, price_14_27: 49.0, price_full_load: 46.0, free_stock: 300 },
  ]);
  await ProductMap.bulkCreate([
    { customer_code: 'RB-PORC', variant_code: 'PORC-GREY-600' },
    { customer_code: 'HB-KERB', variant_code: 'KERB-CONC-915' },
    { customer_code: 'HB-BULK', variant_code: 'SAND-BULK' },
  ]);
}

// One order line. Defaults: Hillside, 10 kerbs at the 1-5 t price.
function line(emailId, orderNumber, overrides = {}) {
  return {
    email_id: emailId, order_number: orderNumber, customer_email: HB, delivery_postcode: 'CO4 9HU',
    customer_code: 'HB-KERB', qty: 10, unit: 'EA', unit_price: 6.2, ...overrides,
  };
}

async function addLines(...lines) {
  await OrderLine.bulkCreate(lines);
}

// Statuses of every line of one email
async function statusOf(emailId) {
  const rows = await OrderLine.findAll({ where: { email_id: emailId }, order: [['id', 'ASC']] });
  return rows.map((r) => r.status);
}

// Starts a brand new mock ERP (empty orders, no tokens, create counter at 0). Returns a stop function.
function startErp() {
  let app;
  jest.isolateModules(() => { app = require('../mock-erp/server'); }); // fresh module state each time
  return new Promise((resolve) => {
    const server = app.listen(ERP_TEST_PORT, () => resolve(async () => {
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
    }));
  });
}

// Orders stored in the mock ERP right now
async function erpOrders() {
  const { data: { token } } = await axios.post(`${process.env.ERP_URL}/token`, { clientId: 't', secret: 't' });
  const res = await axios.get(`${process.env.ERP_URL}/sales/orders`, { headers: { Authorization: `Bearer ${token}` } });
  return res.data;
}

// The mock answers 502 on every 3rd create call (after saving). Use up n calls so the next one lands where we want.
async function useUpCreateCalls(n) {
  const { data: { token } } = await axios.post(`${process.env.ERP_URL}/token`, { clientId: 't', secret: 't' });
  for (let i = 0; i < n; i += 1) {
    await axios.post(`${process.env.ERP_URL}/sales/orders`,
      { customerId: 'FILLER', customerRef: `FILLER-${i}`, lines: [{ variantCode: 'X', qty: 1 }] },
      { headers: { Authorization: `Bearer ${token}` } });
  }
}

module.exports = {
  HB, RB, sequelize, OrderLine, OutboundEmail, erp,
  resetDb, line, addLines, statusOf, startErp, erpOrders, useUpCreateCalls,
};
