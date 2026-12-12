#!/bin/sh
set -eu
umask 77
lab=$(cd "$(dirname "$0")" && pwd)
archive=$1
output=$2
: "${TSDM_DISCUZ_UPSTREAM:?Set the pinned Discuz checkout}"
: "${TSDM_STOCK_PHP_IMAGE:=tsdm-native-space-7a220726e2-forum:latest}"
export TSDM_DISCUZ_UPSTREAM TSDM_STOCK_PHP_IMAGE
TSDM_STOCK_DB_KEY=$(openssl rand -hex 16)
export TSDM_STOCK_DB_KEY
mkdir -p "$output"
project=tsdm-bounty-$(openssl rand -hex 5)
compose=$lab/compose.yaml
cleanup() { docker compose -f "$compose" -p "$project" down >&2 || true; }
trap cleanup EXIT
(cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/stock.sha256") > "$output/source-check.log"
cp "$lab/case.mjs" "$lab/https.mjs" "$lab/../fixture.json" "$output/"
printf '%s\n' '{"private":true,"type":"module"}' > "$output/package.json"
npm install --prefix "$output" --offline --ignore-scripts --no-audit --no-fund --cache "$output/npm-cache" "$archive" >&2
docker compose -f "$compose" -p "$project" up --no-build --pull never --wait --wait-timeout 45 -d >&2
docker compose -f "$compose" -p "$project" exec -T forum sh -ec 'sed "s#  upload/#  /forum/#" /fixture/stock.sha256 | sha256sum -c -' > "$output/runtime-source-check.log"
node "$output/case.mjs" "$compose" "$project" "$output" "$archive"
