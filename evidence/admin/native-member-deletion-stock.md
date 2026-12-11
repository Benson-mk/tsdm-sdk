# Native ACP member deletion

The package uses the ordinary X5 ACP Members Search and Clean forms to remove an exact set of one to 50 member UIDs. It confirms the UID and displayed username from each selectable result, prepares the stock confirmation, and exposes the UCenter inclusion choice before approval. It refreshes the same members and confirmation before its one final deletion POST. A stock success count and a fresh exact-UID absence response from the member dispatcher are both required. [SDK guide](../../docs/admin.md#native-acp-member-deletion) · [Stock search][search] · [Stock Clean][clean] · [Member dispatcher][members]

The disposable replays cover a single member in SQL and Redis and two members in one SQL submission. SQL and the UCenter client independently verify removal of the targeted accounts and the presence of the unaffected accounts. Independent notice reads check the surviving members. The traces also cover invalid and duplicate UIDs, the acting member, disabled and mismatched controls, changed confirmation, copied approval, refusal of mandatory UCenter inclusion, refusal to submit, and consumption of the approved preview. [Replay cases](../native-port/notice-cutoff/stock-lab/member-clean-sdk-cases.mjs) · [Receipt](native-member-deletion-stock-receipt.json)

## Replay

Use the prerequisites and stock Discuz pin in [the session replay](native-session-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
node scripts/check-installed-admin.mjs "$archive"
npm run test:install -- "$archive"
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_NOTICE_ACK=1
export TSDM_NATIVE_ACP_SDK_SESSION=1 TSDM_NATIVE_ACP_SDK_DELETE=1
sh "$replay" "$archive" > delete-single-sql.json
TSDM_NATIVE_ACP_SDK_DELETE_MULTIPLE=1 sh "$replay" "$archive" > delete-two-sql.json
TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > delete-single-redis.json
```

The preceding Ban → Others operation in these replays uses the stock form directly. The SDK deletion trace starts with the native session and qualifies its own search, confirmation and readback. The bench guards its SDK requests against TSDMApp routing and negotiation. [Bench adapter](../native-port/notice-cutoff/stock-lab/account-cleanup-stock.mjs)

## Trade-offs

- Exact UID selection limits each operation to one stock result page. It uses the X5 English confirmation and a narrow form envelope. Search-wide selection, optional extra post deletion, and stock loading continuations have separate contracts.
- The fresh search and confirmation add requests and detect changed terms before dispatch. Stock can still change state after those reads. An uncertain final response consumes the preview and needs independent reconciliation.
- The SDK qualifies forum absence through an exact UID lookup that can include archive storage when configured. The replay has member splitting disabled. Archive-transition races, cross-store deployments and complete cascading effects need their own evidence. [Stock dispatcher][members] · [Removal cascade][cascade]
- The SDK reports UCenter inclusion as a request. The stock Clean handler ignores the UCenter result. The disposable fixture verifies standalone UCenter separately. Optional remote UCenter, its protected users, and production TSDM deployment remain open. [Stock invocation][clean] · [UCenter handler][uc]

[search]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/search.php
[clean]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/clean.php
[members]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/module/members.php
[cascade]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/function/function_delete.php
[uc]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/uc/model/user.php
