const axios = require('axios');

const ERP_URL = process.env.ERP_URL || 'http://localhost:4000';
const TIMEOUT_MS = 10000;
const REFRESH_MARGIN_MS = 30 * 1000; // get a new token a bit before the ERP says it expires (max)

// Token kept in memory only, with its expiry. It is never stored in the DB or returned by the API.
let cached = null; // { token, refreshAt }

function credentials() {
  const clientId = process.env.ERP_CLIENT_ID;
  const secret = process.env.ERP_SECRET;
  if (clientId && secret) return { clientId, secret };
  // Don't silently fall back to test credentials in production.
  if (process.env.NODE_ENV === 'production') throw new Error('ERP_CLIENT_ID / ERP_SECRET are not set');
  return { clientId: 'test-client', secret: 'test-secret' };
}

async function getToken({ forceNew = false } = {}) {
  if (!forceNew && cached && cached.refreshAt > Date.now()) return cached.token;

  const res = await axios.post(`${ERP_URL}/token`, credentials(), { timeout: TIMEOUT_MS });
  const ttlMs = (Number(res.data.expiresIn) || 300) * 1000;
  // Refresh 30 s early, or at half-life for short tokens (so a 20 s token is still reused for 10 s).
  const margin = Math.min(REFRESH_MARGIN_MS, ttlMs / 2);
  cached = { token: res.data.token, refreshAt: Date.now() + ttlMs - margin };
  return cached.token;
}

// Rule 10: an expired token gives 401 -> get a new token and retry once.
// Safe to retry: a 401 is refused before the ERP does anything.
async function erpRequest(config) {
  const send = (token) => axios({
    ...config,
    url: `${ERP_URL}${config.path}`,
    timeout: TIMEOUT_MS,
    headers: { ...(config.headers || {}), Authorization: `Bearer ${token}` },
  });

  try {
    return await send(await getToken());
  } catch (err) {
    if (err.response && err.response.status === 401) {
      return send(await getToken({ forceNew: true }));
    }
    throw err;
  }
}

// Orders already in the ERP for this customer + PO. Returns the first one, or null.
async function findSalesOrder(customerId, customerRef) {
  const res = await erpRequest({ method: 'get', path: '/sales/orders', params: { customerRef, customerId } });
  const list = (Array.isArray(res.data) ? res.data : [])
    .filter((o) => o.customerRef === customerRef && o.customerId === customerId);
  if (list.length > 1) {
    console.warn(`[erp] ${list.length} ERP orders already exist for ${customerId} / ${customerRef}: ${list.map((o) => o.id).join(', ')}`);
  }
  return list[0] || null;
}

// A 5xx, a timeout or a dropped connection doesn't tell us whether the ERP saved the order.
function mayHaveBeenSaved(err) {
  return !err.response || err.response.status >= 500;
}

// Rule 10: never create two ERP orders for one customer PO.
// 1. Check first: if the order is already there (e.g. saved before a 502 on an earlier run), use it.
// 2. After a 502 / timeout, check again: the ERP may have saved it anyway.
// If we still can't tell, throw: the job retries later and step 1 runs again before any new POST.
async function createSalesOrder(payload) {
  const existing = await findSalesOrder(payload.customerId, payload.customerRef);
  if (existing) return existing;

  try {
    const res = await erpRequest({ method: 'post', path: '/sales/orders', data: payload });
    return res.data; // { id, customerRef, ... }
  } catch (err) {
    if (!mayHaveBeenSaved(err)) throw err;
    const saved = await findSalesOrder(payload.customerId, payload.customerRef);
    if (saved) {
      console.warn(`[erp] create for ${payload.customerRef} failed (${err.message}) but the ERP had saved it as ${saved.id}`);
      return saved;
    }
    throw err;
  }
}

// For tests: forget the cached token.
function resetToken() {
  cached = null;
}

module.exports = { getToken, findSalesOrder, createSalesOrder, resetToken, ERP_URL };
