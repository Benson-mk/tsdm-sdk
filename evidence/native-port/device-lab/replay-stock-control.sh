#!/bin/sh
set -eu
archive=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
lab=$(cd "$(dirname "$0")" && pwd)
: "${TSDM_DISCUZ_UPSTREAM:?Set the pinned Discuz checkout}"
: "${TSDM_DEVICE_BASE_LAB:?Set the verified SDK Spaces lab directory}"
(cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$TSDM_DEVICE_BASE_LAB/stock.sha256") >&2
export TSDM_STOCK_DB_KEY=$(openssl rand -hex 16)
project=tsdm-native-device-control-$(openssl rand -hex 5)
consumer=$(mktemp -d "${TMPDIR:-/tmp}/tsdm-native-device.XXXXXXXX")
compose=$TSDM_DEVICE_BASE_LAB/compose.yaml
cleanup() {
    docker compose -f "$compose" -p "$project" down >&2 || true
    cd /
    rm -rf -- "$consumer"
}
trap cleanup EXIT
cd "$consumer"
printf '%s\n' '{"private":true,"type":"module"}' > package.json
cp "$lab/consumer.mjs" "$lab/https.mjs" "$lab/stock-logins.mjs" .
npm install --offline --ignore-scripts --engine-strict --no-audit --no-fund --cache "$consumer/npm-cache" "$archive" >&2
docker compose -f "$compose" -p "$project" up --build --wait -d >&2
backend=$(docker compose -f "$compose" -p "$project" port forum 8080)
node consumer.mjs "$archive" "$backend" "$compose" "$project"
