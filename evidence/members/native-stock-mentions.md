# Stock mention names without TSDMApp

`readNativeMentionNames(accountId, { representation: "native" })` uses `GET /home.php?mod=spacecp` to qualify the viewer, `GET /misc.php?mod=getatuser&inajax=1` to read the stock suggestions, and a fresh settings read to confirm the same viewer. All three requests use the same first-party HTTPS origin. Discuz derives its names from the viewer’s mention history cookie, follow list and friends. [SDK guide](../../docs/members.md) · [Stock handler][handler] · [Stock AJAX template][template]

The prior installed package attempted TSDMApp `status` before reaching the stock names route. With the new explicit option, the stock SQL and Redis sessions each use nine read-only SDK requests and zero TSDMApp requests. The populated viewer sees its followed and befriended users, and the independent empty viewer sees no suggestions. A mismatched viewer stops at the settings check. A session replaced during the list read yields `stale`. The seeded rows are unchanged. [Replay](../native-port/notice-cutoff/stock-lab/native-mentions-installed.mjs) · [Receipt](native-stock-mentions-receipt.json)

## Replay

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay) and Node 26.

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACCOUNT_CLEANUP_PATCH=0
export TSDM_NATIVE_STOCK_MENTIONS=1
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > mentions-sql.json
TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > mentions-redis.json
node scripts/check-installed-members.mjs "$archive"
npm run test:install -- "$archive"
```

The explicit option preserves callers’ existing default request contract. The two native settings reads bind the returned names to the intended viewer. The stock list supplies display names only. The replay seeds one follow and one friend and leaves cookie-based recents, the independent ATPLUS search plugin, and deployed behavior open. [Stock handler][handler]

[handler]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/misc/module/getatuser.php#L13-L46
[template]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/common/getatuser.php#L2-L4
