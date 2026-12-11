# Cutoff-safe native notice acknowledgment

The exact operation clears the member’s unread rows only when **every unread timestamp is strictly before the poll cutoff**. A row timestamped exactly at the cutoff defers the entire clear. An existing notice ID refreshed to the cutoff does the same. The independent private-message prompt stays unchanged. [SDK and Flutter contract](../notices-and-device-contracts.md#exact-contract-and-the-closest-alternative)

## MariaDB replay

The lab extracts the unmodified `home_notification`, `common_member`, and `common_member_newprompt` DDL from the pinned Discuz X5 installer. It tests the SQL protocol with independent database connections. The race witnesses model the order of statements in the pinned PHP writer. The replay runs at the database boundary. [Stock schema](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/install/sql/sql_install.php#L4041-L4059) · [Replay source](lab/storage.php) · [Receipt](lab/receipt.json)

| Case | Observed result |
| --- | --- |
| Older-only unread | The clear set unread and grouped count to zero, left history rows in place, cleared the notice counters and preserved `newpm`. |
| At cutoff, after cutoff, coalesced existing ID | Any one of the three deferred the complete clear. Older unread rows and prompt counters stayed intact. |
| Insert into an occupied or empty unread range, move a read row to unread, or refresh an unread row | A locking read of `uid = :member AND new = 1` using the stock `(uid, new)` index at repeatable read made all four writes reach the configured lock wait timeout. |
| Empty range at read committed | The same locking read allowed a concurrent insert, and the subsequent clear incorrectly acknowledged that cutoff row. |
| Stock re-flag after an acknowledged preimage | The stock writer’s earlier `new=1` observation lets it re-flag the same row after the clear without restoring the counters. The result had one unread row and zero notice badges. |
| Stock projection after its row was acknowledged | A writer’s older row could be cleared before the writer’s following prompt updates. The result had zero unread rows and one notice badge. |
| Stock category map after the clear | A writer with an older serialized map overwrote the fresh category count. The aggregate and the rows each showed one, and the category map showed two. |
| Rollback | InnoDB restored the unread row and both prompt projections. A MyISAM copy retained the row change while the associated InnoDB counter rolled back. |
| Shared member lock, acknowledgment first | The cooperating writer had to wait before observing or changing notice state. After clear, re-flagging the row restored one unread and one notice badge together. |
| Shared member lock, cutoff writer first | The writer committed the row and both notice counters together. Acknowledgment deferred and both unread rows and counters stayed intact. |

The shipped writer reads a grouped row before writing, then decides whether to increment the prompt using that previously observed `new` value. Both of its prompt stores are separate writes. The experiment held the acknowledgment’s own transaction together and still reproduced those inconsistencies around those statement boundaries. A notice transaction that acts alone cannot make an unmodified PHP writer’s delayed decisions consistent. [Stock writer and projections](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/helper/helper_notification.php#L92-L138) · [MariaDB locking reads](https://mariadb.com/docs/server/reference/sql-statements/data-manipulation/selecting-data/for-update) · [MariaDB isolation levels](https://mariadb.com/docs/server/reference/sql-statements/administrative-sql-statements/set-commands/set-transaction)

To repeat the check from the SDK repo root, use Docker Compose and a local checkout or archive of Discuz X5 at `e5ccfa4cb134981ed7de1f7c0cd8f455224e213c`. The script verifies the relevant source hashes, uses a private Docker network with no published ports, and disposes of its database.

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/DiscuzX
sh evidence/native-port/notice-cutoff/lab/replay.sh
```

## Quiet unread poll over HTTPS

The installed SDK’s `pollUnreadNotices({ since: 0, coverage: "account", policy: "native-quiet-required" })` uses `GET /plugin.php?id=forum_notice%3Aunread` when the operator enables this module and applies the bootstrap patch. The route derives the member from the ordinary forum login. The response carries the current member, forum clock, unread **row count** and a `(dateline, id)` continuation. The SDK qualifies the response and sends zero TSDMApp requests. Only the explicitly enabled writer configuration supplies a signed acknowledgment cutoff on the first page. [SDK contract](../../../docs/notices.md) · [Module](forum_notice/unread.inc.php) · [Bootstrap patch](forum_notice/quiet-bootstrap.patch)

The stock X5 lab used ordinary login over loopback HTTPS and MariaDB 11.4. It paged 203 unread rows with the same timestamp and consecutive IDs above JavaScript’s largest safe integer. It verified the full ID sequence, an empty continuation that retains the total, account isolation, guest/session/IP refusal, and the absence of activity cookies. It compared SQL session, member activity, online time, notices and PM prompt state before and after each mode. A regular visit changed presence in both SQL-backed and session-close modes. At the fixture mode switch, the cookie jar forgets the earlier SQL mode’s differently formatted activity cookie so the session-close control starts without it. [Replay consumer](stock-lab/consumer.mjs) · [Receipt](stock-lab/receipt.json)

The pinned SQL checker rejected the first derived-table query. The module now uses a single window-count statement, ranks matching continuation rows first, and discards any out-of-window rows from the response. This keeps the account count and current page on one statement snapshot with query safety enabled. It requires a database with window functions and reprocesses the unread set for each page. The tested consistency is per response, and the SDK separately qualifies progress across requests. Large-account query cost, PDO, read replicas, Redis-backed sessions, deployed hooks, account-maintenance transitions, and TSDM staging remain unverified. [Discuz query checker](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/discuz/discuz_database.php#L483-L605) · [Default query safety rules](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/config/config_global_default.php#L166-L171)

Run from the SDK repo root with Node.js, Docker Compose, OpenSSL, and the same pinned Discuz X5 checkout or archive used by the storage lab. The replay verifies the pinned stock source inputs and installs the supplied SDK tarball in a fresh consumer. It reuses the Spaces lab’s stock installer and loopback TLS bridge. The notice replay installs the notice module and patches in its own disposable forum.

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/DiscuzX
npm run pack:sdk
sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
```

### Native reply producer

A second mode uses a fresh installation and the stock forum forms. The founder publishes a disposable thread with reply notices enabled. Another signed-in member replies twice after the page arguments and formhash are read from the served editors. An SDK quiet poll and an independent primary read after each reply confirm one `post` notice grouped by thread, a stable notice ID, an advancing stored timestamp and an increasing `from_num`. The total and per-type notice counters stay at one, and the independent PM prompt stays at seven. The two SDK reads and three ordinary form submissions use native routes. [Stock reply producer](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/forum/model/model_post.php#L193-L257) · [Stock notice writer](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/helper/helper_notification.php#L92-L138) · [Producer mode](stock-lab/consumer.mjs) · [Receipt](stock-lab/receipt.json)

```sh
TSDM_NATIVE_NOTICE_PRODUCER=1 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
```

### Guarded acknowledgment over HTTPS

The optional `forum_notice:seen` module accepts a deliberate POST with the native form hash and a five-minute signed cutoff for the authenticated UID and cookie session. The installed SDK retains authority on the original exhausted poll object and dispatches once. The request uses ordinary forum initialization. A recognized response confirms the same UID and cutoff and returns `cleared` or `newer-unread`. A refusal or ambiguous completion prompts fresh observation. [SDK guide](../../../docs/notices.md) · [Authority](forum_notice/authority.php) · [POST](forum_notice/seen.inc.php)

The fixture enables the candidate before installation with a fresh disposable signing key. A normal reply later than the cutoff and a same-ID refresh stamped exactly at the cutoff each veto the entire clear. The exact-second case runs the real helper with a fixture-set clock. An injected prompt deletion error rolls back the notice update. A new complete poll supplies an independent authority after rollback and clears the older backlog. A third ordinary reply restores one unread grouped notice and both prompt projections. A separately signed-in observer checks the forum's notice and PM controls, and independent primary reads check row IDs, unread flags, group sizes, both counters and another member's data. The module refuses a ticket from a different login or member, even with that login's valid form hash. Stock Discuz refuses an altered form hash before dispatch. [Installed replay](stock-lab/consumer.mjs) · [Receipt](stock-lab/receipt.json)

```sh
TSDM_NATIVE_NOTICE_ACK=1 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
```

The producer and acknowledgment use one non-reconnecting primary connection and acquire the existing member row before reading the group or scanning the unread range. The candidate requires the stock single-primary `mysqli` layout with no table mappings and three InnoDB tables. It invalidates the member and per-type prompt caches after commit. The HTTPS fixture proves successive effects and both overlapping lock orders for the real grouped writer. The storage lab independently exercises the SQL guard and contrasts the original split writer. [Storage](forum_notice/storage.php) · [Writer patch](forum_notice/atomic-writer.patch)

For this research configuration, apply the quiet bootstrap, atomic writer, primary prompt, notice-page, follow-cleanup, and individual deletion patches and register both module entries. The writer and cutoff authority activate only when a site-local `forum_notice.atomic_ack_key` contains a randomly generated 32-byte key encoded as 64 lower-case hex characters. Treat that switch as a deployment gate after qualifying every active writer and cache backend.

### Overlapping reply and acknowledgment

The installed replay holds the existing grouped notice row on a separate fixture connection. It begins one ordinary forum request, observes it waiting behind that row while it holds the recipient lock, and begins the second request. Before releasing the fixture lock, it observes the second request waiting behind the first on the member's primary-key record. This proves overlap and order using the engine's wait graph. [Harness](stock-lab/races.mjs) · [MariaDB lock diagnostics](https://mariadb.com/docs/server/reference/system-tables/information-schema/information-schema-tables/information-schema-innodb-tables/information-schema-innodb_lock_waits-table) · [Receipt](stock-lab/receipt.json)

| Order | SDK result | Independent readback |
| --- | --- | --- |
| Native reply commits first | `newer-unread` | Both notices survive. The newer reply retains the same grouped ID and the grouped count becomes two. |
| Native acknowledgment commits first | `cleared` | The old backlog is read. The waiting reply restores the same grouped ID with one unread group and a matching visible prompt. |

Both orders preserve the independent PM prompt and the unrelated member's state. The SQL-only and shared Redis HTTPS modes each make 14 native SDK requests, including six acknowledgment POSTs and zero TSDMApp requests.

### Shared Redis cache

The Redis replay primes the member and per-type prompt keys through the stock table API. A separate reader captures the SQL rows before acknowledgment. After commit and verified eviction of both cache keys, the reader resumes and refills both using the stock `store_cache` calls. With the original bootstrap, an authenticated request starting after the refill displayed the cleared count as unread. With the primary prompt patch, a fresh ordinary request shows the current total and menu. The replay verifies both an empty result and a single restored category after an overlapping reply, with the stale values still in Redis. A delayed cached zero also stays in Redis after a new notice is published. Both the ordinary header and session-disabled `misc.php?mod=userstatus` show the new badge. A second member still sees only their own category. [Reader and request orchestration](stock-lab/races.mjs) · [Fixture](stock-lab/state.php) · [Bootstrap patch](forum_notice/primary-prompt.patch) · [Receipt](stock-lab/receipt.json)

```sh
TSDM_NATIVE_NOTICE_REDIS=1 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
```

This mode enables acknowledgment, Redis 7.4.12, and PhpRedis 6.3.0. The optional build pins the Redis image digest and the official extension archive checksum. The patch reads the two notice projections in one primary statement for an authenticated ordinary request with the guarded writer configured and shared cache enabled. It overlays the total and the derived category fields after stock authentication, and applies stock map decoding. PM follows its existing path. The current views represent the primary SELECT’s snapshot, and postcommit eviction remains useful for direct cache consumers. The compatibility check uses ordinary prompt rendering for an unsupported database layout, while the guarded writer refuses that layout. Failure of an attempted primary statement surfaces as a read error. [Fixture images](stock-lab/redis-compose.yaml) · [Extension build](stock-lab/Dockerfile.redis) · [Primary projection](forum_notice/storage.php)

### Ordinary notice page and guarded acknowledgment

The guarded configuration also coordinates the stock member page at `home.php?mod=space&do=notice`. The handler takes the existing recipient lock before choosing the view and subtype, reading the displayed page, and applying the stock row and badge changes. It returns the rows and prompt values observed before the page’s effect to the existing renderer. The read and its changes use the same primary transaction, and the badge caches are invalidated after commit. [Stock handler](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/space/notice.php#L26-L115) · [Storage](forum_notice/notice-page.php) · [Handler patch](forum_notice/notice-page.patch)

The original category handler reached a blocked notice row while the next acknowledgment could independently acquire the recipient lock. The guarded replay proved the expected wait for that lock in both orders. It placed a system notice exactly at the SDK cutoff alongside an older reply notice. When the category committed first, the system notice was read before the cutoff check and the SDK cleared the older backlog. When the cutoff check ran first, it deferred and the category subsequently left the older reply notice unread. An injected prompt-store failure rolled back the ordinary page’s row and badge changes. [Installed replay](stock-lab/notice-page-cases.mjs) · [Wait harness](stock-lab/races.mjs)

The same run qualified page two and its off-page effects, default subtype selection, the legacy read-only-visible-page badge change, category and per-type differences, the follow-only aggregate fallback, and both stock browser Ignore All requests. The installed SDK used the ordinary page and acknowledgment routes for 14 requests in each SQL-only and Redis mode, with zero App requests. The browser Ignore All control stayed separate from the SDK’s page preparation. [Receipt](stock-lab/receipt.json)

For an untyped My Posts or Interactive URL, the SDK now accepts the forum’s typed page links when exactly one selected subtype tab matches the view and every page link matches that subtype. The stock replay follows page two of an implicitly selected rating view. The installed consumer also refuses missing, conflicting, mixed, or ambiguous subtype evidence. [SDK parser](../../../src/forum-client/notices.ts) · [Controlled installed cases](../../../tests/notices/deliberate.mjs)

```sh
TSDM_NATIVE_NOTICE_PAGE=1 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
TSDM_NATIVE_NOTICE_PAGE=1 TSDM_NATIVE_NOTICE_REDIS=1 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
```

### Follow feed and follower cleanup

The stock feed and own-follower pages acquire the same recipient lock before reading their badge key from the primary. If that key is present, they delete the recipient’s read and unread history for that type and update the remaining badge map and total in the same transaction. The follower page captures the latest IDs used for highlighting before the delete. A foreign follower page preserves both members’ prompt state. The cache eviction runs after commit. [Handler hooks](forum_notice/follow-cleanup.patch) · [Storage](forum_notice/follow-cleanup.php)

The replay uses a native follow action to establish the relationship and controlled fixtures for notice age, read state, and an injected prompt-store failure. It checks row history, highlight selection, totals, badge maps and PM counters, including independent other-member controls. For each page it observes three InnoDB lock schedules. At the exact cutoff, cleanup first lets acknowledgment clear the older backlog, and acknowledgment first defers before cleanup. When all notices are older, acknowledgment first removes the badge key and the later page keeps the read history. SQL-only and shared Redis runs each pass 17 cases. Nine controls also pass with the operator key off. The uncoordinated baseline reproduces two rollback failures and six absent recipient-row waits. [Follow cleanup replay](stock-lab/follow-cleanup-cases.mjs) · [Receipt](stock-lab/receipt.json)

```sh
TSDM_NATIVE_FOLLOW_CLEANUP=1 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
TSDM_NATIVE_FOLLOW_CLEANUP=1 TSDM_NATIVE_NOTICE_REDIS=1 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
TSDM_NATIVE_FOLLOW_CLEANUP=1 TSDM_NATIVE_NOTICE_ACK=0 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
TSDM_NATIVE_FOLLOW_CLEANUP=1 TSDM_NATIVE_FOLLOW_CLEANUP_PATCH=0 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
```

The last command is the red baseline and exits with status 1. The SDK read and mutation journeys use the same forum routes and have a separate trace. [Native SDK follow](../space-follow.md)

### Individual notice deletion

The authenticated `home.php?mod=misc&ac=ajax&op=delnotice` handler deletes the selected row for the current member. Under the operator gate, it acquires the recipient member lock before the exact owner-scoped delete. The SQL binds the normalized integer ID without floating-point conversion. Badge totals, badge-map bytes and PM stay as stock leaves them. A fresh primary read is needed to distinguish a removed row from an already-missing or out-of-scope ID because the stock response acknowledges each case. [Stock handler](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/misc/ajax.php#L162-L171) · [Guarded handler patch](forum_notice/delnotice.patch)

The local HTTPS replay proves deletion of both read and unread rows, guest refusal, cross-member and missing-ID controls, exact handling of adjacent IDs above JavaScript’s safe integer range, and both InnoDB lock orders against the installed SDK’s signed cutoff acknowledgment. If the delete wins, acknowledgment clears the remaining older row. If acknowledgment reaches the exact-cutoff row first, it defers and deletion proceeds afterward. The gate-off control shows the legacy route completes while the recipient lock is held. [Deletion E2E](stock-lab/delnotice-cases.mjs) · [Lock observers](stock-lab/delnotice-races.mjs) · [Receipt](stock-lab/receipt.json)

```sh
TSDM_NATIVE_NOTICE_DELETE=1 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
TSDM_NATIVE_NOTICE_DELETE=1 TSDM_NATIVE_NOTICE_REDIS=1 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
TSDM_NATIVE_NOTICE_DELETE=1 TSDM_NATIVE_NOTICE_ACK=0 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
TSDM_NATIVE_NOTICE_DELETE=1 TSDM_NATIVE_NOTICE_DELETE_PATCH=0 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
```

The patch-off run is expected to fail the contention checks. Locking a row-only delete adds coordination without changing the existing prompt semantics. The replay seeds exact timestamps and uses a privileged database wait observer for repeatability.

### Call magic notices

With guarded acknowledgment enabled, the owned-blog Call handler locks every selected recipient member row in ascending UID order. It inserts the exact stock `magic` rows and increments the recipients’ total notice badges in one primary transaction. Call leaves the category map and PM counter alone. A failed notice transaction stops the request before the card debit and use log. After a successful notice commit the handler invalidates prompt caches and runs the existing accounting functions. [Call hook](forum_notice/call-notice.patch) · [Storage](forum_notice/storage.php) · [Stock writer and accounting order](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/magic/magic_call.php#L63-L73)

The installed SDK prepares Call from the native blog, bag, and XML-wrapped form. It submits both approved recipients in one POST. In each InnoDB schedule, Call's stored timestamp equals the cutoff in the recipient’s ticket. When Call commits first, acknowledgment returns `newer-unread` and keeps the older notice unread. When acknowledgment commits first, it marks the older notice read and Call creates the new unread row afterward. A second recipient and unrelated friend provide independent row and badge controls. Both SQL-only and shared Redis runs check the native poll, stock header, raw database rows, card debit, exact blog-target log and PM isolation with zero TSDMApp requests. [Call E2E](stock-lab/call-notice-cases.mjs) · [Receipt](stock-lab/call-notice-receipt.json)

The failure injection raises an error during the second recipient’s badge increment. With the patch and gate on, the SDK reports `uncertain` after one POST and the database preserves the starting notice, badge, stock and log state. Gate off retains the stock behavior and the poll issues no acknowledgment authority. The patch-off replay exits with status 1. Its stock path exposes notice rows during both uncommitted badge updates, returns `newer-unread` in the acknowledgment-first schedule, and leaves inserted rows behind on the injected failure. [Fixture](stock-lab/call-notice-fixture.php) · [Receipt](stock-lab/call-notice-receipt.json)

```sh
TSDM_NATIVE_CALL_NOTICE=1 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
TSDM_NATIVE_CALL_NOTICE=1 TSDM_NATIVE_NOTICE_REDIS=1 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
TSDM_NATIVE_CALL_NOTICE=1 TSDM_NATIVE_NOTICE_ACK=0 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
TSDM_NATIVE_CALL_NOTICE=1 TSDM_NATIVE_CALL_NOTICE_PATCH=0 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
```

Run the cases against the pinned source with the existing stock-lab prerequisites. The exact-cutoff checks align real loopback requests at the start of the same server second and assert equality from SQL. A slow runner can miss the second and fail that assertion. The database observer holds a row and verifies both wait edges before releasing it. [Wait observer](stock-lab/delnotice-races.mjs)

The transaction holds the full recipient batch until commit and adds one lock read and issues one badge update per selected recipient. It uses the same primary InnoDB requirements as the other guarded writers and fails the whole batch when a selected member row disappears. Card and log operations keep their stock ordering after the notice commit, so a later accounting error can leave notices published. The fixture qualifies stock desktop Call with local disposable accounts. TSDM deployment and other direct writers still need qualification.

### Visit wall-message notices

The Visit `comment` branch writes the selected friends’ wall messages first. It then uses the shared recipient transaction for the fresh `comment` notices and aggregate badge increments. The guarded branch supplies `category=0` explicitly and preserves the stock grouping defaults, serialized badge map, and PM count. The stock card debit and actor-target use log follow the notice commit. Plain Visit retains its visitor writes, and Visit’s Poke option uses the existing grouped helper. [Visit hook](forum_notice/visit-comment.patch) · [Shared transaction](forum_notice/storage.php) · [Stock Visit writer](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/magic/magic_visit.php#L112-L157)

The installed SDK reads the bag, member Home and numeric Visit form before submitting the preset wall message. Independent recipient sessions verify each precise wall comment, unread poll, notice menu and PM badge. The stock fixture covers one recipient consuming the final card and two recipients with pre-existing unread rows, including a matching direct `comment` row. A separate account keeps its starting notice and PM state. The InnoDB observer verifies both wait edges in real HTTPS requests, with Visit's stored timestamps equal to the signed cutoff. Both orders expose the already-written walls while the notice batch is waiting. Visit-first defers acknowledgment, and a later ticket clears the lower recipient's unread rows. Acknowledgment-first clears the older backlog before Visit publishes the new notice. [Visit cutoff cases](stock-lab/visit-comment-cases.mjs) · [Receipt](stock-lab/visit-comment-receipt.json)

A forced error on the second member's badge update returns HTTP 503 and preserves both wall rows. SQL-only and shared Redis checks verify that the notice batch rolled back, both badge stores and PM counts kept their starting values, and the card and use log kept their starting state. The SDK reports `uncertain` and consumes the form without a second POST. Gate-off preserves the stock behavior and issues no signed authority. Patch-off exposes the notices during the paused badge update and leaves new notices after the injected failure. Both control paths use the same local fixture and native SDK. [Fixture](stock-lab/visit-comment-fixture.php) · [Receipt](stock-lab/visit-comment-receipt.json)

```sh
TSDM_NATIVE_VISIT_COMMENT=1 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
TSDM_NATIVE_VISIT_COMMENT=1 TSDM_NATIVE_NOTICE_REDIS=1 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
TSDM_NATIVE_VISIT_COMMENT=1 TSDM_NATIVE_NOTICE_ACK=0 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
TSDM_NATIVE_VISIT_COMMENT=1 TSDM_NATIVE_VISIT_COMMENT_PATCH=0 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
```

The last run exits with status 1 at the known coordination assertions. As with Call, the loopback test schedules requests near the start of a real server second and requires exact timestamp equality from SQL. A slow runner can miss the second. The recipient transaction holds every selected member lock through the notice commit. The wall rows have already committed at that point, and a failed notice transaction leaves them visible and the card unspent. Cache invalidation and accounting follow the notice commit, so a later failure can leave completed effects. The evidence qualifies the pinned stock layout and cache. The deployed TSDM implementation still needs its own schema, route, and extension checks.

### Poke Ignore

The guarded `spacecp&ac=poke&op=ignore` form posts through the stock handler. It now takes the viewer's member lock before committing the pending inbox and matching notice deletes together. Ignore One removes the selected sender's pending greeting and `poke` notices. Ignore All clears the entire pending inbox and applies the stock author-zero predicate to the notices. The SQL leaves both badge stores and the PM count intact. [Ignore hook](forum_notice/poke-ignore.patch) · [Storage](forum_notice/poke-ignore.php) · [Stock handler](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/spacecp/poke.php#L105-L114)

The native Space SDK discovers the current greeting list and the exact Ignore form. Each approved action sends one POST and qualifies its stock receipt. Fresh SDK inbox reads and quiet unread polls verify the effects for the acting member and both control accounts. The replay also reads the stock notice and PM badges. Seeded rows distinguish named and author-zero notices, read history, unrelated notice types, and other accounts. The fixture injects a notice-delete error after the pending write. Both writes roll back, the SDK reports `uncertain`, and the one-shot handle stays consumed. [Cases](stock-lab/poke-ignore-cases.mjs) · [Fixture](stock-lab/poke-ignore-fixture.php) · [Receipt](stock-lab/poke-ignore-receipt.json)

The InnoDB observer verifies the member wait for both exact-cutoff orders and for acknowledgment first with only older unread history. At the cutoff, Ignore-first removes the boundary notice and acknowledgment clears the remaining unread rows. Acknowledgment-first defers and then Ignore removes its scoped rows. With only older history, acknowledgment-first clears the badges and marks the backlog read before Ignore removes its scoped rows. All three guard-active schedules keep the pending and notice deletions invisible before their commit. SQL and Redis use the same public SDK paths with zero TSDMApp requests. [Lock observer](stock-lab/delnotice-races.mjs) · [Receipt](stock-lab/poke-ignore-receipt.json)

```sh
TSDM_NATIVE_POKE_IGNORE=1 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
TSDM_NATIVE_POKE_IGNORE=1 TSDM_NATIVE_NOTICE_REDIS=1 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
TSDM_NATIVE_POKE_IGNORE=1 TSDM_NATIVE_NOTICE_ACK=0 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
TSDM_NATIVE_POKE_IGNORE=1 TSDM_NATIVE_POKE_IGNORE_PATCH=0 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
```

The last run exits 1 at the expected rollback and member-wait checks. The recorded patch-off repeat observed two InnoDB deadlocks. Gate off retains the stock path, which can finish while the member row is held and leaves the pending delete committed on an injected notice failure. The guarded transaction holds one member row and requires InnoDB for the pending inbox and the shared notice tables. The observed inbox and badge counts can differ because Ignore preserves the stock projection rules. The replay qualifies pinned stock and its cache. The sender-side Poke Reply transaction and the notice-page callback have a separate replay below. Overlap with other Poke producers and deployed TSDM behavior remain open.

### Poke Reply

The native Reply handler keeps the stock outgoing greeting and archive writes before consuming the replier's inbox item. With the cutoff operator gate active, consuming the inbound item and decrementing the replier's aggregate badge use one transaction on that member row. The guarded decrement leaves zero at zero. The inbound notice and raw category map retain their previous state. The separate grouped notification for the other member runs after the replier's transaction releases its lock. [Reply hook](forum_notice/poke-reply.patch) · [Pending Poke storage](forum_notice/poke-pending.php) · [Stock Reply handler](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/spacecp/poke.php#L50-L103)

The native Space SDK uses the stock inbox Reply form. It submits one confirmed POST and checks the inboxes and notice projections of the replier, the other member, and an unrelated account. The fixture verifies creating a missing outbound grouped notice, refreshing an already unread one, and reopening a read one. Both operations wait on the same member row in the two exact-cutoff schedules. A third schedule clears older history before Reply and verifies a successful reply with the sender's badge still at zero. While the member transaction is paused, an independent SQL reader can see the earlier outgoing greeting and archive row. The inbound greeting remains visible until commit. [Replay cases](stock-lab/poke-reply-cases.mjs) · [Fixture](stock-lab/poke-ignore-fixture.php) · [Receipt](stock-lab/poke-reply-receipt.json)

A forced badge-update error returns HTTP 503 after rolling back the inbound deletion. The preceding outgoing greeting and archive writes survive. The response is `uncertain` and the SDK consumes its one-shot handle. A separate native form replay opens the Poke notice page, follows its `from=notice` Reply form, and verifies that the response leaves the original inbound notice row in place. The independent `delnotice` request uses the exact ID exposed by the page. It removes that row and leaves the post-reply prompts intact. [Cases](stock-lab/poke-reply-cases.mjs)

```sh
TSDM_NATIVE_POKE_REPLY=1 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
TSDM_NATIVE_POKE_REPLY=1 TSDM_NATIVE_NOTICE_REDIS=1 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
TSDM_NATIVE_POKE_REPLY=1 TSDM_NATIVE_NOTICE_ACK=0 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
TSDM_NATIVE_POKE_REPLY=1 TSDM_NATIVE_POKE_REPLY_PATCH=0 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
```

The patch-off run exits 1 at the expected member-wait, early-inbox-removal and rollback checks. The guarded path keeps one member locked and uses the same primary InnoDB requirements as Poke Ignore. Cache eviction follows the sender transaction. Later credit, outbound notice and callback effects retain distinct failure boundaries. The native SDK proof covers the inbox command. The notice-origin case replays the separate stock request sequence from its served controls. Deployed TSDM behavior and other Poke producers still need their own qualification.

### Scheduled notice expiration

The gated `cron_cleannotification.php` hook discovers eligible recipient UIDs in ascending pages of 128. Each transaction locks that member on primary and applies the stock strict age predicates again against the current rows. Read notices expire after two days and unread notices expire after 30 days. A missing member uses the same locking lookup on the primary key gap so the job can still expire historical rows. The job preserves the aggregate badge, category map, PM count and pending Pokes. It runs the stock seven-day Poke archive cleanup and `OPTIMIZE TABLE` after the notice transactions release their locks. [Hook](forum_notice/expiry.patch) · [Storage](forum_notice/expiry.php) · [Stock job][expiry-stock]

The replay uses the real cron file, a locally installed SDK, and an independent SQL observer. It places rows one second before, at and after the stock thresholds, including UID zero, a nonstandard read flag, and enough historical recipients to cross the page boundary. An observed member-row wait establishes both orders with signed acknowledgment. Expiry first keeps an old unread row inside the 30-day window, then acknowledgment marks it read. Acknowledgment first moves it under the two-day predicate, so expiry deletes it. A grouped refresh first preserves the refreshed ID and grouped count. Expiry first makes the writer create a new group. A forced delete failure rolls back the current recipient's rows and leaves earlier recipient commits intact. The next run finishes and performs the archive cleanup and optimization. [Cases](stock-lab/expiry-cases.mjs) · [Receipt](stock-lab/expiry-receipt.json)

```sh
TSDM_NATIVE_EXPIRY=1 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
TSDM_NATIVE_EXPIRY=1 TSDM_NATIVE_NOTICE_REDIS=1 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
TSDM_NATIVE_EXPIRY=1 TSDM_NATIVE_NOTICE_ACK=0 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
TSDM_NATIVE_EXPIRY=1 TSDM_NATIVE_EXPIRY_PATCH=0 sh evidence/native-port/notice-cutoff/stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
```

The final command is the negative control and should exit 1. Each recipient commits separately, which limits lock hold time and permits partial job progress. Discovery caps the number of UIDs held in memory. An unselected UID whose rows become eligible after its range was scanned can wait for the next run. The missing-member lock can also cover neighboring key space. The stock optimizer retains its independent metadata locking and can contend with live traffic. The fixture invokes the cron file directly. Its scheduled execution and load on deployed TSDM storage still need qualification.

[expiry-stock]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/child/cron/cron_cleannotification.php#L13-L19

### ACP notice cleanup

The **Ban → Others** and **Members → Clean** paths share the stock `table_home_notification::delete_by_uid` method. With the cutoff gate active, the method discovers the recipients of notices addressed to or authored by the selected members. It then locks those recipients and the selected members in UID order on primary. A locking read rechecks current coverage, and the original predicate deletes all affected notice rows in one statement on the same connection. If another recipient appeared while the first set was being locked, the attempt rolls back before the job rediscovers and locks the expanded set. The notice delete leaves badges and PM counts alone. [Hook](forum_notice/account-cleanup.patch) · [Storage](forum_notice/account-cleanup.php)

The local replay signs a disposable founder in through the stock forum and ACP forms. It submits the served platform-qualified form action and uses the served second confirmation for member deletion. Independent SDK polls, ordinary headers and SQL snapshots verify recipient and author scope. At the signed cutoff, cleanup first removes the boundary notice and lets acknowledgment clear the older backlog. Acknowledgment first defers on the boundary and then cleanup deletes its scoped rows. The replay holds a database row to establish both orders. It also adds a newly affected recipient during discovery, including the corresponding prompt increase, and holds a publisher behind the successful recheck until the notice delete commits. A forced delete failure rolls back the notice rows for every recipient. [Replay instructions and limits](account-cleanup.md) · [Receipt](stock-lab/account-cleanup-receipt.json)

## Forum integration requirements

Every deployed notice writer needs to use the same member-row lock order and primary transaction for the unread rows, total notice count, and per-category map. Qualify production database placement, isolation, engines and indexes. Qualify TSDM’s actual shared cache and any readers outside the stock request bootstrap. The pinned Redis replay demonstrates delayed refill and the stock header and menu correction. The grouped-writer patch leaves mail and accounting hooks after commit. [Member cache](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/table/table_common_member.php#L20-L30) · [Prompt cache](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/table/table_common_member_newprompt.php#L24-L29) · [Header prompts](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/common/header_userstatus.php#L16-L19) The database fixture verifies the `system` category under both concurrent commit orders.

The [alternate writer audit](alternate-writers.md) records the route effects and E2E cases. The guarded replays cover the grouped helper, ordinary notice page, follow feed, follower cleanup, individual notice deletion, Call magic, Visit wall-message notices, Poke Ignore, Poke Reply, scheduled expiration, and ACP notice cleanup. The remaining integration includes the paths below.

- Full account deletion and archive transitions can remove or move the member record used for notice locking. The deployment’s additional writers and category rules also need qualification. [Member cleanup](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/function/function_delete.php#L56)

The guard compares stored timestamps. Discuz captures its timestamp at request start, so an earlier-stamped request can commit later. The HTTPS proof uses ordinary stock access checks for the write. A deployed request may update presence and needs its own checks against installed hooks and access rules. [Request clock](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/discuz/discuz_application.php#L102) · [Native notice audit](../notices-and-device-contracts.md#cutoff-preserving-notice-acknowledgment)

## Trade-offs

- Test real row and gap locks on the pinned stock schema. The evidence applies to the exercised InnoDB version and index pattern. Gap locks widen the write contention scope, especially for empty ranges.
- Use one existing member row to serialize cooperating writers and acknowledgment. This preserves the tested prompt projections and avoids a new coordination table. Every participating writer needs to follow the same lock order and transaction boundary.
- Model the stock statement order and one category in a local database. That isolates the failure and permits a repeatable positive control. Real PHP writer, cache, quiet-session and live installation checks remain necessary for full parity.

- Test a narrow enabled-plugin bootstrap seam on stock Discuz. This retains native authentication and access gates and requires an operator-maintained patch for the presence behavior. Its ordinary hooks and account maintenance remain under the deployment’s configuration.
- Count and page in one checked SQL statement. The count excludes other members and includes unread rows above the continuation. This requires window functions and a whole unread-set count on each page. The receipt covers a bounded local fixture.
- Keep the native poll an explicit SDK policy with no App fallback. A read-only installation issues no acknowledgment authority. The guarded write is a separate choice and uses normal forum initialization.
- Exercise the stock grouped writer through ordinary posting forms before coordinating it with acknowledgment. The fixture uses an existing-age test member, the stock plain editor, and a zero flood interval to make the two reply submissions reproducible. Other producers and deployed restrictions still need their own checks.
- Bind the cutoff to the existing auth cookie and salt-derived session key using a short-lived HMAC. The SDK submits each original proof once. The server verifies the time and credentials without maintaining a spent-ticket table, so a valid same-session ticket can be replayed until expiry.
- Take ownership of one primary transaction through the existing `mysqli` link. This makes errors fail the whole operation and fixes table routing for the prototype. Deployment qualification still covers alternate drivers, caches, additional writers and broader lock contention.
- Keep mail and account hooks outside the database transaction and evict prompt caches after commit. Database state is authoritative at commit. Effect delivery and stale cache refill require their own checks.
- Qualify the exact-second boundary with the real PHP helper and a fixture clock, plus later and subsequent reply effects through stock HTTPS forms. Independent readback is verified in SQL-only and shared Redis configurations, alongside the separate database race proof.
- Use a disposable database-local privileged connection to observe actual wait edges. The replay adds a short-held row lock and requires both observed edges before release. It covers the scheduled lock orders for one recipient and leaves production workload and lock contention unmeasured.
- Read both notice projections from primary in the guarded, cache-enabled bootstrap. This replaces the stock cache-based selection for notice rendering with one extra primary statement per affected authenticated request. It leaves the raw cache keys and PM semantics available to existing consumers. Already-running requests can retain prior data.
- Exercise late refill through an independent PHP process using the stock cache APIs and pinned Redis. This makes the ordering reproducible without adding test barriers to Discuz request handling. Other cache backends and custom template reads need deployment verification.
- Keep the ordinary template and its pre-effect rows in the guarded page. The new primary storage path mirrors stock scope and badge rules and holds the member lock through page selection and writes. The replay covers stock behavior, and custom handlers need their own qualification. The added locking reads can increase contention for busy accounts.
- Qualify implicit paging against one selected same-view subtype tab. Ambiguous markup yields an uncertain read effect because the underlying request may already have marked notices read. The separate browser Ignore All route retains its original scope.
