# Native ModCP pending thread approval

The installed SDK opens the native Moderator Control Panel, reads the exact pending board, and finds the selected thread on the second page. It refreshes that page before opening the native confirmation. It compares the selected row’s author, title, submitted content, and offered action. A changed row refuses approval before the confirmation or effect request. [SDK guide](../../docs/moderator-queues.md#native-pending-queues) · [Stock queue template][queue] · [Stock confirmation][form]

Both SQL and Redis verified 11 SDK requests and zero TSDMApp requests. The stale content change and the declined, copied, and consumed pages sent no write. After the revised row was reviewed, one approved native form POST passed the exact thread. The receipt and fresh pending scope agreed. An independent member session then saw the exact opener. Storage confirmed the selected thread and opener moved to visible state, and the ten unselected queue rows and their posts retained their pending state. [Stock publication handler][handler] · [Installed replay](../native-port/notice-cutoff/stock-lab/modcp-pending-thread-installed.mjs) · [Receipt](native-pending-thread-stock-receipt.json)

## Replay

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
TSDM_NATIVE_STOCK_MODCP_PENDING_THREAD=1 TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > pending-thread-sql.json
TSDM_NATIVE_STOCK_MODCP_PENDING_THREAD=1 TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > pending-thread-redis.json
node scripts/check-installed-moderator-queues.mjs "$archive"
npm run test:install -- "$archive"
```

## Scope and trade-offs

- Explicit native mode supplies the desktop queue and confirmation path. The current review adds a fresh read and treats changes to displayed content or the offered action as a new decision. Concurrent changes after that read can still occur. Stock handles the definitive scope and permission checks.
- The SDK consumes the reviewed page as soon as the approved attempt starts. It keeps optional confirmation actions unchecked. It requires the known XML acknowledgment and a complete observed pending list before reporting the selected ID as completed. A lost response or unexamined continuation leaves the effect uncertain.
- The stock replay exercises thread approval for a founder’s board, a primary thread with a base-table opener, and an independent ordinary member’s read. Reply and registration form paths have installed fixture coverage. Their stock effects, alternate verdicts, attachments, secondary credit or notice effects and deployed permissions need their own evidence.

[queue]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/forum/modcp_moderate.php#L42-L145
[form]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/forum/modcp_moderate_float.php#L5-L57
[handler]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/modcp/moderate.php#L535-L588
