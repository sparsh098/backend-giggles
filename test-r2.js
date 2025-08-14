// test-r2.js — minimal R2 sanity check
require('dotenv').config();
const crypto = require('crypto');
const {
  S3Client,
  PutObjectCommand,
  ListObjectsV2Command,
} = require('@aws-sdk/client-s3');

(async () => {
  const {
    R2_ENDPOINT,
    R2_BUCKET_NAME,
    R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY,
  } = process.env;

  if (!R2_ENDPOINT || !R2_BUCKET_NAME || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) {
    console.error('Missing R2 env vars. Check .env');
    process.exit(1);
  }

  const s3 = new S3Client({
    region: 'auto',
    endpoint: R2_ENDPOINT,
    credentials: {
      accessKeyId: R2_ACCESS_KEY_ID,
      secretAccessKey: R2_SECRET_ACCESS_KEY,
    },
  });

  try {
    const key = `sdk-test/${Date.now()}-${Math.random().toString(36).slice(2)}.txt`;
    const body = Buffer.from('hello r2 ' + crypto.randomBytes(4).toString('hex'));

    await s3.send(new PutObjectCommand({
      Bucket: R2_BUCKET_NAME,
      Key: key,
      Body: body,
      ContentType: 'text/plain',
    }));
    console.log('✅ PutObject ok:', key);

    const list = await s3.send(new ListObjectsV2Command({
      Bucket: R2_BUCKET_NAME,
      Prefix: 'sdk-test/',
      MaxKeys: 5,
    }));
    console.log('Listing a few objects under sdk-test/:',
      (list.Contents || []).map(o => o.Key));

  } catch (err) {
    console.error('❌ R2 test failed:', err.name || err.code || err.message, err.message || '');
    process.exit(1);
  }
})();
