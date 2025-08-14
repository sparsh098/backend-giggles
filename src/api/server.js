// src/api/server.js
require('dotenv').config();

const Fastify = require('fastify');
const formbody = require('@fastify/formbody');
const { createClient } = require('@supabase/supabase-js');
const { Queue, QueueEvents } = require('bullmq');
const { URL } = require('url');

const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

const PORT = process.env.PORT || 8080;

// --- ENV ---
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

const R2_ENDPOINT = process.env.R2_ENDPOINT;               // e.g. https://<acct>.r2.cloudflarestorage.com
const R2_BUCKET_NAME = process.env.R2_BUCKET_NAME;         // e.g. giggles
const R2_ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID;
const R2_SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY;
const R2_PUBLIC_BASE = (process.env.R2_PUBLIC_BASE || '').replace(/\/$/, ''); // e.g. https://pub-....r2.dev/giggles

// --- clients ---
const fastify = Fastify({ logger: false });
fastify.register(formbody);

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

// Redis/BullMQ connection
const redisUrl = new URL(REDIS_URL);
const connection = {
  host: redisUrl.hostname,
  port: Number(redisUrl.port || 6379),
  password: redisUrl.password || undefined,
};
const queue = new Queue('post-processing', { connection, prefix: 'pp' });
const qe = new QueueEvents('post-processing', { connection, prefix: 'pp' });
qe.on('completed', ({ jobId }) => console.log('[events] completed', jobId));
qe.on('failed', ({ jobId, failedReason }) => console.log('[events] failed', jobId, failedReason));

// R2 S3 client
const r2 = new S3Client({
  region: 'auto',
  endpoint: R2_ENDPOINT,
  credentials: {
    accessKeyId: R2_ACCESS_KEY_ID,
    secretAccessKey: R2_SECRET_ACCESS_KEY,
  },
});

// Health
fastify.get('/__health', async () => ({ ok: true }));

// --- Helpers ---
function sanitizeFilename(name = '') {
  // Keep safe chars only
  return String(name).replace(/[^A-Za-z0-9._-]/g, '_');
}

// 1) Presign a PUT to R2  (POST JSON: { user_id, filename })
fastify.post('/v1/uploads/presign', async (req, reply) => {
  try {
    const { user_id, filename } = req.body || {};
    if (!user_id || !filename) {
      return reply.code(400).send({ error: 'user_id and filename are required' });
    }
    const ts = Date.now();
    const safeName = sanitizeFilename(filename);
    const key = `users/${user_id}/uploads/original/${ts}_${safeName}`;

    const command = new PutObjectCommand({
      Bucket: R2_BUCKET_NAME,
      Key: key,
      // (optional) You could set ContentType from extension here if you want
      // ContentType: 'video/mp4',
      // ChecksumAlgorithm: 'CRC32', // not required but fine to include
    });

    const url = await getSignedUrl(r2, command, { expiresIn: 300 }); // 5 minutes
    const publicUrl = R2_PUBLIC_BASE ? `${R2_PUBLIC_BASE}/${key}` : null;

    return reply.send({ url, r2Key: key, publicUrl });
  } catch (err) {
    console.error('presign error:', err);
    return reply.code(500).send({ error: 'presign_failed' });
  }
});

// (Optional) GET alias if you ever want to hit it from browser address bar
fastify.get('/v1/uploads/sign', async (req, reply) => {
  try {
    const { user_id, filename } = req.query || {};
    if (!user_id || !filename) {
      return reply.code(400).send({ error: 'user_id and filename are required' });
    }
    const ts = Date.now();
    const safeName = sanitizeFilename(filename);
    const key = `users/${user_id}/uploads/original/${ts}_${safeName}`;

    const command = new PutObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key });
    const url = await getSignedUrl(r2, command, { expiresIn: 300 });
    const publicUrl = R2_PUBLIC_BASE ? `${R2_PUBLIC_BASE}/${key}` : null;

    return reply.send({ url, r2Key: key, publicUrl });
  } catch (err) {
    console.error('presign(GET) error:', err);
    return reply.code(500).send({ error: 'presign_failed' });
  }
});

// 2) Create post, enqueue worker job
fastify.post('/v1/posts/create', async (req, reply) => {
  try {
    const { user_id, media_r2_key, post_description, hashtag } = req.body || {};
    if (!user_id || !media_r2_key) {
      return reply.code(400).send({ error: 'user_id and media_r2_key required' });
    }

    // Build public media URL for the row (so the app can show the video immediately)
    const media_url = R2_PUBLIC_BASE ? `${R2_PUBLIC_BASE}/${media_r2_key}` : null;

    // Insert into Supabase posts (assumes posts.id has default gen_random_uuid())
    const insertPayload = {
      user_id,
      media: media_url,                    // original mp4 public link
      post_description: post_description || null,
      hashtag: hashtag || null,
      videooptimized: false,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase
      .from('posts')
      .insert(insertPayload)
      .select('id, user_id, media')
      .single();

    if (error) {
      console.error('supabase insert error:', error);
      return reply.code(500).send({ error: 'db_insert_failed' });
    }

    // Enqueue worker job (camelCase keys to match your worker.js)
    const job = await queue.add('post-process', {
      postId: data.id,
      userId: user_id,
      mediaR2Key: media_r2_key, // worker reads from R2 and produces HLS + AI
    });

    return reply.send({
      ok: true,
      post: data,
      jobId: job.id,
    });
  } catch (err) {
    console.error('create post error:', err);
    return reply.code(500).send({ error: 'create_post_failed' });
  }
});

fastify
  .listen({ port: PORT, host: '0.0.0.0' })
  .then(() => {
    console.log(`Server listening at http://0.0.0.0:${PORT}`);
    console.log(`API listening on http://0.0.0.0:${PORT}`);
  })
  .catch((err) => {
    console.error('Fastify start error:', err);
    process.exit(1);
  });


