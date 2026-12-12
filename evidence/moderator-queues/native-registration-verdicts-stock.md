# Native ModCP registration verdicts

The installed SDK reads **Users Pending Review** with `readQueue("members", "0", 1, { representation: "native" })`. It verifies the returned applicant UID, displayed name and application message. Each approved action refreshes the same row, opens its offered confirmation, submits one exact verdict, and rereads the pending list. Declined, copied and modified reviews send no verdict. The fixture’s freeze-only row offers approval and rejection. An attempted Delete for that row is refused before a request. [Stock list][queue] · [Stock verdict handler][handler] · [Replay](../native-port/notice-cutoff/stock-lab/modcp-registration-installed.mjs)

| Native choice | Independent result |
| --- | --- |
| Approve (`validate`) | The exact applicant moves from group `8` to the configured active group, and the validation row disappears. A fresh ordinary login reaches settings with the same UID. |
| Reject (`ignore`) | The exact application moves to **Rejected Users** with the chosen remark and moderator. The member stays in group `8`. The applicant signs in and reads the escaped remark and offered resubmission form in ordinary profile settings. |
| Delete (`delete`) | The exact local applicant, validation, profile, member counts, status, home and forum fields, and linked account row disappear. An independent ordinary member sees the missing user profile. The corresponding UCenter identity is still present. |

Both SQL and Redis recorded 23 SDK requests and three approved verdicts. The two unselected applicants, including the freeze-only row, were preserved. The three exact submissions omit the optional email checkbox. No tests send TSDMApp requests. [Applicant profile][profile] · [Local member deletion][delete] · [Receipt](native-registration-verdicts-stock-receipt.json)

## Replay

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACCOUNT_CLEANUP_PATCH=0
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
TSDM_NATIVE_STOCK_MODCP_REGISTRATION=1 TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > registration-verdicts-sql.json
TSDM_NATIVE_STOCK_MODCP_REGISTRATION=1 TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > registration-verdicts-redis.json
TSDM_NATIVE_STOCK_MODCP_PENDING_REPLY=1 TSDM_NATIVE_STOCK_MODCP_REPLY_VERDICT=delete-recycle \
  TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > reply-delete-regression.json
```

The fixture creates disposable UCenter identities and supplies each profile’s required JSON field in the seed. It exercises moderator verdicts and real applicant sign-in independently of initial signup. The rejected list reads validation status, while the verdict handler checks member status. The receipt records the two statuses separately. The [direct rejected-list controls](native-rejected-registration-verdicts-stock.md) return a refusal for the ordinary rejected account in both SQL and Redis. The applicant can resubmit from [native profile settings](native-registration-resubmission-stock.md), followed by an ordinary pending-queue review. Local deletion uses its own profile and storage proof before any possible login or reactivation. A full UCenter account removal is a separate workflow. [Stock verdict handler][handler] · [Resubmission][resubmit]

[queue]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/forum/modcp_moderate.php#L152-L222
[handler]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/modcp/moderate.php#L19-L147
[profile]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/home/spacecp_profile.php#L6-L28
[delete]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/table/table_common_member.php#L331-L344
[resubmit]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/member/module/regverify.php#L15-L26
