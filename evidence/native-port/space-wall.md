# Native member walls

With `createSpaceClient({ mode: "native", ... })`, wall reads use `home.php?mod=space&do=wall&uid=MEMBER`. The installed replay checks empty walls, visible comments, focused comment reads, the offered quick post form, and its reply and deletion windows against pinned stock Discuz X5. [SDK guide](../../docs/spaces.md#native-forum-mode) · [Stock wall handler](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/space/wall.php) · [Stock comment handler](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/spacecp/comment.php)

On December 12, 2026 in Singapore, a read of the signed-in member’s native wall showed the forum container, comment area and quick-comment form. Write effects were verified in the disposable stock replay.

| Workflow | Native request and verified effect |
| --- | --- |
| Post | Use the wall’s quick-comment form for the exact owner. The approved POST returns the comment identifier in a qualified callback. A new wall GET and a primary read establish the same author, recipient, message and comment ID. |
| Reply | Open the source comment’s reply window. The POST quotes the original comment on its author’s wall. Fresh reads verify the new quoted comment and the preserved original row on the source wall. |
| Delete | Open the offered delete window for the exact comment. The approved POST removes that ID. A focused read and independent storage verification check its absence and preserve unrelated comments. |

This replay checks 41 observations on 34 native SDK requests with zero App requests. It includes a forged quick-form target, mismatched reply form owner, a member without a delete offer, and a mismatched deletion callback. The lab records field names and disposable fixture IDs. [Installed replay](space-stock-lab/space-wall-cases.mjs) · [Receipt](space-wall-receipt.json)

```sh
sh evidence/native-port/space-stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz wall
```

## Trade-offs

- The native wall write waits for a verified offered form and an operation-specific callback. A changed form or callback can yield incomplete or uncertain even when the forum functions normally for a browser.
- The replay uses two independent sessions and primary row evidence to distinguish the source wall from the destination of a quote. Those checks use disposable stock accounts. Deployed wall mutations and secondary notice or credit effects remain separate verification.
