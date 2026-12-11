# Native ACP reports on stock Discuz

The acceptance boundaries are the installed public ACP client, its stock HTTPS requests and independently observed report rows. The disposable fixture seeds 24 pending and 24 resolved reports across two board IDs. The ACP lists are forum-wide. Each scope has a real second page at the stock page size of 20.

## Failure and acceptance cases

| Failure | Required observation |
| --- | --- |
| A forged grant, copied page or wrong scope authorizes a read or a write | The SDK refuses before transport. Pending and resolved pages bind to their own active tab and exact action, and a pending report exposes the served reporter and decision controls. |
| A fabricated continuation, incomplete page or swapped page hides rows | Page 2 follows the served link in each scope and shows the remaining exact IDs and total. Both sets agree with independent storage. The last page has no continuation. |
| Unreviewed, duplicate or unapproved report IDs are dispatched | Declined or invalid actions produce no request. A report moved out of the selected pending page before preflight produces `stale` and zero mutation POSTs. |
| The success caption masks a skipped or misdirected resolution | A page-2 selection sends one `resolvesubmit` with its exact ID, served reporter and explicit zero reward. Fresh resolved history identifies the same report and the current ACP operator. The database shows exactly one transition with the expected operator UID, name, time and `ignore` result. |
| A short or wrong-scope read proves deletion | Independently approved page-2 selections in pending and resolved each send one `delsubmit` scoped to the served form. Independent fresh reads traverse both complete paginated scopes after each write. Raw storage confirms absence of the exact selected ID and preservation of every other row. |
| The client attempts App routes, follows a report target, or sends a different ACP operation | The transport rejects the request before forwarding and counts the attempt. The receipt contains zero route violations and TSDMApp attempts, with one resolution and two separate deletions. |

## Verified results

On December 12, 2026, the baseline reached the new stock replay and failed at the missing reports API. The candidate passed the same test in SQL and Redis. Each run recorded 53 SDK requests, including 26 report requests and exactly three report POSTs, with zero route violations and zero TSDMApp attempts. Both scopes matched independent storage across 24 initial rows and two pages each. Resolution of `803` stored `ignore` under ACP UID 1 and appeared in fresh resolved history. The fresh scans and raw storage confirmed deletion of pending `802` and resolved `902`. All other rows survived both deletions. The fixture then moved `801` out of the selected pending scope and the subsequent attempt returned `stale` before a POST. Neither run wrote an `RPC` entry or a report notice for the no-reward, no-message resolution.

The offline package install and strict declaration check passed. The administrator checker passed 38 native report cases, 49 native credit cases, 59 native-session cases and 40 existing administrator cases. The direct administrator guide passed 50 cases. The stock absolute credit SQL regression passed. [Recorded receipt](native-reports-stock-receipt.json)

## Replay

Use Node 26, Docker Compose, OpenSSL and Discuz X5 `e5ccfa4cb134981ed7de1f7c0cd8f455224e213c`.

```sh
export TSDM_DISCUZ_UPSTREAM=/private/tmp/tsdm-special-activity-discuz-e5cc
mkdir -p .replay
export TMPDIR="$PWD/.replay"
npm run pack:sdk
archive="$PWD/dist/tsdm-sdk-0.2.1.tgz"
npm run --silent test:install -- "$archive" > .replay/install.json
node scripts/check-installed-admin.mjs "$archive" > .replay/admin-installed.json
python3 evidence/admin/check-direct-guide.py "$archive" > .replay/admin-direct.json
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACP_SDK_SESSION=1 TSDM_NATIVE_ACP_SDK_REPORTS=1 TSDM_NATIVE_NOTICE_ACK=1
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
TSDM_NATIVE_NOTICE_REDIS=0 sh "$replay" "$archive" > .replay/reports-sql.json
TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > .replay/reports-redis.json
```

The fixture exercises the no-reward, no-message effect with offered reward controls. Credit reward, notification policy and deployed effects require separate evidence. Report rows and decisions can change between offset pages and between preflight and submit. The stock handler offers neither atomic cross-scope snapshots nor request-ID deduplication.

The fixture uses the stock handlers and schema, seeds records directly and configures existing report controls. The `admin-reports.stock.sha256` manifest covers the request, renderer, pager, and database sources used by the replay. The controlled installed check also exercises localized markup in scripted responses. [Pinned source manifest](../native-port/notice-cutoff/stock-lab/admin-reports.stock.sha256)
