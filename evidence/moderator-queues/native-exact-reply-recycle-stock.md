# Native ModCP exact reply recycling on stock Discuz

The installed SDK signs into the ordinary Moderator Control Panel, discovers the board’s offered post search, and searches by author with `threadoption=2` and a specific post table. It follows the offered continuation to find the base-table reply on page two. `preparePostDeletion` verifies the selected member and reply in the thread. After approval, `submitPostDeletion` refreshes the same result and submits one native form with only the selected PID and the reviewed keep-credits choice. [SDK guide](../../docs/moderator-queues.md#native-batch-post-deletion) · [Stock search and submission][handler]

Both SQL and Redis completed one approved reply recycle per table with zero TSDMApp requests or route violations. The SDK observed the selected replies in fresh, unsearched recycle-bin reads scoped to the board and the correct post table. It recovered the split-table result after the local transport discarded the write response. Independent storage showed that precisely the two selected reply rows moved to `invisible=-5`. Both threads and all unselected posts survived. Each thread’s reply counter fell by one, and the fixture’s three accounts retained their credit balances. [Replay case](../native-port/notice-cutoff/stock-lab/modcp-exact-recycle-installed.mjs) · [Receipt](native-exact-reply-recycle-stock-receipt.json)

## Replay

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_NOTICE_ACK=1
TSDM_NATIVE_STOCK_MODCP_EXACT_RECYCLE=1 sh "$replay" "$archive" > modcp-sql.json
TSDM_NATIVE_STOCK_MODCP_EXACT_RECYCLE=1 TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > modcp-redis.json
node scripts/check-installed-moderator-queues.mjs "$archive"
npm run test:install -- "$archive"
```

## Scope and trade-offs

- The stock forum offers one page of selected posts in one board and post-table context. Separate approvals keep each submitted set reviewable. The ModCP search caps its results at 1,000 per search and stores them in a mutable panel slot. The separate [ACP inventory](../admin/native-authored-posts-stock.md) can establish a wider fixed-date list. [Search and slot][handler]
- Preparation and submission recheck the selected post role and author, and submission refreshes the offered selection. The SDK can follow one qualified same-thread redirect when Discuz recalculates post positions. These reads precede the write. Discuz has no server-side revision check tying the selected rows to the reviewed state. [Stock redirect][position] · [Stock submission][handler]
- The installed path verifies the exact reply in a freshly read recycle bin, including the author UID when shown in the search. It allows scoped readback after a lost response and consumes the plan at dispatch. The attribution and independent counter and credit proof come from the disposable replay. [Stock recycle bin][bin] · [Storage effects][delete]
- The fixture enables the stock board recycle setting and keeps it stable. Board settings at dispatch control recycling or permanent deletion. An opening post can take down its thread. Exact recycle-only enforcement, atomic cross-table work, durable checkpoints and deployed administrator permissions require separate verification. [Stock submission][handler] · [Storage effects][delete]

[handler]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/modcp/thread.php#L158-L347
[position]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/viewthread/postarr.php#L92-L106
[bin]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/modcp/recyclebinpost.php#L30-L111
[delete]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/function/function_delete.php#L129-L238
