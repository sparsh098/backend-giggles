require('dotenv').config();
const { Worker } = require('bullmq');
const IORedis = require('ioredis');
const { createClient } = require('@supabase/supabase-js');

// --- ENV variables ---
const { REDIS_URL, SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
if (!REDIS_URL || !SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error('Missing env: REDIS_URL, SUPABASE_URL, SUPABASE_SERVICE_KEY');
  process.exit(1);
}

// --- Redis connection ---
const connection = new IORedis(REDIS_URL, {
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
});
connection.on('connect', () => console.log('[redis] connecting...'));
connection.on('ready',   () => console.log('[redis] ready'));
connection.on('error',   (e) => console.error('[redis] error', e.message));
connection.on('end',     () => console.log('[redis] end'));

// --- Supabase client ---
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
  auth: { persistSession: false },
});

// --- Worker ---
const jobWorker = new Worker(
  'post-processing',   // Queue name — must match enqueue
  async (job) => {
    console.log(`[worker] got job ${job.id} data:`, job.data);

    // Example: update 'processed' flag in Supabase
    const { error } = await supabase
      .from('posts')
      .update({ processed: true })
      .eq('id', job


