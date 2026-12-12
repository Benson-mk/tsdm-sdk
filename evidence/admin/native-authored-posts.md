# Native ACP authored-post inventory and removal readback

The installed `createNativeAdminClient` exposes `readNativeAdminAuthoredPosts` and `verifyNativeAdminAuthoredPostRemoval`. They use first-party ACP reads, including prune search POSTs marked `effect: false`. These reads supply the author inventory and storage-search reconciliation needed around a separately authorized removal. [SDK guide](../../docs/admin.md#native-acp-authored-post-inventory) · [Installed replay receipt](native-authored-posts-stock-receipt.json)

## Scan

1. Read the exact UID’s native member information editor under a current ACP grant. Qualify its active member tab, displayed UID and username, and the Posts link carrying `detail=1`, the native author filter, `searchsubmit=1` and `fromumanage=1`. The post counter printed on that link serves as a label. The SDK checks results independently. [Member editor][member-link]
2. Read the forum founder’s Split Table Management page. Require the exact base row and each positive split ID with its corresponding name, memo field and split link. Compare these IDs with the offered prune table picker. The stock split manager enumerates tables physically, while the picker reads metadata and the prune search checks its active table-ID cache. The result’s table selector must agree with every request. It can detect normal base-slot fallback when the result reports the chosen slot. The web pages supply no independent dump of the active cache. [Founder gate and configured IDs][founder] · [Physical table view][tables] · [Prune table control][picker] · [Prune dispatch and table fallback][prune]
3. Use the served detailed author search and a fixed end date. A fixed date avoids a changing upper bound across requests. The SDK accepts the canonical `YYYY-MM-DD` representation and refuses recent dates when the local forum day cannot be established. The stock search treats the forum’s current date as `TIMESTAMP`, applies a separate scope to narrower admins, and compares `dateline < endtime`. Its date interpretation follows PHP’s configured timezone. [Prune search and time bounds][prune] · [Application timezone][timezone] · [Post table query][query]
4. Read each table in 20-row pages. Require the exact echoed author, date, table slot, and unfiltered forum control. Read stable post, thread, author and forum IDs from stock links and selection controls. Require matching row counts and consecutive offered pages. Duplicate post IDs or a count change invalidate the inventory. The empty caption qualifies zero matching posts. The controller exits immediately after printing that caption. Parsing the rendered response accounts for the partially emitted HTML. [Prune form][form] · [Search results and pager][prune] · [Empty-result output][cpmsg] · [Stock captions][labels]

## Removal check

The caller supplies the original, client-bound inventory and the IDs from the separately authorized batch. The SDK repeats the scan for the same UID and cutoff. It requires the complete table set, confirms the chosen IDs are absent, and compares every remaining ID’s table slot, board and thread. A change to another post’s placement, a truncated result, or a stale login leaves the batch unverified. A matched result includes the fresh inventory for reviewing the next batch. [Installed fixture](../../tests/install/native-admin-authored-posts.mjs)

The stock ACP prune write permanently deletes selected rows and may delete whole threads. The unified member cleanup sets different recycle flags and also applies counter and credit behavior. The native ModCP selection is the existing place to review opening-post scope and verify its board-specific recycle effects. A recycled row can still appear in the ACP storage search. Its continued presence leaves this removal check uncertain even when the ModCP recycle check succeeds. [Permanent prune submit][submit] · [Bulk restriction cleanup][ban] · [Native ModCP selected deletion guide](../../docs/moderator-queues.md#native-batch-post-deletion)

## Trade-offs and open evidence

- The founder’s physical table view adds a request and requires founder access. Comparing it with the prune picker and the selected slot avoids treating a partial scan or table fallback as coverage.
- A fixed date bounds the inventory and makes adjacent reads comparable. The results omit posts at or after the cutoff. Offset pagination has no explicit order or transaction snapshot. Count and duplicate checks detect some changes and there is no guarantee against every race.
- The reconciliation checks IDs, table slots and placement. It accepts changes in displayed previews and avoids relying on the member’s aggregate counters. The result establishes the observed transition within the search scope. Causal attribution, stored recycle flags, counter and credit effects, and server checkpoints remain open.
- The installed cases use fictional data and a stock English desktop replay and a controlled Simplified Chinese fixture. A deployed founder grant and designated member remain necessary for live ACP verification.

[member-link]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/edit.php#L101-L121
[founder]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/module/postsplit.php#L12-L72
[tables]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/postsplit/manage.php#L14-L49
[picker]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/function/function_admincp.php#L1711-L1725
[form]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/prune/form.php#L36-L85
[prune]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/prune/search.php#L13-L141
[timezone]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/discuz/discuz_application.php#L978-L982
[query]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/table/table_forum_post.php#L868-L958
[cpmsg]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/function/function_admincp.php#L325-L392
[labels]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/i18n/EN/lang_admincp.php#L5134-L5140
[submit]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/prune/submit.php#L13-L64
[ban]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/ban.php#L240-L290
