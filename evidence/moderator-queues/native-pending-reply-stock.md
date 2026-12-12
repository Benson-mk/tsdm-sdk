# Native ModCP pending reply approval

The installed SDK reads the board’s pending reply queue, refreshes the same row, and opens its offered approval form for slot `0`. It sends one confirmed verdict. The reply’s author and preview qualify the review. The board, table, and PID supplied by the form must match the selection. A changed reply preview refuses dispatch. An ordinary member’s ModCP request exposes no selected row. That member reads the parent thread independently, following only ordinary redirects for the same thread. [SDK guide](../../docs/moderator-queues.md#native-pending-queues) · [Stock queue][queue] · [Stock confirmation][form]

SQL and Redis each used eleven SDK requests, one approved verdict and zero TSDMApp requests. The queue readback and independent storage both show the exact approved PID leaving the pending scope. The reply moves from `invisible = -2` to `0`. The parent reply count increases by one and the approved reply becomes its latest reply. The ordinary viewer sees its exact changed content after approval. The opener, visible sibling, and unselected pending reply keep their expected states. [Stock approval handler][handler] · [Replay](../native-port/notice-cutoff/stock-lab/modcp-pending-reply-installed.mjs) · [Receipt](native-pending-reply-stock-receipt.json)

## Replay

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
TSDM_NATIVE_STOCK_MODCP_PENDING_REPLY=1 TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > pending-reply-sql.json
TSDM_NATIVE_STOCK_MODCP_PENDING_REPLY=1 TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > pending-reply-redis.json
TSDM_NATIVE_STOCK_MODCP_PENDING_THREAD=1 TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > pending-thread-regression.json
```

## Scope and trade-offs

- The fixture seeds a normal parent thread and its queue markers in the stock base post table. That isolates the moderator verdict from the native post-creation flow. The independent database reads qualify the publication and parent effects. Ordinary member reads qualify visible content and the unselected posts.
- Stock exposes a reply author name in the queue. The selected reply’s numeric author and parent are qualified independently in storage. The replay covers the stock desktop publisher and the founder’s allowed board. Reply credits, notices, split-table continuation, the ignore and delete verdicts, registration, and deployed behavior need separate evidence.
- The current `validate` result describes the queue observation. The parent and post publication need their own readbacks. The displayed stock Reject choice is wired as `dismiss`, which the handler normalizes to Ignore. The source-derived mapping needs its own ordinary-form replay. [Stock verdict normalization][verdict]

[queue]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/forum/modcp_moderate.php#L105-L145
[form]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/forum/modcp_moderate_float.php#L5-L57
[handler]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/modcp/moderate.php#L299-L380
[verdict]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/modcp/moderate.php#L13-L19
