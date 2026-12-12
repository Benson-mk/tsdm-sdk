# Native ModCP default post-bin continuity

`readRecycleBin("posts", boardId, 1, "native")` now preserves the native choice when the forum offers a separate panel login. The previous installed SDK sent an App representation request during the login continuation. The native choice also stays on the page binding for the search response and the independent post-change list. The forum serves the default table in its search and change forms. [Guide](../../docs/moderator-queues.md#native-post-archive-bins) · [Stock bin][stock] · [Stock form][form]

The SQL and Redis runs each make eight SDK requests and zero TSDMApp requests. The stock trial opens the post bin before panel login, reads the offered default slot `0`, searches for the exact author and verifies a single approved restore. The fresh native bin shows the selected reply absent. Independent storage confirms only the selected reply returns to visible state, and the fixture’s reply credit and parent reply counter increase by one. The split post table and its queued entries survive. [Replay case](../native-port/notice-cutoff/stock-lab/modcp-post-bin-installed.mjs) · [Receipt](native-default-post-bin-stock-receipt.json)

## Replay

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_STOCK_MODCP_POST_BIN=1
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
TSDM_NATIVE_STOCK_MODCP_POST_BIN_DEFAULT=1 TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > default-post-bin-sql.json
TSDM_NATIVE_STOCK_MODCP_POST_BIN_DEFAULT=1 TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > default-post-bin-redis.json
sh "$replay" "$archive" > explicit-post-bin-regression.json
node scripts/check-installed-moderator-queues.mjs "$archive"
npm run test:install -- "$archive"
```

The SDK keeps the caller’s choice of native representation separately from an explicit archive slot. The first read preserves the ordinary URL with an omitted table and confirms the signed-in viewer. When the form presents the stock default selector, the SDK qualifies slot `0` and uses it for the fresh selection check and readback. The preflight adds a request. Native pages without the selector use the compatible HTML path with the same viewer and representation checks. The [explicit archive path](native-post-archive-bin-stock.md) supports caller-selected slots. Deployment-specific markup remains open.

[stock]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/modcp/recyclebinpost.php#L30-L145
[form]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/forum/modcp_recyclebinpost.php#L10-L142
