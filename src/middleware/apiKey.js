const crypto = require('crypto');

// Staff tools send the key in the X-API-Key header. The key comes from the API_KEY env variable.
// If API_KEY is not set, every request is refused (fail closed) instead of leaving the API open.
function requireApiKey(req, res, next) {
  const expected = process.env.API_KEY;
  if (!expected) {
    return res.status(503).json({ error: 'API key not configured on server' });
  }

  const given = req.get('x-api-key') || '';
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  // timingSafeEqual needs equal lengths; compare in constant time so the key can't be guessed by timing.
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ error: 'invalid or missing API key' });
  }
  next();
}

module.exports = { requireApiKey };
