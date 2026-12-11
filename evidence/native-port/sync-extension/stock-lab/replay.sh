#!/bin/sh
set -eu
archive=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
lab=$(cd "$(dirname "$0")" && pwd)
compose=$lab/compose.yaml
project=tsdm-native-stock-$(openssl rand -hex 5)
consumer=$(mktemp -d "${TMPDIR:-/tmp}/tsdm-stock-sync-consumer.XXXXXXXX")
TSDM_STOCK_DB_KEY=$(openssl rand -hex 16)
export TSDM_STOCK_DB_KEY
cleanup() {
    docker compose -f "$compose" -p "$project" down >&2 || true
    cd /
    rm -rf -- "$consumer"
}
trap cleanup EXIT
cd "$consumer"
printf '%s\n' '{"private":true,"type":"module"}' > package.json
cp "$lab/consumer.mjs" "$lab/https.mjs" .
npm install --offline --ignore-scripts --engine-strict --no-audit --no-fund --cache "$consumer/npm-cache" "$archive" >&2
docker compose -f "$compose" -p "$project" up --build --wait -d >&2
backend=$(docker compose -f "$compose" -p "$project" port forum 8080)
node consumer.mjs "$archive" "$backend" "$compose" "$project"
