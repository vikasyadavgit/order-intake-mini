// Resets the local database with sample data.
require('../src/loadEnv');
const { sequelize, OrderLine, Customer, Product, ProductMap } = require('../src/models');

(async () => {
  await sequelize.sync({ force: true });

  await Customer.bulkCreate([
    { email: 'buyer@hillsidebuilders.example', erp_customer_id: 'C1001', name: 'Hillside Builders' },
    { email: 'orders@northmerchants.example', erp_customer_id: 'C1002', name: 'North Merchants' },
    { email: 'purchasing@redbrick.example', erp_customer_id: 'C1003', name: 'Redbrick Supplies' },
  ]);

  await Product.bulkCreate([
    { variant_code: 'SLAB-SAND-600', name: 'Sandstone slab 600x600 (sold per m2, 20 m2 crate)', kg_per_unit: 900, kg_per_m2: 45,
      price_1_5: 18.5, price_6_13: 17.75, price_14_27: 17.0, price_full_load: 16.25, free_stock: 2000 },
    { variant_code: 'PORC-GREY-600', name: 'Grey porcelain 600x600 (sold per m2, 20 m2 crate)', kg_per_unit: 600, kg_per_m2: 30,
      price_1_5: 32.0, price_6_13: 31.0, price_14_27: 30.0, price_full_load: 29.0, free_stock: 70 },
    { variant_code: 'SETT-GRAN-100', name: 'Granite setts (pack)', kg_per_unit: 850, kg_per_m2: null,
      price_1_5: 120.0, price_6_13: 115.0, price_14_27: 110.0, price_full_load: 105.0, free_stock: 100 },
    { variant_code: 'KERB-CONC-915', name: 'Concrete kerb 915mm (each)', kg_per_unit: 70, kg_per_m2: null,
      price_1_5: 6.2, price_6_13: 5.9, price_14_27: 5.6, price_full_load: 5.3, free_stock: 5000 },
    { variant_code: 'SAND-BULK', name: 'Sharp sand 1 t bulk bag (each)', kg_per_unit: 1000, kg_per_m2: null,
      price_1_5: 55.0, price_6_13: 52.0, price_14_27: 49.0, price_full_load: 46.0, free_stock: 300 },
  ]);

  await ProductMap.bulkCreate([
    { customer_code: 'HB-SAND600', variant_code: 'SLAB-SAND-600' },
    { customer_code: 'HB-KERB', variant_code: 'KERB-CONC-915' },
    { customer_code: 'NM-SETT', variant_code: 'SETT-GRAN-100' },
    { customer_code: 'NM-BULK', variant_code: 'SAND-BULK' },
    { customer_code: 'RB-PORC', variant_code: 'PORC-GREY-600' },
    { customer_code: 'RB-KERB', variant_code: 'KERB-CONC-915' },
  ]);

  const HB = 'buyer@hillsidebuilders.example';
  const NM = 'orders@northmerchants.example';
  const RB = 'purchasing@redbrick.example';
  const L = (email_id, order_number, customer_email, delivery_postcode, customer_code, qty, unit, unit_price, description) =>
    ({ email_id, order_number, customer_email, delivery_postcode, customer_code, qty, unit, unit_price, description });

  await OrderLine.bulkCreate([
    L(1, 'PO-1001', HB, 'CO4 9HU', 'HB-KERB', 20, 'EA', 6.2, 'Kerbs 915'),
    L(1, 'PO-1001', HB, 'CO4 9HU', 'HB-SAND600', 10, 'M2', 18.5, 'Sandstone 600x600'),
    L(2, 'PO-1002', NM, 'B70 0AA', 'NM-BULK', 5, 'EA', 55.0, 'Sharp sand bulk bag'),
    L(3, 'PO-1003', RB, 'NR1 1AA', 'RB-PORC', 60, 'M2', 32.0, 'Grey porcelain'),
    L(4, 'PO-1004', NM, 'B70 0AA', 'nm-sett ', 4, 'PACK', 120.0, 'granite setts'),
    L(5, 'PO-1005', HB, 'CO4 9HU', 'HB-KERB', 120, 'EA', 5.9, 'Kerbs 915'),
    L(6, 'PO-1006', 'info@unknown-landscapes.example', 'SW1A 1AA', 'XX-123', 2, 'EA', 10.0, 'Something'),
    L(7, 'PO-1007', RB, 'NR1 1AA', 'RB-PORC', 80, 'M2', 32.0, 'Grey porcelain'),
    L(8, 'PO-1008', HB, 'CO4 9HU', 'HB-KERB', 50, 'EA', 5.0, 'Kerbs 915'),
    L(9, 'PO-1009', NM, 'B70 0AA', 'NM-BULK', 20, 'EA', 49.0, 'Sharp sand bulk bag'),
    // customer re-sent PO-1001 by email
    L(10, 'PO-1001', HB, 'CO4 9HU', 'HB-KERB', 20, 'EA', 6.2, 'Kerbs 915'),
    L(10, 'PO-1001', HB, 'CO4 9HU', 'HB-SAND600', 10, 'M2', 18.5, 'Sandstone 600x600'),
    L(11, 'PO-1010', RB, 'NR1 1AA', 'RB-KERB', 10, 'EA', 6.2, 'Kerbs'),
  ]);

  console.log('Seeded: 3 customers, 5 products, 6 mappings, 13 order lines (11 emails).');
  await sequelize.close();
})();
