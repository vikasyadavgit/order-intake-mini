// API: key required, no SQL injection, no token leak, reprocess can't re-create orders, no job on import.
const request = require('supertest');
const schedule = require('node-schedule');
const { sequelize, OrderLine, resetDb, line, addLines } = require('./helpers');
const app = require('../src/app');

const KEY = 'test-key-123';
const auth = (req) => req.set('X-API-Key', KEY);

beforeEach(async () => {
  process.env.API_KEY = KEY;
  await resetDb();
  await addLines(
    line(1, 'PO-1'),
    line(2, 'PO-2', { customer_email: 'purchasing@redbrick.example' }),
  );
});

afterAll(() => sequelize.close());

describe('API key', () => {
  test('/health is public', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
  });

  test('no key -> 401', async () => {
    expect((await request(app).get('/orders')).status).toBe(401);
  });

  test('wrong key -> 401', async () => {
    expect((await request(app).get('/orders').set('X-API-Key', 'nope')).status).toBe(401);
  });

  test('right key -> 200', async () => {
    const res = await auth(request(app).get('/orders'));
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
  });

  test('API_KEY not configured -> everything refused, API is not left open', async () => {
    delete process.env.API_KEY;
    expect((await request(app).get('/orders').set('X-API-Key', '')).status).toBe(503);
  });
});

describe('routes', () => {
  test('customer filter works', async () => {
    const res = await auth(request(app).get('/orders').query({ customer: 'purchasing@redbrick.example' }));
    expect(res.body.map((r) => r.order_number)).toEqual(['PO-2']);
  });

  test('customer filter is not open to SQL injection', async () => {
    const res = await auth(request(app).get('/orders').query({ customer: "x' OR '1'='1" }));
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]); // old code returned every order
  });

  test('ERP token endpoint is gone', async () => {
    expect((await auth(request(app).get('/admin/erp-token'))).status).toBe(404);
  });

  test('reprocess refuses a Processed order (would create it in the ERP again)', async () => {
    await OrderLine.update({ status: 'Processed', erp_order_id: 'SO1' }, { where: { email_id: 1 } });
    const res = await auth(request(app).post('/orders/PO-1/reprocess'));
    expect(res.status).toBe(404);
    const [row] = await OrderLine.findAll({ where: { email_id: 1 } });
    expect(row.status).toBe('Processed');
    expect(row.erp_order_id).toBe('SO1');
  });

  test('reprocess resets a rejected order and its retry state', async () => {
    await OrderLine.update({ status: 'Price_error', attempts: 3 }, { where: { email_id: 1 } });
    const res = await auth(request(app).post('/orders/PO-1/reprocess'));
    expect(res.body).toEqual({ reset: 1 });
    const [row] = await OrderLine.findAll({ where: { email_id: 1 } });
    expect(row.status).toBeNull();
    expect(row.attempts).toBe(0);
  });

  test('bad JSON -> 400 without stack trace', async () => {
    const res = await auth(request(app).post('/orders/PO-1/reprocess'))
      .set('Content-Type', 'application/json').send('{bad');
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toMatch(/at .*\.js/);
  });
});

test('importing the app does not start the scheduled job', () => {
  expect(Object.keys(schedule.scheduledJobs)).toHaveLength(0);
});
