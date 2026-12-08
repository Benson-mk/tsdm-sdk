# SDK #67 local candidate qualification

Archive `tsdm-sdk-0.3.0.tgz` · SHA-256 `1c2f4947111494b7183c34d386093dd4e22751ece8462a5eff8cff08fc0453c5`

The local candidate used Node.js `26.0.0`, npm `11.12.1`, and TypeScript `6.0.3`. The clean offline install verified the public ESM import, strict NodeNext declarations without DOM or ambient types, and the archive’s SHA-512 lockfile integrity. The installed board/thread and discovery regressions passed 52 and 31 observations. The installed account suite passed 78 observations, including the packaged TypeScript account guide. Installed trades and moderation passed 68 and 110 observations. The MCP integration checkout passed `npm run check` in a disposable copy with the exact local SDK tarball installed.

The [sign-in receipt](sign-in.json) records 12 scripted journeys against an HTTPS loopback forum. The pre-change 0.2.0 package failed to identify challenges during both identity stages and their native fallbacks. Separate test-first runs reproduced the login-form challenge reported as a browser result and the credential-submission challenge reported as generic uncertainty. Against the 0.3.0 candidate, the two pre-submit stages stopped with zero credential POSTs. The submission and final-identity challenges recorded `possible` and one POST. Reusing the consumed form dispatched no further request. Plain HTTP 503 and HTTP 429 after dispatch retained `uncertain`. The receipt contains route labels, counts and synthetic diagnostics.

## Reproduce the local checks

Use Node.js 26, npm, OpenSSL, and the fixture directory at `test/data` from upstream commit `02df67e39ded906def5b868e8f8311ba735b316c`. The runners check their fixture hashes.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run pack:sdk
archive="$PWD/dist/tsdm-sdk-0.3.0.tgz"
shasum -a 256 "$archive"
node scripts/check-installed-sign-in.mjs "$archive"
node scripts/check-installed-account.mjs "$archive" "$UPSTREAM/test/data"
TSDM_READ_FIXTURES="$UPSTREAM/test/data" TSDM_DISCOVERY_FIXTURES="$UPSTREAM/test/data" \
  node scripts/check-installed-sdk.mjs "$archive"
node scripts/check-installed-trades.mjs "$archive"
node scripts/check-installed-moderation.mjs "$archive"
node tests/release-notes.mjs
```

## Live guest check and release boundary

The installed README example ran once on December 8, 2026 Hong Kong time, signed out at `https://www.tsdm39.com`. Board `17` returned HTTP 403 classified as `site-challenge`. The example stopped before a thread request. The [redacted live receipt](live-guest.json) identifies the archive and retains the observed request and exit status. To repeat the normal check, copy the first TypeScript example from the installed package README and run `node --use-system-ca --use-env-proxy check-live-guest.ts https://www.tsdm39.com 17` on the configured proxy host.

Release qualification under ADR 0007 remains pending. The 0.2.0 exception applied to that release. A production MCP pin needs the immutable GitHub Release asset and its manifest under ADR 0004. The installed MCP check used a local path in a disposable checkout. A hosted candidate still needs its own digest and qualification record.
