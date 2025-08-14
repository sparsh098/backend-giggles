// put_signed_upload.js
// Usage: node put_signed_upload.js "<SIGNED_UPLOAD_URL>"

const fs = require('fs');
const https = require('https');
const { URL } = require('url');

if (process.argv.length < 3) {
  console.error('Usage: node put_signed_upload.js "<SIGNED_UPLOAD_URL>"');
  process.exit(1);
}

const signedUrl = process.argv[2];
const filePath = 'video.mp4'; // The file you want to upload

function uploadFile(url, file) {
  const { hostname, pathname, search, protocol } = new URL(url);

  const options = {
    hostname,
    path: pathname + search,
    method: 'PUT',
    headers: {
      'Content-Type': 'video/mp4',
    },
  };

  const req = https.request(options, (res) => {
    console.log(`Status: ${res.statusCode}`);
    res.on('data', (d) => process.stdout.write(d));
    res.on('end', () => console.log('Upload complete!'));
  });

  req.on('error', (err) => {
    console.error('Error uploading file:', err);
  });

  fs.createReadStream(file).pipe(req);
}

uploadFile(signedUrl, filePath);

