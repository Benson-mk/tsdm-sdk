# Verify the post behind a native moderator report

`readReportedPost(page, reportId)` starts from the original native ModCP report page and its offered `findpost` link. The installed SDK reads the 301 manually. It qualifies the same-origin continuation, exact PID fragment, thread ID and page number before opening the thread in the same forum session. The rendered page must establish the report’s board and thread and contain the exact visible post. The result carries the report ID, board, thread, post, title and focused destination. [SDK guide](../../docs/moderator-queues.md#native-report-resolution) · [Stock redirect][redirect] · [Stock post-table lookup][lookup]

| Report row | Verified result |
| --- | --- |
| Report `802` filed through the native SDK | Stock stored `ptid=0`. The lookup recovered thread `14700`, page 1, post `14702`. A separate ordinary member saw the same post. |
| Seeded reports `803` and `804` for the split-table fixture | One row stored `ptid=0` and one stored `ptid=14800`. Both resolved to thread `14800`, page 2, post `14812`. An independent ordinary page read showed that exact floor, and storage placed it only in `forum_post_1`. |

SQL and Redis each used **50 SDK requests and zero TSDMApp requests** for the encompassing filing, resolution and target-lookup replay. Sixteen requests exercised the lookup successes and refusal cases. Foreign origins, wrong PID fragments, repeated Location headers, App projection parameters, pre-followed responses and a conflicting known TID stop at the redirect. A hidden post or different board stops at the returned thread. A copied or consumed report page, a replaced session, an unlisted report ID and a non-post target send no lookup requests. The lookup controls and successes leave the observed report and post state intact. [Installed replay](../native-port/notice-cutoff/stock-lab/native-report-roundtrip-installed.mjs) · [Receipt](native-reported-post-stock-receipt.json)

## Replay

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACCOUNT_CLEANUP_PATCH=0
export TSDM_NATIVE_STOCK_REPORT_ROUNDTRIP=1 TSDM_NATIVE_STOCK_REPORTED_POST=1
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > reported-post-sql.json
TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > reported-post-redis.json
npm run test:install -- "$archive"
TSDM_MODCP_UPSTREAM=/path/to/pinned-tsdm_client node scripts/check-installed-moderator-queues.mjs "$archive"
TSDM_ACTIVITY_UPSTREAM=/path/to/pinned-tsdm_client node scripts/check-installed-activity.mjs "$archive"
```

## Trade-offs

- Use an explicit per-report lookup. Each successful inspection sends two native GETs. The queue stays usable on its own and preserves the partial identifiers actually served by the moderator list.
- The original page binds the offered link to the moderator session. The destination is qualified by the current ordinary thread response. The lookup proves that post is visible under that session. Moderator resolution still refreshes the report row and checks its own approval.
- Stock verification uses a single manual 301 followed by the desktop thread. It covers base and split post tables and a later page. The split-table rows are seeded, while the base report is filed through the installed SDK. Alternate redirects, customized themes and production permissions need separate evidence. [Stock redirect][redirect] · [Desktop thread][thread]

[redirect]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/redirect/findpost.php#L14-L98
[lookup]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/function/function_forum.php#L670-L701
[thread]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/forum/viewthread_node.php
