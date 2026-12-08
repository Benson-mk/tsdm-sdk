# SDK #67 local 0.2.1 attended candidate

The archive `tsdm-sdk-0.2.1.tgz` has SHA-256 `00955bbb50352685f9b6dbcc4cab6c38635a0b166f118202a2e402d7f661d2b4`. The packaged README now specifies an existing-tab operator handoff using an explicit bookmark click and local file import. The earlier bridge-only controlled replay examined archive SHA-256 `4593636c765041600d9f4756555707ea15142fead6840504f878c68bd022305c`. The prior [compatibility and live cancellation receipts](../README.md) identify their earlier archive.

## Controlled installed checks

The previous checker rejected the new attended protocol before implementation. The first bookmark projection also failed the regression for the observed board link shape, `forum.php?mod=viewthread&tid=627746&extra=page%3D1`. The current bookmark retains the literal `href` and scopes `thread_subject` to `#postlist`. Controlled tests reproduce the observed link shape with a fictional thread ID and exercise the actual encoded bookmark in a simulated DOM, including the operator confirmation and same-tab marker. The successful cases passed that projection through the installed SDK and confirmed the requested thread retained the `extra` parameter. An unrelated footer heading is present in the fixture.

All 18 controlled cases passed. They distinguish fresh attended captures, already-visible or cached captures, and offline replay. They also cover wrong URL, tab and journey, stale strict-bridge inputs, missing guest evidence, a verification response, mismatched visible post text, operator cancellation, and input closure. The successful controlled journeys decoded board `17`, the linked thread `42`, and readable post `101` from fictional documents. These tests establish installed SDK handling of supplied evidence. No browser provenance comes from these tests. [Handoff results](document-handoff.jsonl)

The exact archive passed a clean offline install, public import, strict declarations, and compile of the installed HTTP guest example on Node.js `26.0.0`, npm `11.12.1`, and TypeScript `6.0.3`. All 16 installed sign-in cases and the exhaustive legacy caller check passed. The published baseline used its verified digest and the same cases. Removing the new optional diagnostics left identical case outcomes, request order and POST counts. [Current sign-in receipt](sign-in.json) · [Published baseline receipt](../baseline.json)

Additional installed regressions passed 78 account, 62 profile, 52 board/thread, 31 discovery, 68 trade and 110 moderation observations, 11 Member Client result groups and 138 online observations. The account and profile examples and the release-note rehearsal passed. The fixture readers verified upstream pins at `02df67e39ded906def5b868e8f8311ba735b316c`.

## Local preview workflow rehearsal

The package, artifact preparation and release-note shell steps from SDK CI ran locally with the manual-preview inputs, Node.js `26.0.0`, npm `11.12.1`, OpenSSL and TypeScript `6.0.3`. The resulting tarball was byte-identical to the attended archive above. The manifest, clean install receipt and sign-in receipt agreed on its SHA-256. The sign-in check compiled the exhaustive legacy caller and the diagnostic-aware caller from the candidate's public declarations. The published `0.2.0` archive matched its release manifest, compiled the same legacy caller and passed the same 16 scenarios. Candidate and baseline result kinds, request order and POST counts agreed. The candidate recorded all four challenge stages.

The preparation step rejected a stale sign-in digest, wrong sign-in version, missing diagnostic typecheck and mismatched clean-install digest. The rendered notes pinned the guide and evidence links to the manifest's source commit and marked release qualification pending. Rendering in release mode exited nonzero while the versioned qualification record was absent. The account, profile, member, pinned board/thread and discovery, trades, moderation and 18 controlled document-handoff checks passed again on the rehearsal archive.

The local manifest records the worktree's base commit. The build used uncommitted source and the GitHub Actions upload step was outside the rehearsal. Use the reviewed hosted source ref and its Actions manifest for release provenance. [Preview and installed check commands](../../../../../docs/releases.md#preview-and-qualify)

## Local installed SDK with live browser documents

On December 8, 2026 Hong Kong time, the lead used the actual existing signed-out Chrome tab at `https://www.tsdm39.com`. The installed SDK requested board `17` and then the thread returned by that board. On each request, the lead supplied the scoped public document from the selected tab. The SDK returned guest identity on both reads, the linked thread `627746`, and unrestricted post `35837971`. It matched 14 characters of text observed in the visible post. The receipt retains route order, document digests, public resource IDs and the match length. [Redacted browser-document receipt](sdk-public-dom-receipt.json)

The lead used a separate harness that imported `createForumClient` from the installed `tsdm-sdk` package. It checked the lockfile against the archive and matched each supplied document to the SDK's exact URL, the same tab identifier and a per-request ID. The harness source `document-reader/observe.mjs` has SHA-256 `012c8b9926c69adb4c703e11a470dc160e4c78eea423743c24738c0fa6298364`. Its archive was byte-identical to the worktree tarball. The installed package metadata, JavaScript entry and declaration entry matched the archive, and the consumer lockfile matched its SHA-512 integrity.

The harness supplied local `200` and `none` values so the SDK could decode each public document. Forum HTTP status and redirect chain were unobserved, and the receipt stores both as `null`. This is live browser-document evidence for the installed SDK. It does not establish network freshness or the result of the separate README HTTP example. The separate bookmarklet attempt was cancelled at the board before a thread request. The successful DOM journey used neither that bookmarklet transport nor the HTTP README example.

## Local signed-out HTTP README check

The lead separately ran the TypeScript example extracted verbatim from the installed README on December 8, 2026 Hong Kong time. The SDK used actual network access and failed at the first board `17` request to `https://www.tsdm39.com` with `site-challenge` and exit code `1`. The example stopped before a thread read. The supplied outcome did not include a numeric HTTP status. The archive, its installed README and the extracted source were compared byte-for-byte, and the execution result was reported by the lead. [Redacted README HTTP receipt](readme-http-receipt.json)

## Later observations on December 8, 2026

At 22:22 Hong Kong time, the previously rendered thread `627746` still showed readable post `35837971`. Fresh navigation to its exact findpost URL and then to board `17` in the same signed-out tab showed the forum's explicit members-only login wall. This was a browser-only observation, with HTTP status unobserved. The earlier successful SDK read used public browser documents supplied to the installed SDK. [Redacted browser login-wall receipt](browser-login-wall-receipt.json)

At 22:23 Hong Kong time, the lead separately ran the same installed README HTTP example against board `17`. The archive and example digests matched the first run. The SDK returned `permission` and the example exited `1` before reading a thread. Both HTTP attempts left guest qualification open. [Redacted second README HTTP receipt](readme-http-permission-receipt.json)

## Reproduce the handoff contract

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run pack:sdk
archive="$PWD/dist/tsdm-sdk-0.2.1.tgz"
node tests/install/browser-document-handoff.mjs "$archive"
node scripts/check-installed-sign-in.mjs "$archive"
```

The same installed regression procedures in the [earlier record](../README.md#reproduce) also apply to this archive. The [operator handoff guide](../../../../../docs/guest-document-handoff.md) describes the bookmark, local file import, and fresh-navigation requirements.

## Hosted qualification still open

1. Run the nonpublishing preview from a reviewed 0.2.1 source ref. There is no hosted artifact recorded for the current correction. Bind the preview archive to its source and compare its SHA-256 with the hosted manifest and receipts. The hosted build can produce different bytes from the local candidate.
2. Qualify those exact hosted bytes in a fresh Node.js 26 consumer. Verify the public import and strict declarations, and rerun the installed compatibility, account and affected consumer regressions. Use the published 0.2.0 tarball for the exhaustive-caller baseline. Keep the local DOM receipt tied to its recorded digest. Repeat the browser-document observation on the hosted archive if its digest differs and that evidence is needed for hosted disposition.
3. Run the signed-out HTTP example extracted from the hosted package README against board `17` and the thread it returns. A challenge or incomplete read leaves that gate open for explicit maintainer disposition under ADR 0007. The two local exact-archive HTTP checks stopped at the board with `site-challenge` and `permission`, respectively. The hosted HTTP gate and live bookmarklet qualification remain open.
4. Record the hosted digest, exact results, carried-forward evidence and any disposition in `evidence/release/0.2.1/README.md` after preview. This local record stays outside that release evidence path.
