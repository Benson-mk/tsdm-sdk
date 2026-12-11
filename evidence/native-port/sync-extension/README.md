# Native forum sync research module

The installed SDK’s `downloadSync(memberId, { representation: "native" })` and `uploadSync(snapshot, confirmedText)` use `plugin.php?id=forum_sync:document`. The same forum session authorizes both requests. The installed snapshot binds the destination, member, form hash and host continuity. It is consumed on dispatch. The module derives the owner from the authenticated forum member and stores one opaque, revisioned UTF-8 document per UID. The test verifies the native traffic with TSDMApp unavailable. [SDK entry point](../../../src/forum-client/profile-client.ts) · [SDK guide](../../../docs/profile.md)

## Repeat the proof

Use Node.js 26 with the SDK’s locked dependencies, Docker Compose, and an extracted Discuz X5 checkout at `e5ccfa4cb134981ed7de1f7c0cd8f455224e213c`. The lab mounts the pinned source read-only. Its synthetic session cookies are accepted only by its loopback router. The router loads the actual X5 `formhash()` and `submitcheck()` helpers. The installed SDK uses the logical HTTPS origin `https://forum.test`, with the lab transport delivering those native requests to loopback HTTP. PHP executes the module and 11.4 InnoDB executes its writes. The database is disposable and uses temporary storage. [SDK replay](lab/consumer.mjs) · [Forum router](lab/router.php) · [Container configuration](lab/compose.yaml)

From the SDK repo root, set `TSDM_DISCUZ_UPSTREAM` to the pinned checkout and run:

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/DiscuzX
lab=evidence/native-port/sync-extension/lab
project=tsdm-native-sync-proof
(cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c <<'PINS'
15b3f2dbf08607cd62ff2d04a721d16c703f13251277e30066b9d32cce493a23  upload/source/function/function_core.php
6ada93b2490183dda4712225f2c1d9d7119734f7f002b723df2f600a451859d7  upload/source/class/helper/helper_form.php
PINS
)
npm run pack:sdk
docker compose -f "$lab/compose.yaml" -p "$project" up --build --wait -d
docker compose -f "$lab/compose.yaml" -p "$project" exec -T forum php /lab/prepare.php
endpoint=$(docker compose -f "$lab/compose.yaml" -p "$project" port forum 8080)
sh "$lab/replay.sh" dist/tsdm-sdk-0.2.1.tgz "http://$endpoint"
docker compose -f "$lab/compose.yaml" -p "$project" down
```

The December 12, 2026 run tracked 74 requests, including one pair of first writes and eight pairs of replacements launched from equal revisions. Each pair produced one 200 and one 409. Fresh reads checked the exact winning payload and revision. Other cases establish cross-member isolation, malformed-form and method refusals, session continuity, UTF-8 bytes at the 64 KiB ceiling, oversize rejection, exact seeded revision continuity, and reconciliation after a deliberately lost acknowledgement. The preceding SDK archive attempted two App sync GETs during the red check. The passing run made zero TSDMApp requests. [Recorded replay](receipt.json)

## Stock Discuz over HTTPS

A second replay installs the pinned stock Discuz distribution and standalone UCenter into fresh containers. The fixture imports and enables the module through stock server functions, then signs in through the served `member.php` login form. Two independent cookie jars authenticate as the same UID. A third signs in as a different UID. The SDK connects over HTTPS and the local TLS proxy forwards to the loopback PHP backend. [Stock replay](stock-lab/consumer.mjs) · [Fixture setup](stock-lab/configure.php) · [Pinned files](stock-lab/stock.sha256)

Run the stock replay from the SDK repo root. It installs the supplied tarball into a scratch consumer and cleans up its containers and database when done.

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/DiscuzX
stock_lab="$PWD/evidence/native-port/sync-extension/stock-lab"
(cd "$TSDM_DISCUZ_UPSTREAM" && shasum -a 256 -c "$stock_lab/stock.sha256")
sh "$stock_lab/replay.sh" dist/tsdm-sdk-0.2.1.tgz
```

The recorded run made 18 sync SDK requests with zero TSDMApp calls. Each concurrent pair produced one write and one matching conflict. The sessions received separate hashes and Secure, HttpOnly auth cookies. Using the first session’s snapshot with the second session’s cookie produced Discuz’s stock HTML 503, which the SDK reported as `uncertain`. A fresh read found the same revision. Ordinary logout ended only the requesting session, and the unrelated UID’s document stayed empty. [Stock HTTPS receipt](stock-lab/receipt.json)

The fixture uses disposable accounts and a local login policy without CAPTCHA, so it can check the normal credential and cookie contract repeatedly. Sequential sign-ins keep the stock sign-in flood gate outside the concurrency check. The writes themselves run concurrently. The fixture calls the native plugin import and cache functions from CLI, so interactive ACP installation remains a staging check. TLS uses a one-run certificate trusted by the test client.

## Deployment acceptance

The stock X5 dispatcher can load the module through the enabled `forum_sync` plugin. The import definition starts disabled. A forum operator can stage the [`forum_sync` module](forum_sync) under the forum’s normal plugin directory, import its JSON definition and run the installer. The stock replay qualifies registered dispatch, ordinary login, HTTPS and pre-module formhash refusal against the pinned release. Repeat those checks with the deployed forum’s session, ACL, proxy/cache and database configuration. Deployment can emit HTML refusals during Discuz’s account, formhash or access checks. [Dispatcher](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/plugin/plugin.php#L31-L66) · [Bootstrap checks](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/discuz/discuz_application.php#L420-L445)

The initializer creates the table on the primary configured for `forum_sync_document` using the forum’s table prefix. It checks InnoDB, the column shape and the UID as the sole unique index. The endpoint needs PHP with 64-bit integers and `mysqli` and a compatible MySQL/InnoDB primary. MariaDB 11.4.14 is the tested engine. The proxy and PHP request limits must allow at least 196,661 bytes for a worst-case URL-encoded 65,536-byte document with the current fields. Verify the actual configured storage, PHP driver, request limits and TLS behavior in staging.

For existing data, confirm the authority and live schema with the forum operator. Preserve every existing positive revision, account UID and opaque document together in an authorized offline import or common write authority. Verify bytes and revisions across the cutover. The lab seeds one example row at a historical revision and verifies that the next write advances it. The operator owns the migration and any freeze of old writes. [Revision and migration audit](../revisioned-sync-audit.md#migration-of-existing-sync-data)

## Trade-offs

- An explicit SDK option selects a fixed first-party module. This preserves current callers and lets consumers select a strict App-free path per workflow. The module has an installation and configuration cost.
- A dedicated nonpersistent primary connection keeps conflict reads authoritative and avoids the stock wrapper’s routing and reconnect/replay behavior. It costs a connection per storage request and currently targets `mysqli`. Prepared values keep document bytes independent of the SQL and forum page encoding. [Stock table routing](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/db/db_driver_mysqli_slave.php#L37-L91) · [Driver reconnect behavior](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/db/db_driver_mysqli.php#L140-L165)
- One InnoDB row per UID supports an atomic conditioned replacement. A unique insert handles revision zero. Every successful write advances a JS-safe integer, including identical content, and the reply follows commit. The integer serves as a revision and carries no wall-clock meaning. The caller owns merge and reconciliation after ambiguous delivery.
- Opaque binary storage and strict form decoding preserve UTF-8 bytes, including whitespace and NUL, while bounding requests and rejecting malformed, duplicate or wrong-session input. That choice uses the agreed three-field URL-encoded protocol and a 64 KiB decoded ceiling.
- The synthetic-session lab provides repeatable authorization, concurrency and failure evidence in a clean database. The stock replay adds ordinary login and native dispatch. TSDM’s staging ACLs, configuration and legacy cutover remain acceptance checks.
