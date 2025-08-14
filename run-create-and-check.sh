#!/usr/bin/env bash
set -euo pipefail

# 1) Create post (uses your latest r2Key)
CREATE_JSON=$(curl -s -X POST http://localhost:8080/v1/posts/create \
  -H 'content-type: application/json' \
  -d '{
    "user_id": "0901b3b0-e528-48ed-a0dd-ecac263f2110",
    "media_r2_key": "users/0901b3b0-e528-48ed-a0dd-ecac263f2110/uploads/original/1755105300788_video.mp4",
    "post_description": "trial upload via presigned PUT",
    "hashtag": "#trial"
  }')

echo "CREATE_JSON:"
echo "$CREATE_JSON"

# 2) Extract Post ID (without jq)
POST_ID=$(node -e 'try{const o=JSON.parse(process.argv[1]);console.log((o.post&&o.post.id)||"")}catch(e){console.log("")}' "$CREATE_JSON")
echo "Post ID: $POST_ID"

if [ -z "$POST_ID" ]; then
  echo "❌ No Post ID found. The create call likely failed. See CREATE_JSON above."
  exit 1
fi

# 3) Check Supabase row
node -e 'require("dotenv").config();
const {createClient}=require("@supabase/supabase-js");
const s=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_KEY);
(async(id)=>{
  const {data,error}=await s.from("posts")
    .select("id,user_id,media,hls,videooptimized,updated_at")
    .eq("id", id)
    .single();
  console.log({data,error});
})(process.argv[1]);' "$POST_ID"
