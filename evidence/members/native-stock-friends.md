# Native friend request and notice approval

The installed public SDK accepts `{ representation: "native" }` on `sendFriendRequest`, `approveFriendRequest` and `readFriends`. The request uses the stock `spacecp&ac=friend&op=add` form with its offered group and note. The other member opens the native Friend notice page and follows the exact approval link the server served. The approval dialog uses the same action with the separate `add2submit` control. Both writes use native viewer checks, the same-origin Referer supplied by the SDK, and the stock callback. [SDK guide](../../docs/members.md) · [Stock actions][action] · [Stock forms][forms] · [Notice template][notices]

| Phase | Independent result |
| --- | --- |
| Request from UID `2` to UID `3` | The only new pending row belongs to `3`, identifies requester `2`, and retains the requester’s group `2` and note. The recipient’s native notice opens the exact approval link. A repeat send returns `pending` without another POST. |
| Approval by UID `3` | The pending row is gone. Storage and separate native sessions agree that `2` sees `3` in group `2`, and `3` sees `2` in group `3`. Both can still see the existing group-`1` friend. Both friend counts increment once. A repeat approval returns `already-friends` without another POST. |
| Native read and receipt checks | The exact group page still returns the friend whose row offers Follow. A changed active-group link fails to establish the requested list. A wrong viewer, unoffered group, foreign approval link and approval without a pending row send no POSTs. The sender separately opens the resulting approval notice. |

Both SQL and Redis use 30 SDK requests, including exactly two approved POSTs, with zero TSDMApp requests. [Installed replay](../native-port/notice-cutoff/stock-lab/native-friends-installed.mjs) · [Receipt](native-stock-friends-receipt.json)

## Replay

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay) and Node 26.

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACCOUNT_CLEANUP_PATCH=0
export TSDM_NATIVE_STOCK_FRIENDS=1
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
for cache in 0 1; do
  TSDM_NATIVE_NOTICE_REDIS=$cache sh "$replay" "$archive" > "native-friends-$cache.json"
done
node scripts/check-installed-members.mjs "$archive"
npm run test:install -- "$archive"
```

## Trade-offs

- The explicit option carries native mode through reads and writes while keeping existing callers’ default request behavior. The account transport forwards the SDK’s first-party `Referer` on the dialog and POST. Viewer checks add requests around a signed operation. [Stock actions][action]
- The send callback acknowledges the request without a target UID in its payload. The qualified form binds the target, and the replay independently matches the recipient’s native link and the stored pending row. Approval’s callback identifies the member, while readback verifies both directed edges and their group choices. [Storage behavior][write]
- The group ID on a native member row comes from the qualified active group page. A changed group marker makes that result incomplete. Stock’s Follow link and Add Friend link have different actions, and only the latter excludes a recommendation from an owned friend list. The replay covers stock English desktop pages with disposable accounts and selected group pages. [Group filter][groups] · [Group and row templates][list]
- The notice opens can mark displayed categories read. The pending request disappears on approval, while the recipient’s old notice row remains read. The stock browser callback can separately remove that notice. That cleanup, approval from the incoming request list, other deployed layouts and recipient filters remain open. [Approval callback][forms] · [Notice-page handler][inbox]

[action]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/spacecp/friend.php#L27-L126
[forms]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/home/spacecp_friend.php#L386-L461
[notices]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/i18n/EN/lang_notification.php#L41-L42
[write]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/function/function_friend.php#L104-L155
[groups]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/space/friend.php#L129-L173
[list]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/home/space_friend.php#L135-L219
[inbox]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/space/notice.php#L43-L98
