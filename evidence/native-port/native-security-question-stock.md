# Native security-question changes

The installed SDK opens the exact member's `security-question` settings, submits the approved current credential, and follows the signed native editor. It uses the offered question identifier and answer fields. A fresh jar with the selected question and supplied answer signs in and reads the same UID. An independent jar using an incorrect answer remains a guest. A second approved editor submission uses the offered zero value, then a fresh login without a question confirms it was cleared. [Account guide](../../docs/account.md) · [Stock acceptance cases](space-stock-lab/space-credential-cases.mjs) · [Receipt](native-security-question-stock-receipt.json)

The disposable HTTPS replay makes 26 SDK requests with zero TSDMApp use, including two separate verification POSTs and two separately approved setting changes. The observer retains evidence of each exact UID, the auth-cookie state and the guest refusal. No answer or token values are written to the receipt. The previous credential-replacement replay also passes against the same archive. [Stock question editor][form] · [Stock save handler][save] · [UCenter login][login]

## Replay

Use the [stock lab prerequisites](native-credential-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/space-stock-lab/replay.sh
TSDM_NATIVE_CREDENTIAL_CHANGE=question sh "$replay" "$archive" credential > question-stock.json
sh "$replay" "$archive" credential > credential-regression.json
```

The stock fixture uses the current-credential verification choice and one offered question. Exact sign-in outcomes prove the authentication effect without reading back secret answers. The test reuses the established native account transport and form parser. Other verification policies and deployed behavior need separate qualification.

[form]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/home/spacecp_account_security_chgquestion.php
[save]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/spacecp/account.php#L690-L741
[login]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/uc/control/user.php
