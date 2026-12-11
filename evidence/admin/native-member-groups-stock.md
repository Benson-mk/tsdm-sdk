# Native ACP member group edits

The installed SDK reads the exact member’s group editor and optionally qualifies administrator roles in the separate ACP catalogue. To change a member, it refreshes the member and authorization, validates dated terms against the signed-in forum clock, and submits the native form. It verifies the primary group, role, and full extended membership and expiry state through a fresh editor. The result uses the selected stock calendar dates. [SDK guide](../../docs/admin.md#native-acp-member-groups) · [Stock group form and handler][group] · [Fixed role catalogue][catalogue]

In the SQL and Redis replays, the exact member moved into a custom fixed-role group with a timed primary term and an earlier extended-group expiry. The stored role, timezone-based timestamps, earlier aggregate expiry, and one requested notification were observed independently. The next edit selected a discretionary group with no related administrator role, cleared expiry, and retained one extended group. The final edit restored the original group and cleared the extended list. The equivalent repeat required no POST. Unrelated accounts were preserved. The member’s native inbox and header independently confirmed the resulting visible prompt state. [Acceptance replay](../native-port/notice-cutoff/stock-lab/member-groups-live-cases.mjs) · [Replay receipt](native-member-groups-stock-receipt.json)

Declining approval, copying an editor, choosing an unqualified fixed role, and preparing a past main expiry left the observed records intact. Both storage runs passed without App requests.

## Replay

Use the [stock lab prerequisites](native-session-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_NOTICE_ACK=1 TSDM_NATIVE_ACP_SDK_SESSION=1
TSDM_NATIVE_ACP_SDK_GROUPS=1 sh "$replay" "$archive" > groups-sql.json
TSDM_NATIVE_ACP_SDK_GROUPS=1 TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > groups-redis.json
TSDM_NATIVE_ACP_SDK_COMBINED=post sh "$replay" "$archive" > combined-regression.json
node scripts/check-installed-admin.mjs "$archive"
npm run test:install -- "$archive"
```

## Trade-offs

- Fixed-role edits add a read of the operator-authorized catalogue and refresh it before writing. A role missing from the catalogue stays unavailable for assignment.
- Timed writes use an independent same-member forum page to qualify its local day and an integral timezone offset. The SDK proof uses calendar-day precision. The disposable observer verifies exact stored timestamps and the earlier aggregate expiry under the fixture’s configured timezone.
- Extended memberships are a full replacement of the currently supported submitted fields. The SDK follows the stock storage limit and returns uncertainty on an unverified receipt. Custom or hidden membership state and deployed TSDM permissions need separate qualification.
- The group-specific package reuses the ordinary forum clock parser and native ACP editor envelope. The stock replay seeds catalogue-backed disposable roles and checks notifications using the existing native notice extension.

[group]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/group.php
[catalogue]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/admingroup/list.php
