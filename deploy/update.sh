#!/usr/bin/env bash
set -Eeuo pipefail

APP_DIR="${ORBITREE_DIR:-/opt/orbitree}"
BRANCH="${ORBITREE_BRANCH:-main}"

cd "$APP_DIR"
git fetch --prune origin "$BRANCH"

remote_commit="$(git rev-parse FETCH_HEAD)"
local_commit="$(git rev-parse HEAD)"
if [[ "$local_commit" != "$remote_commit" ]]; then
  git merge --ff-only "$remote_commit"
fi

docker compose --profile tunnel up -d --build --remove-orphans
