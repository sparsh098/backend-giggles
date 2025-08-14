require('dotenv').config();
const { Queue } = require('bullmq');
const IORedis = require('ioredis');

const connection = new IORedis(process.env.REDIS_URL, {
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
});
const queue = new Queue('post-processing', { connection, prefix: 'pp' });

(async () => {
  const waiting   = await queue.getWaitingCount();
  const active    = await queue.getActiveCount();
  const completed = await queue.getCompletedCount();
  const failed    = await queue.getFailedCount();
  console.log({ waiting, active, completed, failed });

  const jobs = await queue.getJobs(['waiting','active','completed','failed'], 0, 20, true);
  console.log(jobs.map(j => ({ id: j.id, name: j.name, state: j.finishedOn ? 'done' : 'pending' })));

  process.exit(0);
})();
