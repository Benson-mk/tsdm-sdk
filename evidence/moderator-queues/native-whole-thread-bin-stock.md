# Native ModCP whole-thread recycle bin

The installed SDK opens the native Moderator Control Panel session, reads the exact board’s thread bin across two pages, and submits the native keyword search. It verifies the displayed thread and author before an approved change. A fresh unfiltered review preserves the original selected ID, even when it appeared on another page. The SDK consumes the reviewed page once and rereads the unfiltered bin after dispatch. [SDK guide](../../docs/moderator-queues.md#native-whole-thread-bin) · [Stock bin][stock] · [Stock form][form]

Both MariaDB and Redis recorded 16 SDK requests, zero TSDMApp requests, and two approved effects. A thread removed from the bin between review and dispatch produces a stale result and no write. The successful restore returned one thread and all 24 of its posts to visible state. It applied the stock credit and member-count rules for the two authors. The purge physically removed a different thread and all six posts in its split post table, with no further changes to the observed balances or counts. The harness dropped the purge response after dispatch. Fresh bin readback and independent database reads agreed, and the unselected thread and its opener survived. [Replay case](../native-port/notice-cutoff/stock-lab/modcp-thread-bin-installed.mjs) · [Receipt](native-whole-thread-bin-stock-receipt.json)

## Replay

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_NOTICE_ACK=1
TSDM_NATIVE_STOCK_MODCP_THREAD_BIN=1 sh "$replay" "$archive" > thread-bin-sql.json
TSDM_NATIVE_STOCK_MODCP_THREAD_BIN=1 TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > thread-bin-redis.json
TSDM_NATIVE_STOCK_MODCP_POST_BIN=1 sh "$replay" "$archive" > post-bin-regression.json
node scripts/check-installed-moderator-queues.mjs "$archive"
npm run test:install -- "$archive"
```

## Scope and trade-offs

- Explicit native mode requires the current viewer and exact board, row identity, action and pagination controls. It adds fresh unfiltered reads before dispatch, including following pages when the selection came from a filtered view. This catches the tested stale target. Other moderators can still change state between approval and the server write. [Stock list and effects][stock]
- The SDK uses the stock whole-thread effects. Restore can publish every stored post associated with the selected thread and award credits. Purge can remove the selected thread and associated posts. This lab checks media-free disposable threads, exact posts, related balances and counters. Deployed permissions, localized markup and auxiliary record effects need separate evidence. [Stock restore][restore] · [Stock purge][purge]

[stock]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/modcp/recyclebin.php#L25-L184
[form]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/forum/modcp_recyclebin.php#L93-L205
[restore]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/function/function_misc.php#L237-L291
[purge]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/function/function_delete.php#L280-L449
