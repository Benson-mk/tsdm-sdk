#!/bin/sh
set -eu
archive=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
scenario=$2
case "$scenario" in
    follow|greeting|wall|status|blog|album|registration|identity|credential|mailbox|email-code) ;;
    *) printf 'Unknown Space replay %s\n' "$scenario" >&2; exit 2 ;;
esac
lab=$(cd "$(dirname "$0")" && pwd)
: "${TSDM_DISCUZ_UPSTREAM:?Set the pinned Discuz checkout}"
(cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/stock.sha256") >&2
if [ "$scenario" = registration ]; then
    export TSDM_STOCK_MAIL_CAPTURE=1
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/registration.stock.sha256") >&2
fi
if [ "$scenario" = identity ]; then
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/identity.stock.sha256") >&2
fi
if [ "$scenario" = credential ] || [ "$scenario" = mailbox ] || [ "$scenario" = email-code ]; then
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/credential.stock.sha256") >&2
fi
if [ "$scenario" = email-code ]; then
    export TSDM_STOCK_MAIL_CAPTURE=1
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/email-code.stock.sha256") >&2
fi
if [ "$scenario" = mailbox ]; then
    export TSDM_STOCK_MAIL_CAPTURE=1 TSDM_NATIVE_CREDENTIAL_CHANGE=email
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/mailbox.stock.sha256") >&2
fi
export TSDM_STOCK_DB_KEY=$(openssl rand -hex 16)
project=tsdm-native-space-$(openssl rand -hex 5)
consumer=$(mktemp -d "${TMPDIR:-/tmp}/tsdm-native-space.XXXXXXXX")
compose=$lab/compose.yaml
cleanup() {
    docker compose -f "$compose" -p "$project" down >&2 || true
    cd /
    rm -rf -- "$consumer"
}
trap cleanup EXIT
cd "$consumer"
printf '%s\n' '{"private":true,"type":"module"}' > package.json
cp "$lab/consumer.mjs" "$lab/https.mjs" "$lab"/space-*-cases.mjs .
npm install --offline --ignore-scripts --engine-strict --no-audit --no-fund --cache "$consumer/npm-cache" "$archive" >&2
docker compose -f "$compose" -p "$project" up --build --wait -d >&2
backend=$(docker compose -f "$compose" -p "$project" port forum 8080)
node consumer.mjs "$archive" "$backend" "$compose" "$project" "$scenario"
