#!/bin/sh
set -eu
lab=$(cd "$(dirname "$0")" && pwd)
upstream=$(cd "$TSDM_DISCUZ_UPSTREAM" && pwd)
(cd "$upstream" && shasum -a 256 -c "$lab/online-roster.stock.sha256") >&2
sandbox=$(mktemp -d "${TMPDIR:-/tmp}/tsdm-redis-online-compat.XXXXXXXX")
trap 'rm -rf -- "$sandbox"' EXIT
cp -R "$upstream/upload" "$sandbox/upload"
(cd "$sandbox" && patch -s -p1 < "$lab/online-redis-range.patch")
export TSDM_DISCUZ_UPSTREAM=$sandbox
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACCOUNT_CLEANUP_PATCH=0
export TSDM_NATIVE_STOCK_ONLINE_ROSTER=1 TSDM_NATIVE_NOTICE_REDIS=1 TSDM_REDIS_FRIEND_COMPAT=1
sh "$lab/replay.sh" "$1"
