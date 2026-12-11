# Native ACP single-member credit edits

The installed SDK, the served stock ACP forms over HTTPS, and an independent database observation are the acceptance boundaries. The disposable fixture uses two offered currencies, one disabled currency and an untouched bystander. It seeds balances without changing the stock credit handler or table definitions.

## Failure cases

| Failure to detect | Required observation |
| --- | --- |
| Username discovery uses the lookup form as the write target, or returns another member | The installed SDK opens the exact UID editor before returning the reviewed currency vector. Direct UID lookup returns the same member, titles, units and balances. |
| The operator declines, the editor token is copied, or the selected value is already current | Decline and invalid input produce no request. The no-op produces a fresh verified vector. None dispatches a credit POST or changes the stored financial and notice state. |
| The stored balance changes after review, including an unselected currency | The setter returns `stale` before a credit POST. The independent database read retains the intervening value. |
| The setter sends an unselected or disabled balance, writes a different UID, repeats the approved POST, or relies on the success caption | The HTTPS trace carries exactly the selected changed amount and the required served controls in one UID-bound POST. The fresh editor and an independent database read agree on the selected value and the unchanged enabled currency. The disabled balance, unrelated accounts and relevant notices stay unchanged. |
| The response is lost after stock accepted the request | The setter returns `uncertain`. Reusing the attempted page produces no request or additional change. A separate SDK read and database read establish the observed stored result. |
| The transport attempts TSDMApp or omits part of the native journey | The stock replay rejects App routes before forwarding. The receipt includes grant establishment, exact UID reads, two credit POSTs across separate approved cases, independent observations and an explicit App-attempt count. |

## Verified results

On December 12, 2026, the baseline reached the new stock replay and failed on the missing SDK credit API. The candidate then passed the exact same replay in SQL and Redis. Each run recorded 35 SDK requests, including two credit POSTs across separate approvals and zero TSDMApp attempts. The signed edit persisted `-12` and left the selected member's other balances and the bystander intact. The response-loss case persisted `9`, returned `uncertain`, and consumed the attempted page. The fresh editor and database agreed on both writes. The no-notice path left `changecredits` notices unchanged.

The offline package install and strict declaration check passed. The administrator checker passed 49 credit cases, 59 native-session cases and 40 existing administrator cases. The direct administrator guide passed 50 cases. The stock member-group and exact post-comment cleanup SQL regressions also passed against the integrated archive. [Recorded receipt](native-credit-set-stock-receipt.json)

## Reproduction

Use Node 26, Docker Compose, OpenSSL and a local checkout or extracted archive of Discuz X5 `e5ccfa4cb134981ed7de1f7c0cd8f455224e213c`. The lab checks source hashes before building the temporary forum. Run from this candidate checkout.

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
npm run pack:sdk
archive="$PWD/dist/tsdm-sdk-0.2.1.tgz"
mkdir -p .replay
export TMPDIR="$PWD/.replay"
npm run --silent test:install -- "$archive" > .replay/install.json
node scripts/check-installed-admin.mjs "$archive" > .replay/admin-installed.json
python3 evidence/admin/check-direct-guide.py "$archive" > .replay/admin-direct.json
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACP_SDK_SESSION=1 TSDM_NATIVE_ACP_SDK_CREDIT_SET=1 TSDM_NATIVE_NOTICE_ACK=1
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > .replay/credit-set-sql.json
TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > .replay/credit-set-redis.json
TSDM_NATIVE_ACP_SDK_CREDIT_SET=0 TSDM_NATIVE_ACP_SDK_GROUPS=1 sh "$replay" "$archive" > .replay/groups-regression.json
TSDM_NATIVE_ACP_SDK_CREDIT_SET=0 TSDM_NATIVE_ACP_SDK_POSTCOMMENTS=1 sh "$replay" "$archive" > .replay/postcomments-regression.json
```

The `creditSet` result contains the before and after balance rows, failed or declined paths, approved writes and observed state. In `sdkTrace`, the transport records harmless field names and fixture values. The session flag establishes permission via the stock ACP login. The credit branch exits before the unrelated account cleanup workflows.

## Limits and trade-offs

- The replay seeds balance and currency settings directly in the disposable database, then uses the unmodified stock credit handler for both writes. This leaves deployment configuration and production behavior open. [Pinned credit sources](../native-port/notice-cutoff/stock-lab/member-credit-set.stock.sha256)
- The SDK adds fresh authorization, preflight and editor readback requests around one approved write. It reports the observed balance vector. The stock writer computes a delta from its own snapshot, so concurrent writers can still affect that observation.
- The stock acceptance run uses `notify: false` to isolate the balance effect. The installed control verifies that the request carries approved notice fields. Notification delivery remains open.
- The editor reuses the existing native ACP grant and request lock. Batch rewards use a different handler and remain a separate milestone.
