# Native top-level post comments

The installed SDK opens the comment control offered on the exact reply and reads the native form. It parses the stock score-item markup as data and refreshes the same thread and form before submitting the approved comment. A second account reads the ordinary native `commentmore` pages independently. Each replay makes 30 SDK requests, including three approved POSTs, with zero TSDMApp requests. [SDK guide](../../docs/activity.md#comment-on-a-post-through-the-native-forum) · [Stock form][form] · [Stock write][write] · [Stock list][list] · [Receipt](native-post-comment-stock-receipt.json)

| Approved case | Independent verification |
| --- | --- |
| Scored comment | The exact reply receives the selected text, `Clarity=4`, and `Detail=0`. `Context` is absent from both the stored score markup and the aggregate. The independent list shows the new comment ID and author and both aggregate scores. |
| Plain comment | The still-eligible account receives a form with zero score items after its earlier scored comment. The next POST stores the exact plain text and leaves the aggregate intact. Three pages show the exact visible ID set, including the seeded comments. The sibling’s list is empty. |
| Conflicting acknowledgement | The replay substitutes the sibling’s PID in the response callback after the approved comment is written. The SDK returns `unknown` and consumes the preparation. Independent native readback and storage agree on the new row on the intended reply. |

Copied and used preparations, unoffered scores, overlong text, a replaced session, and a fresh form with a mismatched nonzero `rpid` are refused before dispatch. The read rejects a row link scoped to another thread. The moderator and regular observer see different Delete availability. A pinned older native list confirms that moderator Delete controls still establish the displayed comment IDs in that layout. The stock database shows the reply and sibling rows preserved, the thread comment count rising from three to six, the commenting member’s fixture reply credits and activity count each rising by three, and one grouped native notice with an exact floor link. [Replay assertions](../native-port/notice-cutoff/stock-lab/native-post-comment-installed.mjs) · [Archived fixture pin](pins.json)

## Replay

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay) and Node 26.

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACCOUNT_CLEANUP_PATCH=0
export TSDM_NATIVE_STOCK_POST_COMMENT=1
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > post-comment-sql.json
TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > post-comment-redis.json
npm run test:install -- "$archive"
TSDM_ACTIVITY_UPSTREAM=/path/to/pinned-tsdm_client node scripts/check-installed-activity.mjs "$archive"
node scripts/check-installed-moderation.mjs "$archive"
```

## Trade-offs

- The replay qualifies stock desktop top-level comments and a pinned older desktop list. The stock form gains two fresh reads before submission. A changed form requires a new review. The SDK reads only the known literal score-control assignments, so unfamiliar scripts and score widget shapes can require a forum handoff. [Stock form][form] · [Stock preparation][prepare]
- The score choices distinguish `""` from `"0"`. The text budget includes the stored score prefix to avoid silent truncation for scored comments, narrowing the text accepted from the browser’s 200-unit allowance. The native server still applies its own text filtering. [Stock write][write]
- The stock callback names the post. Comment identity, visible text, and score readback come from a fresh list. The SDK exposes a total count for a single qualified page and page count and next-page availability for a multi-page list. Comment IDs come from offered stock Reply links or the older layout’s Delete controls. An older page lacking those controls can supply text and author without a stable ID. A Delete control describes what the viewer was shown. Deleting a comment is a separate workflow. [Stock write][write] · [Stock list][list]
- The isolated reply fixture keeps the member eligible for all three comments and tests the stock grouped-notice effect. The Redis run enables the lab’s notice guard. Deployed markup, permissions, cache behavior, and server-side text filters remain unverified. [Stock fixture](../native-port/notice-cutoff/stock-lab/poke-ignore-fixture.php)
- Nested comments require a separate contract. The stock writer can convert an absent or different-post parent to `rpid=0`, and the ordinary list displays the resolved parent’s author without its exact comment ID. SQL can verify the exact edge in an isolated replay. Runtime proof of the persisted parent needs an authoritative forum surface. [Stock preparation][prepare] · [Stock write][write] · [Stock list][list]

[form]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/forum/comment.php#L9-L75
[prepare]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/misc/comment.php#L20-L66
[write]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/post/newreply.php#L73-L167
[list]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/forum/comment_more.php#L6-L36
