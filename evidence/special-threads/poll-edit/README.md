# SDK #72 native poll edit replay

The installed-package tests use the public special-thread client. The native transport checks every attempted request against its exact route and method. A blocked attempt fails the test, including an attempt the SDK catches. The pinned App examples are read from disk to compare the returned rows and settings.

```sh
node evidence/special-threads/poll-edit/replay.mjs \
  dist/tsdm-sdk-0.2.1.tgz "$APP_FIXTURE_DIR" "$DISCUZ_UPLOAD_DIR"
```

`APP_FIXTURE_DIR` has the two schema 16 poll-edit samples at `b071aa4ec93502458f0988ff2a5febff811a62e7`. `DISCUZ_UPLOAD_DIR` points to `upload` in Discuz `e5ccfa4cb134981ed7de1f7c0cd8f455224e213c`. The receipt includes fixture and package SHA-256 digests. The first case went red against an offline pack of integrated commit `44968892b6e39e14fb65fb8bad4e745451f83797`, SHA-256 `1f1b5f9c2fe43632e68731ec510178addbae334ff81c8765fbdd2daeda7a4f86`. The integrated package returned `invalid-input` on the public poll target before transport. After preparation passed, the submit test went red on the opening-only archive. The final replay also verifies disabled and omitted controls, two different expiry ambiguities, authored controls, conflicting board identity, a lost write response and a redirect without a confirmed change.

## Disposable stock replay

Use the #71 stock lab's unchanged Compose file, login fixture and loopback bridge for `DEBATE_STOCK_LAB`. The runner uses local cached images, an internal Docker network and disposable SQL and file storage. `DISCUZ_CHECKOUT` points to the pinned Discuz source root. The runner compares the stock source digests on the host and inside the container before testing the installed SDK.

```sh
sh evidence/special-threads/poll-edit/stock-replay.sh \
  dist/tsdm-sdk-0.2.1.tgz "$DEBATE_STOCK_LAB" "$DISCUZ_CHECKOUT"
```

The stock fixture seeds two editable-by-owner text polls with no deadline and one timed poll whose editor rounds the expiry to zero. One of the two no-deadline polls offers read-only labels. The installed SDK changes the offered label, order and settings in the writable poll. It refuses to relabel the read-only option before dispatch, then sends the original successful labels when the owner approves reordering. Independent SQL verifies option IDs, order, labels, prior votes, no-expiry state, settings and opening posts. The timed poll remains intact. `stock-receipt.json` keeps the request traces and caller-visible outcomes separate from the storage observations and omits tokens, cookies and credential values.

## Scope of the evidence

The stock edit handler can restamp a nonzero interval from dispatch time. The raw form value `0` can describe either a no-deadline poll or a short remaining interval. A writable native edit requires an exact opening poll with enabled vote options, no countdown and a raw zero expiry. This combination distinguishes no expiry from the exact deadline, when enabled vote options disappear. A poll with unexplained or timed expiry remains read-only through this SDK path. Deliberate expiry changes, new options, removals, images and unknown custom fields are outside the verified write path.
