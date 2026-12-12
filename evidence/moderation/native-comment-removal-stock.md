# Exact native moderator comment removal

`prepareModeration` with native representation opens the exact post and scans its native comment pages. The replay selects a comment on page two and verifies the visible author, Delete control and same-post confirmation. After approval, the SDK refreshes the thread, list and form, sends one native `topicadmin&action=delcomment` POST with scalar `topiclist`, and checks the callback and fresh list. A separate ordinary member reads the resulting list and the untouched sibling post. [SDK guide](../../docs/moderation.md#remove-a-post-comment-through-the-native-forum) · [Stock form][form] · [Stock handler][write]

Both SQL and Redis normal replays make 30 SDK requests, including one approved POST, and zero TSDMApp requests. The selected ID `9001` disappears. The list returns to one page with `9003` and `9002`, and sibling comment `9004` survives. Independent storage agrees, with the thread comment count dropping from four to three and the selected author losing one fixture credit. The seeded post rows, notification rows and other credits stay as observed before dispatch. [Installed replay](../native-port/notice-cutoff/stock-lab/native-moderator-comment-installed.mjs) · [Replay receipt](native-comment-removal-stock-receipt.json)

The ordinary member, withheld approval and replaced session stop before dispatch. The used preparation cannot send a repeat. On the sibling post, an unselected guest comment added after preparation causes `guest-comment-bystander`. A new preparation refuses the same case, and the database confirms neither attempt changes the rows. The stock score-cleanup branch can update or delete other rows with `authorid=0`. [Stock handler][write] · [Stock table helpers][table]

The scored diagnostic saves one row at 4 and another at 2, with a displayed aggregate of 3. After the approved removal of the row at 4, the selected row is gone and the remaining row is still 2. The display stays at 3. The stock write targets `authorid=0` when updating scores, and the native summary reads the `authorid=-1` sentinel. Exact row removal and the stale score summary are separately verified effects. [Stock list handler][read] · [Stock handler][write] · [Stock table helpers][table]

## Replay

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay) and Node 26.

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACCOUNT_CLEANUP_PATCH=0
export TSDM_NATIVE_STOCK_MODERATOR_COMMENT=1
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
for cache in 0 1; do
  TSDM_NATIVE_NOTICE_REDIS=$cache sh "$replay" "$archive" > "moderator-comment-$cache.json"
  TSDM_NATIVE_NOTICE_REDIS=$cache TSDM_NATIVE_STOCK_MODERATOR_COMMENT_SCORES=1 \
    sh "$replay" "$archive" > "moderator-comment-scores-$cache.json"
done
node scripts/check-installed-moderation.mjs "$archive"
TSDM_ACTIVITY_UPSTREAM=/path/to/pinned-tsdm_client node scripts/check-installed-activity.mjs "$archive"
npm run test:install -- "$archive"
```

## Trade-offs

- The moderator workflow reuses the native comment-list decoder. It scans every page before and after the write to check exact IDs and survivor authors. Those fresh reads add requests and provide an observed view of the list. An offset-pagination race or unclear callback can yield uncertainty. [Stock list handler][read]
- The guest-bystander check prefers preserving the unrelated row and requires a fresh preflight. It may refuse selections that the stock form offers. The server still applies its own rules at dispatch. [Stock handler][write]
- The result verifies removal of the selected record. The lab records separate count, credit, notification and aggregate observations. A subsequent stock replay verifies final-row removal and forced moderator notification. Score reconciliation, a write-time race with new bystanders, and deployed behavior remain open. [Stock handler][write] · [Final-row and notice policy replay](native-final-comment-removal-stock.md)

[form]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/forum/topicadmin_action.php#L12-L36
[write]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/topicadmin/delcomment.php#L14-L83
[read]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/misc/commentmore.php#L23-L52
[table]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/table/table_forum_postcomment.php#L113-L148
