#!/bin/sh
set -eu
lab=$(cd "$(dirname "$0")" && pwd)
(cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/stock.sha256") >&2
project=tsdm-notice-cutoff-$(openssl rand -hex 5)
compose=$lab/compose.yaml
TSDM_NOTICE_DB_KEY=$(openssl rand -hex 16)
export TSDM_NOTICE_DB_KEY
trap 'docker compose -f "$compose" -p "$project" down >&2' EXIT
docker compose -f "$compose" -p "$project" build experiment >&2
docker compose -f "$compose" -p "$project" up --wait -d database >&2
docker compose -f "$compose" -p "$project" run --rm --no-deps -T experiment
