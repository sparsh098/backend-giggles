require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

const id = process.argv[2];
if (!id) {
  console.error('Usage: node wait-for-hls.js <POST_ID>');
  process.exit(1);
}

const s = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

(async () => {
  for (;;) {
    const { data, error } = await s
      .from('posts')
      .select('id,hls,videooptimized,updated_at')
      .eq('id', id)
      .single();

    if (error) {
      console.log({ error });
      process.exit(1);
    }
    console.log(new Date().toISOString(), data);

    if (data?.hls && data.videooptimized) {
      console.log('✅ HLS ready:', data.hls);
      process.exit(0);
    }
    await new Promise(r => setTimeout(r, 5000));
  }
})();
