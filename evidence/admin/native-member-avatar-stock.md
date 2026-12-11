# Native ACP avatar reset on local UCenter

An installed SDK reads the exact member’s restriction and group editors and the same member’s middle-size avatar from the general editor. It refreshes both reviews, sends one approved Ban POST with only `clear[avatar]=avatar`, and checks the requested restriction, operator history and the reachable default. The static ACP frame qualifies the exact operator UID in the stock path and verifies the ordinary forum identity before granting access. The replay rejects a substituted UID in this frame. [SDK guide](../../docs/admin.md#native-acp-avatar-reset) · [Acceptance replay](../native-port/notice-cutoff/stock-lab/member-avatar-live-cases.mjs) · [Receipt](native-member-avatar-stock-receipt.json)

| Stock rendering | Store | Approved effect | Independent observation |
| --- | --- | --- | --- |
| Local file, server-selected default | SQL | Avatar reset at Normal Status | Flag cleared, six selected files gone, default reachable |
| Static path with lazy browser fallback | SQL | Timed posting restriction and avatar reset | Posting restriction verified by the SDK, flag cleared, six selected files gone, default reachable |
| UID loader with lazy browser fallback | Redis | Avatar reset at Normal Status | Flag cleared, six selected files gone, default reachable |

All three start with seeded valid JPEGs for ordinary and `real` avatars at small, middle and big sizes on the selected UID and an unrelated UID. After submission, six exact paths return 404 on an independent HTTP connection and six unrelated files retain their original SHA-256 values and remain reachable. A copied, wrong-member, missing-at-preflight, already-default, or reused review cannot send a reset. All three send zero TSDMApp requests. [Stock renderer][renderer] · [Lazy loading][lazy] · [UCenter deletion][uc] · [Native Ban handler][ban]

## Replay

Use the [stock lab prerequisites](native-session-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_NOTICE_ACK=1 TSDM_NATIVE_ACP_SDK_SESSION=1
TSDM_NATIVE_ACP_SDK_AVATAR=0 sh "$replay" "$archive" > avatar-local.json
TSDM_NATIVE_ACP_SDK_AVATAR=1 sh "$replay" "$archive" > avatar-static.json
TSDM_NATIVE_ACP_SDK_AVATAR=2 TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > avatar-lazy.json
TSDM_NATIVE_ACP_SDK_RESTRICTIONS=1 sh "$replay" "$archive" > restrictions-regression.json
node scripts/check-installed-admin.mjs "$archive"
npm run test:install -- "$archive"
```

## Trade-offs

- The SDK qualifies the middle-size route with served markup, status, content type and at most one exact same-origin redirect. Approval binds the member and asset route. The route can serve different image bytes before approval is used. The disposable observer verifies all six stored variants and `avatarstatus` outside the SDK. Standalone local UCenter has direct evidence. Remote UCenter, object storage, opaque dynamic bodies and deployed TSDM authorization remain open.
- The new static header mode requires an exact local stock path, an ordinary forum identity read, and the same host cookie binding as other ACP routes. This adds an identity read when the SDK qualifies the frame. The lab tests a mismatched path and the existing installed session suite covers the established layouts.
- Reset uses the stock Ban selector. A normal-state reset records stock Normal Status history. A combined restriction carries its separate approvals and can only report a verified combined result after both readbacks. Partial application and lost responses require a fresh review.
- The replay seeds genuine JPEGs directly in local fixture storage. This allows deterministic checks of every deletion path. User upload, CDN cache invalidation and production storage behavior require their own qualification.

[renderer]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/function/function_core.php#L555-L657
[lazy]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/static/js/common.js#L2316-L2334
[uc]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/uc/model/user.php#L229-L242
[ban]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/ban.php#L188-L241
