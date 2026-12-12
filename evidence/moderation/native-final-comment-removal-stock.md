# Final native comment removal and group notice policy

The installed SDK removed the last comment on a specific reply from a disposable stock Discuz forum. It discovered the exact comment and moderator form, reviewed the current notice terms, and refreshed the form before an approved `delcomment` POST. An independent native activity read returned an explicit empty page with count zero. The other reply's comment IDs survived. The database shows that the selected comment row disappeared, its parent post's comment flag fell to zero, the thread count fell from four to three, and the comment author lost one fixture credit. [Stock write][delete] · [Stock empty footer][list] · [Replay](../native-port/notice-cutoff/stock-lab/native-moderator-comment-installed.mjs)

The moderator (UID `1`), comment author (`2`), and parent-post author (`3`) were separate accounts. The write produced one `pcomment` notice for UID `2` with the exact reason, moderator link, and target PID and TID. In a separate session, the author explicitly opened the native comment notice page with the installed notice client. It returned the same notice ID, reason and post link. The stock page open marked that notice read. [Notice source][notice] · [Notice-page handler][inbox]

| Group `reasonpm` | Stock form | Verified result |
| --- | --- | --- |
| `0` | Optional notice checkbox | A prepared form became stale after the group changed to forced notice. The SDK refused before another POST. |
| `1` | Same decoded fields as mode `0` | An approved request with no reason received `admin_reason_invalid`; the comment, credits and notifications were preserved. |
| `2` | Checked, disabled notice checkbox | The public prepared form reports a required notice. |
| `3` | Same decoded fields as mode `2` | The SDK refuses an attempted notice opt-out. Stock refused an approved empty reason. With the reviewed reason, a fresh approval deleted the comment and sent the notice with the disabled checkbox omitted from the POST. |

Both SQL and Redis used 37 SDK requests, including two POSTs with refused reasons and one successful removal, and zero TSDMApp requests. The existing ordinary removal scenario also passed on the same package and fixture changes. [Receipt](native-final-comment-removal-stock-receipt.json)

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
  TSDM_NATIVE_STOCK_MODERATOR_COMMENT_FINAL=1 TSDM_NATIVE_NOTICE_REDIS=$cache \
    sh "$replay" "$archive" > "final-comment-$cache.json"
done
TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > ordinary-comment-regression.json
```

The replay changes the disposable moderator group's policy and keeps the same moderator session. The served form exposes the notice switch, while the reason requirement is decided by the server at dispatch. The author notice read is deliberate because opening the subtype can mark it read. The fixture isolates delivery to an eligible author and leaves recipient filters, a change after the final refresh, score reconciliation, and deployed behavior open. [Reason validation and routing][reason] · [Stock modal][form] · [Prior score diagnostic](native-comment-removal-stock.md)

[delete]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/topicadmin/delcomment.php#L29-L79
[list]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/forum/comment_more.php#L5-L36
[notice]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/i18n/EN/lang_notification.php#L70
[inbox]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/space/notice.php#L35-L98
[reason]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/function/function_misc.php#L127-L146
[form]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/forum/topicadmin_action.php#L182-L209
