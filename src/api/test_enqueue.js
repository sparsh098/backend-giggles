console.log('start enqueue');
require('dotenv').config();
console.log('env loaded');

const { Queue } = require('bullmq');
const IORedis = require('ioredis');

const { REDIS_URL } = process.env;
if (!REDIS_URL) { console.error('Missing REDIS_URL'); process.exit(1); }

const connection = new IORedis(REDIS_URL, {
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
});

// 👇 IMPORTANT: same queue name AND same prefix as worker
const queue = new Queue('pp-test', { connection, prefix: 'pp' });

(async () => {
  try {
    // Add one job
    const job = await queue.add('ping', { hello: 'world' }, { removeOnComplete: true });
    console.log('[enqueue] added job id:', job.id);

    // Read it back immediately (debug)
    const j = await queue.getJob(job.id);
    console.log('[enqueue] fetched job by id exists =', !!j);

    if (j) {
      const state = await j.getState();
      console.log('[enqueue] job state =', state);
    }

    // Quick counts
    const waiting   = await queue.getWaitingCount();
    const active    = await queue.getActiveCount();
    const completed = await queue.getCompletedCount();
    const failed    = await queue.getFailedCount();

    console.log('[enqueue] counts =>', { waiting, active, completed, failed });
  } catch (e) {
    console.error('[enqueue] error', e);
  } finally {
    await queue.close();
    await connection.quit();
    process.exit(0);
  }
})();

