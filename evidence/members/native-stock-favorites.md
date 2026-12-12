# Native thread and board favourites

The installed public SDK accepts `{ representation: "native" }` on `readFavorites`, `addFavorite` and `removeFavorite`. Reads use `home.php?mod=space&do=favorite` with `type=thread` or `type=forum`. Writes qualify the current viewer on the settings page, fetch the exact `ac=favorite` dialog, and submit its offered form once with the approved fields. The stock success callback supplies both the target ID and the saved record ID. The SDK confirms the result in a fresh native list of the same kind. [SDK guide](../../docs/members.md) · [Stock dialog][form] · [Stock write][write] · [Stock list][list]

The SQL and Redis replays cover a thread and its board, with an independent member already saving both. The owner adds each target with an exact description, reads the saved record from a separate session, and then removes that record. During both cases, a repeat add returns `already-saved`, the other member's record ID is refused as a removal target, and a repeated removal is confirmed `already-absent`. The other's rows survive. The corresponding favourite counter goes from one to two and back to one. The owner sees a qualified empty list after removal. [Replay](../native-port/notice-cutoff/stock-lab/native-favorites-installed.mjs) · [Receipt](native-stock-favorites-receipt.json)

A different signed-in viewer cannot perform the owner's add. In a separate write, the harness drops the successful response. The SDK returns `uncertain` after one approved POST. The separate owner session and database both identify the added record, which is then removed with a fresh approved action. Both replays produce zero TSDMApp requests. [Replay](../native-port/notice-cutoff/stock-lab/native-favorites-installed.mjs)

## Replay

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay) and Node 26.

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACCOUNT_CLEANUP_PATCH=0
export TSDM_NATIVE_STOCK_FAVORITES=1
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
for cache in 0 1; do
  TSDM_NATIVE_NOTICE_REDIS=$cache sh "$replay" "$archive" > "native-favorites-$cache.json"
done
node scripts/check-installed-members.mjs "$archive"
npm run test:install -- "$archive"
```

## Trade-offs

- The explicit option carries native mode through identity, dialog, dispatch and list verification. Existing callers retain the default structured-compatible request contract.
- Qualifying the viewer, record and target adds reads. The stock `favid` identifies the saved record, and `id` identifies the board or thread. The SDK needs both IDs for a native success receipt. Independent reads are still needed when the response is lost. [Stock write][write]
- The replay covers stock English desktop forms and single-page populated and empty lists. Native lists accept the stock empty marker alongside the existing localized forms. Deployed layout and pagination effects remain open. [Stock list][list] · [Localization][empty]

[form]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/home/spacecp_favorite.php#L11-L74
[write]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/spacecp/favorite.php#L11-L207
[list]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/home/space_favorite.php#L19-L90
[empty]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/i18n/EN/home/lang_template.php#L409-L413
