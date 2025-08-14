// src/api/worker.js
require('dotenv').config();
const { Worker, QueueEvents } = require('bullmq');
const IORedis = require('ioredis');
const { createClient } = require('@supabase/supabase-js');
const { S3Client, GetObjectCommand, PutObjectCommand } = require('@aws-sdk/client-s3');
const { spawn } = require('child_process');
const ffmpegPath = require('ffmpeg-static');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');

// --- ENV ---
const {
  REDIS_URL,
  SUPABASE_URL,
  SUPABASE_SERVICE_KEY,
  R2_ENDPOINT,
  R2_BUCKET_NAME,
  R2_ACCESS_KEY_ID,
  R2_SECRET_ACCESS_KEY,
  R2_PUBLIC_BASE // e.g. https://pub-xxxxx.r2.dev (no trailing slash)
} = process.env;

for (const [k, v] of Object.entries({
  REDIS_URL, SUPABASE_URL, SUPABASE_SERVICE_KEY,
  R2_ENDPOINT, R2_BUCKET_NAME, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY
})) {
  if (!v) {
    console.error(`Missing env: ${k}`);
    process.exit(1);
  }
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

// --- Queue lifecycle logs ---
const qe = new QueueEvents('post-processing', { connection, prefix: 'pp' });
qe.on('waiting',   ({ jobId }) => console.log('[events] waiting', jobId));
qe.on('active',    ({ jobId }) => console.log('[events] active', jobId));
qe.on('completed', ({ jobId }) => console.log('[events] completed', jobId));
qe.on('failed',    ({ jobId, failedReason }) => console.log('[events] failed', jobId, failedReason));

// --- Supabase ---
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
  auth: { persistSession: false },
});

// --- R2 S3 client ---
const r2 = new S3Client({
  region: 'auto',
  endpoint: R2_ENDPOINT,
  credentials: {
    accessKeyId: R2_ACCESS_KEY_ID,
    secretAccessKey: R2_SECRET_ACCESS_KEY,
  },
});

// utils
const ensureDir = async (p) => fsp.mkdir(p, { recursive: true });
const rmrf = async (p) => fsp.rm(p, { recursive: true, force: true });
const streamToFile = async (readable, filePath) => {
  await new Promise((resolve, reject) => {
    const w = fs.createWriteStream(filePath);
    readable.pipe(w);
    readable.on('error', reject);
    w.on('error', reject);
    w.on('finish', resolve);
  });
};

function runFfmpeg(args, logPrefix='[ffmpeg]') {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath, args);
    p.stderr.on('data', d => process.stderr.write(`${logPrefix} ${d}`));
    p.on('close', code => code === 0 ? resolve() : reject(new Error(`${logPrefix} exit ${code}`)));
    p.on('error', reject);
  });
}

// HLS: 480p, 720p, 1080p variants + master
async function hlsPack(inputFile, outDir) {
  await ensureDir(outDir);
  const args = [
    '-i', inputFile,
    '-filter_complex',
    '[0:v]split=3[v1][v2][v3];' +
    '[v1]scale=w=854:h=480[v1out];' +
    '[v2]scale=w=1280:h=720[v2out];' +
    '[v3]scale=w=1920:h=1080[v3out]',
    // 480p
    '-map', '[v1out]', '-map', '0:a?', '-c:v', 'libx264', '-crf', '23', '-preset', 'veryfast',
    '-profile:v', 'baseline', '-level', '3.0', '-g', '48', '-keyint_min', '48', '-sc_threshold', '0',
    '-c:a', 'aac', '-b:a', '128k', '-hls_time', '2', '-hls_flags', 'independent_segments',
    '-hls_segment_filename', path.join(outDir, '480p_%03d.ts'),
    '-f', 'hls', path.join(outDir, '480p.m3u8'),
    // 720p
    '-map', '[v2out]', '-map', '0:a?', '-c:v', 'libx264', '-crf', '23', '-preset', 'veryfast',
    '-profile:v', 'baseline', '-level', '3.0', '-g', '48', '-keyint_min', '48', '-sc_threshold', '0',
    '-c:a', 'aac', '-b:a', '128k', '-hls_time', '2', '-hls_flags', 'independent_segments',
    '-hls_segment_filename', path.join(outDir, '720p_%03d.ts'),
    '-f', 'hls', path.join(outDir, '720p.m3u8'),
    // 1080p
    '-map', '[v3out]', '-map', '0:a?', '-c:v', 'libx264', '-crf', '23', '-preset', 'veryfast',
    '-profile:v', 'baseline', '-level', '3.0', '-g', '48', '-keyint_min', '48', '-sc_threshold', '0',
    '-c:a', 'aac', '-b:a', '128k', '-hls_time', '2', '-hls_flags', 'independent_segments',
    '-hls_segment_filename', path.join(outDir, '1080p_%03d.ts'),
    '-f', 'hls', path.join(outDir, '1080p.m3u8'),
  ];
  await runFfmpeg(args);

  const master = `#EXTM3U
#EXT-X-VERSION:3
#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=854x480
480p.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=1500000,RESOLUTION=1280x720
720p.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=2500000,RESOLUTION=1920x1080
1080p.m3u8
`;
  await fsp.writeFile(path.join(outDir, 'master.m3u8'), master);
}

function contentTypeFor(p) {
  const ext = p.toLowerCase().split('.').pop();
  if (ext === 'm3u8') return 'application/vnd.apple.mpegurl';
  if (ext === 'ts') return 'video/mp2t';
  if (ext === 'mp4') return 'video/mp4';
  return 'application/octet-stream';
}

async function uploadDirToR2(localDir, r2Prefix) {
  const entries = await fsp.readdir(localDir, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(localDir, e.name);
    if (e.isDirectory()) {
      await uploadDirToR2(full, `${r2Prefix}/${e.name}`);
    } else {
      const Key = `${r2Prefix}/${e.name}`;
      const Body = await fsp.readFile(full);
      await r2.send(new PutObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key,
        Body,
        ContentType: contentTypeFor(full),
      }));
      console.log('[r2] put', Key);
    }
  }
}

async function downloadFromR2ToTemp(r2Key) {
  const cmd = new GetObjectCommand({ Bucket: R2_BUCKET_NAME, Key: r2Key });
  const res = await r2.send(cmd);
  const tmp = path.join(os.tmpdir(), `orig_${Date.now()}.mp4`);
  await streamToFile(res.Body, tmp);
  return tmp;
}

// --- Worker job ---
const jobWorker = new Worker(
  'post-processing',
  async (job) => {
    console.log('[worker] job:', job.id, job.data);

    const { postId, userId, mediaR2Key } = job.data || {};
    if (!postId || !userId || !mediaR2Key) {
      throw new Error('Missing postId/userId/mediaR2Key in job data');
    }

    // 1) idempotency: if hls already set, bail
    const { data: existing, error: exErr } = await supabase
      .from('posts')
      .select('id,hls,videooptimized')
      .eq('id', postId)
      .single();
    if (exErr) throw exErr;
    if (existing?.hls) {
      console.log('[worker] post already has HLS, skipping');
      return { ok: true, skipped: true };
    }

    // 2) download original from R2
    console.log('[worker] downloading original from R2:', mediaR2Key);
    const localIn = await downloadFromR2ToTemp(mediaR2Key);

    // 3) HLS pack to temp dir
    const outDir = path.join(os.tmpdir(), `hls_${postId}`);
    await rmrf(outDir);
    await ensureDir(outDir);
    console.log('[worker] HLS pack…');
    await hlsPack(localIn, outDir);

    // 4) upload HLS dir to R2: users/{userId}/uploads/{postId}
    const r2HlsPrefix = `users/${userId}/uploads/${postId}`;
    await uploadDirToR2(outDir, r2HlsPrefix);

    // 5) compute public HLS URL
    const publicBase = (R2_PUBLIC_BASE || '').replace(/\/$/, '');
    const hlsPublicUrl = publicBase
      ? `${publicBase}/${r2HlsPrefix}/master.m3u8`
      : null;

    // 6) update Supabase row
    const updatePayload = {
      videooptimized: true,
      updated_at: new Date().toISOString(),
    };
    if (hlsPublicUrl) updatePayload.hls = hlsPublicUrl;

    const { error: upErr } = await supabase
      .from('posts')
      .update(updatePayload)
      .eq('id', postId);
    if (upErr) throw upErr;

    // 7) cleanup
    await rmrf(outDir);
    try { await fsp.unlink(localIn); } catch {}

    console.log('[worker] done; set HLS =', hlsPublicUrl || '(no public base)');
    return { ok: true, hls: hlsPublicUrl };
  },
  { connection, prefix: 'pp' }
);

// Logs
jobWorker.on('ready',     () => console.log('[worker] ready and listening'));
jobWorker.on('active',    (job) => console.log('[worker] active', job.id));
jobWorker.on('completed', (job) => console.log('[worker] completed', job.id));
jobWorker.on('failed',    (job, err) => console.error('[worker] failed', job?.id, err));
jobWorker.on('error',     (err) => console.error('[worker] error', err));



