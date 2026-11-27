#!/usr/bin/env bash
# Tells browsers to always use HTTPS for the Crisply site (HSTS), then reloads nginx.
# Run on the VPS after certbot:  sudo bash deploy/enable-hsts.sh
# Safe to run again. Edits the live nginx file in place (certbot's SSL lines are kept) and saves a backup.
set -euo pipefail

CONF="${1:-/etc/nginx/sites-available/crisply}"
if [ ! -f "$CONF" ]; then
  echo "Cannot find $CONF. Pass the path of your Crisply nginx file: sudo bash deploy/enable-hsts.sh /etc/nginx/sites-available/<name>" >&2
  exit 1
fi

if grep -q 'Strict-Transport-Security' "$CONF"; then
  echo "==> HSTS is already on in $CONF"
else
  cp "$CONF" "/root/$(basename "$CONF").backup.$(date +%Y%m%d%H%M%S)"
  # nginx locations that set their own headers do not inherit server-level ones, so add the
  # header next to every Cache-Control line (one per location).
  sed -i 's/^\(\s*\)add_header Cache-Control \(.*\);$/&\n\1add_header Strict-Transport-Security "max-age=31536000" always;/' "$CONF"
  echo "==> HSTS added to $CONF (backup saved in /root)"
fi

nginx -t
systemctl reload nginx
echo "==> nginx reloaded"
