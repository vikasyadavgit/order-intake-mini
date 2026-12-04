const schedule = require('node-schedule');
const { processNextOrder } = require('./processOrder');

// every 15 seconds
schedule.scheduleJob('*/15 * * * * *', async () => {
  const n = await processNextOrder();
  if (n) console.log(`[scheduler] worked on ${n}`);
});

console.log('[scheduler] order job started');
