# SDK #60 unread-notice diagnostics qualification

The candidate was built from `feat/sdk-59-forum-reads` at `0f0f71e39a97b0e1d25a658aa80abb41ec33b89c` plus the SDK #60 changes. The test consumer installed the exact archive offline in a fresh directory, verified the archive integrity in the install lock, imported `tsdm-sdk` by its public package name, and checked the consumer and the packed TypeScript guide using strict TypeScript.

## Reproduce with Node.js 26

Run from the ticket checkout. The direct guide check also requires Python with `requests`, Bash, curl, and jq.

```sh
npm ci
npm run pack:sdk
archive=dist/tsdm-sdk-0.1.2.tgz
shasum -a 256 "$archive"
node scripts/check-installed-notice-diagnostics.mjs "$archive" > notice-diagnostics-installed.json
python3 evidence/notices/check-direct-guide.py "$archive" > notice-diagnostics-direct.json
```

Both reports include the archive SHA-256 and exact observed requests. The installed report records public results and the guide output. The direct report includes expected and observed traces, diagnostic lines, and the hashes of both snippets extracted from the archive.

| Input | SHA-256 |
| --- | --- |
| Candidate archive | `9482983652a9f724342f345868364ebc830fce93fd83d19d3bde9fb30c319475` |
| Baseline archive | `8d5d269ee3e20e1b479adb9bd4553d75645c6ee6cb59c07a6c0e19090c734794` |
| `package-lock.json` | `a45ec3e7309a38ee1e29819196d6e55f960b9b0eba6e9ead502d547f9df704de` |
| `scripts/check-installed-notice-diagnostics.mjs` | `7c6f1c2c485e8f47c19a63ff4a52f7985c65576f7f5d1f0037587e9b779d6af1` |
| `tests/notices/diagnostics.mts` with its synthetic transport responses | `75152042120bf0a022543a9c369f9e5e9b4e85218be9e5f6050897e3c368163f` |
| `evidence/notices/check-direct-guide.py` with its synthetic loopback responses | `3a4b1757685d33176c6d604c6d717aa95ab5897352a8d48119764e498d23d900` |

Observed on Node `v26.0.0`, npm `11.12.1`, TypeScript `6.0.3`, Python `3.12.10`, requests `2.34.2`, curl `8.7.1`, and jq `1.7.1-apple`. Passing the baseline archive to the same installed consumer failed at the marked 403. The baseline returned `refused`, while the test expected `site-challenge`.

## Controlled observations

| Installed consumer cases | Observed outcome |
| --- | --- |
| Marked first-page 403 and 503 | `site-challenge`, one GET per case, unknown window |
| Original transport shape with 403, 503, and 429 | `refused`, `invalid-response`, and `rate-limited` respectively, one GET per case and no diagnostics |
| 429 after one page | `rate-limited`, two GETs, rows `8` and `7`, partial window, unproven account coverage, lower bound `100`, failed request ID `aabbccdd00112233-HKG` and delay `12` |
| Marked 503 after one page | `site-challenge`, two GETs, same rows and coverage, lower bound `100`, failed request date `2026-12-06T10:00:00.000Z` |
| Plain 503 and 403 with metadata | 503 retained `invalid-response`, request ID and zero delay. 403 retained `refused` and request ID. Each used one GET. |
| Duplicate names, repeated and coalesced values, bad controls and dates, and unsafe numeric delay | Baseline stop meanings with no ambiguous diagnostics, one GET per case |
| Wrong response URL or followed redirect | `invalid-response` and no diagnostics, one GET per case |
| Same member re-logged in during the continuation | `session-changed` and no diagnostics, two GETs, prior rows and lower bound retained |
| Host started a fresh poll after a challenge | One GET for the challenge and one GET for the separately invoked poll, which then established exhaustion |
| Interrupted explicit acknowledgement | One GET and one POST, `unknown-effect`, and `not-dispatched` when reusing the proof |

The 19 scenarios passed. The packed TypeScript guide printed `26771` with complete and exhausted coverage and printed `cleared` only for the separate acknowledgement invocation. Both direct HTTP examples passed 12 loopback cases each. Both stopped after a challenged continuation and printed `site-challenge`, `Retry-After: 12`, and `CF-Ray: aabbccdd00112233-HKG`. A challenged acknowledgement produced `unknown-effect` after one POST in each example.

## Deployment observations

This ticket sent zero requests to the forum. The supplied parent research separately records two anonymous status-route requests on December 6, 2026 HKT that returned marked HTTP 403 responses. Authenticated notice polling, live HTTP 429 and 503 responses, successful host verification and recovery, and plugin route availability remain unverified on the deployment.
