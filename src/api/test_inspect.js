require('dotenv').config();
const { Queue } = require('bullmq');
const IORedis = require('ioredis');

const { REDIS_URL } = process.env;
const connection = new IORedis(REDIS_URL, { maxRetriesPerRequest: null, enableReadyCheck: false });
const queue = new Queue('pp-test', { connection });

(async () => {
  console.log('waiting:', await queue.getWaitingCount());
  console.log('active:', await queue.getActiveCount());
  console.log('completed:', await queue.getCompletedCount());

  const jobs = await queue.getJobs(['waiting','active','completed','failed'], 0, 10, true);
  console.log('jobs:', jobs.map(j => ({
    id: j.id,
    name: j.name,
    state: j.finishedOn ? 'done' : 'pending'
  })));

  process.exit(0);
})();
