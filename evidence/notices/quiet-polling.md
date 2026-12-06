# SDK #62 quiet unread-notice polling qualification

The candidate was built from `feat/sdk-59-forum-reads` at `9618457ad56e6c40fa1f642942f686eb131024a4`, which includes SDK #60, plus the SDK #62 changes. The upstream route reference is the `quietUrl` method in the TSDM client checkout at `3ec8772714d2000f77dc68e0f7e62a8e195be34c`. All request and response fixtures used for qualification were synthetic.

## Reproduce with Node.js 26

Run from the ticket checkout. The direct guide check also requires Python with `requests`, Bash, curl, and jq.

```sh
npm ci
npm run pack:sdk
archive=dist/tsdm-sdk-0.1.2.tgz
shasum -a 256 "$archive"
node scripts/check-installed-notice-diagnostics.mjs "$archive" --quiet > quiet-installed.json
node scripts/check-installed-notice-diagnostics.mjs "$archive" > diagnostics-regression.json
python3 evidence/notices/check-direct-guide.py "$archive" > quiet-direct.json
```

The Node runner installs the candidate offline in a fresh directory, checks the install-lock integrity, imports `tsdm-sdk` by package name, and type-checks its consumer and the packed TypeScript guide. The reports include the archive SHA-256, inputs, exact request traces, and observed outcomes. The direct guide report also hashes the Python and Bash snippets extracted from the archive.

| Input | SHA-256 |
| --- | --- |
| Candidate archive | `e9b1359845c812249304b3651c7a1a2b2d233a8eef55d5a4fecdd4c8344d91c0` |
| Integrated #60 baseline archive | `9482983652a9f724342f345868364ebc830fce93fd83d19d3bde9fb30c319475` |
| `package-lock.json` | `a45ec3e7309a38ee1e29819196d6e55f960b9b0eba6e9ead502d547f9df704de` |
| `scripts/check-installed-notice-diagnostics.mjs` | `4d153fc81c6ef7a9a1fb51f97ada06d1164bd75b9069a793cfb44bfb73ed2bcd` |
| `tests/notices/quiet.mts` | `4ff86b0335c5e1d56a12e806e7cb12082534d64e5462f1436f4198e6e355f7ef` |
| `tests/notices/diagnostics.mts` | `5ff2436d9a51985a8f9216b88bf0fb310dadbf4758119cf532aa16861dc96f64` |
| `evidence/notices/check-direct-guide.py` | `99c549f4e1bad2f044458ad6bc7f931705319bf10b0503b16b0dd4040d6a4d4d` |

Observed on Node `v26.0.0`, npm `11.12.1`, TypeScript `6.0.3`, Python `3.12.10`, requests `2.34.2`, curl `8.7.1`, and jq `1.7.1-apple`. The installed route test first failed on the #60 archive because the old result lacked `route`. The installed fallback test then failed before the fallback gate was implemented because a strict first-page 404 returned `invalid-response`. The loopback quiet-route test failed against the earlier packed guide before the examples accepted the quiet flags.

## Controlled observations

| Scenario | Observed outcome |
| --- | --- |
| Default, explicit regular, and both quiet policies on a working endpoint | Each used one `notify` GET with the specified route and no status preflight. Quiet GETs omitted the regular plugin ID. |
| Qualified first-page 404 and `ok: 0, error: "action"` | Strict mode stopped as `quiet-unavailable` after one quiet GET. The authorized fallback performed a quiet GET followed by a regular GET with the original lower bound. |
| Challenges, HTTP 429 and plugin `busy`, refusal, plain 503, ambiguous HTML, plugin `off`, bad response URL or redirect, mismatching error or page evidence, network failure, re-login during probe | The attempt stopped at the quiet GET and made zero regular requests. |
| `maxPages: 1` | An accepted quiet page consumed the budget. A rejected quiet probe allowed one regular page, including when that page indicated a continuation. |
| Quiet and fallback account scans | The first GET used `since=100`, the continuation used `before=100_7`, and the inclusive rows were `8` and `7`. A terminal account scan advanced the lower bound to the first accepted page's time, `160`. |
| Older backlog after the inclusive window | A valid older row established window completion with account coverage unproven. The result could not authorize `seen`. |
| Unsupported, challenged, rate-limited, malformed, or nonadvancing continuation | The attempt stayed quiet, preserved rows `8` and `7`, retained lower bound `100`, and left account coverage unproven. |
| Different member or same member re-logged in during continuation | The result retained the original member and accepted rows. It discarded the returned page and sent no acknowledgement. |
| Missing session and invalid page budget | Both reported `route: "none"` with an empty trace. |
| Explicit acknowledgement | Each deliberate POST used regular `seen` with `formhash=fixture-first&notice=160`. A challenge yielded `unknown-effect`. Reusing the proof sent nothing. A fresh scan and separate call could clear. Missing first-page proof fields and a changed continuity prevented dispatch. |

All 44 quiet scenarios and 19 #60 regression scenarios passed. The packed TypeScript guide ran default polling, regular acknowledgement, and quiet polling with a deliberate regular acknowledgement. Both packed direct guides passed 23 loopback cases each. Actual HTML challenge bodies at HTTP 403 and 503 stopped scans that allowed fallback, including before the first page and on a continuation. Neither example attempted the regular route or acknowledged the notices in those cases.

## Deployment observations

This ticket sent zero requests to the forum. The separate parent research recorded two marked anonymous HTTP 403 status-route responses on December 6, 2026 HKT. The deployment's quiet plugin availability, authenticated quiet polling, and actual effects on visible presence, last-visit time, and online time remain unverified.
