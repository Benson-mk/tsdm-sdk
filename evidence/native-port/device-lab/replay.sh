#!/bin/sh
set -eu
archive=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
lab=$(cd "$(dirname "$0")" && pwd)
: "${TSDM_DISCUZ_UPSTREAM:?Set the pinned Discuz checkout}"
base=$(cd "$lab/../space-stock-lab" && pwd)
export TSDM_DEVICE_ENABLED=1 TSDM_DEVICE_OVERLAY_DIR="$lab" TSDM_DEVICE_OVERLAY="$lab/compose.yaml"
(cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$base/stock.sha256" && shasum -a 256 -c "$lab/stock.sha256") >&2
export TSDM_STOCK_DB_KEY=$(openssl rand -hex 16)
project=tsdm-native-device-$(openssl rand -hex 5)
consumer=$(mktemp -d "${TMPDIR:-/tmp}/tsdm-native-device.XXXXXXXX")
compose=$base/compose.yaml
cleanup() {
    docker compose -f "$compose" -f "$TSDM_DEVICE_OVERLAY" -p "$project" down >&2 || true
    cd /
    rm -rf -- "$consumer"
}
trap cleanup EXIT
cd "$consumer"
printf '%s\n' '{"private":true,"type":"module"}' > package.json
cp "$lab/consumer.mjs" "$lab/https.mjs" "$lab/stock-logins.mjs" .
npm install --offline --ignore-scripts --engine-strict --no-audit --no-fund --cache "$consumer/npm-cache" "$archive" >&2
docker compose -f "$compose" -f "$TSDM_DEVICE_OVERLAY" -p "$project" up --build --wait -d >&2
backend=$(docker compose -f "$compose" -f "$TSDM_DEVICE_OVERLAY" -p "$project" port forum 8080)
node consumer.mjs "$archive" "$backend" "$compose" "$project"
