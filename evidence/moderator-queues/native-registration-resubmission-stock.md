# Native registration resubmission and re-review

The installed SDK reads the exact signed-in applicant’s desktop profile settings with `openNativeRegistrationResubmission(memberId)`. The returned form includes the administrator’s remark and the visible field and submit captions. On approval, `submitNativeRegistrationResubmission(form, message, true)` rereads the same review, checks the native action and token, and submits one browser-form POST to `member.php?mod=regverify`. Its acknowledgement requires the stock success message and the same member's native profile continuation. [SDK guide](../../docs/account.md#resubmit-a-rejected-registration) · [Stock profile form][profile] · [Stock submission][submit]

The independent moderator reads the revised application in **Users Pending Review**. The fixture verifies that the exact member stays in group `8` during re-entry, the validation status changes from `1` to `0`, the application counter increases by one, and the timestamp advances. One separately approved moderator verdict activates that member and removes the validation row. A new ordinary login and profile read identify the same UID after activation. All other seeded member and UCenter records match their expected state. [Stock moderator handler][moderation] · [Installed replay](../native-port/notice-cutoff/stock-lab/modcp-registration-installed.mjs) · [Receipt](native-registration-resubmission-stock-receipt.json)

| Fixture | Applicant POST | Moderator approval after re-entry | TSDMApp requests |
| --- | ---: | ---: | ---: |
| SQL | 1 | 1 | 0 |
| Redis | 1 | 1 | 0 |

A wrong member, declined or copied review, multiline input, replacement session, changed remark, unqualified action, and duplicate or concurrent approval each send zero applicant POSTs. The case with the changed action substitutes a modified form response for the test. The changed remark is persisted in the fixture before the SDK rereads it.

## Replay

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACCOUNT_CLEANUP_PATCH=0
export TSDM_NATIVE_STOCK_MODCP_REGISTRATION=1 TSDM_NATIVE_STOCK_REGISTRATION_REENTRY=1
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > registration-resubmission-sql.json
TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > registration-resubmission-redis.json
npm run test:install -- "$archive"
node scripts/check-installed-account.mjs "$archive" /path/to/tsdm_client/test/data
node scripts/check-installed-moderator-queues.mjs "$archive" /path/to/tsdm_client/test/data
```

## Trade-offs

- Fresh form comparison adds one profile GET per approved attempt. The caller must open a new review after a stale or attempted submission. The single-client in-flight check prevents overlapping approved resubmissions for the same session. Separate clients and direct browser requests still rely on the forum’s validation-state check.
- The SDK reports the native acknowledgement. It takes an authorized moderator’s queue read to confirm the revised application is pending. The applicant’s missing form alone can have several causes. Ambiguous replies leave an uncertain outcome and are never retried automatically by the SDK.
- Qualification uses the stock desktop form layout and English receipt. Deployed TSDM markup, localized receipts, and touch templates remain unverified. The lab seeds rejected and pending states through disposable UCenter identities and the stock pending-queue verdict. It exercises re-entry separately from initial sign-up.
- The SDK preserves the moderator’s visible queue text. Stock escapes the application on storage and again in the queue, so the displayed text includes entity spellings. The trace verifies the raw submitted message and the resulting stored and displayed values independently. [Stock queue rendering][moderation]

[profile]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/home/spacecp_profile.php#L6-L28
[submit]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/member/module/regverify.php#L15-L26
[moderation]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/modcp/moderate.php#L19-L147
