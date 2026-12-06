# SDK #64 online friends and selected UID qualification

The candidate was built from `feat/sdk-59-forum-reads` at `f6ac5283a95f32a0e2c1737ed276a7fe436fcc41` plus the SDK #64 changes. The request contract is pinned to the TSDM client v1.65.1 checkout at `3ec8772714d2000f77dc68e0f7e62a8e195be34c`. New scope qualification used synthetic accounts and responses.

## Reproduce with Node.js 26

Run from the ticket checkout. The direct guide replay requires Python with `requests`, `sh`, curl, and jq.

```sh
npm ci
npm run pack:sdk
archive=dist/tsdm-sdk-0.1.2.tgz
shasum -a 256 "$archive"
node scripts/check-installed-members.mjs "$archive" --online > online-scopes-installed.json
python3 evidence/members/check-direct-guide.py "$archive" > online-scopes-direct.json
node scripts/check-installed-sdk.mjs "$archive" > package-smoke.json
node scripts/check-installed-notice-diagnostics.mjs "$archive" > notice-diagnostics-regression.json
node scripts/check-installed-notice-diagnostics.mjs "$archive" --quiet > quiet-notice-regression.json
```

The member runner installs the archive offline in a fresh directory, checks install-lock integrity, imports `tsdm-sdk` by package name, and type-checks the consumer and the packed TypeScript guide. The reports carry the candidate hash and exact observed requests. The direct replay runs the Python and curl snippets extracted from that archive and checks each query, method, and synthetic session.

| Input | SHA-256 |
| --- | --- |
| Candidate archive | `3c31fd770c76075858c94a9e01ac79f7f1646fb9456cd688119438fc02c959c7` |
| Integrated #63 baseline archive | `8bb43c43d21e3bca5fb9296f4d25ab7d4e163e85d202f798152e8bf1fec27cb4` |
| `package-lock.json` | `a45ec3e7309a38ee1e29819196d6e55f960b9b0eba6e9ead502d547f9df704de` |
| `scripts/check-installed-members.mjs` | `a828593a92cb96d055aa5366ba1f3d96326af667107e5baf2c9f42407fd4e0f3` |
| `tests/install/online-members.mts` | `dcb758844915ce33fcf5c984ba619454990690bd80765eadaea2add32281dd19` |
| `tests/install/members.mjs` | `ab467d66f3dbc22a35295f34208670e11a8bf17a092471093903edcb3fb38b81` |
| `evidence/members/check-direct-guide.py` | `68fc1076c15a730d82c307e967d54c7205fb7cca46463ffe25f9c1d880b8f4d5` |
| Pinned upstream `lib/features/online/repository/online_repository.dart` | `ae158d3784b9818d4be0b4e651885e2337288210888eb998368cbcefc39266a0` |

Observed on Node `v26.0.0`, npm `11.12.1`, TypeScript `6.0.3`, Python `3.12.10`, requests `2.34.2`, and curl `8.7.1`. The integrated archive returned `invalid-input` for the first selected-UID test. The next installed test reproduced acceptance of an out-of-set row before the membership guard was added. The friends test failed before friends support was added, and the direct replay failed against the earlier packed guide before it accepted a scope.

## Controlled observations

| Scenario | Observed outcome |
| --- | --- |
| Friends and selected UIDs | Each operation used fresh `status` then one fresh list GET with the same continuous session. Both omitted the `page` query and exposed only non-paginated results. |
| ID boundaries and validation | A 100-ID batch sent one list request with the entire comma-separated batch. Empty, oversized, malformed, sparse, and incompatible inputs sent zero requests. Repeat IDs counted toward the raw input bound. |
| Mutation during capability and list transport | Replacing the input with 101 IDs during status left the wire query and accepted rows tied to the original two IDs. Adding an ID during list transport did not qualify an out-of-set row. |
| Viewer, origin, redirect, and scope mismatch | Each affected scope discarded the response and stopped at the failing phase. Account continuity changes during either request also ended the read. |
| Capability and failure handling | An absent capability stopped after status. Marked challenges and rate limits preserved their request-local diagnostics. Misplaced page continuation evidence and malformed rows returned `incomplete`. |
| Returned subset, empty lists, and visibility | Missing selected IDs remained absent from the returned rows. Qualified empties succeeded with unknown visibility. An unqualified invisible row withheld the result. Explicit friends visibility permission exposed the qualified hidden row and count. |
| Public declarations | Strict consumer compilation accepted both new query forms, retained the paginated default overload, and rejected pagination or ID fields on incompatible scopes. |

All 56 new scope observations, 73 existing structured member observations, and 10 existing member scenarios passed. Each packed direct guide passed 13 new scope cases and 11 earlier online-list cases. The full direct replay verified 126 exact loopback requests. The standard installed package smoke check passed, and the notice diagnostics and quiet-poll suites passed 19 and 44 cases respectively against the same archive.

## Deployment observations

This ticket sent zero requests to the forum. The separate parent research recorded two marked anonymous HTTP 403 status-route responses on December 6, 2026 HKT. Live capability, authenticated friends and selected-UID results, and account-specific visibility remain unverified.
