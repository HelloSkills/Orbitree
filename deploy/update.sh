#!/usr/bin/env bash
set -Eeuo pipefail

APP_DIR="${ORBITREE_DIR:-/srv/projects/orbitree}"
BRANCH="${ORBITREE_BRANCH:-main}"

cd "$APP_DIR"
git fetch --prune origin "$BRANCH"

remote_commit="$(git rev-parse FETCH_HEAD)"
local_commit="$(git rev-parse HEAD)"
if [[ "$local_commit" != "$remote_commit" ]]; then
  git merge --ff-only "$remote_commit"
fi

docker compose --profile tunnel up -d --build --remove-orphans

for attempt in {1..15}; do
  tunnel_url="$(docker compose --profile tunnel logs --no-color cloudflared 2>/dev/null | grep -Eo 'https://[a-z0-9]+(-[a-z0-9]+)+\.trycloudflare\.com' | tail -n 1 || true)"
  if [[ -n "$tunnel_url" ]]; then
    printf 'Current Cloudflare Mini App URL: %s\n' "$tunnel_url"
    if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
      printf '### Orbitree is deployed\n\nMini App URL: %s\n' "$tunnel_url" >> "$GITHUB_STEP_SUMMARY"
    fi
    break
  fi
  sleep 2
done

node "$APP_DIR/deploy/notify-tunnel.js"
