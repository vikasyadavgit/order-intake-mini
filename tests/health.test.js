const request = require('supertest');

describe('health', () => {
  it('returns ok', async () => {
    const app = require('../src/app');
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });
});
