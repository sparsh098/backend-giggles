const input = process.argv[2] || '';
try {
  const o = JSON.parse(input);
  console.log((o.post && o.post.id) || '');
} catch {
  console.log('');
}
