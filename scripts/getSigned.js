(async () => {
  const userId = '0901b3b0-e528-48ed-a0dd-ecac263f2110';
  const filename = 'video.mp4';
  const r = await fetch('http://localhost:8080/v1/uploads/presign', {
    method: 'POST',
    headers: {'content-type':'application/json'},
    body: JSON.stringify({ user_id: userId, filename })
  });
  if (!r.ok) throw new Error('presign failed: ' + r.status);
  const json = await r.json();
  console.log(json);
})();
