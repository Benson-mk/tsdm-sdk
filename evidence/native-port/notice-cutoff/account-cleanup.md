# Native ACP notice cleanup

The disposable HTTPS replay uses Discuz X5 `e5ccfa4cb134981ed7de1f7c0cd8f455224e213c` and an installed SDK. The founder signs in to the forum and ACP, submits **Ban → Others** for member 2, and separately exercises exact-member deletion through search and its second confirmation. The clean form’s optional post deletion is unchecked. Stock standalone UCenter requires the served inclusion field. All writes target disposable accounts. Up to six native SDK requests per scenario independently read notices and exercise signed acknowledgment. The ACP steps are direct first-party requests. [Bench](stock-lab/account-cleanup-stock.mjs) · [Race cases](stock-lab/account-cleanup-races.mjs) · [Receipt](stock-lab/account-cleanup-receipt.json)

Both routes remove exactly the notices addressed to or authored by the selected member. Ban cleanup keeps the account and prompt stores. Full deletion removes the selected member’s aggregate-bearing row and leaves its serialized map. Surviving members retain both raw prompt stores through the cleanup itself. For instance, member 1 can have one visible unread row and a stored badge of three. Ban → Others removes matching pending greetings and archive rows. The stock member deletion replay leaves both Poke tables at their seeded values. [Ban handler][ban] · [Member deletion][deletion] · [Shared predicate][predicate]

The served form action uses `?app=admin&platform=<platform>?action=members&operation=…`. The bench qualifies the embedded action and sends the served URL. The pinned forum parses the embedded field before dispatch. [ACP entry][admin] · [Platform parser][platform]

## Replay

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
npm run pack:sdk
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
archive=dist/tsdm-sdk-0.2.1.tgz
for scenario in ban-cleanup-first ban-ack-first deletion-cleanup-first deletion-ack-first ban-owner-expands ban-blocks-publisher ban-owner-orphaned ban-failure deletion-failure deletion-two-subjects; do
  TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_NOTICE_ACK=1 TSDM_NATIVE_ACCOUNT_CLEANUP_CASE="$scenario" sh "$replay" "$archive"
  TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_NOTICE_REDIS=1 TSDM_NATIVE_ACCOUNT_CLEANUP_CASE="$scenario" sh "$replay" "$archive"
done
TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACCOUNT_CLEANUP_PATCH=0 sh "$replay" "$archive"
TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACCOUNT_CLEANUP_CASE=gate-off sh "$replay" "$archive"
TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_NOTICE_ACK=1 TSDM_NATIVE_ACCOUNT_CLEANUP_PATCH=0 TSDM_NATIVE_ACCOUNT_CLEANUP_CASE=ban-cleanup-first sh "$replay" "$archive"
```

The last command is a negative control and should exit `1` at the member-lock assertion. Stock reaches a notice-row wait where the candidate observes a surviving recipient’s member-row wait. The expansion case pauses on the initially discovered owner, publishes a matching notice to another recipient, then observes the cleanup wait on the new owner with all rows still present. The publisher case pauses inside the stock DELETE through a fixture trigger, after the locking read has established coverage. The notice writer waits on the notice table until the cleanup commits. Its newly published row remains, with the publisher’s prompt changes. A separate ACP replay selects two members in the same confirmation and verifies the union of recipient and author matches. The test records the query plan and database settings. [Wait observer](stock-lab/delnotice-races.mjs) · [Guarded storage](forum_notice/account-cleanup.php)

## Trade-offs

- The notice rows remain one atomic delete across recipients. The existing member transaction helper requires the single-primary `mysqli` layout and three InnoDB tables. A missing member uses a keyed gap lookup, allowing old notices for UID zero or a missing member to remain eligible. Notice record locks provide coordination among cleaners of missing-member history.
- Optimistic discovery avoids holding member locks during the first scan. The successful locking recheck can scan and lock a broad range because the stock schema has no `authorid` index. The lab records an insert waiting through cleanup. Production contention, other indexing layouts and mirrored data placement need qualification.
- Up to three attempts handle changing recipient scope. Ordinary SQL or commit failures surface to the ACP caller. Earlier unrelated stock ACP effects can already have committed. The notice transaction ends before the later member deletion, so a publisher can commit another notice after cleanup and before the account row goes away. Whole-account atomicity and archive transitions need separate qualification.
- This race replay submits the served ACP forms directly. Separate installed SDK replays cover [exact Members → Clean](../../admin/native-member-deletion-stock.md), [Miscellaneous cleanup for Normal Status](../../admin/native-member-others-stock.md), and [restriction with Miscellaneous cleanup](../../admin/native-member-others-combined-stock.md) for the recorded stock cases. Deployed TSDM verification remains open.

[platform]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/discuz/discuz_application.php#L77-L97
[admin]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/admin.php#L26
[ban]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/ban.php#L390-L409
[deletion]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/function/function_delete.php#L56-L121
[predicate]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/table/table_home_notification.php#L55
