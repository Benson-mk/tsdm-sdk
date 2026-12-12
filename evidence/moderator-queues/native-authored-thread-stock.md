# Native ModCP authored whole-thread recycling

The SQL and Redis runs each recorded 19 SDK requests, one separate stock control request, and zero TSDMApp requests. The installed SDK verified an exact authored opener in a primary thread with posts in a split post table. Its native search, review and approved write put the thread and its six posts in the stock recycle state. The whole-thread bin and independent storage reads agreed. The six posts included a reply by another member and a reply already in the post bin. The test recorded the keep-credits choice, preserved the observed member counters and balances, and kept the unselected live thread visible. [Stock search][search] · [Stock delete helper][delete] · [Replay](../native-port/notice-cutoff/stock-lab/modcp-authored-thread-installed.mjs)

## Archived thread control

The second case moved the thread row to `forum_thread_1` with its posts still in the base post table. A separate member could open the thread before the experiment. With a cold thread cache, the native ModCP search offered the archived opener checkbox and exact IDs with an empty thread title. The installed SDK returned `uncertain` for that search and dispatched no archived write. Stock tries to get search result titles from a primary thread-table lookup, while ordinary thread reads scan configured tables. [Search result title lookup][search] · [Ordinary thread lookup][lookup] · [Archive fixture move][move]

The disposable harness then reviewed the exact offered form and submitted the separate approved archived-thread control once. The native handler returned HTTP 200. Its storage read showed all 24 of the archived thread’s posts changed to `invisible = -1`, while the row in `forum_thread_1` retained its original state and remained absent from the fresh stock thread bin. The ordinary SQL view returned HTTP 200 without the opener. The Redis view returned HTTP 404. The stock helper groups and updates posts by their mapped post table. Its parent-row update defaults to the primary thread table. The bin reads that primary table as well. This is a partial stock effect that still needs a forum-owned write and readback boundary. [Native effect choice][dispatch] · [Parent update][parent] · [Thread-bin query][bin] · [Receipt](native-authored-thread-stock-receipt.json)

## Replay

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
TSDM_NATIVE_STOCK_MODCP_AUTHORED_THREAD=1 TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > authored-thread-sql.json
TSDM_NATIVE_STOCK_MODCP_AUTHORED_THREAD=1 TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > authored-thread-redis.json
TSDM_NATIVE_STOCK_MODCP_EXACT_RECYCLE=1 TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > exact-reply-regression.json
```

## Scope and trade-offs

- The replay qualifies stock behavior against exact thread and post table placements. The stock control isolates the server effect after the installed SDK declines the archived search. The SDK stops at the archived search.
- Keeping the recycle setting enabled qualifies only the observed effects. Stock chooses between recycling and permanent deletion when it handles the write, so this path cannot enforce a recycle-only approval. [Native effect choice][dispatch]
- One opener review covers the whole thread. It changes replies by other members and prior reply-bin flags. The measured financial and member-counter effects apply to this media-free fixture with the keep-credits option. Attachments, ancillary metadata and deployment-specific storage remain open.
- The installed primary case uses independent affected and surviving thread renders plus scoped bin and storage checks. An opener disappearing from an ordinary view is insufficient proof of a recycled archive row.

[search]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/modcp/thread.php#L329-L362
[dispatch]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/modcp/thread.php#L158-L228
[delete]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/function/function_delete.php#L290-L435
[parent]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/table/table_forum_thread.php#L898-L912
[move]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/table/table_forum_thread.php#L1200-L1211
[lookup]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/function/function_forum.php#L630-L662
[bin]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/modcp/recyclebin.php#L134-L145
