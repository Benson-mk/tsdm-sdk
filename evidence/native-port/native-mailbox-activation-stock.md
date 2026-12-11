# Native activation of a changed email address

The stock email editor stores the change with verification pending. The account center then offers a signed resend GET. Activating the link from the recipient's mailbox uses a separate effectful GET. The server binds that link to stored authorization for the exact member and clears its marker on activation. [Stock email change](native-email-change-stock.md) · [Resend source][send] · [Activation source][activation]

The installed stock replays each made 19 SDK requests, including the preceding current-credential email change, with zero TSDMApp requests. The local spool captured one verification message at the replacement plus-address. A guest jar used the captured link, and a freshly signed-in jar confirmed the exact UID and its verified marker. Independent Discuz and UCenter reads confirmed the stored address, unchanged bystander and cleared authorization marker. Both the acknowledged and lost-response attempts persisted the verification. The server refused a separately approved reuse of the same link. The package and credential regressions passed. [Receipt](native-mailbox-activation-stock-receipt.json)

## Acceptance cases

| Failure to detect | Required observation |
| --- | --- |
| Discovery uses the wrong member, accepts an ambiguous action, or sends mail during preparation | The exact UID's settings show the pending mailbox and issue a private review handle. The wrong UID or a copied handle sends no effect. Preparing or declining changes neither mailbox nor spool. |
| Requesting verification reaches the wrong address or resends on retry | One approved signed GET to the offered action yields a stock acknowledgement. Independent storage stays unverified and shows a new activation marker. The spool contains one verification message for the new address. |
| A foreign, malformed, or ambiguous inbox link qualifies | The SDK rejects it without an HTTP request. The caller separately approves the exact same-origin link and the SDK consumes its handle before dispatch. |
| The activation response is lost, or the same link is used again | A transport-loss case returns `uncertain` and consumes the handle. A separate attempt with the same link receives the stock refusal. The sender and activation flows keep zero TSDMApp requests. |
| An acknowledgement fails to prove the stored effect | A separate signed-in jar observes the verified mailbox in native settings. Independent Discuz and UCenter reads confirm the exact address and UID, cleared marker and unchanged bystander. |

## Replay

Use the [stock lab prerequisites](native-credential-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/space-stock-lab/replay.sh
sh "$replay" "$archive" mailbox > mailbox-stock.json
TSDM_NATIVE_MAILBOX_RESPONSE_LOSS=1 sh "$replay" "$archive" mailbox > mailbox-response-loss.json
TSDM_NATIVE_CREDENTIAL_CHANGE=question sh "$replay" "$archive" credential > question-regression.json
sh "$replay" "$archive" credential > credential-regression.json
```

The fixture refreshes the cached origin under the test HTTPS alias and captures local PHP mail. It uses a short resend interval and the ordinary account and mail handlers. The spool proves the recipient and contents of the verification message. External mail transport and deployed settings require their own evidence. The SDK compares a masked mailbox and signed action before sending. Two addresses with the same mask can look identical in the settings page. The inbox link carries the server's target and is handled separately as a private capability. The exact already-signed-in member readback is a separate step. The typed parsers qualify the stock English layout.

[send]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/spacecp/account.php#L85-L108
[activation]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/misc/emailcheck.php
