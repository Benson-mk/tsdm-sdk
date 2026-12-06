# SDK #63 structured online-member qualification

The candidate was built with `feat/sdk-59-forum-reads` at `42cbf19` plus the SDK #63 changes. This tip includes #60, #61, and #62. The route and fields were checked against the pinned client at `3ec8772714d2000f77dc68e0f7e62a8e195be34c`. All qualification responses and cookies were synthetic.

## Reproduce with Node.js 26

Run from the ticket checkout. The direct guide check also requires Python with `requests`, `sh`, curl, and jq.

```sh
npm ci
npm run pack:sdk
archive=dist/tsdm-sdk-0.1.2.tgz
shasum -a 256 "$archive"
node scripts/check-installed-members.mjs "$archive" --online > online-installed.json
python3 evidence/members/check-direct-guide.py "$archive" > online-direct.json
node scripts/check-installed-notice-diagnostics.mjs "$archive" > notice-diagnostics-regression.json
node scripts/check-installed-notice-diagnostics.mjs "$archive" --quiet > quiet-notice-regression.json
```

The member consumer installs the archive offline in a fresh directory, checks install-lock integrity, imports the public package, and type-checks the consumer and the packed TypeScript guide. The reports carry the candidate archive hash and exact observed requests. The direct replay runs both snippets extracted from that archive and checks the query fields and fixture session on every request.

| Input | SHA-256 |
| --- | --- |
| Candidate archive | `8bb43c43d21e3bca5fb9296f4d25ab7d4e163e85d202f798152e8bf1fec27cb4` |
| Baseline archive, before the integration tip advanced to include #61 | `e9b1359845c812249304b3651c7a1a2b2d233a8eef55d5a4fecdd4c8344d91c0` |
| `package-lock.json` | `a45ec3e7309a38ee1e29819196d6e55f960b9b0eba6e9ead502d547f9df704de` |
| `scripts/check-installed-members.mjs` | `a828593a92cb96d055aa5366ba1f3d96326af667107e5baf2c9f42407fd4e0f3` |
| `tests/install/online-members.mts` | `e58c7998821d6df4325ff1cae106b9bc5b77bda604d46dd1c2999d84af026e45` |
| `tests/install/members.mjs` | `ab467d66f3dbc22a35295f34208670e11a8bf17a092471093903edcb3fb38b81` |
| `evidence/members/check-direct-guide.py` | `ab8768fae63014bd4027f73d93a8ea1eb98bda96679c93c4e53228b0fe07ce60` |
| Pinned upstream `test_1433_quiet_poll_online_test.dart` | `fca5cc1ace59b718478a2526603cd03592d00be9946c5791298d962ac76aee56` |
| Pinned upstream `lib/features/online/models/online_members.dart` | `01aa5410fa2454a08f9a17d7b700f67e2cf83de7546d471dec013cb76157c542` |

Observed on Node `v26.0.0`, TypeScript `6.0.3`, Python `3.12.10`, requests `2.34.2`, and curl `8.7.1`. The first installed case failed on the baseline because `readOnlineMembers` was absent. The subsequent page, malformed capability, and structured rate-limit metadata cases failed before their respective implementations. The direct check first failed on the earlier packed guide because the online helper was absent.

## Controlled observations

| Scenario | Observed outcome |
| --- | --- |
| First page and next page | Each used fresh `status` then one fresh schema 79 list GET, with the original session. Page one omitted the wire page parameter and the next request sent `page=2`. |
| Missing capability, malformed flag or status, missing or different status viewer | The result stopped at capability with the applicable reason and sent zero list GETs. |
| Incorrect list viewer, scope, schema, type, or page | The result rejected the returned page and sent nothing further. Viewer tests covered missing and different UIDs and a signed-out status. |
| Session replacement and wrong URL or redirect evidence | An interrupted request stopped at that phase. Unqualified responses supplied no diagnostic metadata. |
| Marked 403 or 503, HTTP 429, and structured `busy` | Both phases preserved the failure and usable metadata from the failed response. Successful status metadata did not carry into a list failure. Plain 403 and 503 remained distinguishable. |
| Empty and partial pages | A qualified empty list returned `online-members` with empty rows. Invalid counts, incomplete paging, duplicate rows, and malformed rows returned `incomplete`. |
| Ordinary, unknown, and privileged visibility | Omitted fields yielded `null` and zero counts survived. The paged total and the forum-wide counts stayed independent. An invisible count was withheld without permission, and a supplied invisible row without permission invalidated the page. Explicit permission exposed the qualified hidden row and count. |
| Existing native read | `readFriends({ scope: "online" })` still returned fictional member `204` through the existing native test. |

All 73 structured scenarios and 10 existing member scenarios passed. The direct replay passed 11 structured cases per language and the prior direct member journeys, with 88 exact loopback requests overall. The snippet cases include paged and privileged results, valid empty, missing capability, redirects, wrong viewers and pages, malformed and unqualified invisible rows, and HTML challenge interruption. The notice diagnostics and quiet-poll suites also passed 19 and 44 cases respectively against this archive.

## Deployment observations

This ticket sent zero requests to the forum. The separate parent research recorded two marked anonymous HTTP 403 status-route responses on December 6, 2026 HKT. The deployment's advertised `online` capability, authenticated schema 79 results, visible or invisible counts, and privileged behavior remain unverified.
