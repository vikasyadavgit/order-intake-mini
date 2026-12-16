// Processes orders one at a time until none are left (or MAX_RUNS is reached). Useful while developing.
require('../src/loadEnv');
const { sequelize } = require('../src/models');
const { processNextOrder } = require('../src/jobs/processOrder');

(async () => {
  await sequelize.sync();
  const max = Number(process.env.MAX_RUNS || 20);
  for (let i = 0; i < max; i += 1) {
    const n = await processNextOrder();
    if (!n) break;
    console.log(`run ${i + 1}: ${n}`);
  }
  await sequelize.close();
})();
