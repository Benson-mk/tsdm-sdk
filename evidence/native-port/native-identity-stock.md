# Native session identity, sign-in and logout

The installed SDK reads the exact session through `readIdentity({ representation: "native" })` on the ordinary settings page. The stock replay begins as a guest, reads the native login form, submits one approved credential POST, confirms the exact UID in settings, follows the signed logout link for that member and obtains a fresh guest readback. The independent same-member jar remains signed in. The SDK trace has nine requests with zero TSDMApp use. [Account guide](../../docs/account.md) · [Stock acceptance cases](space-stock-lab/space-identity-cases.mjs) · [Replay receipt](native-identity-stock-receipt.json)

The stock request logger permits one HTTPS forum origin and only its ordinary login and settings destinations. It checks that role and method agree with the effect flag and requires the logout route to carry the offered token. A copied login form sends no request. A wrong UID triggers a settings read and returns before logout. A repeat against a proven guest reports `already-guest`. The transport and receipt omit the credential and token values.

## Replay

Use Node 26, Docker Compose, OpenSSL and Discuz X5 `e5ccfa4cb134981ed7de1f7c0cd8f455224e213c`.

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/space-stock-lab/replay.sh
sh "$replay" "$archive" identity > identity-stock.json
TSDM_NATIVE_REGISTRATION_SCHEMA=stock sh "$replay" "$archive" registration > registration-stock.json
TSDM_NATIVE_REGISTRATION_SCHEMA=default sh "$replay" "$archive" registration > registration-default.json
node scripts/check-installed-account.mjs "$archive" /path/to/pinned/flutter/test/data
npm run test:install -- "$archive"
```

## Trade-offs

- Native mode requires explicit selection and qualifies the current settings response for guest or UID. The host compares the login callback and fresh UID before adopting the provisional jar. Capability flags still have their separate App contract.
- Native logout takes the exact action from the current authenticated header and confirms the guest state through a separate GET. Extra or foreign action fields refuse dispatch. Site-specific header templates and sign-in challenges need separately qualified forms or browser completion. [Stock header][header] · [Stock logout][logout]
- The HTTPS integration uses the ordinary configured account with a separate disposable jar as an observer. The packaged account tests also cover the qualified image handoff, challenge evidence and wrong UID through controlled responses. Deployment-specific account and challenge handling remains open.

[header]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/common/header_userstatus.php
[logout]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/class_member.php#L326
