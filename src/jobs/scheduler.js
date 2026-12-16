const schedule = require('node-schedule');
const { processNextOrder } = require('./processOrder');

let running = false;

// Runs one order. Skips the tick if the previous one is still busy, so two runs never work on the same order.
async function tick() {
  if (running) return;
  running = true;
  try {
    const n = await processNextOrder();
    if (n) console.log(`[scheduler] worked on ${n}`);
  } catch (err) {
    console.error('[scheduler] tick failed:', err.message);
  } finally {
    running = false;
  }
}

// Nothing runs on import. server.js calls this only when ENABLE_JOBS=true.
function startScheduler() {
  const job = schedule.scheduleJob('*/15 * * * * *', tick); // every 15 seconds
  console.log('[scheduler] order job started');
  return job;
}

module.exports = { startScheduler, tick };
