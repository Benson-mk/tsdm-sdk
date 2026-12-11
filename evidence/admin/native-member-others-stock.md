# Native ACP Miscellaneous cleanup

The installed SDK reads the operator’s own UID-bound group editor and requires explicitly selected administrator level `1`. It then reads the target’s UID-bound Ban form and qualifies its current Normal Status and the offered Miscellaneous checkbox. Approval refreshes the target and operator before one POST with `clear[others]=others`. The SDK verifies the target-specific native receipt and a new Normal Status history row with the reviewed reason and operator. [SDK guide](../../docs/admin.md#native-acp-miscellaneous-cleanup) · [Stock group form][group] · [Stock Ban handler][ban]

The stock handler returns the same success text for administrator levels `1` and `2`. The disposable negative control confirms level `2` can write the stock history entry without removing the cleanup records. The installed SDK refuses level `2`, including when the operator is downgraded after preparing a preview. The replay also changes the served role, UID, target restriction, or checkbox, tests declined and copied previews, and verifies that the approved preview cannot be replayed. [Acceptance replay](../native-port/notice-cutoff/stock-lab/member-others-sdk-cases.mjs)

The SQL and Redis cases observed exactly one SDK Ban POST and zero TSDMApp requests each. Independent database reads reconciled the selected click, promotion, visit, follow, friend, request, feed, notice, pending Poke and archived Poke records and unrelated survivors. Feed rows with a matching UID reference were removed. A feed with the same numeric reference under a blog ID type survived. A lost-response run confirmed that the SDK returns `uncertain` and consumes the preview after one dispatch while independent readback still observes the effect. [Receipt](native-member-others-stock-receipt.json)

## Replay

Use the [stock lab prerequisites](native-session-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_NOTICE_ACK=1
export TSDM_NATIVE_ACP_SDK_SESSION=1 TSDM_NATIVE_ACP_SDK_OTHERS=1
sh "$replay" "$archive" > others-sql.json
TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > others-redis.json
TSDM_NATIVE_ACP_OTHERS_LOST_RESPONSE=1 sh "$replay" "$archive" > others-lost.json
node scripts/check-installed-admin.mjs "$archive"
npm run test:install -- "$archive"
```

The preceding level-2 control and the later Members → Clean steps use direct stock forms. The level-1 Miscellaneous result uses SDK preparation, dispatch and history readback. The lab records only controlled identifiers, route metadata and observations.

## Trade-offs

- The operator’s numeric role is available from the stock group editor. Qualifying and refreshing it adds a privileged read at both stages and requires access to that editor. Stock still enforces the role at dispatch.
- This operation prepares Normal Status for a member already observed in that state. It records that choice in history. A concurrent restriction change after the final GET can race with the POST. Cleanup combined with a separately selected restriction remains a distinct path.
- The result proves a native submission and observed history. Independent confirmation of private record deletion needs forum-side access. The disposable lab supplies that observation through the database and verifies the visible notice counts separately.
- A changed preview or lost effect receipt ends that attempt. Reconciliation precedes any new submission.

[group]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/group.php
[ban]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/ban.php
