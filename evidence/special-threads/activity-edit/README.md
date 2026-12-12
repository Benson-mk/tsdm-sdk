# SDK #74 native activity edit replay

The installed-package replay uses the public special-thread client and a strict native HTTPS transport. `fixture.json` contains redacted projections of the two pinned App editor samples and the category refusal. The App files are offline references. The receipt records their original SHA-256 digests and the digest of the redacted fixture. Each case records attempted native requests separately from the public outcome and fails on a blocked attempt.

```sh
npm run pack:sdk
node evidence/special-threads/activity-edit/replay.mjs dist/tsdm-sdk-0.2.1.tgz
```

The public open test first failed with `invalid-input` against the packed #71 baseline. The accepted edit test then failed against an opening-only candidate. The stock lab exposed the editor's doubled slash under `data/attachment`. The replay also went red when image markup inside the opening message could qualify as the thread image.

## Disposable stock replay

Use the #71 stock lab's Compose file, configuration fixture and loopback bridge for `DEBATE_STOCK_LAB`. The runner uses cached images, a Docker-internal network and disposable SQL and file storage. It verifies the pinned PHP and template digests on the host and in the container.

```sh
sh evidence/special-threads/activity-edit/stock-replay.sh \
  dist/tsdm-sdk-0.2.1.tgz "$DEBATE_STOCK_LAB" "$DISCUZ_CHECKOUT"
```

The lab exercises the range form as a non-moderator owner. It checks the stock empty-category refusal and compares the before and after database and attachment file state. The separate single-time activity supplies the blank-image control.

## Parity limits

A blank or omitted aid leaves the edit form read-only. A writable form requires the exact positive aid and agreement between the editor preview and the native opening activity chrome. Pass no image input. Stock can delete the old attachment when the aid differs. The double slash is accepted only at the stock attachment root, and image markup in the opening message cannot establish identity.

Edits stay within the offered time mode. The SDK preserves the ordered successful `userfield[]` pairs and leaves disabled or missing controls unavailable for editing. A checked disabled control or an absent required control makes it unsafe to round-trip the existing values. The editor exposes minute precision. The SDK preserves the served endpoints and cannot establish sub-minute stored values. The preflight and readback detect observed drift, and the native route offers no atomic compare-and-set for activity data. Numeric credit identity or limits remain unknown when the editor does not expose them. Credit changes describe offered participant terms. The replay establishes no account debit or credit movement.
