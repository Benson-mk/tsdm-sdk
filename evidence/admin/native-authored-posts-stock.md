# Native ACP authored-post inventory on stock Discuz

The founder’s ordinary ACP provides the exact member’s authored-post search and the physical post-table catalogue. The SDK reruns the scoped search across each observed table and reconciles exact selected post IDs against the remaining placement. [Qualification design](native-authored-posts.md)

The installed stock SQL and Redis runs each recorded 27 authored-post requests, including 15 read-only prune search POSTs, with zero TSDMApp attempts and zero route violations. The SDK matched the database’s 21 base-table replies, three split-table replies, and empty split slot before January 1, 2020 in the lab’s UTC timezone. It left unchanged and recycled selections uncertain. After an independent fixture removed two selected replies, readback matched the surviving 20 and two replies without touching another row. The installed admin checker passed 32 authored-post cases. [Replay receipt](native-authored-posts-stock-receipt.json)

## Acceptance cases

| Failure to detect | Required observation |
| --- | --- |
| A copied grant or a moving calendar cutoff permits an unqualified scan | Refuse before search dispatch. |
| The search misses a split table, second page, boundary, bystander or empty table | Compare all IDs and placements from the installed SDK against independent stock database reads for the base and split tables. Qualify the exact member, former local date, exclusive equality boundary, second page and empty table. |
| A missing or unrelated ID is accepted as removal | A copied snapshot and an unselected ID produce no requests. An unchanged or recycled selection leaves removal unverified. A separately produced exact absence reconciles the selected IDs and every survivor. |
| The SDK sends a mutation or an App request during discovery or reconciliation | The guarded trace records only approved-scope ACP reads. Prune search POSTs have `effect: false`. All effect stimuli belong to the disposable fixture. |

## Replay

Use the [stock lab prerequisites](native-session-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_NOTICE_ACK=1 TSDM_NATIVE_ACP_SDK_SESSION=1
TSDM_NATIVE_ACP_SDK_AUTHORED_POSTS=1 sh "$replay" "$archive" > authored-sql.json
TSDM_NATIVE_ACP_SDK_AUTHORED_POSTS=1 TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > authored-redis.json
node scripts/check-installed-admin.mjs "$archive"
npm run test:install -- "$archive"
```

The fixture supplies both removal stimuli directly to storage. Native recycle dispatch, exact thread and credit effects, durable checkpoints and the deployed TSDM ACP remain separate verification cases.
