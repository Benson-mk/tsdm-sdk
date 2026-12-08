# SDK 0.2.1 hosted candidate qualification

GitHub Actions preview `48082340208` built `tsdm-sdk-0.2.1.tgz` from `a37d6e3fc96b0d7b49d799eda8f88cdc9649282d`. The manifest and the installed checks identify SHA-256 `f62f3ec29d915c87a52b8ccca85bdbc2010676648821b1162e6eee09e4e75e78`. The preview produced an Actions artifact. Publication as an immutable GitHub Release is a separate step. [Preview run](https://github.com/Benson-mk/tsdm-sdk/actions/runs/48082340208)

| Check | Observed result |
| --- | --- |
| Signed-out access on December 9, 2026, Hong Kong time | One credential-free GET for board `17` on `https://www.tsdm39.com`. HTTP `403`, SDK `permission`, zero credential submissions. The checker stopped at the board. The maintainer subsequently retired this live check from v0.2.1 qualification. [Live receipt](signed-out-live.json) |
| Public guest recovery in controlled replay | With the same installed archive, a board challenge led to a simulated browser handoff. The SDK followed the board's thread link and returned guest thread `42` with 73 readable characters in post `101`. When a thread challenge interrupted an existing read, reordering the board preserved the selected thread. The original URL changing or disappearing ended the read. All 43 controls passed. [Replay receipts](guest-replay.jsonl) |
| Installation and sign-in compatibility | Clean npm installation on Node.js `26.0.0` and npm `11.12.1`, public ESM import, strict declarations with TypeScript `6.0.3`. Candidate and published 0.2.0 compiled the exhaustive caller and passed the same 16 scenarios. Candidate diagnostics covered all four challenge stages. A challenged credential POST returned `uncertain` after one submission. [Sign-in receipt](sign-in.json) · [Regression summary](regressions.json) |

Reproduce from the SDK feature checkout with Node.js 26, the repository's locked development dependencies, OpenSSL and the preview archive. Set `archive` to its absolute path. Verify the SHA-256 before running. The regression summary identifies the pinned fixture revision for the additional installed checks.

```sh
shasum -a 256 "$archive"
node tests/install/browser-document-handoff.mjs "$archive"
node scripts/check-installed-sign-in.mjs "$archive"
```

The 0.2.1 sign-in change affects identity and credential submission diagnostics. The regression summary records the affected and adjacent installed checks against these bytes. For other operations, the prior per-operation baselines and their scope are recorded in the [0.2.0 qualification](../0.2.0/README.md). A later build with a different digest requires qualification against its own bytes. [Approved scope in SDK #67](https://github.com/Benson-mk/tsdm-sdk/issues/67)
