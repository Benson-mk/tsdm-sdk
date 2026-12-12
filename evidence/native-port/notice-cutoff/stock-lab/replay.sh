#!/bin/sh
set -eu
archive=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
lab=$(cd "$(dirname "$0")" && pwd)
base=$(cd "$lab/../../space-stock-lab" && pwd)
notice_pins=$lab/stock.sha256
if [ "${TSDM_EXACT_NESTED_PATCHED:-0}" = 1 ]; then
    notice_pins=$lab/../../../activity/exact-nested-comment/notice-candidate.sha256
fi
(cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$base/stock.sha256" && shasum -a 256 -c "$notice_pins") >&2
compose=$lab/compose.yaml
project=tsdm-native-quiet-$(openssl rand -hex 5)
consumer=$(mktemp -d "${TMPDIR:-/tmp}/tsdm-native-quiet.XXXXXXXX")
TSDM_STOCK_DB_KEY=$(openssl rand -hex 16)
TSDM_NOTICE_FIXTURE_ROOT_KEY=$(openssl rand -hex 32)
TSDM_NOTICE_FIXTURE=$lab
TSDM_NOTICE_PLUGIN=$(cd "$lab/../forum_notice" && pwd)
export TSDM_STOCK_DB_KEY TSDM_NOTICE_FIXTURE TSDM_NOTICE_PLUGIN TSDM_NOTICE_FIXTURE_ROOT_KEY
set -- -f "$base/compose.yaml" -f "$compose"
if [ "${TSDM_NATIVE_FOLLOW_CLEANUP:-0}" = 1 ] || [ "${TSDM_NATIVE_NOTICE_DELETE:-0}" = 1 ]; then
    export TSDM_NATIVE_NOTICE_ACK="${TSDM_NATIVE_NOTICE_ACK:-1}"
fi
if [ "${TSDM_NATIVE_NOTICE_DELETE:-0}" = 1 ]; then
    export TSDM_NATIVE_NOTICE_DELETE_PATCH="${TSDM_NATIVE_NOTICE_DELETE_PATCH:-1}"
fi
if [ "${TSDM_NATIVE_NOTICE_PAGE:-0}" = 1 ]; then
    export TSDM_NATIVE_NOTICE_ACK=1
fi
if [ "${TSDM_NATIVE_NOTICE_REDIS:-0}" = 1 ]; then
    export TSDM_NATIVE_NOTICE_ACK=1
    set -- "$@" -f "$lab/redis-compose.yaml"
fi
if [ "${TSDM_NATIVE_CALL_NOTICE:-0}" = 1 ]; then
    export TSDM_NATIVE_NOTICE_ACK="${TSDM_NATIVE_NOTICE_ACK:-1}"
    export TSDM_NATIVE_CALL_NOTICE_PATCH="${TSDM_NATIVE_CALL_NOTICE_PATCH:-1}"
    TSDM_CALL_LAB=$(cd "$lab/../../blog-call-lab" && pwd)
    export TSDM_CALL_LAB
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$TSDM_CALL_LAB/call.stock.sha256") >&2
    set -- "$@" -f "$TSDM_CALL_LAB/compose.yaml"
fi
if [ "${TSDM_NATIVE_VISIT_COMMENT:-0}" = 1 ]; then
    export TSDM_NATIVE_NOTICE_ACK="${TSDM_NATIVE_NOTICE_ACK:-1}"
    export TSDM_NATIVE_VISIT_COMMENT_PATCH="${TSDM_NATIVE_VISIT_COMMENT_PATCH:-1}"
    TSDM_VISIT_LAB=$(cd "$lab/../../visit-lab" && pwd)
    export TSDM_VISIT_LAB
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$TSDM_VISIT_LAB/visit.stock.sha256") >&2
    set -- "$@" -f "$TSDM_VISIT_LAB/compose.yaml"
fi
if [ "${TSDM_NATIVE_POKE_REPLY:-0}" = 1 ]; then
    export TSDM_NATIVE_NOTICE_ACK="${TSDM_NATIVE_NOTICE_ACK:-1}"
    export TSDM_NATIVE_POKE_REPLY_PATCH="${TSDM_NATIVE_POKE_REPLY_PATCH:-1}"
    export TSDM_NATIVE_NOTICE_DELETE_PATCH="${TSDM_NATIVE_NOTICE_DELETE_PATCH:-1}"
fi
if [ "${TSDM_NATIVE_POKE_IGNORE:-0}" = 1 ] || [ "${TSDM_NATIVE_POKE_REPLY:-0}" = 1 ]; then
    export TSDM_NATIVE_NOTICE_ACK="${TSDM_NATIVE_NOTICE_ACK:-1}"
    export TSDM_NATIVE_POKE_IGNORE_PATCH="${TSDM_NATIVE_POKE_IGNORE_PATCH:-1}"
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/poke.stock.sha256") >&2
fi
if [ "${TSDM_NATIVE_EXPIRY:-0}" = 1 ]; then
    export TSDM_NATIVE_NOTICE_ACK="${TSDM_NATIVE_NOTICE_ACK:-1}"
    export TSDM_NATIVE_EXPIRY_PATCH="${TSDM_NATIVE_EXPIRY_PATCH:-1}"
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/expiry.stock.sha256") >&2
fi
if [ "${TSDM_NATIVE_ACP_SDK_REPORTS:-0}" = 1 ]; then
    test "${TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP:-0}" = 1
    test "${TSDM_NATIVE_ACP_SDK_SESSION:-0}" = 1
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/admin-reports.stock.sha256") >&2
fi
if [ -n "${TSDM_NATIVE_ACP_RESEARCH_UNARCHIVE:-}" ]; then
    test "${TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP:-0}" = 1
    test "${TSDM_NATIVE_ACP_SDK_SESSION:-0}" = 1
    sdk_root=$(cd "$lab/../../../.." && pwd)
    TSDM_NATIVE_STOCK_PARSE5=$sdk_root/node_modules/parse5/dist/index.js
    test -f "$TSDM_NATIVE_STOCK_PARSE5"
    export TSDM_NATIVE_STOCK_PARSE5
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/member-unarchive.stock.sha256") >&2
fi
if [ -n "${TSDM_NATIVE_ACP_RESEARCH_PROFILE:-}" ]; then
    test "${TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP:-0}" = 1
    test "${TSDM_NATIVE_ACP_SDK_SESSION:-0}" = 1
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/member-profile-reset.stock.sha256") >&2
fi
if [ "${TSDM_NATIVE_STOCK_MODERATOR_COMMENT:-0}" = 1 ]; then
    test "${TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP:-0}" = 1
    test "${TSDM_NATIVE_ACCOUNT_CLEANUP_PATCH:-0}" = 0
    export TSDM_NATIVE_ACCOUNT_CLEANUP_PATCH=0
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/moderator-comment.stock.sha256") >&2
fi
if [ "${TSDM_NATIVE_EXACT_NESTED_COMMENT:-0}" = 1 ]; then
    test "${TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP:-0}" = 1
    export TSDM_NATIVE_STOCK_POST_COMMENT=1
fi
if [ "${TSDM_NATIVE_STOCK_POST_COMMENT:-0}" = 1 ]; then
    test "${TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP:-0}" = 1
    comment_pins=$lab/post-comment.stock.sha256
    if [ "${TSDM_EXACT_NESTED_PATCHED:-0}" = 1 ]; then
        comment_pins=$lab/../../../activity/exact-nested-comment/candidate.sha256
    fi
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$comment_pins") >&2
fi
if [ "${TSDM_NATIVE_STOCK_MENTIONS:-0}" = 1 ]; then
    test "${TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP:-0}" = 1
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/mentions.stock.sha256") >&2
fi
if [ "${TSDM_NATIVE_STOCK_FAVORITES:-0}" = 1 ]; then
    test "${TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP:-0}" = 1
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/favorites.stock.sha256") >&2
fi
if [ "${TSDM_NATIVE_STOCK_ONLINE_ROSTER:-0}" = 1 ]; then
    test "${TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP:-0}" = 1
    online_pins=online-roster.stock.sha256
    if [ "${TSDM_REDIS_FRIEND_COMPAT:-0}" = 1 ]; then
        test "${TSDM_NATIVE_NOTICE_REDIS:-0}" = 1
        online_pins=online-redis-compat.stock.sha256
    fi
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/$online_pins") >&2
fi
if [ "${TSDM_NATIVE_STOCK_MEMBER_PROFILE:-0}" = 1 ]; then
    test "${TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP:-0}" = 1
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/member-profile.stock.sha256") >&2
fi
if [ "${TSDM_NATIVE_STOCK_FRIENDS:-0}" = 1 ]; then
    test "${TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP:-0}" = 1
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/friends.stock.sha256") >&2
fi
if [ "${TSDM_NATIVE_STOCK_REPORT_ROUNDTRIP:-0}" = 1 ]; then
    test "${TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP:-0}" = 1
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/modcp-reports.stock.sha256" && shasum -a 256 -c "$lab/report-roundtrip.stock.sha256") >&2
fi
if [ "${TSDM_NATIVE_STOCK_MODCP_REPORTS:-0}" = 1 ]; then
    test "${TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP:-0}" = 1
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/modcp-reports.stock.sha256") >&2
fi
if [ "${TSDM_NATIVE_STOCK_SINGLE_RATING:-0}" = 1 ]; then
    test "${TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP:-0}" = 1
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/single-rating.stock.sha256") >&2
fi
if [ "${TSDM_NATIVE_STOCK_MODCP_REGISTRATION:-0}" = 1 ]; then
    test "${TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP:-0}" = 1
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/modcp-registration.stock.sha256") >&2
fi
if [ "${TSDM_NATIVE_STOCK_MODCP_SPLIT_REPLY:-0}" = 1 ]; then
    test "${TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP:-0}" = 1
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/modcp-pending-reply.stock.sha256" && shasum -a 256 -c "$lab/modcp-post-bin.stock.sha256") >&2
fi
if [ "${TSDM_NATIVE_STOCK_MODCP_PENDING_REPLY:-0}" = 1 ]; then
    test "${TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP:-0}" = 1
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/modcp-pending-reply.stock.sha256") >&2
    case "${TSDM_NATIVE_STOCK_MODCP_REPLY_VERDICT:-validate}" in
      delete-*) (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/modcp-post-bin.stock.sha256") >&2 ;;
    esac
fi
if [ "${TSDM_NATIVE_STOCK_MODCP_PENDING_THREAD:-0}" = 1 ]; then
    test "${TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP:-0}" = 1
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/modcp-pending-thread.stock.sha256") >&2
fi
if [ "${TSDM_NATIVE_STOCK_MODCP_AUTHORED_THREAD:-0}" = 1 ]; then
    test "${TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP:-0}" = 1
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/modcp-authored-thread.stock.sha256") >&2
fi
if [ "${TSDM_NATIVE_STOCK_MODCP_THREAD_BIN:-0}" = 1 ]; then
    test "${TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP:-0}" = 1
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/modcp-thread-bin.stock.sha256") >&2
fi
if [ "${TSDM_NATIVE_STOCK_MODCP_POST_BIN:-0}" = 1 ]; then
    test "${TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP:-0}" = 1
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/modcp-post-bin.stock.sha256") >&2
fi
if [ "${TSDM_NATIVE_STOCK_MODCP_EXACT_RECYCLE:-0}" = 1 ]; then
    test "${TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP:-0}" = 1
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/modcp-exact-recycle.stock.sha256") >&2
fi
if [ "${TSDM_NATIVE_ACP_SDK_AUTHORED_POSTS:-0}" = 1 ]; then
    test "${TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP:-0}" = 1
    test "${TSDM_NATIVE_ACP_SDK_SESSION:-0}" = 1
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/member-authored-posts.stock.sha256") >&2
fi
if [ "${TSDM_NATIVE_ACP_SDK_REPORT_REWARD:-0}" = 1 ]; then
    test "${TSDM_NATIVE_ACP_SDK_REPORTS:-0}" = 1
    test "${TSDM_NATIVE_NOTICE_ACK:-0}" = 1
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/member-credit-notice.stock.sha256") >&2
fi
if [ "${TSDM_NATIVE_ACP_SDK_CREDIT_REWARD:-0}" = 1 ]; then
    test "${TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP:-0}" = 1
    test "${TSDM_NATIVE_ACP_SDK_SESSION:-0}" = 1
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/member-credit-reward.stock.sha256") >&2
fi
if [ "${TSDM_NATIVE_ACP_SDK_CREDIT_SET:-0}" = 1 ]; then
    test "${TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP:-0}" = 1
    test "${TSDM_NATIVE_ACP_SDK_SESSION:-0}" = 1
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/member-credit-set.stock.sha256") >&2
fi
if [ "${TSDM_NATIVE_ACP_SDK_CREDIT_SET_NOTICE:-0}" = 1 ]; then
    test "${TSDM_NATIVE_ACP_SDK_CREDIT_SET:-0}" = 1
    test "${TSDM_NATIVE_NOTICE_ACK:-0}" = 1
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/member-credit-notice.stock.sha256") >&2
fi
if [ "${TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP:-0}" = 1 ]; then
    export TSDM_NATIVE_NOTICE_ACK="${TSDM_NATIVE_NOTICE_ACK:-0}"
    export TSDM_NATIVE_ACCOUNT_CLEANUP_PATCH="${TSDM_NATIVE_ACCOUNT_CLEANUP_PATCH:-1}"
    (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/account-cleanup.stock.sha256") >&2
    if [ "${TSDM_NATIVE_ACP_SDK_SESSION:-0}" = 1 ]; then
        (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/acp-session.stock.sha256") >&2
    fi
    if [ "${TSDM_NATIVE_ACP_SDK_DELETE:-0}" = 1 ]; then
        (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/member-clean-sdk.stock.sha256") >&2
    fi
    if [ "${TSDM_NATIVE_ACP_SDK_OTHERS:-0}" = 1 ] || [ -n "${TSDM_NATIVE_ACP_SDK_COMBINED:-}" ]; then
        test "${TSDM_NATIVE_ACP_SDK_SESSION:-0}" = 1
        (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/member-others-sdk.stock.sha256") >&2
    fi
    if [ -n "${TSDM_NATIVE_ACP_SDK_COMBINED:-}" ] || [ "${TSDM_NATIVE_ACP_SDK_RESTRICTIONS:-0}" = 1 ]; then
        test "${TSDM_NATIVE_ACP_SDK_SESSION:-0}" = 1
        (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/member-others-combined.stock.sha256") >&2
    fi
    if [ -n "${TSDM_NATIVE_ACP_SDK_AVATAR:-}" ]; then
        test "${TSDM_NATIVE_ACP_SDK_SESSION:-0}" = 1
        (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/member-avatar.stock.sha256") >&2
    fi
    if [ "${TSDM_NATIVE_ACP_SDK_POSTCOMMENTS:-0}" = 1 ]; then
        test "${TSDM_NATIVE_ACP_SDK_SESSION:-0}" = 1
        (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/member-postcomments.stock.sha256") >&2
    fi
    if [ "${TSDM_NATIVE_ACP_SDK_GROUPS:-0}" = 1 ]; then
        test "${TSDM_NATIVE_ACP_SDK_SESSION:-0}" = 1
        (cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$lab/member-groups.stock.sha256") >&2
    fi
fi
cleanup() {
    docker compose "$@" -p "$project" down >&2 || true
    cd /
    rm -rf -- "$consumer"
}
trap 'cleanup "$@"' EXIT
cd "$consumer"
printf '%s\n' '{"private":true,"type":"module"}' > package.json
cp "$lab/consumer.mjs" "$lab/races.mjs" "$lab/notice-page-cases.mjs" "$lab/follow-cleanup-cases.mjs" "$lab/delnotice-cases.mjs" "$lab/delnotice-races.mjs" "$lab/call-notice-cases.mjs" "$lab/visit-comment-cases.mjs" "$lab/poke-ignore-cases.mjs" "$lab/poke-reply-cases.mjs" "$lab/poke-notice-sdk-cases.mjs" "$lab/expiry-cases.mjs" "$lab/account-cleanup-stock.mjs" "$lab/account-cleanup-races.mjs" "$base/https.mjs" .
cp "$lab/member-clean-sdk-cases.mjs" "$lab/member-others-sdk-cases.mjs" "$lab/member-others-combined-cases.mjs" .
cp "$lab/member-groups-live-cases.mjs" "$lab/member-restrictions-live-cases.mjs" "$lab/member-avatar-live-cases.mjs" "$lab/member-postcomments-live-cases.mjs" "$lab/member-credit-set-cases.mjs" "$lab/admin-reports-live-cases.mjs" "$lab/member-credit-reward-cases.mjs" "$lab/member-authored-posts-live-cases.mjs" .
cp "$lab/native-exact-nested-comment-installed.mjs" .
cp "$lab/native-post-comment-installed.mjs" "$lab/native-nested-comment-research.mjs" "$lab/native-report-roundtrip-installed.mjs" "$lab/native-single-rating-installed.mjs" "$lab/modcp-exact-recycle-installed.mjs" "$lab/modcp-post-bin-installed.mjs" "$lab/modcp-thread-bin-installed.mjs" "$lab/modcp-reports-installed.mjs" "$lab/modcp-authored-thread-installed.mjs" "$lab/modcp-pending-thread-installed.mjs" "$lab/modcp-pending-reply-installed.mjs" "$lab/modcp-registration-installed.mjs" "$lab/modcp-split-reply-installed.mjs" .
cp "$lab/native-moderator-comment-installed.mjs" .
cp "$lab/member-unarchive-research.mjs" .
cp "$lab/native-mentions-installed.mjs" .
cp "$lab/native-favorites-installed.mjs" .
cp "$lab/native-friends-installed.mjs" "$lab/native-member-profile-installed.mjs" "$lab/native-online-roster-installed.mjs" .
npm install --offline --ignore-scripts --engine-strict --no-audit --no-fund --cache "$consumer/npm-cache" "$archive" >&2
docker compose "$@" -p "$project" up --build --wait -d >&2
backend=$(docker compose "$@" -p "$project" port forum 8080)
node consumer.mjs "$archive" "$backend" "$base/compose.yaml" "$compose" "$project" "$@"
