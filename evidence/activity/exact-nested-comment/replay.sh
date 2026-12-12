#!/bin/sh
set -eu
archive=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
lab=$(cd "$(dirname "$0")" && pwd)
stock_lab=$(cd "$lab/../../native-port/notice-cutoff/stock-lab" && pwd)
upstream=$(cd "$TSDM_DISCUZ_UPSTREAM" && pwd)
(cd "$upstream" && shasum -a 256 -c "$stock_lab/post-comment.stock.sha256" && shasum -a 256 -c "$lab/stock.sha256") >&2
sandbox=$(mktemp -d "${TMPDIR:-/tmp}/tsdm-exact-comment.XXXXXXXX")
trap 'rm -rf -- "$sandbox"' EXIT
cp -R "$upstream/upload" "$sandbox/upload"
(cd "$sandbox" && patch --batch -s -p1 < "$lab/discuz.patch")
export TSDM_DISCUZ_UPSTREAM=$sandbox
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACCOUNT_CLEANUP_PATCH=0
export TSDM_NATIVE_EXACT_NESTED_COMMENT=1 TSDM_EXACT_NESTED_PATCHED=1
sh "$stock_lab/replay.sh" "$archive"
