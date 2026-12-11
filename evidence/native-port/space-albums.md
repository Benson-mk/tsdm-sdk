# Native albums and photo viewing

The native space client reads member album directories and qualified picture lists. An exact native picture destination returns a same-session document handoff. The stock replay follows that handoff and checks the public picture’s title on the actual forum page. [SDK guide](../../docs/spaces.md#native-forum-mode) · [Stock album handler](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/space/album.php)

The named-album detail GET can delete an empty album when another member opens it. The previous archive dispatched that GET as an ordinary read and the disposable fixture lost the album row. The SDK now returns `requires-confirmation` before sending a named-album detail request. After `deliberate: true`, the transport receives `GET` with `effect: true`. An address combining a named album and a picture ID is rejected so it cannot bypass this check through a photo handoff. [Stock empty-album branch](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/space/album.php#L25-L49)

The replay verifies the public image and picture ID, refusal of a private album to another member, the owner’s private picture list, and preservation of the owner’s empty album. A deliberate visit from the other fixture member removes only that empty album. The SDK makes six native requests and zero App requests. The document handoff is one independent browser-equivalent GET. [Replay](space-stock-lab/space-album-cases.mjs) · [Receipt](space-album-receipt.json)

```sh
sh evidence/native-port/space-stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz album
```

## Trade-offs

- The SDK requires confirmation for any named-album detail because it learns the viewer from the returned page and live content can change between listing and opening. Album directory reads and the default picture bucket use the ordinary read path.
- The stock album refusal combines a missing item and moderation. The replay uses independent row evidence to distinguish deletion from other refusals.
