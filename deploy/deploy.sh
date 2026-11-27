#!/usr/bin/env bash
# Builds and (re)starts the Crisply web app on the VPS under pm2.
# Run from the project folder:  bash deploy/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."

PORT="${PORT:-3060}"

echo "==> Checking Node.js (Expo SDK 58 needs 22.13 or newer)"
node -e 'const [a,b]=process.versions.node.split(".").map(Number); if (a<22 || (a===22&&b<13)) { console.error("Node "+process.versions.node+" is too old. Install Node 22 LTS or newer."); process.exit(1) }'
node -v

echo "==> Checking .env (Supabase keys are built into the web app)"
if [ ! -f .env ] || ! grep -q '^EXPO_PUBLIC_SUPABASE_URL=https://' .env || ! grep -q '^EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=.\{20,\}' .env; then
  echo "Missing or empty .env. Create it first (see DEPLOY.md, step 3)." >&2
  exit 1
fi

if [ -d .git ]; then
  echo "==> Pulling the latest code"
  git pull --ff-only
fi

echo "==> Installing dependencies"
npm ci --no-audit --no-fund

echo "==> Building the web app"
rm -rf dist
npx expo export --platform web --output-dir dist

echo "==> Starting with pm2 on 127.0.0.1:${PORT}"
PORT="$PORT" pm2 startOrReload ecosystem.config.cjs --update-env
pm2 save

sleep 2
if curl -fsS "http://127.0.0.1:${PORT}/" >/dev/null; then
  echo "==> Crisply is running on http://127.0.0.1:${PORT}"
else
  echo "The app did not answer on port ${PORT}. Check: pm2 logs crisply-web" >&2
  exit 1
fi
