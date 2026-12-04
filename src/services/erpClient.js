const axios = require('axios');
const { Setting } = require('../models');

const ERP_URL = process.env.ERP_URL || 'http://localhost:4000';

async function getToken() {
  const row = await Setting.findOne({ where: { key: 'erp_token' } });
  if (row && row.value) return row.value;

  const res = await axios.post(`${ERP_URL}/token`, {
    clientId: process.env.ERP_CLIENT_ID || 'test-client',
    secret: process.env.ERP_SECRET || 'test-secret',
  });
  await Setting.upsert({ key: 'erp_token', value: res.data.token });
  return res.data.token;
}

async function createSalesOrder(payload) {
  const token = await getToken();
  const res = await axios.post(`${ERP_URL}/sales/orders`, payload, {
    headers: { Authorization: `Bearer ${token}` },
    timeout: 10000,
  });
  return res.data; // { id, customerRef, ... }
}

module.exports = { getToken, createSalesOrder, ERP_URL };
