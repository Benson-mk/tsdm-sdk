# Native account credential change

The installed SDK reads the exact member's account page, opens the native verification choice, and submits the reviewed current credential. It follows the signed continuation and sends one approved change with the new and confirmation fields supplied by the editor. The stock handler rotates both the ID and signature between the verification link and the served form. The SDK qualifies that rotation under the same form hash, operation and session. The continuation GET has `effect: true` because stock clears the previous authorization state. [Account guide](../../docs/account.md) · [Stock acceptance cases](space-stock-lab/space-credential-cases.mjs) · [Receipt](native-credential-stock-receipt.json)

The native handler acknowledged the change, and two independent login jars established the effect. The replacement signed in as the exact member with a fresh settings UID and auth cookie. The original credential was refused and its jar remained a guest. Wrong UID and copied or consumed form handles sent no credential effect. The replay made 16 SDK requests, including exactly one current-credential verification POST and one change POST, with zero TSDMApp requests. [Native handler][handler] · [Stock editor form][form] · [Stock token issuance][token]

## Replay

Use Node 26, Docker Compose, OpenSSL and Discuz X5 `e5ccfa4cb134981ed7de1f7c0cd8f455224e213c`.

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/space-stock-lab/replay.sh
sh "$replay" "$archive" credential > credential-stock.json
sh "$replay" "$archive" identity > identity-regression.json
TSDM_NATIVE_REGISTRATION_SCHEMA=stock sh "$replay" "$archive" registration > registration-stock.json
TSDM_NATIVE_REGISTRATION_SCHEMA=default sh "$replay" "$archive" registration > registration-default.json
node scripts/check-installed-account.mjs "$archive" /path/to/pinned/flutter/test/data
npm run test:install -- "$archive"
```

## Trade-offs

- The explicit native mode carries through the full signed continuation. The SDK accepts the stock rotated pair only when both values rotate, match the stock format and keep the original form hash. Submitted verification and change handles are single use. The effect flag allows the transport to guard the stock continuation as a session mutation.
- `changed` records the forum's localized success response. The replay uses two independent native logins to prove the effect without exposing fixture credentials in the receipt. Site-specific security methods continue through the qualified browser handoff.
- This stock replay enables the current-credential verification choice and exercises the replacement credential on an existing, disposable account. The installed controlled tests also verify native request formatting for email and the account question. Production credential behavior, stored email, stored question and verification-code continuations need their own evidence.

[handler]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/spacecp/account.php#L453-L523
[form]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/home/spacecp_account_security_chgpassword.php
[token]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/spacecp/account.php#L802-L817
