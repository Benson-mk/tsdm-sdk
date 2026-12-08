# SDK #67 local 0.2.1 compatibility candidate

This historical record covers the earlier browser checker and archive. Use the [attended candidate record](attended/README.md) for the current host and digest.

The candidate is `tsdm-sdk-0.2.1.tgz` with SHA-256 `aef616ab7cdc46f84628a8018fb002a2418974a004e8d86c4bc4140ae79f77d1`. The previously qualified local and hosted `0.3.0` bytes are separate historical candidates.

## Installed checks

The published 0.2.0 tarball matched its manifest SHA-256 `24683c7da024c70d102386a10bb577ffa43e5d3f4a4bd7fd9e82e5fdd406c679`. Unchanged exhaustive TypeScript callers compiled against the published baseline and this candidate. The original 0.3.0 candidate failed the same exhaustive checks before the correction. All 16 HTTPS loopback scenarios passed against each of 0.2.0 and 0.2.1. Their ordinary results, request order and POST counts matched throughout. The candidate adds optional challenge evidence, including on a successfully recovered native identity. The diagnostic-aware host stopped on the recovered guest with zero credential POSTs. Plain 503 followed by a native challenge retained `unavailable`. A rate limit followed by a native guest retained `guest`. A rate limit followed by a native challenge retained `rate-limited` with evidence. The form retained its browser reason and URL. The challenged credential POST stayed `uncertain`, and the consumed form dispatched no duplicate. [Published baseline receipt](baseline.json) · [Candidate receipt](sign-in.json)

The clean install, public import, strict declarations and exact installed HTTP guest example compiled on Node.js `26.0.0`, npm `11.12.1`, and TypeScript `6.0.3`. The installed account and profile examples compiled and executed. The installed regressions passed 78 account, 62 profile, 52 board/thread, 31 discovery, 68 trade, and 110 moderation observations, plus 11 Member Client result groups and 138 online observations. The release-note rehearsal passed. The fixture readers verified their pins at upstream `02df67e39ded906def5b868e8f8311ba735b316c`.

## Reproduce

From the SDK checkout, install its locked development dependencies. Use Node.js 26, OpenSSL for HTTPS loopback, and the fixture export from the upstream commit above. Set `BASELINE` to the verified published `tsdm-sdk-0.2.0.tgz`, and set `UPSTREAM` to the fixture export root.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run pack:sdk
archive="$PWD/dist/tsdm-sdk-0.2.1.tgz"
node scripts/check-installed-sign-in.mjs "$BASELINE" --legacy
node scripts/check-installed-sign-in.mjs "$archive"
TSDM_READ_FIXTURES="$UPSTREAM/test/data" TSDM_DISCOVERY_FIXTURES="$UPSTREAM/test/data" \
  node scripts/check-installed-sdk.mjs "$archive"
node scripts/check-installed-account.mjs "$archive" "$UPSTREAM/test/data"
node scripts/check-installed-profile.mjs "$archive" "$UPSTREAM/test/data"
TSDM_MEMBERS_UPSTREAM="$UPSTREAM" node scripts/check-installed-members.mjs "$archive" --online
node scripts/check-installed-trades.mjs "$archive"
node scripts/check-installed-moderation.mjs "$archive"
node tests/release-notes.mjs
```

## Live attempt and handoff regression

The exact archive received HTTP 403 classified as `site-challenge` on the board 17 GET. The original Chrome tab closed while the obsolete checker was waiting at its prompt. Enter cancelled that process with exit code 1 and produced the [redacted live receipt](live-guest-cancelled.json). It records one board navigation and no thread request. The live board-to-thread check remains incomplete.

The local test reproduced the hang before the fix by closing the page at the prompt with the terminal input still open. After the fix, closing the page, context, or browser exits with code 1 and emits the same observed challenge with `handoff: "browser-closed"`. Pressing Enter, closing terminal input, and typing `continue` while the page is still challenged also exit with code 1. Each case emits a redacted exact-archive receipt with one board request, releases the prompt and browser, and removes the temporary install. The Chrome test driver intercepts the loopback-origin fixture before network dispatch. [Controlled results](browser-handoff.jsonl)

The earlier checker and regression tests were outside the npm package, so that lifecycle-only fix left the archive SHA-256 above intact. The approved existing-tab requirement superseded that checker. The recorded outcomes apply to the historical archive and test setup.
