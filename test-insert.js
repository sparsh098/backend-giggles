// test-insert.js
require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

(async () => {
  try {
    console.log('starting insert…'); // breadcrumb
    const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

    const payload = {
      user_id: '0901b3b0-e528-48ed-a0dd-ecac263f2110',
      media: 'https://pub-2d93ded3532c4c29a044a017f14ce451.r2.dev/users/0901b3b0-e528-48ed-a0dd-ecac263f2110/uploads/original/1755089783845_video.mp4',
      post_description: 'trial upload via presigned PUT',
      hashtag: '#trial'
    };

    const { data, error } = await supabase
      .from('posts')
      .insert(payload)
      .select('id,user_id,media,created_at')
      .single();

    if (error) throw error;
    console.log('✅ Inserted row:', data);
  } catch (err) {
    console.error('❌ Insert failed:', err);
    process.exit(1);
  }
})();
