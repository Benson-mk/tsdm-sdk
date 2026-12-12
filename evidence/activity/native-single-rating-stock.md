# Native single-post ratings and ledger readback

The installed SDK reads the exact opening or reply from the desktop thread, verifies the receiving account, and follows the offered Discuz rating control. `prepareActivity` in native mode returns the two signed credit ranges, daily allowances, a possible rater debit, and the forum’s notification policy. `submitActivity` refreshes the same post and form before sending the approved rating. Both stock acknowledgements point back to the exact floor. An independent account reads each post’s native rating ledger with `readActivity` in native mode. [SDK guide](../../docs/activity.md#rate-a-single-post-through-the-native-forum) · [Stock desktop controls][thread] · [Rating form][form] · [Ledger][ledger]

| Approved rating | Independent storage and readback |
| --- | --- |
| Reply with author notification off | Two rows by the exact rater add four Money points and subtract three Reputation stars. The recipient’s balances and reply counters change, the rater loses four Money points, and the exact `PRC` and `RSC` logs persist. Another rater’s row survives and the reply’s author receives no rating notice. |
| Opening post with mandatory notice | One row by the same rater adds two Reputation stars. The exact recipient balance, opening-post counter, thread rating flag and `PRC` record change. The stored notice names the exact author, rater, floor and reason. The reply’s ledger and the unrated sibling remain as expected. |

SQL and Redis each used 19 SDK requests, including exactly two approved POSTs and zero TSDMApp requests. Copied and used preparations, an out-of-range score, a switched session, stale notification terms, and an attempt to decline required notification send no POSTs. The author’s fresh ledger independently displays the new scores and the bystander’s original reply rating. [Replay](../native-port/notice-cutoff/stock-lab/native-single-rating-installed.mjs) · [Receipt](native-single-rating-stock-receipt.json)

## Replay

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACCOUNT_CLEANUP_PATCH=0
export TSDM_NATIVE_STOCK_SINGLE_RATING=1
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > single-rating-sql.json
TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > single-rating-redis.json
npm run test:install -- "$archive"
TSDM_ACTIVITY_UPSTREAM=/path/to/pinned-tsdm_client node scripts/check-installed-activity.mjs "$archive"
```

## Trade-offs

- Refreshing the exact thread and form adds two reads per approved attempt and makes stale allowance, recipient, form token or notice policy require a new review. The forum still enforces the current permissions, bounds and quota when the POST reaches it. [Rating handler][write]
- The stock form discloses a possible debit for the form as a whole. It supplies no per-currency debit flag. A checked disabled author-notification control requires explicit approval of the forum’s required notice. The browser omits the disabled field, and the server applies the policy from the member group. [Form][form] · [Rating handler][write]
- The receipt requires the stock rating acknowledgement and the same floor’s continuation. The author’s separate ledger provides visible readback. The forum can use relative times, escape or truncate reasons and omit machine identifiers. The replay verifies precise storage and credit effects through independent database observations. [Ledger][ledger] · [Rating handler][write]
- The fixture uses disposable members, a fixed credit formula that keeps the rater eligible during the balance changes, and stock desktop forms. It verifies optional notification off and mandatory notification on. Other deployed policy combinations, localized and touch form variants, and batch plugin history and undo remain open. [Credit-group calculation][groups] · [Batch test forum lead](../batch-ratings/native-test-forum.md)

[thread]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/forum/viewthread_node.php#L315-L439
[form]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/forum/rate.php#L21-L87
[ledger]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/misc/viewratings.php#L15-L41
[write]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/child/misc/rate.php#L26-L168
[groups]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/class_credit.php#L332-L488
