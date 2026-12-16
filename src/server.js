require('./loadEnv');
const app = require('./app');
const { sequelize } = require('./models');
const { startScheduler } = require('./jobs/scheduler');

const PORT = process.env.PORT || 3000;

sequelize.sync().then(() => {
  app.listen(PORT, () => console.log(`order-intake-mini listening on ${PORT}`));

  // The order job only runs when explicitly switched on.
  if (process.env.ENABLE_JOBS === 'true') {
    startScheduler();
  } else {
    console.log('[scheduler] not started (set ENABLE_JOBS=true to run the order job)');
  }
});
