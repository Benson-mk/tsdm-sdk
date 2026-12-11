# Native ACP report rewards and notices

The stock report form can offer a configured signed credit value and a message. The handler associates the reward with the stored reporter and selected report ID, writes an `RPC` entry, and delivers a forum notice when a different member supplied the report. The SDK's resolved-list readback covers the report. A separate recipient session and independent storage reads qualify the other effects. [Stock report handler][handler] · [Stock report guide](native-reports-stock.md)

SQL and Redis each verified 25 SDK requests, one approved resolution POST, and zero TSDMApp attempts. UID 2 received exactly five units, one report-linked `RPC` entry, and the notice with the approved message. UID 3 received no notices or credit change. The no-reward report replay and the notice-enabled credit editor regression passed. [Receipt](native-report-reward-stock-receipt.json)

## Acceptance cases

| Failure to detect | Required observation |
| --- | --- |
| An out-of-range reward, an unapproved action or a copied report page causes a change | The approved amount must appear in the served form. Invalid or declined actions leave the credit, ledger, report and notice snapshots unchanged. |
| The request changes the wrong report, reporter or currency | The guarded trace records one approved POST with the exact report ID, reporter UID, offered amount and message. A fresh exact resolved row reports the same operator, amount and currency. |
| The reported result differs from the financial or notification effect | The independent observer checks the target balance delta and matching `RPC` entry, the stored report result, and the notice identity and content. The recipient's native quiet read and ordinary header confirm the delivered notice. The bystander has no new balance change, ledger entry or prompt. |
| Reusing a consumed offer repeats the credit or TSDMApp supplies a result | The consumed offer sends no write. All SDK requests use the native ACP and forum notice surfaces. |

## Replay

Use the [stock lab prerequisites](native-reports-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACP_SDK_SESSION=1 TSDM_NATIVE_NOTICE_ACK=1
export TSDM_NATIVE_ACP_SDK_REPORTS=1
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
TSDM_NATIVE_ACP_SDK_REPORT_REWARD=1 TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > report-reward-sql.json
TSDM_NATIVE_ACP_SDK_REPORT_REWARD=1 TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > report-reward-redis.json
TSDM_NATIVE_ACP_SDK_REPORT_REWARD=0 TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > report-regression.json
```

The fixture sets an ordinary report-credit range and exercises one positive reward and a message with an escaped ampersand. The credit change also triggers a stock group-upgrade notice, separately identified in storage. The replay verifies the optional notice from a recipient session using the forum-owned quiet-notice reader. The SDK's report result covers resolved-list observation. Negative rewards, separate message-only writes, deployed notice settings and concurrent report operators remain outside this replay.

[handler]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/module/report.php#L22-L47
