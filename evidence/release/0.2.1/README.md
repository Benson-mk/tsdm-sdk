# SDK 0.2.1 hosted candidate qualification

GitHub Actions PR build `48108746327` produced `tsdm-sdk-0.2.1.tgz` from test merge `41886da26c8e6e06ed5db7c63d5228c262feae78`. SHA-256 `5ea4deb08c4c6500062763a31a890889f836efd6630c0bf78794322284a23959` identifies the qualified bytes, including builds from a later source commit that reproduce this digest. CI verified a clean installation on Node.js v26.13.1 and stored the candidate manifest. [Build](https://github.com/Benson-mk/tsdm-sdk/actions/runs/48108746327) · [Manifest](release.json) · [Install receipt](install.json)

| Check | Observed result |
| --- | --- |
| Sign-in through the installed public API | The published 0.2.0 baseline and the candidate produced identical ordinary results, request order and credential POST counts across 16 scenarios. The candidate compiled the legacy and diagnostic-aware TypeScript consumers and reported all four challenge stages. A challenged submit returned `uncertain` after one POST. [Sign-in receipt](sign-in.json) |
| Controlled public guest recovery | All 48 cases passed. The installed SDK followed the board link to thread `42` and matched readable post `101` after a simulated challenge. The regression suite checks that conflicting thread identifiers cannot produce a successful receipt. [Guest replay](guest-replay.jsonl) |
| Adjacent installed regressions | Fixture-backed board and thread reads, discovery, account and profile examples, members, online, trades and moderation passed on this archive. [Regression summary](regressions.json) |
| Historical live observation | On December 9, 2026 in Hong Kong, the earlier preview made one signed-out GET for board `17`, received HTTP `403` and returned `permission`. The maintainer retired live guest requests for this release. [Live receipt](signed-out-live.json) · [Earlier preview manifest](preview-48082340208/release.json) |

Reproduce from the SDK feature checkout with Node.js 26, the repository's locked development dependencies, OpenSSL and the qualified archive. Set `archive` to its absolute path. Verify the SHA-256 before running. The regression summary identifies the pinned fixture revision for the additional installed checks.

```sh
shasum -a 256 "$archive"
node tests/install/browser-document-handoff.mjs "$archive"
node scripts/check-installed-sign-in.mjs "$archive"
```

The 0.2.1 sign-in change affects identity and credential submission diagnostics. The regression summary records the affected and adjacent installed checks against these bytes. For other operations, the prior per-operation baselines and their scope are recorded in the [0.2.0 qualification](../0.2.0/README.md). A later build with a different digest requires qualification against its own bytes. [Approved scope in SDK #67](https://github.com/Benson-mk/tsdm-sdk/issues/67)
