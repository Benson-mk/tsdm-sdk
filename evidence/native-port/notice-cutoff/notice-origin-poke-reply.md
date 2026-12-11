# Native Poke Reply from notices

`createNoticeClient` reads **Interactive → Poke**, prepares the selected **Poke Back** control, and submits the native reply and its cleanup using the same continuous forum session. The installed replay uses stock Discuz `e5ccfa4cb134981ed7de1f7c0cd8f455224e213c` with disposable members. [SDK guide](../../../docs/notices.md#reply-to-a-poke-from-notices) · [Replay](stock-lab/poke-notice-sdk-cases.mjs) · [Receipt](stock-lab/poke-notice-sdk-receipt.json)

| Step | Native request and verified effect |
| --- | --- |
| Discovery | `GET /home.php?mod=space&do=notice&view=interactive&type=poke` can mark the category read. The SDK binds the rendered decimal `notice` ID, sender's avatar link, `pokeQuery_<uid>` row, and `a_p_r_<uid>` reply control from the original response. [Notice page][notice] · [Row template][row] |
| Preparation | The SDK loads the selected `spacecp&ac=poke&op=reply&uid=…&from=notice` window with its AJAX flags and handle. It validates the exact POST action, token, hidden controls, enabled icon and note input. The prepared member, icon, note and warning describe the two effects for approval. [Poke form][form] |
| Reply | The SDK submits one `POST` to the form action with `from=notice` in the body. The reply consumes the recipient's pending greeting to the actor, writes the actor's outgoing greeting and archive, and can update the recipient's grouped notice. The signed-in reply receipt must carry the correct callback handle, target and origin before cleanup can dispatch. [Poke handler][poke] · [Receipt renderer][message] |
| Cleanup | The stock success callback issues the separate `GET /home.php?mod=misc&ac=ajax&op=delnotice&inajax=1&id=…`. The SDK uses the exact observed ID and reports acknowledgment independently of the reply. The stock handler scopes deletion to the current member and acknowledges absent rows. [Callback][form] · [Delete handler][delete] |

## Verification

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
npm run pack:sdk
TSDM_NATIVE_POKE_REPLY=1 TSDM_NATIVE_POKE_NOTICE_ORIGIN=1 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
TSDM_NATIVE_POKE_REPLY=1 TSDM_NATIVE_POKE_NOTICE_ORIGIN=1 TSDM_NATIVE_NOTICE_REDIS=1 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
TSDM_NATIVE_POKE_REPLY=1 TSDM_NATIVE_POKE_NOTICE_ORIGIN=1 TSDM_NATIVE_NOTICE_ACK=0 TSDM_NATIVE_POKE_REPLY_PATCH=0 TSDM_NATIVE_NOTICE_DELETE_PATCH=0 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
```

The baseline SDK reached discovery in the new case and lacked the preparation method. The candidate uses only first-party routes for discovery, preparation, submission, cleanup and native readbacks. The lab enforces AJAX validation for the public notice-origin cases. Readbacks compare the post-discovery, post-reply and post-cleanup database states and independently observe the inbox, unread rows and badges through native requests. ID `9007199254740993` is removed while adjacent ID `9007199254740992` remains. The bench also covers historic notices, concurrent submissions, permission changes, redirected or incorrect form evidence, lost or ambiguous receipts, and already absent or refreshed cleanup IDs. See the receipt for the exact cases and results.

## Trade-offs

- The notice client shares its existing effect gate and the Space client's strict reply receipt parser. This makes one approval and one dispatch available for each issued row observation within that client. The host still associates the cookies with the correct session and changes its continuity marker on relogin.
- Preparation uses the existing page observation and reads only the addressed window. The grouped notice and pending greeting can change after observation, and stock reply and cleanup act on their current state. The independent phases allow a confirmed reply with uncertain cleanup. A cleanup acknowledgment alone carries no row count or revision.
- Stock cleanup converts IDs to a signed PHP integer. The SDK preserves decimal strings and refuses an ID outside the signed 64-bit range. Strict desktop markup and recognized cleanup receipts give a narrow compatibility boundary. TSDM's deployed templates, language variants and effects still need qualification.
- The prepared warning and preview disclose the two writes. The server still controls note truncation and filtering. A receipt can acknowledge the reply when the recipient's notification filter suppresses its grouped notice.

[notice]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/space/notice.php#L43
[row]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/home/space_notice.php#L73
[form]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/home/spacecp_poke.php#L19
[poke]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/spacecp/poke.php#L24
[message]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/function/function_message.php#L197
[delete]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/misc/ajax.php#L162
