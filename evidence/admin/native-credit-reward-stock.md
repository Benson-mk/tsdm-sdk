# Native ACP batch credit rewards on stock Discuz

The installed ACP client, stock HTTPS handler and an independent database observation are the acceptance boundaries. The disposable fixture selects active UIDs 2 and 3, leaves UID 1 as a bystander and offers three currencies. The approved vector adds 6 to currency 1 and subtracts 4 from currency 2 for both selected members. The stock handler updates the balances before writing each selected member's `RPR` ledger entry.

The packaged SDK passed the SQL and Redis replays. Each trace records 45 requests, one approved native reward POST, independent balance and ledger reads for both selected members, and zero TSDMApp attempts. The installed package, administrator guide, single-member credit and report regressions also passed. [Receipt](native-credit-reward-stock-receipt.json) · [Stock source pins](../native-port/notice-cutoff/stock-lab/member-credit-reward.stock.sha256)

## Failure and acceptance cases

| Failure | Required observation |
| --- | --- |
| A forged or duplicate member, extra recipient, another storage table or unapproved mode enters the plan | Only two distinct, bound absolute-editor snapshots qualify. The stock preview offers exactly their master-table UID set and eligible count. The guarded transport permits only that selection and signed adjustment mode. |
| Declining approval, copying a plan or reusing an attempted plan dispatches a write | Decline or invalid input produces no request or balance change. A plan authorizes at most one reward POST. |
| The ledger changes after review, or its first page is full or continued | A changed selected baseline returns `stale`. The stock fixture exercises both 50 and 51 matching rows, and preparation refuses both before submission. |
| The success caption masks a missing, wrong or duplicate ledger entry | A single fresh `rewardsubmit` POST applies the exact signed deltas to both UIDs. Subsequent HTTPS requests qualify both exact-UID balance vectors and both complete `RPR` pages. Independent storage confirms one new primary row per UID, the related UID and deltas, and one corresponding balance snapshot row. Prior rows and bystander state survive. |
| A balance of zero cannot be confirmed from a blank after-change cell | The second member reaches zero in both selected currencies. The stock ledger may omit the rendered after-change cell contents. Its matching signed ledger change and the independent editor and database observations must still agree. |
| A strict SQL session cannot insert an `RPR` row with omitted currency values | With the original schema, a rolled-back probe verifies that `STRICT_TRANS_TABLES` rejects the same partial-column insert with error 1364. Discuz's ordinary session uses empty `sql_mode` and fills the omitted numeric values with zero. The live replay must record all omitted columns, the actual mode and the inserted values. |
| An alternate endpoint, fallback or notification request bypasses the intended workflow | The transport rejects it before forwarding and counts the violation. The native trace contains zero TSDMApp attempts, with one approved reward POST and independent readback. |

## Replay

Use Node 26, Docker Compose, OpenSSL and Discuz X5 `e5ccfa4cb134981ed7de1f7c0cd8f455224e213c`.

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
mkdir -p .replay
export TMPDIR="$PWD/.replay"
npm run pack:sdk
archive="$PWD/dist/tsdm-sdk-0.2.1.tgz"
npm run --silent test:install -- "$archive" > .replay/install.json
node scripts/check-installed-admin.mjs "$archive" > .replay/admin-installed.json
python3 evidence/admin/check-direct-guide.py "$archive" > .replay/admin-direct.json
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACP_SDK_SESSION=1 TSDM_NATIVE_ACP_SDK_CREDIT_REWARD=1 TSDM_NATIVE_NOTICE_ACK=1
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > .replay/rewards-sql.json
TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > .replay/rewards-redis.json
TSDM_NATIVE_NOTICE_REDIS=0 TSDM_NATIVE_ACP_SDK_CREDIT_REWARD=0 TSDM_NATIVE_ACP_SDK_CREDIT_SET=1 sh "$replay" "$archive" > .replay/credit-regression.json
TSDM_NATIVE_NOTICE_REDIS=0 TSDM_NATIVE_ACP_SDK_CREDIT_REWARD=0 TSDM_NATIVE_ACP_SDK_REPORTS=1 sh "$replay" "$archive" > .replay/reports-regression.json
```

## Trade-offs

- The SDK requires a complete first-page ledger baseline for every selected member. It refuses a full or paginated result and caps a batch at 50 members. This bounds requests and makes baseline comparison possible for the supported selection.
- Fresh checks qualify the member set, credit vectors and ledger baselines. There is a race between HTTP preflight and the stock write. A client-bound plan permits one submission, and any missing, extra or mismatched readback returns `uncertain`.
- The stock driver clears the SQL session mode on connect. The strict-mode probe changes a separate CLI connection and rolls back its permissive insert. The replay uses the original schema. The stock handler increments balances before inserting ledger rows, so a missing ledger after submission requires reconciliation.
- The replay covers the stock English ledger, the active master table and signed adjustments with notifications disabled. Notification continuations, reset mode, archives, other ledger layouts and deployed behavior need separate evidence.
