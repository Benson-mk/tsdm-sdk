# SDK #71 debate editor replay

`replay.mjs` installs the packed SDK in a clean consumer. It supplies native HTML and redirect responses over the public host transport. The exchange allowlist records attempts before dispatch and makes a blocked request fail the test even if the SDK catches the transport exception. Each case records its native trace and public outcome separately. App samples supply the offline field and refusal expectations.

The stock pin is Discuz `e5ccfa4cb134981ed7de1f7c0cd8f455224e213c`. The App references are `post_v16_edit_debate.json` and `result_debate_refused.json` at `b071aa4ec93502458f0988ff2a5febff811a62e7`. The recorded fixture contains the redacted stock form and redirect, and the field projections and refusal key from the pinned samples. The stock and App editors both add a PHP escaping layer to the positions. The stock HTML also encodes entities. The replay exercises both layers, including a literal `&quot;` in the selected text.

```sh
npm run pack:sdk
node evidence/special-threads/debate-edit/replay.mjs dist/tsdm-sdk-0.2.1.tgz
```

The checked-in receipt includes the candidate and fixture digests, the red observations, separate native and public assertions, and the installed regression counts. The posts suite exercises scheduling. The activity suite exercises recommendation results. The special-thread suite covers creation and participation.

## Disposable stock replay

`stock-replay.patch` changes the handoff lab’s `case.mjs` to drive the installed SDK. The lab runs on an internal Docker network with an isolated disposable database. One submitted deadline is refused and the SQL state stays unchanged. A second, separately approved edit stores both positions with quotes, backslashes and entities, sets a future deadline, and clears the umpire. A fresh editor read and an independent SQL observer check the stored values. The opening post and separate debate are compared with their before snapshots.

Set `STOCK_LAB` to the handoff’s `evidence/special-threads/stock-debate-edit` directory, `TSDM_DISCUZ_UPSTREAM` to the pinned stock checkout, and `TSDM_STOCK_PHP_IMAGE` to the cached compatible image. Keep the original lab read-only.

```sh
lab=$(mktemp -d)
for name in case.mjs compose.yaml configure.php debate.stock.sha256 fixture.php loopback.mjs loopback.php replay.sh; do
  cp "$STOCK_LAB/$name" "$lab/$name"
done
patch -d "$lab" -p0 < evidence/special-threads/debate-edit/stock-replay.patch
npm install --prefix "$lab" --offline --ignore-scripts --no-audit --no-fund "$PWD/dist/tsdm-sdk-0.2.1.tgz"
TSDM_STOCK_PARSE5="$PWD/node_modules/parse5" sh "$lab/replay.sh"
```
