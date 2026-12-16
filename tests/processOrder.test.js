// Integration tests: real job code + real mock ERP (mock-erp/server.js) + in-memory SQLite.
const {
  HB, RB, sequelize, OrderLine, OutboundEmail, erp,
  resetDb, line, addLines, statusOf, startErp, erpOrders, useUpCreateCalls,
} = require('./helpers');
const { processNextOrder } = require('../src/jobs/processOrder');

let stopErp;

async function runAll(max = 20) {
  for (let i = 0; i < max; i += 1) {
    if (!(await processNextOrder())) break;
  }
}

const ordersFor = async (ref) => (await erpOrders()).filter((o) => o.customerRef === ref);
const acksFor = (orderNumber) => OutboundEmail.count({ where: { order_number: orderNumber, template: 'acknowledgement' } });

beforeEach(async () => {
  await resetDb();
  erp.resetToken();
  stopErp = await startErp();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(async () => {
  jest.restoreAllMocks();
  await stopErp();
});

afterAll(() => sequelize.close());

describe('rule 10: ERP 502 and token expiry', () => {
  test('a 502 after the ERP saved the order does not create a second ERP order', async () => {
    await useUpCreateCalls(2); // our create will be the 3rd call -> mock saves it, then answers 502
    await addLines(line(1, 'PO-1010', { customer_email: RB, customer_code: 'RB-PORC', qty: 10, unit: 'M2', unit_price: 32 }));

    await runAll();
    // Retries are delayed, so also run the "next run": make anything still pending due now and go again.
    // This is where the old code POSTed the order a second time.
    await OrderLine.update({ next_attempt_at: null }, { where: { status: null } });
    await runAll();

    const inErp = await ordersFor('PO-1010');
    expect(inErp).toHaveLength(1);
    const [row] = await OrderLine.findAll({ where: { email_id: 1 } });
    expect(row.status).toBe('Processed');
    expect(row.erp_order_id).toBe(inErp[0].id);
    expect(await acksFor('PO-1010')).toBe(1);
  });

  test('order already saved on an earlier try (process died after the POST) is finished, not created again', async () => {
    await addLines(line(1, 'PO-2000'));
    await OrderLine.update({ erp_sent_at: new Date() }, { where: { email_id: 1 } });
    const saved = await erp.createSalesOrder({ customerId: 'C1001', customerRef: 'PO-2000', lines: [{ variantCode: 'KERB-CONC-915', qty: 10 }] });

    await runAll();

    expect(await ordersFor('PO-2000')).toHaveLength(1);
    const [row] = await OrderLine.findAll({ where: { email_id: 1 } });
    expect(row.status).toBe('Processed');
    expect(row.erp_order_id).toBe(saved.id);
  });

  test('expired / unknown token (401) -> new token and the order still goes through', async () => {
    await addLines(line(1, 'PO-3000'));
    await erp.findSalesOrder('C1001', 'warm-up'); // client now holds a token from this ERP
    await stopErp();
    stopErp = await startErp(); // new ERP instance doesn't know that token -> 401

    await runAll();

    expect(await statusOf(1)).toEqual(['Processed']);
    expect(await ordersFor('PO-3000')).toHaveLength(1);
  });
});

describe('rules 1 and 9: one email = one order, re-sent emails', () => {
  test('re-sent PO from the same customer is Duplicate: no new ERP order, no new acknowledgement', async () => {
    await addLines(
      line(1, 'PO-1001'), line(1, 'PO-1001', { customer_code: 'HB-BULK', qty: 1, unit_price: 55 }),
      line(2, 'PO-1001'), line(2, 'PO-1001', { customer_code: 'HB-BULK', qty: 1, unit_price: 55 }),
    );

    await runAll();

    expect(await statusOf(1)).toEqual(['Processed', 'Processed']); // old code merged both emails -> wrong weight
    expect(await statusOf(2)).toEqual(['Duplicate', 'Duplicate']);
    expect(await ordersFor('PO-1001')).toHaveLength(1);
    expect(await acksFor('PO-1001')).toBe(1);
  });

  test('PO already in the ERP from another email is Duplicate, even if this email failed once before', async () => {
    await erp.createSalesOrder({ customerId: 'C1001', customerRef: 'PO-4000', lines: [{ variantCode: 'KERB-CONC-915', qty: 10 }] });
    await addLines(line(1, 'PO-4000'));
    await OrderLine.update({ attempts: 1 }, { where: { email_id: 1 } }); // failed before ever reaching the ERP

    await runAll();

    expect(await statusOf(1)).toEqual(['Duplicate']);
    expect(await ordersFor('PO-4000')).toHaveLength(1);
  });

  test('same PO number from two different customers are two separate orders', async () => {
    await addLines(
      line(1, 'PO-5000'),
      line(2, 'PO-5000', { customer_email: RB, customer_code: 'RB-PORC', qty: 10, unit: 'M2', unit_price: 32 }),
    );

    await runAll();

    expect(await statusOf(1)).toEqual(['Processed']);
    expect(await statusOf(2)).toEqual(['Processed']);
    expect((await ordersFor('PO-5000')).map((o) => o.customerId).sort()).toEqual(['C1001', 'C1003']);
  });
});

describe('validation rules', () => {
  test('rule 2: unknown sender -> Customer_not_found', async () => {
    await addLines(line(1, 'PO-1', { customer_email: 'info@unknown.example' }));
    await runAll();
    expect(await statusOf(1)).toEqual(['Customer_not_found']);
  });

  test('rule 3: product code matching ignores case and leading/trailing spaces', async () => {
    await addLines(line(1, 'PO-1', { customer_code: '  hb-kerb ' }));
    await runAll();
    expect(await statusOf(1)).toEqual(['Processed']);
  });

  test('rule 3: one unmatched line -> whole order Unidentified_products', async () => {
    await addLines(line(1, 'PO-1'), line(1, 'PO-1', { customer_code: 'NOPE' }));
    await runAll();
    expect(await statusOf(1)).toEqual(['Unidentified_products', 'Unidentified_products']);
  });

  test('rule 4: M2 order is weighed per m2 (60 m2 = 1.8 t, not 36 t overweight)', async () => {
    await addLines(line(1, 'PO-1003', { customer_email: RB, customer_code: 'RB-PORC', qty: 60, unit: 'M2', unit_price: 32 }));
    await runAll();
    expect(await statusOf(1)).toEqual(['Processed']);
  });

  test('rule 5: exactly 5 t is priced at price_1_5', async () => {
    await addLines(line(1, 'PO-1002', { customer_code: 'HB-BULK', qty: 5, unit_price: 55 }));
    await runAll();
    expect(await statusOf(1)).toEqual(['Processed']);
  });

  test('rule 6: over 28 t -> Overweight_order', async () => {
    await addLines(line(1, 'PO-1', { customer_code: 'HB-BULK', qty: 29, unit_price: 46 }));
    await runAll();
    expect(await statusOf(1)).toEqual(['Overweight_order']);
    expect(await erpOrders()).toHaveLength(0);
  });

  test('rule 7: price within ±0.01 is accepted, further off is Price_error', async () => {
    await addLines(
      line(1, 'PO-1', { unit_price: 6.21 }),
      line(2, 'PO-2', { unit_price: 6.22 }),
    );
    await runAll();
    expect(await statusOf(1)).toEqual(['Processed']);
    expect(await statusOf(2)).toEqual(['Price_error']);
  });

  test('rule 8: qty over free_stock -> Stock_unavailable', async () => {
    await addLines(line(1, 'PO-1007', { customer_email: RB, customer_code: 'RB-PORC', qty: 80, unit: 'M2', unit_price: 32 }));
    await runAll();
    expect(await statusOf(1)).toEqual(['Stock_unavailable']);
  });
});

describe('rule 12: one bad order does not stop the others', () => {
  test('an order that keeps failing is pushed back and the next order is still processed', async () => {
    // M2 line for a product without kg_per_m2 -> throws every time
    await addLines(line(1, 'PO-BAD', { unit: 'M2' }), line(2, 'PO-GOOD'));

    await runAll();

    expect(await statusOf(1)).toEqual([null]); // not processed, waiting for retry
    expect(await statusOf(2)).toEqual(['Processed']);
    const [bad] = await OrderLine.findAll({ where: { email_id: 1 } });
    expect(bad.attempts).toBe(1);
    expect(bad.last_error).toMatch(/missing weight data/);
    expect(bad.next_attempt_at.getTime()).toBeGreaterThan(Date.now());
  });
});
