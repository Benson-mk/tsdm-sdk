# Direct verdicts from the stock Rejected Users list

On the pinned Discuz X5, the rejected account appears in **Rejected Users** with Approve, Reject and Delete controls. Each control opens a confirmation for the selected UID with `filter=1`. All three exact submissions return `Review failed, corresponding user not found`. SQL and Redis agree that the same rejected row remains listed, stays absent from the pending list, and retains the same validation, account and companion records. The stock requests contain no TSDMApp routes. [Replay](../native-port/notice-cutoff/stock-lab/modcp-registration-installed.mjs) · [Receipt](native-rejected-registration-verdicts-stock-receipt.json)

The rejected list reads `common_member_validate.status`. The verdict handler compares the filter with `common_member.status`. Rejecting from the pending queue sets the first status to `1` and leaves the second at `0`. The applicant can use the native profile form to send a revised application back to the pending queue, where an authorized moderator can review it. This requires the applicant’s participation. [ModCP source][modcp] · [Verified re-entry](native-registration-resubmission-stock.md)

ACP’s application-review form offers pending applications. Its cleanup workflow uses criteria such as submission count and age, and its Delete can remove the UCenter identity. A direct, exact moderator-only verdict on an ordinary rejected application still requires a deployed native contract with the intended permissions and account effects. [ACP review and cleanup][acp] · [Pending application selection][pending]

## Replay

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACCOUNT_CLEANUP_PATCH=0
export TSDM_NATIVE_STOCK_MODCP_REGISTRATION=1 TSDM_NATIVE_STOCK_REJECTED_VERDICTS=1
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > rejected-verdicts-sql.json
TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > rejected-verdicts-redis.json
```

The test uses the installed SDK for the initial pending-list rejection. It replays the marked-up rejected-list controls with a disposable moderator and applicant. Qualifying the stock error and checking storage adds an independent readback for each attempted verdict. The result characterizes the tested `member.status=0`, `validation.status=1` transition on stock Discuz. Customized TSDM behavior remains unverified.

[modcp]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/modcp/moderate.php#L19-L147
[acp]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/moderate/member.php
[pending]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/table/table_common_member_validate.php#L41-L46
