const express = require('express');
const routes = require('./routes');

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
app.use('/', routes);

// Last stop for errors (bad JSON, DB errors...). Don't leak stack traces or SQL to the caller.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error('[api]', err);
  res.status(status).json({ error: status >= 500 ? 'internal error' : 'bad request' });
});

module.exports = app;
