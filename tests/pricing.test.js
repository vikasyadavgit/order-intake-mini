const { calculateBand, lineWeightKg } = require('../src/services/pricing');

describe('calculateBand (rule 5: each band includes its upper limit)', () => {
  test.each([
    [0.1, 'price_1_5'],
    [4.999, 'price_1_5'],
    [5, 'price_1_5'], // old code: < 5 put exactly 5 t in price_6_13
    [5.001, 'price_6_13'],
    [13, 'price_6_13'],
    [13.001, 'price_14_27'],
    [27, 'price_14_27'],
    [27.001, 'price_full_load'],
    [28, 'price_full_load'],
  ])('%s t -> %s', (tonnes, band) => {
    expect(calculateBand(tonnes)).toBe(band);
  });
});

describe('lineWeightKg (rule 4)', () => {
  const porcelain = { kg_per_unit: 600, kg_per_m2: 30 }; // 20 m2 crate = 600 kg
  const kerb = { kg_per_unit: 70, kg_per_m2: null };

  test('M2 line uses kg_per_m2, not the crate weight', () => {
    expect(lineWeightKg({ qty: 60, unit: 'M2' }, porcelain)).toBe(1800); // old code: 36000
  });

  test('M2 matching ignores case and spaces', () => {
    expect(lineWeightKg({ qty: 10, unit: ' m2 ' }, porcelain)).toBe(300);
  });

  test.each(['EA', 'PACK'])('%s line uses kg_per_unit', (unit) => {
    expect(lineWeightKg({ qty: 20, unit }, kerb)).toBe(1400);
  });

  test('decimal quantities from the DB (strings) still work', () => {
    expect(lineWeightKg({ qty: '12.500', unit: 'M2' }, { kg_per_unit: '600.000', kg_per_m2: '30.000' })).toBe(375);
  });

  test('missing weight data gives NaN, not 0 kg', () => {
    expect(lineWeightKg({ qty: 10, unit: 'M2' }, kerb)).toBeNaN();
  });
});
