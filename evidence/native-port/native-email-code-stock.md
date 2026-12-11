# Native account security email codes

The existing-mailbox code gate uses ordinary account settings and a forum email-code send, followed by a code POST and, upon verification, a signed editor GET. The subsequent email save and activation use the ordinary account and inbox-link operations. [Code sender][send] · [Security forms][security] · [New mailbox activation](native-mailbox-activation-stock.md)

The installed stock email journey made 32 SDK requests with no TSDMApp requests. It sent one code to the old address, refused a wrong code, changed the exact member's email using the signed editor, and verified the replacement through the inbox link and fresh settings. The credential and security-question replays each made 35 requests with zero App attempts and proved the exact member through independent sign-ins. The credential run passed with a configured 40-digit code. The received-but-discarded code response stopped before the signed editor. The CAPTCHA response sent no mail. [Receipt](native-email-code-stock-receipt.json)

## Acceptance cases

| Failure to detect | Required observation |
| --- | --- |
| A copied offer, wrong UID, changed recipient, or wrong session sends or submits a code | Public discovery binds the exact session, UID and visible mailbox to the native form. Wrong, copied or declined inputs dispatch no effects. Fresh readback should stop a changed mailbox before using the grant. |
| The SDK sends to a different address, logs a code, or resends on retry | One approved effectful GET sends to the existing mailbox. Its exact recipient and message are visible in the local spool and its log initially has zero verification attempts. The original send handle cannot send again. No codes or tokens appear in the receipt. |
| Invalid input or an incorrect code opens the editor | An invalid local input does not POST. One deliberately incorrect disposable code is refused, consumes the attempted form, and logs one attempt without an editor request. A newly reviewed form can use the already-delivered code under a new approval. |
| The correct-code response is lost or an unrelated signed form is accepted | A lost-response variant records a possible attempt, returns `uncertain`, consumes the handle, and performs no signed GET. The successful variant loads the exact served signed link, with the original form hash and the rotated editor pair. |
| The subsequent save or activation applies to the wrong mailbox or account | The normal variant uses public SDK methods throughout the email change and new-mailbox activation. Independent Discuz and UCenter reads verify the exact address, UID, verification transition and unchanged bystander. |
| Another supported security setting opens the email editor or changes the wrong account | The current-credential and security-question variants follow the signed editor for the chosen operation. Separate installed native sign-ins prove the new credential or answer for the exact member and refuse the previous credential or an incorrect answer. |
| The SDK rejects a code length offered by the forum | The credential scenario configures a 40-digit code. The SDK preserves and submits the value from the message using the same numeric input as the default six-digit case. |
| A CAPTCHA changes the send into a challenge | The SDK recognizes the stock confirmation page, shows a same-origin account handoff and records zero deliveries and verification attempts. The user can complete the ordinary challenge in the browser. |

## Replay

Use the [stock lab prerequisites](native-credential-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/space-stock-lab/replay.sh
sh "$replay" "$archive" email-code > email-code-stock.json
TSDM_NATIVE_EMAIL_CODE_MODE=challenge sh "$replay" "$archive" email-code > email-code-challenge.json
TSDM_NATIVE_EMAIL_CODE_MODE=loss sh "$replay" "$archive" email-code > email-code-response-loss.json
TSDM_NATIVE_EMAIL_CODE_MODE=credential sh "$replay" "$archive" email-code > email-code-credential.json
TSDM_NATIVE_EMAIL_CODE_MODE=question sh "$replay" "$archive" email-code > email-code-question.json
sh "$replay" "$archive" mailbox > mailbox-regression.json
TSDM_NATIVE_CREDENTIAL_CHANGE=question sh "$replay" "$archive" credential > question-regression.json
sh "$replay" "$archive" credential > credential-regression.json
```

## Trade-offs

- The SDK rereads the account settings, method chooser and code form before each approved effect. Those requests let it compare the full form-supplied recipient and form hash while exposing only the masked address. Each attempt relies on the host's session continuity through the write.
- A review permits one send and one code submission. A new review can use a code already in the inbox. The SDK consumes the code form before dispatch and requires a newly approved attempt after an uncertain reply.
- A recognized stock CAPTCHA confirmation returns an ordinary browser handoff. The handoff replay proves that no mail was sent and no code was submitted. Completion of that interactive branch requires its own readback.
- The replay uses the stock English desktop forms, local PHP mail capture, and a short resend interval for the replacement mailbox. The fixture uses six-digit codes by default and a configured 40-digit code in the credential scenario. Localized and deployed layouts, external mail delivery and initial binding from an empty address require separate verification.

[send]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/misc/module/secemailseccode.php
[security]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/spacecp/account.php
