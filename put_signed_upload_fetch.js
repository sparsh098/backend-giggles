// put_signed_upload_fetch.js
// Usage: node put_signed_upload_fetch.js "<SIGNED_URL>" [filePath]
// Example: node put_signed_upload_fetch.js "https://...signed..." video.mp4

const fs = require('fs');
const path = require('path');

(async () => {
  try {
    const signedUrl = process.argv[2];
    const filePath = process.argv[3] || 'video.mp4';

    if (!signedUrl) {
      console.error('Usage: node put_signed_upload_fetch.js "<SIGNED_URL>" [filePath]');
      process.exit(1);
    }

    if (!fs.existsSync(filePath)) {
      console.error(`File not found: ${filePath}`);
      process.exit(1);
    }

    const stat = fs.statSync(filePath);
    const stream = fs.createReadStream(filePath);

    // Node 18+ global fetch; for streaming PUT use duplex:'half'
    const res = await fetch(signedUrl, {
      method: 'PUT',
      body: stream,
      headers: {
        // Set both headers — R2/S3 requires Content-Length for streaming
        'content-type': 'video/mp4',
        'content-length': String(stat.size),
      },
      duplex: 'half',
    });

    const text = await res.text().catch(() => '');
    console.log('Status:', res.status);
    if (!res.ok) {
      console.error('Upload failed. Body:', text);
      process.exit(1);
    } else {
      console.log('Upload complete.');
    }
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
})();
