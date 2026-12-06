# tsdm-sdk 0.2.0 local review qualification

The local candidate `tsdm-sdk-0.2.0.tgz` was built from review base `6488e6f` with the final #59 review changes. SHA-256 `fcb444152cede197bb6f0935d4ca01fe164fab70f215b66c8565262389fbf130`. The [controlled receipt](review.json) records the inputs and results for that exact archive. Older per-ticket qualification records describe earlier archives.

## Observed results

| Area | Controlled result |
| --- | --- |
| Installation and declarations | Clean offline install and public ESM import on Node `26.0.0` and npm `11.12.1`. Lockfile integrity matched. TypeScript `6.0.3` checked strict NodeNext declarations without DOM or ambient types. The packaged guest, discovery, member, notice, reply, and message examples passed their consumer checks. |
| Board and thread | 52 observations passed. A response without a redirect disposition kept the legacy 403, 429, and 503 outcomes with one, one, and two GETs, respectively. Supplying headers without a disposition left those outcomes free of diagnostics. Followed exact-post failures with a missing or mismatched anchor were invalid. Homepage failure types and fallback stayed on the legacy path. |
| Discovery and replies | 31 discovery observations passed. A challenge during an ordinary reply left the effect `uncertain` after one POST. Reusing the same form dispatched nothing. |
| Notice polling | The notice journey, 23 diagnostic observations, and 44 quiet-poll observations passed. A plugin `busy` supplied retry and request ID on a qualified first page or continuation, including a UID-less error. Mismatching viewer or action suppressed diagnostics. An interrupted continuation retained its accepted rows and lower bound and could not authorize acknowledgement. The existing message journey also passed. |
| Online members | 138 online observations passed along with the existing Member Client journey. A fresh status needed the action array and numeric `online: 1`. An explicitly wrong viewer, scope, or requested page prevented attribution of a busy response. UID-less structured busy responses still yielded rate limits. A visible total had to leave room for the rows and any continuation. Live counts and short pages remained independent. |
| Direct examples | The packed board/thread, notice, and member Python and curl replays passed on loopback. The online member replays rejected a numeric-zero UID, a missing capability array, and a contradictory total. During a same-UID cookie-jar replacement, both shell GETs sent the original synthetic login and the private copy was removed. |
| Local release staging | The packaged manifest matched version `0.2.0` and retained `private: true` and Node `26.x`. The release-note rehearsal passed. The published installation instructions still use `0.1.2`. |

Before implementation, the installed replay reproduced the missing-redirect `invalid` outcome, the homepage classification change, the contradiction that advertised a next page, and the missing retry diagnostics on plugin busy. The packaged shell using the original jar also sent the replacement cookie on its second GET. The pinned upstream `TsdmAppServerInfo.fromJson` treats `online` as a status capability only when `actions` is a list. A pinned online-list test supplies a short second page, so validation uses the visible rows in the current response and the stated continuation without estimating prior page sizes.

## Reproduce

Use Node `26.0.0`, npm `11.12.1`, and the repository lockfile. The direct scripts require Python with requests and Beautiful Soup, plus curl and jq. Set `UPSTREAM` to the provided fixture checkout or an equivalent copy matching the runners’ pins. The board and thread fixtures are pinned at `02df67e39ded906def5b868e8f8311ba735b316c`. The capability contract was checked with the local sibling `tsdm_client` checkout at `3ec8772714d2000f77dc68e0f7e62a8e195be34c`, in `lib/features/tsdmapp/tsdmapp_api.dart` and `test/regression/test_1433_quiet_poll_online_test.dart`.

```sh
export UPSTREAM=/private/tmp/sdk59-qualification-V0UwIi/upstream
export TSDM_READ_FIXTURES="$UPSTREAM/test/data" TSDM_DISCOVERY_FIXTURES="$UPSTREAM/test/data"
export TSDM_MEMBERS_UPSTREAM="$UPSTREAM" TSDM_REPLIES_UPSTREAM="$UPSTREAM"
npm ci
npm run pack:sdk
archive="dist/tsdm-sdk-$(node -p 'require("./package.json").version').tgz"
out=$(mktemp -d)
shasum -a 256 "$archive"
node scripts/check-installed-sdk.mjs "$archive" > "$out/install.json" 2> "$out/install.log"
node scripts/check-installed-members.mjs "$archive" --online > "$out/members.json"
node scripts/check-installed-replies.mjs "$archive" > "$out/replies.json"
node scripts/check-installed-notice-diagnostics.mjs "$archive" > "$out/notice-diagnostics.json"
node scripts/check-installed-notice-diagnostics.mjs "$archive" --quiet > "$out/quiet.json"
node scripts/check-installed-notices.mjs "$archive" "$UPSTREAM" > "$out/notice-journey.json"
node scripts/check-installed-messages.mjs "$archive" > "$out/messages.json"
python3 evidence/members/check-direct-guide.py "$archive" > "$out/members-direct.json"
python3 evidence/notices/check-direct-guide.py "$archive" > "$out/notices-direct.json"
tar -xOf "$archive" package/README.md > "$out/README.md"
python3 evidence/board-thread/check-direct-guide.py "$out/README.md" "$TSDM_READ_FIXTURES" > "$out/board-direct.json"
consumer=$(sed -n 's/^Clean consumer: //p' "$out/install.log")
awk '/^```ts$/ { found=1; next } found && /^```$/ { exit } found { print }' "$out/README.md" > "$consumer/guest-guide.ts"
cmp scripts/check-live-guest.ts "$consumer/guest-guide.ts"
node node_modules/typescript/bin/tsc --ignoreConfig --strict --noEmit --module NodeNext \
  --target ES2023 --lib ES2023 --types node --typeRoots "$PWD/node_modules/@types" "$consumer/guest-guide.ts"
node tests/release-notes.mjs
```

## Publication and deployment

This record covers the local build and controlled requests. The historical published `0.1.2` guest read is documented separately in [its release record](../0.1.2/README.md). Live board/thread diagnostics, interactive recovery, authenticated online visibility, quiet availability and effects on presence remain unverified for `0.2.0`. Publication qualification still requires the hosted archive’s exact digest and the live guest check under ADR 0007.
