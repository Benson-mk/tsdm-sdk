# Native greetings

The SDK’s `createSpaceClient({ mode: "native", ... })` reads received greetings at `/home.php?mod=spacecp&ac=poke` and uses the ordinary greeting forms. The live signed-in page on December 12, 2026 showed its forum container and the Ignore All control, with an empty list. The stock replay exercises the actual send, reply, and ignore effects with disposable members. [SDK guide](../../docs/spaces.md#native-forum-mode) · [Stock handler](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/spacecp/poke.php) · [Stock forms](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/home/spacecp_poke.php)

| Workflow | Native form and independent verification |
| --- | --- |
| Send | Open `op=send` for the intended recipient. Qualify the offered icon and form hash. After the approved POST, verify the sender in the recipient’s pending list and the corresponding stored greeting. |
| Reply | Open `op=reply` for the sender. Verify the outgoing greeting and the original pending item’s removal through fresh lists and independent storage reads. |
| Ignore one | Follow the chosen sender’s ignore control and qualify the exact confirmation form. Verify that only that sender’s pending greeting disappears. |
| Ignore all | Open the received list’s Ignore All control and qualify the `uid=0` confirmation form. Verify that the list is empty and the archived greeting history survives. |

Stock Discuz uses `succeedhandle` when a successful greeting has a forwarding URL. A successful Ignore can use `errorhandle` because the action has no forward URL. The SDK requires the exact handler, target UID and `right` dialog in the native XML callback. The replay rejects mismatched form targets, callback targets, dialog modes and misleading structured results. It independently checks the pending and archive tables and verifies that unapproved or already consumed handles cannot dispatch. [Callback generator](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/function/function_message.php#L197-L230) · [Replay](space-stock-lab/space-greeting-cases.mjs)

```sh
sh evidence/native-port/space-stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz greeting
```

The replay checks 61 observations over 66 native SDK requests, with zero App requests. The trace contains methods, operations, form and target metadata, and field names. Effect verification uses pinned stock Discuz. The notice-page callback, sender prompt decrement, and deployed effect behavior have separate acceptance cases. [Greeting receipt](space-greeting-receipt.json) · [Notice-writer audit](notice-cutoff/alternate-writers.md)

## Trade-offs

- The SDK opens the served Ignore window for its fresh controls and token. This adds one GET and refuses changed or ambiguous forms.
- The native callback matcher uses the pinned form of the XML response without running JavaScript. Changed callback shapes remain uncertain and can be checked by fresh forum observation.
- The replay deliberately changes selected responses to exercise rejection and separately observes authentic stock responses and independent state. This distinguishes transport qualification from what actually happened on the server.
