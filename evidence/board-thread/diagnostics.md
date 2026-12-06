# SDK #61 board and thread diagnostics qualification

The ticket branch started at `9618457ad56e6c40fa1f642942f686eb131024a4`, which supplied #60’s internal classifier. The tested #61 candidate includes local integration tip `bf87a7eae081db6bf3eb36b18ede621e750a3c15` with #62. The [controlled receipt](diagnostics.json) records the archive SHA-256, input hashes, results, and host request traces.

## Reproduce the installed consumer and direct examples

Use Node `26.0.0`, npm `11.12.1`, and the repository lockfile. Set `UPSTREAM` to the supplied `/private/tmp/sdk59-qualification-V0UwIi/upstream` or an equivalent pinned `Carinoasd/tsdm_client` fixture tree. The runners check the selected files against the hashes in [board and thread pins](../../tests/install/board-thread-pins.json), [discovery pins](../../tests/install/discovery-pins.json), [reply pins](../replies/upstream-pins.json), [member pins](../members/upstream-pins.json), and [notice pins](../notices/upstream-pins.json). The board/thread pin is `02df67e39ded906def5b868e8f8311ba735b316c`. Challenge and rate-limit responses are controlled inputs defined in the consumer.

```sh
export UPSTREAM=/private/tmp/sdk59-qualification-V0UwIi/upstream
export TSDM_READ_FIXTURES="$UPSTREAM/test/data"
export TSDM_DISCOVERY_FIXTURES="$UPSTREAM/test/data"
export TSDM_REPLIES_UPSTREAM="$UPSTREAM"
export TSDM_MEMBERS_UPSTREAM="$UPSTREAM"
npm ci
npm run pack:sdk
archive=dist/tsdm-sdk-0.1.2.tgz
out=$(mktemp -d)
shasum -a 256 "$archive"
node scripts/check-installed-sdk.mjs "$archive" > "$out/installed.json" 2> "$out/install.log"
node scripts/check-installed-replies.mjs "$archive" > "$out/replies.json"
node scripts/check-installed-members.mjs "$archive" > "$out/members.json"
node scripts/check-installed-notices.mjs "$archive" "$UPSTREAM" > "$out/notice-journey.json"
node scripts/check-installed-notice-diagnostics.mjs "$archive" > "$out/notice-diagnostics.json"
node scripts/check-installed-notice-diagnostics.mjs "$archive" --quiet > "$out/quiet-notices.json"
tar -xOf "$archive" package/README.md > "$out/README.md"
python3 evidence/board-thread/check-direct-guide.py "$out/README.md" "$TSDM_READ_FIXTURES" > "$out/direct.json"
consumer=$(sed -n 's/^Clean consumer: //p' "$out/install.log")
awk '/^```ts$/ { found=1; next } found && /^```$/ { exit } found { print }' "$out/README.md" > "$consumer/guest-guide.ts"
cmp scripts/check-live-guest.ts "$consumer/guest-guide.ts"
node node_modules/typescript/bin/tsc --ignoreConfig --strict --noEmit \
  --module NodeNext --target ES2023 --lib ES2023 --types node \
  --typeRoots "$PWD/node_modules/@types" "$consumer/guest-guide.ts"
```

The Node runners install offline in fresh consumers and import `tsdm-sdk` by package name. The installation runner type-checks an original headerless transport and reads of the new diagnostics with strict NodeNext and no ambient types. The separate guest-guide command checks the packaged example with Node types. The direct check uses Python `3.12.10`, requests `2.34.2`, Beautiful Soup `4.15.0`, and curl `8.7.1` with a loopback server and pinned HTML.

## Observed outcomes

- The first marked-response test returned `login` on the supplied parent baseline and `site-challenge` after the change. The ordinary-failure test then failed because the candidate omitted the request ID before that behavior was implemented.
- The final archive passed 45 board/thread and 31 discovery observations. Marked 403 and 503 each ended the challenged read at one GET in either representation. A separate call made a fresh GET and succeeded. Qualified 429 returned `limited`, while a plain 403 retained `permission`. Delays, HTTP dates, and request IDs were tied to their own responses.
- Plain 503 retained the existing structured-to-native fallback and the native `incomplete` outcome. Diagnostics from an abandoned structured request did not appear on the native result. Repeated or malformed values preserved the legacy body challenge. The regression retained opaque navigation and exact-post redirect handling, and discarded metadata for unqualified landing URLs.
- The reply journey received a marked 503 after one POST, returned `uncertain` with an attempt, and rejected reuse of the same form without another request. The notice, quiet notice, and member installed journeys also passed.
- The packaged direct examples returned both pinned pages. A marked 503 stopped at the board and a 429 stopped at the thread. Python surfaced the reason and response headers. curl retained the response headers and exited on the failure.

## Deployment observations

This qualification sent zero requests to the forum. Parent research separately observed two marked anonymous HTTP 403 responses on status routes on December 6, 2026 HKT. Live board and thread failure headers, authenticated access, successful interactive verification and recovery, and plugin route availability remain unverified for this candidate.
