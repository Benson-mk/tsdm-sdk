# Native statuses and replies

The native space client reads the forum’s `doing` pages and reply fragments and uses the offered forms for text-only publication, replies and deletion. It verifies the acting account on the full status page before preparing a write from a reply fragment. The fragment may omit the viewer. [SDK guide](../../docs/spaces.md#native-forum-mode) · [Stock status page](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/space/doing.php) · [Stock status actions](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/spacecp/doing.php)

| Workflow | Native preparation and verified result |
| --- | --- |
| Publish | Use the member’s served status form. Send one approved text submission. After the pinned handler’s HTTP 301, read the fixed same-account status list for one exact new row. |
| Reply to a status or a comment | Qualify the exact displayed status and, for nested replies, the offered reply control on the selected comment. Open the corresponding `op=docomment` window and submit its `op=comment` form once. The stock AJAX receipt identifies the status and the independent reads verify the new reply and parent. |
| Delete a reply | Open the exact reply’s offered `op=delete` form. After the stock HTTP 302, read the selected reply view and check that the visible reply is absent or marked deleted. The primary row remains with cleared author and message, and the original parent survives. |
| Delete a status | Open the exact status’s deletion form. After the stock HTTP 302, read the selected status and require the qualified empty view. Independent primary observation verifies that the status and its replies were removed. |

The unchanged pinned installation returned HTTP 503 on the root reply and stored no reply row. The insert omits `replynum`, `recomends`, `status` and `fields`, while the pinned install schema declares all four `NOT NULL` without defaults. The separate compatibility replay explicitly adds three zero defaults and an empty JSON object default to the disposable table. On that schema, the whole journey passes over 29 SDK requests with zero App requests. The schema setup is local fixture code. TSDM’s deployed defaults and mutation behavior still need qualification. [Schema](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/install/sql/sql_install.php#L3803-L3824) · [Reply insert](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/spacecp/doing.php#L1320-L1345) · [Fixture](space-stock-lab/space-status-fixture.php) · [Receipt](space-status-receipt.json)

```sh
sh evidence/native-port/space-stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz status
TSDM_NATIVE_SPACE_STATUS_REPLY_DEFAULTS=1 sh evidence/native-port/space-stock-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz status
```

## Trade-offs

- Status publication and deletion use independent reads after the stock redirect. They cost an additional read and qualify matching persisted state. The forum’s redirect gives no idempotency key or exclusive request attribution, so multiple new matches remain uncertain.
- The helper uses native form parameters and validates the selected reply’s parent. It supports the existing text-only SDK commands. Attached status media use other controls.
- The compatibility fixture makes the omitted column defaults explicit. It preserves the native HTTP handler and isolates server schema readiness from SDK request handling.
