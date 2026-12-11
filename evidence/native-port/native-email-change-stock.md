# Native email address change

The installed SDK reads the exact member's settings, submits the approved current credential, and follows the signed email editor. It sends one approved email change through the offered form. A fresh settings request identifies the same member. Independent fixture reads confirm the replacement address in the exact forum and UCenter records, a cleared forum verification flag, and an unchanged bystander. The trace contains nine SDK requests and zero TSDMApp requests. [Account guide](../../docs/account.md) · [Stock acceptance cases](space-stock-lab/space-credential-cases.mjs) · [Receipt](native-email-change-stock-receipt.json)

The replay uses the stock current-credential option and the same public SDK methods used for the other account changes. Direct storage reads prove persistence and the verification flag independently of the change acknowledgement. The fixture accepts an address with a plus sign. Mailbox verification, alternate security methods, and deployed behavior have separate acceptance criteria. [Stock save handler][save] · [Stock email editor][form] · [UCenter email validation][ucenter]

## Replay

Use the [stock lab prerequisites](native-credential-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/space-stock-lab/replay.sh
TSDM_NATIVE_CREDENTIAL_CHANGE=email sh "$replay" "$archive" credential > email-change-stock.json
TSDM_NATIVE_CREDENTIAL_CHANGE=question sh "$replay" "$archive" credential > question-regression.json
sh "$replay" "$archive" credential > credential-regression.json
```

[save]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/spacecp/account.php#L531-L567
[form]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/home/spacecp_account_security_chgemail.php
[ucenter]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/uc/model/user.php#L110-L112
