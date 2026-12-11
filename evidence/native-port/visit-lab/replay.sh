#!/bin/sh
set -eu
archive=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
lab=$(cd "$(dirname "$0")" && pwd)
base=$(cd "$lab/../space-stock-lab" && pwd)
: "${TSDM_DISCUZ_UPSTREAM:?Set the pinned Discuz checkout}"
(cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$base/stock.sha256" && shasum -a 256 -c "$lab/visit.stock.sha256") >&2
export TSDM_STOCK_DB_KEY=$(openssl rand -hex 16)
export TSDM_VISIT_LAB="$lab"
project=tsdm-native-visit-$(openssl rand -hex 5)
consumer=$(mktemp -d "${TMPDIR:-/tmp}/tsdm-native-visit.XXXXXXXX")
set -- -f "$base/compose.yaml" -f "$lab/compose.yaml" -p "$project"
cleanup() {
    docker compose "$@" down >&2 || true
    cd /
    rm -rf -- "$consumer"
}
trap 'cleanup "$@"' EXIT
cd "$consumer"
printf '%s\n' '{"private":true,"type":"module"}' > package.json
cp "$lab/consumer.mjs" "$lab/effects.mjs" "$base/https.mjs" .
npm install --offline --ignore-scripts --engine-strict --no-audit --no-fund --cache "$consumer/npm-cache" "$archive" >&2
docker compose "$@" up --build --wait -d >&2
backend=$(docker compose "$@" port forum 8080)
node consumer.mjs "$archive" "$backend" "$@"
