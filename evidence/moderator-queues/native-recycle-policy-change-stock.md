# Stock ModCP reply deletion after a recycle policy change

The stock selected-post form uses board policy at dispatch to choose recycling or physical deletion. The installed SDK’s general deletion plan checks the exact target, author, role and form. The stock form carries the selected post IDs and credit choice. A board policy change after the form refresh therefore changes the effect of the same approved POST. [Existing stock replay](native-exact-reply-recycle-stock.md) · [SDK dispatch](../../src/forum-client/moderator-panel/search.ts)

The two controls each use exact replies in the base and split post tables. Runs with stable policy verify that both selected replies are in the recycle bin. Runs with the policy change verify that both records are physically absent and the SDK returns `completed` with `post-missing`. The selected parent threads and unselected posts survive, both thread reply counts fall by one, and the fixture credit balances match their starting values. The split-table response is discarded in both controls. [Replay case](../native-port/notice-cutoff/stock-lab/modcp-exact-recycle-installed.mjs) · [Recorded requests and storage](native-recycle-policy-change-stock-receipt.json)

| Board policy | Native SDK requests per SQL or Redis run | Result |
| --- | ---: | --- |
| Enabled at review and dispatch | 28 | Both selected rows persist with `invisible=-5`. The SDK confirms each as `recycled`. |
| Enabled at review and disabled at dispatch | 26 | Both selected rows are physically absent. After the policy is restored, two additional direct bin reads show the selected rows absent in their exact table slots. |

Both controls include one approved ModCP login POST, one approved deletion POST per slot and zero TSDMApp requests. The fixture flips the disposable board’s policy and refreshes the forum cache synchronously at the transport boundary. This makes the gap between the last SDK read and the server write reproducible without relying on concurrent request timing. The separate authorized bin reads use the restored policy because the stock bin hides boards whose recycle setting is disabled.

## Replay

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay) and Node 26. The same installed archive runs all four cases.

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACCOUNT_CLEANUP_PATCH=0
export TSDM_NATIVE_NOTICE_ACK=1 TSDM_NATIVE_STOCK_MODCP_EXACT_RECYCLE=1
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
for cache in 0 1; do
  for drift in 0 1; do
    TSDM_NATIVE_NOTICE_REDIS="$cache" TSDM_NATIVE_STOCK_MODCP_RECYCLE_DRIFT="$drift" \
      sh "$replay" "$archive" > "modcp-recycle-$cache-$drift.json"
  done
done
```

The controlled cases cover replies in two post-table slots. Strict recycle-only cleanup still requires a server-side write that refuses ineligible operations without entering the physical deletion branch. Whole-thread removal, durable cleanup checkpoints and deployed behavior have separate acceptance criteria.
