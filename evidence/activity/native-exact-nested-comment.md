# Exact nested comments through the native forum

The installed SDK opens the selected comment’s served Reply link, requires the forum’s exact-parent action, and refreshes the form before an approved POST. The callback identifies the new child and its parent. A distinct member verifies both IDs in the native comment list, and a separate storage read verifies the persisted relationship. An unpatched forum returns a browser handoff after three native GETs. [Public SDK guide](../../docs/activity.md#comment-on-a-post-through-the-native-forum) · [Stock parent-loss reproduction](native-nested-comment-stock.md)

## Installed replay

The SQL and Redis runs each make 97 native SDK requests, including 13 POST attempts and zero TSDMApp requests. The installed transport checks each approved form before dispatch. The invalid-parent cases substitute the test input at the transport boundary to verify the server’s refusal. The patched and stock controls install the same archive. The lab uses a disposable, pinned Discuz X5 installation with PHP 8.4, MariaDB 11.4 and a loopback HTTPS bridge. It uses fixture-only members and tokens. [Recorded requests and results](native-exact-nested-comment-receipt.json)

| Case | Observed outcome |
| --- | --- |
| Identical replies to two parents by the same author | Each callback and independent list read identify the exact child and parent. Storage agrees and the forum groups notices for the parent author. |
| Parent deletion commits first | The writer waits on the parent record, refuses the write and leaves the comment effects unchanged. |
| Child insertion commits first | The delete waits on the writer’s parent lock. After the parent disappears, the exact child and its typed parent ID remain visible. Legacy post-ID deletion preserves exact children with the same numeric reference. |
| Scored reply | The form submits a zero and a blank separately. The displayed aggregate excludes the blank. The callback identifies the inserted child, and the independent list distinguishes it from the aggregate row. |
| Comments disabled at dispatch, malformed parent, sibling-post parent or score aggregate as parent | The forum refuses without changing stored comments, notices, credits, posts or thread counters. |
| Wrong parent in the callback or loss of the completed response | The SDK reports `unknown` and consumes the prepared action. Observation after response loss finds exactly one new child in storage and confirms its parent from the independent list. |
| Database connection terminated while the write waits for its parent | The forum returns HTTP 503. The SDK reports `unknown`, consumes the preparation and leaves the observed storage unchanged. |
| Forum post update fails after the exact child commits | The forum returns HTTP 503. The SDK reports `unknown` and consumes the preparation. Independent storage and list reads find the exact child. The post state, thread counter, credits, notices and aggregate match their snapshots before dispatch. |

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay) and Node 26. The patched replay checks the upstream hashes, copies the forum to a disposable directory, applies the patch, checks the candidate hashes, and installs the fixture schema before requests.

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
for cache in 0 1; do
  TSDM_NATIVE_NOTICE_REDIS="$cache" \
    sh evidence/activity/exact-nested-comment/replay.sh "$archive" > "exact-nested-$cache.json"
done
```

Run the stock handoff, parent-loss and top-level controls against the same archive.

```sh
stock=evidence/native-port/notice-cutoff/stock-lab/replay.sh
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACCOUNT_CLEANUP_PATCH=0
for cache in 0 1; do
  TSDM_NATIVE_NOTICE_REDIS="$cache" TSDM_NATIVE_EXACT_NESTED_COMMENT=1 \
    TSDM_EXACT_NESTED_STOCK_CONTROL=1 sh "$stock" "$archive" > "stock-handoff-$cache.json"
  TSDM_NATIVE_NOTICE_REDIS="$cache" TSDM_NATIVE_STOCK_POST_COMMENT=1 \
    TSDM_NATIVE_STOCK_NESTED_COMMENT=1 sh "$stock" "$archive" > "stock-nested-$cache.json"
  TSDM_NATIVE_NOTICE_REDIS="$cache" TSDM_NATIVE_STOCK_POST_COMMENT=1 \
    sh "$stock" "$archive" > "stock-top-level-$cache.json"
done
```

## Trade-offs and deployment status

- The separate `commentreply` action lets the SDK require exact-parent enforcement. Preparation and refresh each add a comment-list read. Stock installations hand the exact-reply workflow to the browser.
- The nullable `exactparent` column keeps exact relationships distinct from legacy `rpid` references, which can refer to post IDs. Historical rows keep their existing meaning. The forum patch needs the new column for its exact inserts and legacy deletion predicate.
- A pinned primary MySQLi connection holds the parent row lock through the InnoDB child insert. This constrains the supported driver and storage layout. Stock score, credit, counter and notice effects run after the child transaction. The post-insert failure replay demonstrates that the child can persist before those effects run.
- Disposable storage provides repeatable lock ordering and deliberate database faults. TSDM’s production schema, cache and proxy behavior, score and credit effects, and authorized first-party HTTPS write and independent readback remain deployment acceptance checks.
