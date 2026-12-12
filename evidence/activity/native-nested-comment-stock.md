# Exact parent identity for native nested comments

Stock Discuz opens the selected comment’s Reply link and preserves its `rpid` as a hidden input when the parent belongs to the post. Its write handler checks the parent again at submission. If the parent is missing or belongs to another post, the handler sets `rpid=0`, writes a top-level comment, and returns the ordinary `Post comment successful` callback for the post. [Preparation][prepare] · [Stock write][write]

The disposable HTTPS replay opened the signed form from three independently discovered Reply links and submitted three approved comments. It then read the native list from another account with the installed SDK and queried the stored parent IDs independently. Both SQL and Redis used 13 native requests, including two installed SDK reads and three direct stock POSTs. Both traces show zero TSDMApp requests. [Replay](../native-port/notice-cutoff/stock-lab/native-nested-comment-research.mjs) · [Receipt](native-nested-comment-stock-receipt.json)

| Approved parent | Stored result | Visible result |
| --- | --- | --- |
| Comment `9003` by UID `1` | Child `9004` stores `rpid=9003`. | The native list shows the new comment and a Reply marker linked to UID `1`. |
| Comment `9002` by the same UID | Child `9005` stores `rpid=9002`. | With identical text, the only stable visible difference between the two new rows is their own comment IDs. The Reply markers match exactly. |
| Comment `9001`, removed after the form opened | Child `9006` stores `rpid=0` on the same post. | The callback reports success for the same TID and PID. The post author receives the native notice. The parent author was the recipient for the earlier two comments. |

The list renders the resolved parent’s author and the child’s own Reply link. The stock post continuation identifies only the floor. A race-safe native SDK operation with exact parent proof would need a forum-owned write that requires the selected parent at commit time, plus a native read surface that identifies the persisted parent and child. This reproduction leaves nested SDK submission and TSDM deployment parity open. [Stock list handler][read] · [Stock list template][list]

## Replay

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay) and Node 26.

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACCOUNT_CLEANUP_PATCH=0
export TSDM_NATIVE_STOCK_POST_COMMENT=1 TSDM_NATIVE_STOCK_NESTED_COMMENT=1
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > nested-comment-sql.json
TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > nested-comment-redis.json
```

The fixture removes one disposable parent through its CLI between form open and POST. This isolates the stock submit behavior from moderator deletion policy. Two same-author parents and identical child text expose the visibility limit. The replay disables score items to isolate the relationship behavior. It uses the SDK’s public native read path and directly submits the three forum forms so the research leaves the public SDK write contract intact. [Fixture](../native-port/notice-cutoff/stock-lab/poke-ignore-fixture.php)

[prepare]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/misc/comment.php#L44-L66
[write]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/post/newreply.php#L83-L168
[read]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/misc/commentmore.php#L23-L52
[list]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/forum/comment_more.php#L6-L36
