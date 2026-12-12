# Native post reporting through moderator resolution

An ordinary member opens the exact reply’s offered report form. The SDK binds the form to that member, board and post. After approval, it refreshes the thread and form and sends one native POST to `misc.php?mod=report`. Stock acknowledges the filing. An independent moderator reads the exact pending PID and the member’s submitted reason from the selected board. A second member reports the same floor, and the forum adds that reason to the existing pending row. The original reporter remains the resolution recipient. [SDK guide](../../docs/activity.md#file-and-verify-a-native-post-report) · [Stock form][form] · [Filing handler][file] · [Aggregation][table]

The moderator’s earlier review refuses dispatch after the second reason is added. A fresh review permits an explicitly approved message-only resolution of the same row. The moderator’s independent pending read shows the row absent. Database checks verify the resolution, delivery to the first reporter, preservation of the underlying posts and unrelated report, and absence of a report-credit change. [Moderator review](../moderator-queues/native-reports.md) · [Resolution handler][resolve] · [Replay](../native-port/notice-cutoff/stock-lab/native-report-roundtrip-installed.mjs) · [Receipt](native-report-roundtrip-stock-receipt.json)

| Fixture | SDK requests | Approved filings | Approved resolution | TSDMApp requests |
| --- | ---: | ---: | ---: | ---: |
| SQL | 32 | 2 | 1 | 0 |
| Redis | 32 | 2 | 1 | 0 |

The total includes the moderator panel login. Own-post reporting, copied and repeated forms, over-limit text, and a replaced session send no report POST. The replay substitutes a changed PID in a fresh form response and verifies the SDK stops before dispatch. The installed activity regression also accepts the archived generic report success dialog. Substituting unrelated text in that dialog produces an unknown outcome. [Pinned archived receipt](pins.json) · [Installed activity assertions](../../tests/install/activity.mjs)

## Replay

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACCOUNT_CLEANUP_PATCH=0
export TSDM_NATIVE_STOCK_REPORT_ROUNDTRIP=1
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > post-report-sql.json
TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > post-report-redis.json
npm run test:install -- "$archive"
TSDM_ACTIVITY_UPSTREAM=/path/to/pinned-tsdm_client node scripts/check-installed-activity.mjs "$archive"
TSDM_MODCP_UPSTREAM=/path/to/pinned-tsdm_client node scripts/check-installed-moderator-queues.mjs "$archive"
```

## Trade-offs

- Refreshing the source and form adds two reads per approved filing. The SDK refuses changed form fields and reasons, then uses the forum’s current session and token. The moderator’s separate refresh guards the currently displayed combined report. Both writes still rely on the server’s current state at dispatch.
- Stock omits the TID from the submitted form and stores a `findpost` target with `ptid=0`. The moderator row supplies the PID and leaves the TID unknown. In the replay, a separate request to the stock target returns a 301 with the exact TID and PID fragment, and another ordinary session reads that floor. This adds an independent request during verification. [Stock form][form] · [Stock post lookup][target]
- Only the moderator and independent storage reads establish the report’s persisted identity and resolution. A generic filing receipt qualifies only when its copy and window match the report operation. Stock aggregation preserves the first reporter as the resolution recipient. [Filing handler][file] · [Aggregation][table] · [Resolution handler][resolve]
- The replay uses the stock desktop post-report form, a disposable board and accounts, and a seeded unrelated report. It verifies authored post state and the stored report notice. Deployed markup and forms for targets other than posts require separate evidence.

[form]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/common/report.php#L5-L43
[file]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/misc/module/report.php#L14-L77
[table]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/table/table_common_report.php#L57-L65
[resolve]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/modcp/report.php#L14-L61
[target]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/redirect/findpost.php#L14-L98
