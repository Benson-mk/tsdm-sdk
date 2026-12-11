# Native email-first registration on Discuz X5

The installed SDK reads the ordinary guest form, sends one approved email request, and opens the HTTPS continuation from the captured email. With the fixture default below, one approved native creation POST returns the new member and an independent settings GET confirms the same UID. Separate forum and UCenter reads verify the exact mailbox, verified-email flag, profile row and member extension rows. No request in either registration replay used TSDMApp. [Account guide](../../docs/account.md#request-a-registration-email) · [Stock acceptance cases](space-stock-lab/space-registration-cases.mjs) · [Replay receipt](native-registration-stock-receipt.json)

| Disposable MariaDB case | Installed SDK observation | Independent storage observation |
| --- | --- | --- |
| Unmodified profile schema | The fourth request returned HTTP 503 with a database error. The SDK reported `uncertain` and rejected reuse of the submitted form. | The base member and UCenter records existed. The profile, forum extension and Home extension rows were absent. The provisional jar stayed signed out. |
| Fixture-only default of `{}` on `common_member_profile.fields` | The fourth request returned HTTP 200. The fifth request read the ordinary settings page and the SDK returned `registration-created`. | The verified mailbox and complete fixture member records agreed with the fresh UID readback. |

Both runs captured one message in a local PHP sendmail spool, with an ordinary HTTPS link addressed to the exact fixture mailbox, including its literal `+`. Declined approval, copied forms, a foreign continuation and reuse of a consumed submission caused no extra requests. The installed account checks also cover stock-shaped verification image controls, review messages and changed session continuity through controlled responses. [Stock registration dispatch][reg] · [Profile insert order][storage] · [Stock profile schema][schema]

## Replay

Use Node 26, Docker Compose, OpenSSL and Discuz X5 `e5ccfa4cb134981ed7de1f7c0cd8f455224e213c`.

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/space-stock-lab/replay.sh
TSDM_NATIVE_REGISTRATION_SCHEMA=stock sh "$replay" "$archive" registration > registration-stock.json
TSDM_NATIVE_REGISTRATION_SCHEMA=default sh "$replay" "$archive" registration > registration-default.json
sh "$replay" "$archive" follow > space-follow-regression.json
node scripts/check-installed-account.mjs "$archive" /path/to/pinned/flutter/test/data
npm run test:install -- "$archive"
```

## Trade-offs

- The two-step flow shares a provisional jar, requires the original form for each submission, and checks the native callback and a fresh settings page. The extra identity read qualifies adoption. A lost or ambiguous response consumes the form because stock can create partial member state before returning an error.
- The localhost lab captures the actual stock message at PHP's sendmail interface. The fixture has a same-origin HTTPS configuration and uses the ordinary desktop email flow. Public-mail delivery, production CAPTCHA or other challenges, registration review, and extra profile controls need their own evidence. The SDK gives a browser destination for layouts beyond the qualified controls.
- The positive database replay adds a default only to the fixture. The comparison exposes the stock partial write with its original schema. The deployed database still needs qualification independent of the client. A profile default also affects the separate stock ACP reset path. [Stock ACP profile reset][profile-reset]

[reg]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/class_member.php
[storage]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/table/table_common_member.php#L359-L409
[schema]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/install/sql/sql_install.php#L1000-L1058
[profile-reset]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/ban.php#L383-L388
