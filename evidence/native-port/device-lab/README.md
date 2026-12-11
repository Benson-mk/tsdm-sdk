# Native managed forum logins

This research extension uses ordinary Discuz HTTPS login and a forum-owned registry. The managed policy is selected by UID on the forum's primary database. The extension adds a random host-only Secure, HttpOnly cookie to the ordinary auth cookie. It binds their digests to an immutable login generation and admits a managed member only after checking both the stock authentication and the authoritative registry. Registration attaches an installation UUID as metadata. The UUID does not act as a credential. The registry authenticates requests before ordinary online-session initialization, and registration, revocation and logout take a lock on the account's policy row before changing state.

## Replay

Use Node.js 26, Docker Compose, OpenSSL and an exported Discuz X5 tree at `e5ccfa4cb134981ed7de1f7c0cd8f455224e213c`. The runner checks the source hashes, installs stock Discuz, enables the module using the native plugin registry, and enrolls two disposable members. The environments keep alternate automatic and synchronized login off. It reuses the Spaces stock installer and trust-limited HTTPS bridge, and disposes of the database and consumer after each run.

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/DiscuzX-at-e5ccfa4
npm run pack:sdk
sh evidence/native-port/device-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
```

The parent SDK control used the same stock login setup and stopped when native device discovery attempted to dispatch TSDMApp. The transport blocked the attempt before sending it. The separate [control receipt](stock-control.json) records the three initial ordinary identity checks. Replay the parent with `TSDM_DEVICE_BASE_LAB="$PWD/evidence/native-port/space-stock-lab" sh evidence/native-port/device-lab/replay-stock-control.sh /path/to/parent.tgz`.

Both clean runs produced the same 32-request native SDK trace and 32 additional ordinary HTTP observations. The tests verify independent persistence of B's exact revoked generation, denial on two ordinary pages and a protected POST, unchanged access for another login of the same UID and for another account with the same UUID, and durable denial after visible removal. The runs also check rejected formhash and stale targets, pending revocation, fresh enrollment, logout, expiry, an unavailable primary table, and restored access after the table returns. The installed consumer, profile and account checks passed on the same archive. [Replay receipt](receipt.json)

## Research boundaries and trade-offs

- Exact-generation selection and the primary account lock make list-to-submit drift explicit. An authorization check that occurs after revoke commits denies the saved generation. Work that was authorized before the commit may finish.
- Direct primary checks avoid stale authentication results and add a primary connection and lookup to accepted stock authentications. An unavailable authority returns HTTP 503. The fixture uses PHP 8.4 with `mysqli`, MariaDB 11.4 and a single configured primary. The installer refuses to adopt pre-existing tables. Byte-exact UUID columns preserve independent member scope and allow a new generation after removal while a tombstone keeps the earlier login denied.
- The random companion binding adds a cookie and two durable tables. Ordinary forum form hashes still authorize writes. Logout ends a managed generation. The server limits session-length cookies to one day and remembered logins to 30 days. One current registered generation can update its metadata. New generations require fresh stock authentication. Pending logins are visible by generation and have their own enrollment limit. `lastSeen` records the device registry's last registration or metadata update, and `notified` is false in this bench.
- The bootstrap patch and accepted-login issuance need qualification for each enabled authentication provider and forum entry point. This replay targets interactive desktop login and ordinary member, forum, and plugin routes. TSDM's production schema, proxies, deployment policy, account-maintenance paths, mobile, ACP, REST and linked authentication are separate qualification work. The research patch is not a production deployment procedure.
- The SDK uses explicit native selection. A separate narrow probe reports revocation only for an exact retained member, UUID and generation presented by the original saved binding. Generic refusals remain inconclusive. The transport retains each cookie jar and redacts it from evidence.
- Existing TSDM device records and saved credentials require an operator-confirmed mapping or authorized migration and re-enrollment. Registry metadata alone does not establish that mapping. A production downgrade or restore needs to preserve prior denials. This replay issues its own managed credentials to disposable accounts.
