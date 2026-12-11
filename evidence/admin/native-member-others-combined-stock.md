# Native restriction with Miscellaneous cleanup

The installed SDK accepts an explicit restriction intent for the stock Miscellaneous cleanup action. It qualifies the same UID in the Ban and group editors, confirms administrator level `1`, and sends the selected restriction and `clear[others]=others` in one ACP POST. The preview records the accompanying effects before approval. The existing Normal Status reason-string overload retains its original preview and result. [SDK guide](../../docs/admin.md#combine-a-restriction-with-miscellaneous-cleanup) · [Stock Ban handler][ban] · [Stock group editor][group]

## Qualifying results

The disposable replays cover a timed posting restriction, timed access restriction, lock, indefinite posting restriction, a timed posting-to-access switch, a timed restriction with a pre-existing extended-group term, and lifts with nonzero and zero saved restoration groups. A case with an unqualified restoration group stops before submission. A lost-response run observes the single effect independently and returns `uncertain`. The legacy string replay exercises the existing API against the same archive.

The SDK’s readback checks the stock receipt, exact operator history, the target’s visible restriction, group, role and main expiry date. The independent database read checks the effective stored expiry, serialized terms, exact private-record removals and unrelated survivors. An independent native notice poll checks the surviving members. Declined, copied and stale previews, diminished authority, and missing acknowledgements produce no cleanup POST. The replay rejects both App destinations and App response negotiation. [Acceptance replay](../native-port/notice-cutoff/stock-lab/member-others-combined-cases.mjs) · [Receipt](native-member-others-combined-stock-receipt.json)

Two observed discrepancies matter to the caller.

- A timed switch and an unrelated extended-group term each retained an earlier effective expiry while the new main term displayed seven days. The result names `mainExpiresOn` at calendar-day precision. The forum can use the earlier of the stored terms to process expiry. [Aggregate calculation][expiry]
- The form created a restriction notice before removing it during Miscellaneous cleanup. The same notice ID appeared in the insert and delete readback, and the affected member’s stored prompt count rose even though its unread rows were empty. Lifting a restriction added no restriction notice.

## Replay

Use the [stock lab prerequisites](native-session-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_NOTICE_ACK=1 TSDM_NATIVE_ACP_SDK_SESSION=1
for choice in post status indefinite switch lift lift-zero; do
  TSDM_NATIVE_ACP_SDK_COMBINED="$choice" sh "$replay" "$archive" > "combined-$choice.json"
done
for choice in visit extended lift-unknown; do
  TSDM_NATIVE_NOTICE_REDIS=1 TSDM_NATIVE_ACP_SDK_COMBINED="$choice" sh "$replay" "$archive" > "combined-$choice.json"
done
TSDM_NATIVE_NOTICE_REDIS=1 TSDM_NATIVE_ACP_SDK_COMBINED=post TSDM_NATIVE_ACP_COMBINED_LOST=1 sh "$replay" "$archive" > combined-lost.json
TSDM_NATIVE_ACP_SDK_OTHERS=1 sh "$replay" "$archive" > normal-legacy.json
node scripts/check-installed-admin.mjs "$archive"
npm run test:install -- "$archive"
```

## Trade-offs

- The intent overload adds a preview contract while preserving the original string overload. The caller reviews notice removal, reply-comment deletion, and credits-based reassignment when the chosen form entails those effects.
- Reading the group editor at preview, preflight and readback adds independent observations and a group-editor permission dependency. Credits-based reassignment requires a unique eligible member-group candidate. A populated main term with an unqualified restoration group needs independent administrative evidence before proceeding.
- The stock group view can qualify the main calendar date and visible retained terms. Terms hidden from that editor can affect the aggregate. Timed transitions with visible existing terms require explicit acknowledgement. Indefinite submissions with visible expiry terms decline because stock can zero the aggregate while retaining the serialized terms.
- The SDK confirms restriction state and its history through ACP. Confirmation of private-record changes and effective expiry requires authorized forum-side readback. A stock change after the final GET can still race with dispatch.

[ban]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/ban.php
[group]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/group.php
[expiry]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/function/function_forum.php
