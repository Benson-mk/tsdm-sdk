# Native ModCP report reads and resolution

The installed SDK opens the native Moderator Control Panel, discovers the offered boards, and reads the selected board’s pending reports. It binds the reviewed row and its credit and message controls to the current session. After approval, it refreshes the board and row, submits the current forum form once, and rereads the board’s pending list. [SDK guide](../../docs/moderator-queues.md#native-report-resolution) · [Stock handler][handler] · [Stock form][template]

## Acceptance and evidence

| Check | Observation |
| --- | --- |
| Qualify the current viewer and board | An installed native dashboard and login establish the panel session. The unscoped selector shows the allowed board and refuses an unoffered one before requesting it. Two board pages contain exactly the expected 20 and three reports. The selected row matches its hidden reporter UID, profile link, and native target. [Panel wrapper][modcp] · [Pagination][pager] |
| Bind the exact selection and terms | The page provides discrete values and the displayed currency. A declined decision, a copied page and an unavailable amount send no request. A change to the stored reason between review and preflight leaves the report pending and dispatches no effect. Fresh review makes the revised reason visible. [Stock form][template] · [Report query][table] |
| Submit once using the live form | The guarded transport receives one approved POST with one exact report ID and reporter, the current form hash, and only the selected credit and message fields. Reuse of the consumed page dispatches nothing. The SDK qualifies the stock success notice and observes the report absent from both native pages. [Resolution handler][handler] · [Receipt renderer][receipt] |
| Confirm and attribute the fixture effects | Independent database reads isolate the selected report update, the reporter’s balance and ledger effects, and the delivered notice. The other 47 report rows, other balances, and bystander notice inbox survive unchanged. The reporter first sees the ordinary unread header, then the exact notice through a native SDK page open in a separate session. The positive and negative credit changes each trigger a separate stock system notice in this fixture. [Notice page][notice] · [Replay receipt](native-modcp-reports-stock-receipt.json) |

## Replay

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay). The report and recipient use stock forum handlers. Redis runs use the lab’s existing configuration, and the replay makes no calls to the quiet notice extension.

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
export TSDM_NATIVE_STOCK_MODCP_REPORTS=1
TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > modcp-positive-sql.json
TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > modcp-positive-redis.json
TSDM_NATIVE_STOCK_MODCP_REPORT_VARIANT=negative TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > modcp-negative-sql.json
TSDM_NATIVE_STOCK_MODCP_REPORT_VARIANT=negative TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > modcp-negative-redis.json
TSDM_NATIVE_STOCK_MODCP_REPORT_VARIANT=message TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > modcp-message-sql.json
TSDM_NATIVE_STOCK_MODCP_REPORT_VARIANT=message TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > modcp-message-redis.json
unset TSDM_NATIVE_STOCK_MODCP_REPORTS
TSDM_NATIVE_ACP_SDK_SESSION=1 TSDM_NATIVE_ACP_SDK_REPORTS=1 TSDM_NATIVE_ACP_SDK_REPORT_REWARD=1 TSDM_NATIVE_NOTICE_ACK=1 sh "$replay" "$archive" > acp-regression.json
node scripts/check-installed-moderator-queues.mjs "$archive"
npm run test:install -- "$archive"
```

Set `TSDM_MODCP_UPSTREAM` to the [pinned Flutter source archive][flutter] to enable two additional localization cases. The installed test verifies both fixture hashes. The stock replay verifies the source files against [the manifest](../native-port/notice-cutoff/stock-lab/modcp-reports.stock.sha256). The previous archive fails at the initial report read because the transport catches its App representation request.

## Scope and trade-offs

- The explicit native option preserves the existing default representation. Native discovery and preflight each read the board selector. That extra request checks the forum's currently offered scope before using a board URL.
- The SDK qualifies the stock desktop form at its default page size and recognizes the pinned English and Simplified Chinese captions. It exposes the displayed currency and discrete values. Its target projection retains an exact PID when the forum supplies `ptid=0` and leaves the TID unknown. [Report producer][producer]
- Refresh checks the reviewed row immediately before posting. The forum can still change state between the refresh and write. The single-use page consumes the review before the asynchronous checks, so a failed preflight requires a fresh read and choice.
- Readback scans at most as many pages as the member reviewed. The known receipt and complete observed pending list establish `pending: "absent"`. A larger or shifting list or lost response leaves the result uncertain. The result carries pending state. Credit attribution and recipient delivery use separate evidence, and concurrent operation attribution remains open.
- The replay chooses the ordinary recipient page so it can verify delivery through the stock forum. That deliberate open also acknowledges the fixture inbox. It checks the unread header first and records the changed unread flags.
- ModCP resolves reports within its board scope. Physical record deletion uses the separate [native administrator report workflow](../admin/native-reports-stock.md). Deployment-specific permissions, custom HTML and concurrent writes require separate evidence.

[modcp]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/forum/modcp.php#L15-L69
[template]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/forum/modcp_report.php#L2-L64
[pager]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/helper/helper_page.php#L74-L124
[producer]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/misc/module/report.php#L15-L56
[table]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/table/table_common_report.php#L49-L62
[handler]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/modcp/report.php#L14-L77
[receipt]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/common/showmessage.php#L22-L36
[notice]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/space/notice.php#L63-L108
[flutter]: https://github.com/Carinoasd/tsdm_client/tree/02df67e39ded906def5b868e8f8311ba735b316c/test/data/tsdmapp_390
