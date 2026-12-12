# SDK #73 bounty editor replay

The installed-package replays exercise `openSpecialThreadEdit` and `editSpecialThread` through the public SDK transport. Each receipt records the archive and fixture digests and reports native requests separately from caller-visible outcomes. The guards record attempts before dispatch and fail on App routes and projections, including attempts blocked by the transport.

## Installed contract cases

```sh
npm run pack:sdk
archive="$PWD/dist/tsdm-sdk-0.2.1.tgz"
node evidence/special-threads/bounty-edit/replay.mjs "$archive"
```

`receipt.json` contains the candidate replay. `red-receipt.json` gives the case filters and assertion failures from the package built at `fd1dd45`. `review-receipt.json` preserves the earlier review record. The scripted transport covers response shapes that require deliberate manipulation, including an ambiguous redirect, a body badge lookalike, and a generic rejection after dispatch.

`fixture.json` records the contract extracted from five offline App samples at `b071aa4ec93502458f0988ff2a5febff811a62e7`. To verify their content pins and extracted contract, set `TSDM_APP_SAMPLES` to the pinned checkout’s `test/data/tsdmapp` directory and run the following from the SDK checkout.

```sh
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const fixture = JSON.parse(readFileSync('evidence/special-threads/bounty-edit/fixture.json'));
for (const [name, pin] of Object.entries(fixture.app)) {
  const bytes = readFileSync(join(process.env.TSDM_APP_SAMPLES, name));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), pin.sha256, name);
  const app = JSON.parse(bytes);
  if (pin.reward) {
    assert.equal(app.schema, 16, name);
    assert.deepEqual(app.reward, pin.reward, name);
    assert.deepEqual([app.fid, app.tid, app.pid].map(String),
      [pin.target.boardId, pin.target.threadId, pin.target.postId], name);
  } else {
    assert.equal(app.message_key, pin.reason, name);
    assert.equal(app.message, pin.text, name);
  }
}
JS
```

The served stock `validateextra` rule yields `invalid-input` with `reward_credits_please` before dispatch. A qualified form without that rule yields generic `invalid-input` for blank input. Stock `before_editpost` casts the amount to an integer and uses `reward_credits_invalid` for nonpositive values. The App’s exact blank-amount server refusal remains unobserved for native edits. The stock balance can be read when the form shows it, and the numeric credit ID and SDK ledger attribution remain unknown.

## Stock Discuz over local HTTPS

The `stock` directory contains the complete harness. It uses the adapted debate fixture and the board-preview stock TLS proxy. The stock source stays read-only. The runner verifies pinned source files before startup and inside the running container. It installs the SDK archive offline and starts only cached images on a disposable internal Docker network. The SDK connects to the loopback TLS listener with certificate verification. The proxy reaches the stock PHP worker over container-local loopback.

Set `TSDM_DISCUZ_UPSTREAM` to the extracted source at `e5ccfa4cb134981ed7de1f7c0cd8f455224e213c` and optionally set `TSDM_STOCK_PHP_IMAGE` to the compatible cached PHP image. The default is `tsdm-native-space-7a220726e2-forum:latest`. The pinned MariaDB image is specified in `stock/compose.yaml`.

```sh
output=$(mktemp -d)
sh evidence/special-threads/bounty-edit/stock/replay.sh "$archive" "$output"
```

`stock/receipt.json` records the candidate run. `stock/base-receipt.json` records the same fixture’s red run with the `fd1dd45` package. The owner sees a `pts` unit, the moderator has no amount input, and the resolved bounty exposes a hidden `-1`. The run checks the blank validation with zero additional requests, then verifies four server refusals. An independent SQL observer compares the target and bystander, balance, and seeded ledger row after each refusal. A successful increase from 3 to 5 requires fresh native readback and an independent SQL amount check.
