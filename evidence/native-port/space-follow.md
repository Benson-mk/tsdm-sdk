# Native follow operations

The SDK’s `createSpaceClient({ mode: "native", ... })` uses the caller’s existing forum session on ordinary member-space routes. It skips App capability discovery and App representations throughout the client. The following workflows have an installed-package replay on the pinned stock Discuz X5 desktop template. Other space operations need their own result and readback evidence. [SDK guide](../../docs/spaces.md#native-forum-mode) · [Discuz pin](https://github.com/DiscuzTeam/DiscuzX/tree/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c) · [SDK replay](space-stock-lab/space-follow-cases.mjs)

| Workflow | Forum requests and persisted evidence |
| --- | --- |
| Follow | Read the target member’s following page and qualify the visible add link. POST `ac=follow&op=add` with the offered hash. Read the viewer’s following list, and verify a follower notice for the target. |
| Unfollow | Read the viewer’s own following list and qualify the selected member’s removal link. POST `op=del` with that link’s hash. Read the list again and verify the relationship is absent. |
| Rename follow | Open the selected row’s `op=bkname` AJAX form. POST the offered handle, form hash and referer with the remark. Read the following list again and compare the stored name. |
| Relay | Read a member timeline and qualify the feed ID, thread link, and relay control. Open its `op=relay` AJAX form. POST once and reread the viewer’s timeline. When a thread reply is deliberately selected, send the enabled `addnewreply` control and read the original thread independently. |
| Delete a feed entry | Read the timeline and open the specified row’s `op=delete` form. POST once and read both timelines to verify that the relay disappeared and the original feed survived. |
| Open follower and feed pages | A potentially acknowledging route requires explicit consent on each call and reaches the transport as `GET` with `effect: true`. The replay compares an approved foreign follower-list open with an approved recipient open of the same URL. Only the recipient’s open cleared the notice. |

The first request opens the served follow page. Follow and unfollow use the stock action’s `hash` from the exact offered link in the request body. Remark, relay, and delete use their own form tokens and actual callback handles. A prepared object can dispatch once after approval. Fresh observations establish persistence separately. The installed transport rejects an App plugin path or representation parameter. [Stock follow actions](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/spacecp/follow.php) · [Stock forms](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/home/spacecp_follow.php) · [Stock feed UI](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/home/follow_feed.php)

On December 12, 2026 in Singapore, an ordinary signed-in read on the deployed forum reached `/home.php?mod=follow&do=following`. The page showed the stock `#ct #nofollowmsg` empty marker without a login prompt or a gateway error. The observation records only those structural facts. Production effect verification remains open.

## Reproduce

From the SDK checkout, build with `npm run pack:sdk`. Set `TSDM_DISCUZ_UPSTREAM` to an export of the pinned tree. The replay verifies the source hashes, uses only disposable logins and data, and cleans up its local stack.

```sh
sh evidence/native-port/space-stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz follow
```

The basic SDK run uses 28 native SDK requests, including six deliberate POSTs, with zero App requests. The trace contains route paths and field names, without their values. [Space receipt](space-follow-receipt.json)

Set `TSDM_NATIVE_SPACE_FOLLOW_PAGER=1` to exercise stock page two. The replay seeds 21 relationships and sends 34 native SDK requests with zero App requests. When the original page proves the viewer owns the list, the SDK can preserve the stock next-page URL that omits `uid`. Foreign lists retain the explicit owner, and each follower-page open still requires consent.

## Trade-offs

- The explicit mode lets existing structured clients retain their transport contract. Hosts seeking an App-free trace must select it and handle effectful GETs.
- Follower-list calls require consent even for a URL explicitly naming another member. The SDK learns the viewer from the returned document, and this policy avoids an extra identity request and treats an ambiguous owner conservatively.
- The replay uses the stock desktop form controls and never evaluates response scripts. Host navigation is still needed for a forum challenge. Custom markup and roles need separate qualification.
- The write receipt qualifies the operation. Independent reads verify the result and cost an additional forum request.
- Stock’s own-list pager drops the explicit UID. Following the served link preserves the forum URL and relies on the page’s established viewer and the client’s session binding.
