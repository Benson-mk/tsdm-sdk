# Native ModCP pending reply Ignore

Both SQL and Redis recorded eleven SDK requests, one approved effect, and zero TSDMApp requests. The installed SDK reads the exact pending reply on the reviewed board, refreshes the preview, and opens the served Ignore form for slot `0`. It sends one confirmed native verdict and verifies the selected PID left the pending scope. An independent native read of **Ignored Replies** sees the exact PID. Storage confirms the post flag changes from `-2` to `-3` and the queue marker from `0` to `1`. The parent reply count and last-reply metadata stay intact. The ordinary thread still shows its opener and visible sibling, and both pending reply bodies stay hidden. [Stock list][queue] · [Stock Ignore handler][handler] · [Replay](../native-port/notice-cutoff/stock-lab/modcp-pending-reply-installed.mjs)

## Stock Reject confirmation

The same row and bulk controls offer **Reject** (`dismiss`) and **Ignore** (`ignore`). Opening the exact Reject link in a read-only control returned the **Ignore** dialog for the same selected PID and table. Its hidden verdict was `ignore`, and storage stayed intact during preparation. The SDK rejects `dismiss` locally with zero requests and prepares the explicit `ignore` action from its own served link. [Stock labels][labels] · [Verdict normalization][verdict] · [Stock confirmation][form] · [Receipt](native-pending-reply-ignore-stock-receipt.json)

## Replay

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_STOCK_MODCP_PENDING_REPLY=1
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
TSDM_NATIVE_STOCK_MODCP_REPLY_VERDICT=ignore TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > pending-reply-ignore-sql.json
TSDM_NATIVE_STOCK_MODCP_REPLY_VERDICT=ignore TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > pending-reply-ignore-redis.json
TSDM_NATIVE_STOCK_MODCP_REPLY_VERDICT=validate TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > pending-reply-approval-regression.json
```

The fixture reuses the [base-table approval replay](native-pending-reply-stock.md), selects the already-served `ignore` SDK verdict, and verifies the ignored state through separate native GETs and storage. Reject was observed at form preparation. Those checks use stock English controls and a founder-authorized board. Alternate site markup, split-table queues, and other verdicts need their own evidence.

[queue]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/forum/modcp_moderate.php#L105-L145
[labels]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/i18n/EN/lang_template.php#L199-L200
[verdict]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/modcp/moderate.php#L13-L19
[handler]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/modcp/moderate.php#L221-L233
[form]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/forum/modcp_moderate_float.php#L5-L28
