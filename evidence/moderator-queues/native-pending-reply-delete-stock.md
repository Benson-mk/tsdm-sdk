# Native ModCP pending reply Delete

The installed SDK reads the exact pending reply on the reviewed board, refreshes the preview, and opens the served Delete form for slot `0`. It sends one confirmed verdict with the optional Mute, Clear Posts, and Violation Record controls unchecked. A fresh pending list confirms the selected PID left the queue. A declined or changed review sends no verdict. Both board policies were verified on SQL and Redis with zero TSDMApp requests. [Stock list][queue] · [Stock form][form] · [Replay](../native-port/notice-cutoff/stock-lab/modcp-pending-reply-installed.mjs)

| Fixture board policy | Observed effect |
| --- | --- |
| Recycle enabled | Thirteen SDK requests per run. A fresh exact post-bin read shows the selected PID, parent TID, and author UID in slot `0`. Independent storage confirms `invisible = -5` and removal of the pending marker. |
| Recycle disabled | Eleven SDK requests per run. Independent storage confirms physical removal of the selected post and its pending marker. |

Both cases preserve the parent row, public opener, visible sibling, and unselected pending reply. The ordinary thread still hides the selected reply’s content. The recorded `delete` form is the same in both runs. The stock handler chooses the effect from its board permission and recycle policy. This replay holds each policy stable for the duration of a fresh panel session. A recycle-only guarantee under changing board policy remains open. [Stock handler][handler] · [Board policy cache][cache] · [Receipt](native-pending-reply-delete-stock-receipt.json)

## Replay

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACCOUNT_CLEANUP_PATCH=0
export TSDM_NATIVE_STOCK_MODCP_PENDING_REPLY=1
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
for verdict in delete-recycle delete-remove; do
  for redis in 0 1; do
    TSDM_NATIVE_STOCK_MODCP_REPLY_VERDICT="$verdict" TSDM_NATIVE_NOTICE_REDIS="$redis" \
      sh "$replay" "$archive" > "pending-reply-$verdict-$redis.json"
  done
done
TSDM_NATIVE_STOCK_MODCP_REPLY_VERDICT=ignore TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > ignore-regression.json
TSDM_NATIVE_STOCK_MODCP_REPLY_VERDICT=validate TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > approval-regression.json
```

The fixture assigns a single policy before ModCP login and checks the stored setting again around the approved verdict. The recycle path adds exact bin reads alongside the list and storage checks. Separate forums make the permanent-removal trial disposable and keep its effects independent of the recycle trial. Split post tables, deployed board permissions, and secondary notification or credit effects need separate evidence.

[queue]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/forum/modcp_moderate.php#L105-L145
[form]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/forum/modcp_moderate_float.php#L16-L43
[handler]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/modcp/moderate.php#L235-L295
[cache]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/module/modcp.php#L40-L74
