# tsdm-sdk 0.1.2 qualification

The qualified candidate is `tsdm-sdk-0.1.2.tgz`, 432364 bytes, SHA-256 `4018edaad4e717b30c875b4c412a5652c34d5b4e161ca960406457bf43234623`. The bytes downloaded from the [preview workflow](https://github.com/Benson-mk/tsdm-sdk/actions/runs/46177147079) matched both `release.json` and `install.json`. The preview built commit `3a9183a101ed5b99cbffb268d06419f95580c076` on Ubuntu 24.04 with Node.js 26.13.1, npm 11.20.0 and TypeScript 6.0.3. This qualification record and the release summary are not package inputs; the tagged build must reproduce the archive checksum.

## Revalidated against this archive

| Expected behavior | Observed result |
| --- | --- |
| Clean install, public ESM import and declaration check | The hosted check passed. A fresh local consumer repeated it on Node.js 26.0.0 and npm 11.12.1. Lockfile integrity matched the archive. Strict NodeNext declarations checked with ES2023 and no DOM or ambient types. Installed distribution terms, notices, structured board/thread reads and the discovery guide checks passed. |
| Inspect seller-priced attachments without spending | All 17 controlled cases passed, with zero payment requests. Results and request traces matched the [inspection scenarios](../../media/paid-attachment-inspection.jsonl). |
| Require exact approval for one payment attempt, then recover access without paying again | All 59 controlled cases matched the [purchase scenarios](../../media/paid-attachment-purchase.jsonl): 30 sent zero payment requests and 29 sent one. Recovery and the separate download path added no payment requests. The SDK does not verify debit or enforce an atomic server-side spending cap. |
| Preserve ordinary media, trades and moderation behavior | 39 media, 68 trade and 110 moderation cases passed with controlled responses. The media suite also compiled the installed guide example. |
| Live signed-out board → thread | On November 29, 2026 (Hong Kong time), the example from the installed README read board `17` and opened thread `1271851` from that listing on `www.tsdm39.com`. Both GETs returned HTTP 200 with a guest viewer; the thread contained 10 posts. [Guest read receipt](guest-read.json) |

There was no live purchase or download during qualification. The [native browser evidence](../../media/paid-attachment-purchase.md) is separate from the installed SDK replays; it does not verify the payment HTTP status or request count. A local build had identical extracted files but a different archive checksum. The hosted archive, not the local build, was tested and is the publication reference.

## Carried-forward coverage

- Carry forward the unchanged special-thread, editor/post, activity, task, reply, space, member, batch-rating, bank, moderator queue and moderator settings journeys from [0.1.1](../0.1.1/README.md).
- For operations not rechecked here or in 0.1.1, the [0.1.0 baseline](../0.1.0/README.md) remains the last qualification. This includes standalone account, notices, messaging, profile, collections, credits, award, red packet, Pokémon and administrator paths that do not invoke the new media operations.

The runtime delta is confined to the media client and newly exported types. The new HTML helpers are used by the seller attachment paths only; existing HTML extraction, structured decoding and shared transport are unchanged. Exposing two internal media helpers for reuse did not change ordinary retrieval behavior. This is not a fresh run of the full inventory or its direct Python and curl guides.

## Reproduce

Use Node.js 26.x, npm, GitHub CLI, `jq` and `shasum` in the SDK checkout at the release source. Install locked development dependencies with `npm ci --ignore-scripts --no-audit --no-fund`. Set `UPSTREAM` to the checkout of `Carinoasd/tsdm_client` at `02df67e39ded906def5b868e8f8311ba735b316c` (v1.59.0). If the preview artifact has expired, use `gh release download v0.1.2 --repo Benson-mk/tsdm-sdk --pattern tsdm-sdk-0.1.2.tgz --pattern release.json --dir "$OUT"` in place of `gh run download`. The release assets do not include the hosted `install.json` receipt.

```sh
set -eu
OUT=$(mktemp -d)
gh run download 46177147079 --repo Benson-mk/tsdm-sdk \
  --name sdk-46177147079-1 --dir "$OUT"
archive="$OUT/tsdm-sdk-0.1.2.tgz"
digest=$(shasum -a 256 "$archive" | cut -d ' ' -f 1)
test "$digest" = 4018edaad4e717b30c875b4c412a5652c34d5b4e161ca960406457bf43234623
test "$digest" = "$(jq -er .sha256 "$OUT/release.json")"
if test -f "$OUT/install.json"; then
  test "$digest" = "$(jq -er .sha256 "$OUT/install.json")"
fi

test "$(git -C "$UPSTREAM" rev-parse HEAD)" = 02df67e39ded906def5b868e8f8311ba735b316c
export TSDM_MEDIA_UPSTREAM="$UPSTREAM"
export TSDM_READ_FIXTURES="$UPSTREAM/test/data"
export TSDM_DISCOVERY_FIXTURES="$UPSTREAM/test/data"
node scripts/check-installed-sdk.mjs "$archive" > "$OUT/install-qualified.json"
jq -e --arg digest "$digest" '.sha256 == $digest' "$OUT/install-qualified.json"
for suite in paid-attachment media trades moderation; do
  node "scripts/check-installed-$suite.mjs" "$archive" > "$OUT/$suite.json"
  jq -e --arg digest "$digest" '.archiveSHA256 == $digest' "$OUT/$suite.json"
done
node scripts/check-installed-paid-attachment-purchase.mjs "$archive" > "$OUT/purchase.jsonl"
head -n 1 "$OUT/purchase.jsonl" | jq -e --arg digest "$digest" '.archiveSHA256 == $digest'

jq -c '.results[] | {scenario: .name, outcome: .observed.kind,
  requests: [.requests[] | [.method, .route, .effect, .fresh, .sameSession, .exactDestination]],
  paymentRequests}' "$OUT/paid-attachment.json" > "$OUT/inspection-cases.jsonl"
tail -n +2 evidence/media/paid-attachment-inspection.jsonl > "$OUT/expected-inspection-cases.jsonl"
cmp "$OUT/expected-inspection-cases.jsonl" "$OUT/inspection-cases.jsonl"
tail -n +2 "$OUT/purchase.jsonl" > "$OUT/purchase-cases.jsonl"
tail -n +2 evidence/media/paid-attachment-purchase.jsonl > "$OUT/expected-purchase-cases.jsonl"
cmp "$OUT/expected-purchase-cases.jsonl" "$OUT/purchase-cases.jsonl"
```

The signed-out check needs direct HTTPS access. The board listing and selected thread can change; check that both responses show a guest, both GETs return 200, and the opened thread came from the listing.

```sh
mkdir "$OUT/guest"
(
  cd "$OUT/guest"
  printf '%s\n' '{"private":true,"type":"module"}' > package.json
  npm install --offline --ignore-scripts --engine-strict --no-audit --no-fund \
    --cache "$OUT/guest-cache" "$archive"
  awk '/^## Read a public board and open a thread$/{section=1} section && /^```ts$/{example=1; next} example && /^```$/{exit} example' \
    node_modules/tsdm-sdk/README.md > check-live-guest.ts
  node check-live-guest.ts https://www.tsdm39.com 17 > "$OUT/guest-read.json"
)
```
