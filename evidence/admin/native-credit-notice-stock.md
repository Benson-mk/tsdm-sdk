# Native ACP credit change with a notice

The stock per-member credit editor exposes a reason and a notice choice. Its write updates the selected balance and passes the reason and new values to the forum system notice writer when a balance changed. The installed SDK's `native-credits-verified` result covers the balance. A separate recipient session and independent storage reads qualify notice delivery in this replay. [Stock credit handler][credit] · [Stock notice text][notice] · [Credit editor guide](../../docs/admin.md#native-acp-single-member-credit-edit)

SQL and Redis each verified 28 SDK requests and zero TSDMApp attempts. One approved POST delivered the selected credit notice and a separate group-upgrade notice to UID 2. The recipient's native read and header confirmed two unseen notices and zero PM prompts. UID 3 showed zero on both counters. The no-notice regression passed. [Receipt](native-credit-notice-stock-receipt.json)

## Acceptance cases

| Failure to detect | Required observation |
| --- | --- |
| A declined approval or a balance no-op sends a notice | The installed SDK declines without a request and handles the no-op without a credit POST. Stored balances, notice rows, and prompt counts stay at baseline. |
| An approved request uses the wrong member, applies the wrong value, changes another currency, or omits the notice reason | The HTTPS trace carries exactly the selected value, checked notice option, and reviewed reason in one POST to the exact UID. Fresh ACP readback and independent storage agree. |
| The edit succeeds but the recipient cannot see its notice, or a bystander receives an effect | Direct storage records one `changecredits` system notice for the selected UID with the intended reason and value. The recipient's native quiet poll confirms the exact ID and content, and the ordinary header exposes the new count. Bystander balances, notice results and prompt counts remain unchanged. |
| Credit-driven membership recalculation also sends a notice | The fixture crosses a native group boundary. A separately typed `changeusergroup` notice reaches the same recipient. The replay verifies both IDs and both prompt increments. [Stock group recalculation][group] |
| Retrying the same approved form repeats the write, or the transport tries TSDMApp | The attempted page is consumed. The trace shows no repeated credit POST and zero TSDMApp attempts across both session types. |

## Replay

Use the [stock lab prerequisites](native-credit-set-stock.md#reproduction).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACP_SDK_SESSION=1 TSDM_NATIVE_NOTICE_ACK=1
export TSDM_NATIVE_ACP_SDK_CREDIT_SET=1
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
TSDM_NATIVE_ACP_SDK_CREDIT_SET_NOTICE=1 TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > credit-notice-sql.json
TSDM_NATIVE_ACP_SDK_CREDIT_SET_NOTICE=1 TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > credit-notice-redis.json
TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > credit-regression.json
```

The replay uses the ordinary ACP credit writer and the forum-owned quiet-notice reader. The replay verifies delivery in the recipient's separate session and storage. The production SDK still reports the directly observed credit change. Deployed notice settings, opt-outs, optional email delivery, and the batch reward notification continuation require separate qualification.

[credit]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/credit.php
[group]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/class_credit.php#L433-L494
[notice]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/i18n/EN/lang_notification.php#L199
