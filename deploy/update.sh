#!/usr/bin/env bash
set -Eeuo pipefail

APP_DIR="${ORBITREE_DIR:-/srv/projects/orbitree}"
BRANCH="${ORBITREE_BRANCH:-main}"

# Remove the old Telegram notifier services and their server-side credentials.
run_privileged() {
  if [[ "$EUID" -eq 0 ]]; then "$@"; else sudo -n "$@"; fi
}
if command -v systemctl >/dev/null 2>&1; then
  legacy_units="$(systemctl list-unit-files --no-legend --no-pager 2>/dev/null | awk '$1 == "orbitree-notify-tunnel.service" || $1 == "orbitree-watch-tunnel.service" { print $1 }')"
  if [[ -n "$legacy_units" ]]; then
    if run_privileged systemctl disable --now orbitree-notify-tunnel.service orbitree-watch-tunnel.service >/dev/null 2>&1 &&
      run_privileged rm -f /etc/systemd/system/orbitree-notify-tunnel.service /etc/systemd/system/orbitree-watch-tunnel.service >/dev/null 2>&1 &&
      run_privileged systemctl daemon-reload >/dev/null 2>&1; then
      :
    else
      printf 'Could not remove old Orbitree system services automatically. Remove them manually as described in deploy/README.md.\n' >&2
    fi
  fi
fi

cd "$APP_DIR"
git fetch --prune origin "$BRANCH"

remote_commit="$(git rev-parse FETCH_HEAD)"
local_commit="$(git rev-parse HEAD)"
if [[ "$local_commit" != "$remote_commit" ]]; then
  git merge --ff-only "$remote_commit"
fi

# Remove obsolete Telegram credentials without changing unrelated deployment settings.
if [[ -f .env ]]; then
  sed -i '/^[[:space:]]*\(TELEGRAM_[A-Za-z0-9_]*\|ADMIN_TELEGRAM_[A-Za-z0-9_]*\)=/d' .env
fi

# The old volume contains Telegram IDs, profiles and personal workspaces.
docker compose --profile tunnel down --remove-orphans
if docker volume inspect orbitree_user_data >/dev/null 2>&1; then
  docker volume rm orbitree_user_data >/dev/null
fi
rm -f backend/data/users.sqlite backend/data/users.sqlite-shm backend/data/users.sqlite-wal \
  backend/data/workspaces.sqlite backend/data/workspaces.sqlite-shm backend/data/workspaces.sqlite-wal
rm -f .cloudflare-url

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
