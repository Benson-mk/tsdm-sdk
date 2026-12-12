# Native ModCP post archive bins

The installed SDK reads the exact board’s post bin with a specified post table. It qualifies the offered table selector on the base, split and empty-table views, and rejects an unoffered slot even if the server responds. On the split table it follows native pagination and submits the native author search. All direct list requests retain the exact table. The stock pager can omit the table parameter. [SDK guide](../../docs/moderator-queues.md#native-post-archive-bins) · [Stock bin][stock] · [Stock form][form]

The stock MariaDB and Redis runs each recorded 20 SDK requests and zero TSDMApp requests. The SDK refused a stale selection without sending a change. It restored one reply from a filtered result and purged another from page two. The purge response was discarded after dispatch. Fresh unfiltered reads verified the two selected IDs disappeared from their bin. Independent database reads found the restored row visible, the purged row absent, and the bystanders unchanged across tables. Stock restore increased the author’s reply credit and the parent reply counter by one under the fixture’s credit policy. Purging the second, already recycled reply left those values unchanged. [Replay case](../native-port/notice-cutoff/stock-lab/modcp-post-bin-installed.mjs) · [Receipt](native-post-archive-bin-stock-receipt.json)

## Replay

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_NOTICE_ACK=1
TSDM_NATIVE_STOCK_MODCP_POST_BIN=1 sh "$replay" "$archive" > post-bin-sql.json
TSDM_NATIVE_STOCK_MODCP_POST_BIN=1 TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > post-bin-redis.json
node scripts/check-installed-moderator-queues.mjs "$archive"
npm run test:install -- "$archive"
```

## Scope and trade-offs

- An explicit table argument keeps existing callers’ route behavior and makes the reviewed archive visible. The decoder compares the offered selector and action form. This scope assumes consistent forum archive metadata and table configuration. The stock SQL and Redis labs verify the pinned English layout and the configured founder permissions. [Slot resolution][slots] · [Stock form][form]
- Fresh unfiltered selection review and effect readback can require more pages than the original filtered result. The SDK consumes the reviewed page at the start of an approved attempt and sends a single native effect. Independent readback reports bin state after the attempt, including a lost response. Offset paging and approval remain separate HTTP reads. Concurrent changes can make the result uncertain, and the bin alone cannot attribute a disappearance to a particular moderator. [Stock list and effects][stock]
- Stock restore can apply reply credits. The receipt records the fixture balance and thread counters separately from the SDK’s bin result. Deployed permissions, localized markup, and credit policies need their own evidence. [Stock restore][restore]

[stock]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/modcp/recyclebinpost.php#L30-L145
[form]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/forum/modcp_recyclebinpost.php#L10-L142
[slots]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/table/table_forum_post.php#L1016-L1029
[restore]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/function/function_misc.php#L294-L346
