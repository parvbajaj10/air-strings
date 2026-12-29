#!/bin/sh
# Puts the app on Cloudflare Pages. Only the files named here are uploaded.
# For your own copy: PROJECT=your-project ./deploy.sh
set -e
cd "$(dirname "$0")"
OUT=$(mktemp -d)
mkdir -p "$OUT/site/vendor/wasm"
node --test test/*.test.mjs > /dev/null || { echo "Tests failed, not deploying."; exit 1; }
node build.mjs "$OUT/site/index.html"
cp _headers "$OUT/site/"
cp vendor/vision_bundle.mjs vendor/hand_landmarker.task "$OUT/site/vendor/"
cp vendor/wasm/vision_wasm_internal.js vendor/wasm/vision_wasm_internal.wasm "$OUT/site/vendor/wasm/"
cd "$OUT"
npx --yes wrangler@4.177.0 pages deploy site --project-name="${PROJECT:-parv-strings}" --branch=main --commit-dirty=true
