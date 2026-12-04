// A fake ERP API for local development. Behaves like the real one in the ways that matter:
//  - tokens expire (TOKEN_TTL_SECONDS, default 300)
//  - it is not perfectly reliable
// Do not change this file as part of the task.
const express = require('express');
const crypto = require('crypto');

const app = express();
app.use(express.json());

const TTL = Number(process.env.TOKEN_TTL_SECONDS || 300);
const tokens = new Map(); // token -> expiry ms
const orders = [];
let createCalls = 0;

app.get('/health', (req, res) => res.json({ ok: true, orders: orders.length }));

app.post('/token', (req, res) => {
  const { clientId, secret } = req.body || {};
  if (!clientId || !secret) return res.status(400).json({ error: 'clientId and secret required' });
  const token = crypto.randomBytes(16).toString('hex');
  tokens.set(token, Date.now() + TTL * 1000);
  res.json({ token, expiresIn: TTL });
});

function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  const exp = token && tokens.get(token);
  if (!exp || exp < Date.now()) return res.status(401).json({ error: 'token invalid or expired' });
  next();
}

app.get('/sales/orders', auth, (req, res) => {
  const { customerRef, customerId } = req.query;
  let list = orders;
  if (customerRef) list = list.filter((o) => o.customerRef === customerRef);
  if (customerId) list = list.filter((o) => o.customerId === customerId);
  res.json(list);
});

app.post('/sales/orders', auth, (req, res) => {
  createCalls += 1;
  const b = req.body || {};
  if (!b.customerId || !b.customerRef || !Array.isArray(b.lines) || b.lines.length === 0) {
    return res.status(422).json({ error: 'customerId, customerRef and lines are required' });
  }
  const order = { id: `SO${100000 + createCalls}`, createdAt: new Date().toISOString(), ...b };
  orders.push(order);
  // The real gateway sometimes times out after the order has already been saved.
  if (createCalls % 3 === 0) {
    return res.status(502).json({ error: 'Bad gateway' });
  }
  res.status(201).json(order);
});

const PORT = process.env.ERP_PORT || 4000;
if (require.main === module) {
  app.listen(PORT, () => console.log(`mock ERP listening on ${PORT} (token TTL ${TTL}s)`));
}
module.exports = app;
