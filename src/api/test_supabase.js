require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
console.log('URL ok?', typeof SUPABASE_URL === 'string' && SUPABASE_URL.startsWith('https://'));
console.log('Key prefix:', SUPABASE_SERVICE_KEY ? SUPABASE_SERVICE_KEY.slice(0, 6) : 'MISSING');

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false }});

(async () => {
  try {
    // ping with a super-light request that should 401 if table missing or succeed if exists
    const { error } = await supabase.from('posts').select('id').limit(1);
    console.log('Select error:', error || 'none');
  } catch (e) {
    console.error('Supabase fetch threw:', e?.message, e);
  }
})();
