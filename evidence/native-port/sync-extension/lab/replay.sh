#!/bin/sh
set -eu
archive=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
endpoint=$2
lab=$(cd "$(dirname "$0")" && pwd)
consumer=$(mktemp -d "${TMPDIR:-/tmp}/tsdm-native-sync-consumer.XXXXXXXX")
trap 'cd / && rm -rf -- "$consumer"' EXIT
cd "$consumer"
printf '%s\n' '{"private":true,"type":"module"}' > package.json
cp "$lab/consumer.mjs" .
npm install --offline --ignore-scripts --engine-strict --no-audit --no-fund --cache "$consumer/npm-cache" "$archive" >&2
node consumer.mjs "$archive" "$endpoint"
