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

# Remove obsolete admin identity fields while preserving link notifier settings.
if [[ -f .env ]]; then
  sed -i '/^[[:space:]]*ADMIN_TELEGRAM_[A-Za-z0-9_]*=/d' .env
fi

# The old volume contains Telegram IDs, profiles and personal workspaces.
docker compose --profile tunnel down --remove-orphans
if docker volume inspect orbitree_user_data >/dev/null 2>&1; then
  docker volume rm orbitree_user_data >/dev/null
fi
rm -f backend/data/users.sqlite backend/data/users.sqlite-shm backend/data/users.sqlite-wal \
  backend/data/workspaces.sqlite backend/data/workspaces.sqlite-shm backend/data/workspaces.sqlite-wal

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
