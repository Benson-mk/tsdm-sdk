# Native ModCP split reply queues

`readQueue("replies", boardId, page, { representation: "native", postTableId: "1" })` qualifies the forum’s offered table selector and returns the selected table with the queue page. The SDK retains that table for a fresh row review, the AJAX confirmation, the exact verdict POST, and the final scoped read. The stock pager omits `posttableid`. The SDK carries the explicit selection into both page reads. Base-table and empty archive listings qualify independently. An unoffered archive and a confirmation with a different table cannot authorize a verdict. [SDK guide](../../docs/moderator-queues.md#native-pending-queues) · [Stock selector][selector] · [Stock pager][pager] · [Stock confirmation][form]

All four replay runs used zero TSDMApp requests. The installed replay approves one split-table reply, moves another to Ignored, and deletes a third. The confirmed PIDs and stored effects are independent of their board’s base-table queue. Recycling enabled moves the exact selected reply to the matching post bin. Recycling disabled removes its stored row. A separate ordinary member reads the exact published reply alongside the untouched opener and sibling. SQL and Redis agree on the parent count, last-reply metadata, and exact post and moderation states. [Stock verdict handler][handler] · [Replay](../native-port/notice-cutoff/stock-lab/modcp-split-reply-installed.mjs) · [Receipt](native-split-reply-queue-stock-receipt.json)

## Replay

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACCOUNT_CLEANUP_PATCH=0
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
for policy in 0 1; do
  for redis in 0 1; do
    TSDM_NATIVE_STOCK_MODCP_SPLIT_REPLY=1 TSDM_NATIVE_STOCK_MODCP_SPLIT_RECYCLE="$policy" \
      TSDM_NATIVE_NOTICE_REDIS="$redis" sh "$replay" "$archive" > "split-reply-$policy-$redis.json"
  done
done
TSDM_NATIVE_STOCK_MODCP_PENDING_REPLY=1 TSDM_NATIVE_STOCK_MODCP_REPLY_VERDICT=delete-recycle \
  TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > base-reply-regression.json
node scripts/check-installed-moderator-queues.mjs "$archive"
npm run test:install -- "$archive"
```

The SDK requires an explicit table for an archive queue and uses the forum’s offered selector to qualify it. That leaves a caller with a known table to carry across page reads. The test deliberately changes the confirmation returned to the SDK for one attempt and verifies refusal before the POST. The stock Delete form takes the board policy from its panel session. The replay holds that policy stable per disposable forum. A strict recycle-only guarantee, archived parent thread tables, and production-specific permissions and effects remain open. [Stock panel policy][policy]

[selector]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/module/modcp.php#L211-L224
[pager]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/modcp/moderate.php#L388-L405
[form]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/forum/modcp_moderate_float.php#L16-L43
[handler]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/modcp/moderate.php#L221-L380
[policy]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/module/modcp.php#L40-L74
