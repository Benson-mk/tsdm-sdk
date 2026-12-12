# Native online member and friend rosters

`readNativeOnlineMembers({ accountId, scope: "members" })` opens the forum’s own `do=friend&view=online&type=member` page. The `friends` scope opens the `type=friend` tab. The SDK qualifies the viewer, selected tab, page number and continuation. It returns identities from rows marked online by the page. [SDK guide](../../docs/members.md) · [Stock route][route] · [Stock roster template][template]

| Acceptance criterion | SQL | Redis |
| --- | --- | --- |
| Page through the stock member roster | 24 + 5 identities, including all 26 visible seeded accounts | Same |
| Report the website’s online-friend roster and keep an unmarked friend out of the result | Two visible friends match the stored edges. A third friend is rendered without the online marker and omitted by the SDK. | The website explicitly serves an empty friend list. The session index and friendship table still contain the two visible friends. |
| Bind viewer, scope and continuation | A separate viewer gets their own empty friend tab. A displaced account, modified tab or pagination link, and unexpected App JSON fail qualification. | Same |
| Verify native dispatch | Eight HTTPS GETs and zero TSDMApp requests | Same |

The Redis session-class lookup by friend UID returns no rows in the pinned reproduction. Its Lua script assigns `ARGV[2]` directly to `start`, then compares the numeric row position with it. An independent one-expression Redis probe reproduces the number-versus-string comparison error. Complete Redis friend-roster parity needs a server fix or a separately qualified first-party source. The signed-in TSDM browser verified a 24-row member page with an offered next page and an explicitly empty online-friends tab for the current account. The reason for the live empty page remains unknown. [Redis query][redis] · [Replay](../native-port/notice-cutoff/stock-lab/native-online-roster-installed.mjs) · [Receipt](native-stock-online-receipt.json)

## Replay

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay) and Node 26.

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
export TSDM_MEMBERS_UPSTREAM=/path/to/pinned-tsdm-client-fixtures
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACCOUNT_CLEANUP_PATCH=0
export TSDM_NATIVE_STOCK_ONLINE_ROSTER=1
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
for cache in 0 1; do
  TSDM_NATIVE_NOTICE_REDIS=$cache sh "$replay" "$archive" > "native-online-$cache.json"
done
node scripts/check-installed-members.mjs "$archive" --online
npm run test:install -- "$archive"
```

## Disposable Redis compatibility replay

The unmodified Redis query fails the same friend expectation as before. On a copied forum tree, converting the Lua start offset to a number restores the three stored friend candidates. The unchanged installed SDK returns the two marked online and withholds the invisible friend. It still makes eight native HTTPS GETs and zero TSDMApp requests. The compatibility script verifies the original source pins, copies the forum, applies one line, and verifies the patched pins before starting the lab. [Patch](../native-port/notice-cutoff/stock-lab/online-redis-range.patch) · [Compatibility receipt](native-stock-online-redis-compat.json)

```sh
TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz \
  sh evidence/native-port/notice-cutoff/stock-lab/replay-online-redis-compat.sh dist/tsdm-sdk-0.2.1.tgz
```

This replay covers the two stored visible friends and the unmarked friend. TSDM’s deployed code and populated friend-roster result still need operator evidence.

## Trade-offs

- The explicit reader requires the caller’s expected account and qualifies the active tab and offered continuation. Each GET sees the website’s current state. Paging can reflect users joining or leaving between calls. [Stock route][route] · [Roster template][template]
- A displayed friend row needs a visible online marker to be included. Rendering an unmarked row can reveal an account’s presence through membership in the page itself. The SDK leaves that identity out of its online result. [Stock route][route] · [Roster template][template]
- A qualified empty page reports website output. The public result provides the identities and continuation that this page supplies. App counts, selected-UID lookup, hidden members and raw event times require a different verified source. [Stock route][route]
- The HTTPS lab seeds storage to exercise two real pages and checks the session index and friend edges independently of the rendered page. Stock Redis remains unpatched, and the controlled route and representation substitutions run inside the transport.

[route]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/space/friend.php#L31-L90
[template]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/home/space_friend.php#L19-L39
[redis]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/memory/memory_common_session.php#L244-L281
