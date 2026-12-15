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

# Keep a working Quick Tunnel alive across application deployments. A Quick
# Tunnel gets a different public URL when its cloudflared process is restarted,
# so only replace that service when its current URL no longer serves Orbitree.
tunnel_container_id="$(docker compose --profile tunnel ps -q cloudflared 2>/dev/null || true)"
tunnel_url="$(docker compose --profile tunnel logs --no-color cloudflared 2>/dev/null | grep -Eo 'https://[a-z0-9]+(-[a-z0-9]+)+\.trycloudflare\.com' | tail -n 1 || true)"
if [[ -z "$tunnel_url" && -f .cloudflare-url ]]; then
  tunnel_url="$(cat .cloudflare-url)"
fi
tunnel_was_healthy=false
if [[ -n "$tunnel_container_id" ]] &&
  [[ "$(docker inspect -f '{{.State.Running}}' "$tunnel_container_id" 2>/dev/null || true)" == true ]] &&
  [[ "$tunnel_url" =~ ^https://[a-z0-9]+(-[a-z0-9]+)+\.trycloudflare\.com$ ]]; then
  for attempt in {1..3}; do
    if curl --location --fail --silent --max-time 12 "$tunnel_url/healthz" >/dev/null; then
      tunnel_was_healthy=true
      break
    fi
    sleep 3
  done
  if [[ "$tunnel_was_healthy" != true ]]; then
    last_tunnel_event="$(docker logs --tail 200 "$tunnel_container_id" 2>/dev/null | grep -E 'Registered tunnel connection|Unregistered tunnel connection' | tail -n 1 || true)"
    if [[ "$last_tunnel_event" == *'Registered tunnel connection'* ]]; then
      # A server-side DNS or HTTP probe can fail while cloudflared remains
      # connected to Cloudflare. Keep that live connection to avoid URL churn.
      tunnel_was_healthy=true
      printf 'Keeping the active Cloudflare tunnel connection despite a failed HTTP probe.\n'
    fi
  fi
fi

# The old volume contains Telegram IDs, profiles and personal workspaces.
if docker volume inspect orbitree_user_data >/dev/null 2>&1; then
  docker volume rm orbitree_user_data >/dev/null
fi
rm -f backend/data/users.sqlite backend/data/users.sqlite-shm backend/data/users.sqlite-wal \
  backend/data/workspaces.sqlite backend/data/workspaces.sqlite-shm backend/data/workspaces.sqlite-wal

docker compose up -d --build backend frontend

if [[ "$tunnel_was_healthy" == true ]]; then
  printf 'Keeping the active Cloudflare Quick Tunnel URL: %s\n' "$tunnel_url"
else
  # Let the frontend become healthy before reconnecting cloudflared.
  frontend_container_id="$(docker compose ps -q frontend)"
  frontend_healthy=false
  for attempt in {1..30}; do
    if [[ -n "$frontend_container_id" ]] &&
      [[ "$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$frontend_container_id" 2>/dev/null || true)" == healthy ]]; then
      frontend_healthy=true
      break
    fi
    sleep 2
  done
  if [[ "$frontend_healthy" != true ]]; then
    printf 'Frontend did not become healthy. Leaving the Cloudflare tunnel untouched.\n' >&2
    exit 1
  fi
  docker compose --profile tunnel up -d --force-recreate --no-deps cloudflared
fi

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
