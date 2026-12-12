#!/bin/sh
set -eu
umask 77
if [ "$#" -ne 3 ]; then
  echo 'Usage: sh stock-replay.sh SDK_TARBALL DEBATE_STOCK_LAB DISCUZ_CHECKOUT' >&2
  exit 2
fi
absolute() { case "$1" in /*) printf '%s\n' "$1";; *) printf '%s/%s\n' "$PWD" "$1";; esac; }
archive=$(absolute "$1")
base=$(absolute "$2")
TSDM_DISCUZ_UPSTREAM=$(absolute "$3")
: "${TSDM_STOCK_PHP_IMAGE:=tsdm-native-space-7a220726e2-forum:latest}"
export TSDM_DISCUZ_UPSTREAM TSDM_STOCK_PHP_IMAGE
TSDM_STOCK_DB_KEY=$(openssl rand -hex 16)
export TSDM_STOCK_DB_KEY
source=$(cd "$(dirname "$0")" && pwd)
lab=$(mktemp -d "${TMPDIR:-/tmp}/tsdm-stock-activity.XXXXXXXX")
project=tsdm-stock-activity-$(openssl rand -hex 5)
compose=$lab/compose.yaml
printf '%s\n' "$lab"
cp "$base/compose.yaml" "$base/configure.php" "$base/loopback.mjs" "$base/loopback.php" "$lab/"
cp "$source/stock-case.mjs" "$source/stock-fixture.php" "$lab/"
cleanup() { docker compose -f "$compose" -p "$project" down >&2 || true; }
trap cleanup EXIT
(cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$source/stock.sha256") > "$lab/source-check.log"
cp "$source/stock.sha256" "$lab/"
printf '%s\n' '{"private":true,"type":"module"}' > "$lab/package.json"
(cd "$lab" && npm install --offline --ignore-scripts --engine-strict --no-audit --no-fund --cache "$lab/cache" "$archive" >&2)
docker compose -f "$compose" -p "$project" up --no-build --pull never --wait --wait-timeout 45 -d >&2
docker compose -f "$compose" -p "$project" exec -T forum sh -ec 'sed "s#  upload/#  /forum/#" /fixture/stock.sha256 | sha256sum -c -' > "$lab/runtime-source-check.log"
node "$lab/stock-case.mjs" "$compose" "$project" "$lab" "$archive"
