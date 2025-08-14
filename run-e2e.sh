#!/usr/bin/env bash
set -euo pipefail

API="http://localhost:8080"
USER_ID="0901b3b0-e528-48ed-a0dd-ecac263f2110"
FILE="./video.mp4"
NAME="$(basename "$FILE")"

echo "→ Getting signed URL…"
SIGNED_JSON="$(curl -s "${API}/v1/uploads/sign?user_id=${USER_ID}&filename=${NAME}")"
echo "Signed response: $SIGNED_JSON"

# extract via Node (no jq needed)
SIGNED_URL="$(printf '%s' "$SIGNED_JSON" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const o=JSON.parse(s);console.log(o.url)})')"
R2_KEY="$(printf '%s' "$SIGNED_JSON" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const o=JSON.parse(s);console.log(o.r2Key)})')"

echo "→ Uploading $FILE to R2…"
node put_signed_upload_fetch.js "$SIGNED_URL" "$FILE"

echo "→ Creating post & enqueuing job…"
curl -s -X POST "${API}/v1/posts/create" \
  -H "content-type: application/json" \
  -d @- <<JSON
{
  "user_id": "${USER_ID}",
  "media_r2_key": "${R2_KEY}",
  "post_description": "trial upload via presigned PUT",
  "hashtag": "#trial"
}
JSON
echo
