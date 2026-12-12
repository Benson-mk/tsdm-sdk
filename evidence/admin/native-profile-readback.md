# Native ACP profile reset readback

The stock Discuz X5 ACP has a profile-reset action and a current profile-row export that can be scoped to one UID. The reviewed stock web views cannot establish that the full stored profile returned to its defaults. The installed SDK path remains open. This audit used the pinned `X5.0-20261201` source and fictional data. [Discuz source][pin] · [App workflow inventory](../release/0.1.0/inventory-4-7.md#administrator-actions-from-1)

| Surface | Evidence and limit |
| --- | --- |
| ACP restriction form | The profile selector asks a level-1 administrator to replace the UID’s current or archived profile row and clear custom status, signature, space name and space description. The receipt is the common member-update message. The normal restriction history updates before broad cleanup, so the receipt and a new restriction history entry can coexist with skipped profile cleanup. The replacement relies on a UID-only insert after a delete. The fresh-install schema and the live and archive upgrade definitions declare `fields` as `JSON NOT NULL` without an explicit default. Stock database drivers request an empty SQL mode. The installation’s actual schema and runtime behavior need verification before treating the replacement as complete. [Restriction and receipt][restriction] · [Role and effect order][role] · [Profile reset][reset] · [Install schema][schema] · [Schema upgrade][upgrade] · [Archive upgrade][archive] · [MySQLi][mysqli] · [PDO][pdo] |
| ACP current-profile export | Stock member search carries recognized filters into the offered export link. A single positive `uid` with the qualified member-table context scopes the stock query to that member. Username history and broader conditions have separate behavior. The export can include disabled fields because the active lookup uses a fixed column set. It can return a cached row or fall back to archive without a storage marker. The archive uses physical column order, which can interchange education and company relative to the stock header. The exporter emits unquoted comma-delimited values, simplifies whitespace, localizes gender and transcodes the whole file to GBK. Its header incorporates configurable field titles and the export contains no forum or home extension fields. The separately linked history export covers prior profile values. The SDK host contract supplies a decoded body string without guaranteeing the original export bytes. [Member dispatch][members] · [UID search and table selection][member-search] · [Export link][export-link] · [Profile columns and cache][profile-table] · [Archive query][archive-fetch] · [Physical columns][schema] · [Export format][export] · [Encoding][encoding] · [History export][history] · [SDK response type](../../src/forum-client/types.ts#L6) |
| Member editor and personal space | The ACP editor exposes enabled fields, the custom status, a display conversion of the signature, and `fieldsnew`. The space header selects the explicit space name or a localized fallback based on the username. An explicit name equal to that fallback renders the same as an empty stored name. The space settings dispatcher derives its target from the signed-in viewer, and its edit template also uses the fallback. Public space and ACP markup are useful for visible effects and omit parts of the stored reset contract. [ACP editor field selection][editor-load] · [ACP editor controls][editor-fields] · [Signature conversion][signature] · [Space header][space-header] · [Settings actor][space-settings] · [Space edit fields][space-edit] |

## Submission and storage qualification

- The stock form renders `clear[profile]` among its other cleanup controls. The cleanup branch checks `$_G['adminid'] == 1` separately from the form and after the restriction and history handling. The SDK's native ACP grant identifies the viewer and the panel dispatch, with no administrator-level claim. A selector plus a valid panel grant can therefore prepare the browser journey and leaves authorization for this cleanup unresolved. In stock X5, even a normal-to-normal restriction submission records the normal-state history action. [Form selector][selector] · [History and cleanup gate][role] · [SDK ACP viewer](../../src/forum-client/admin/native-panel.ts#L84-L104)
- The profile branch issues separate statements for the delete and UID-only insert before updating the two extension tables. It establishes no transaction spanning the reset. The stock insert passes errors through the database driver's ordinary failure path. Portable behavior cannot be inferred from `SET sql_mode=''`. MySQL's public reproduction on 5.7 and 8.0 demonstrates that a UID-only insert for a `JSON NOT NULL` column could create an implicit value read as JSON `null`. MariaDB documents an automatic JSON validity constraint on its JSON alias, which can reject an implicit empty string. Both cases reinforce the need to check the actual active and archive schemas and a fresh stored-row result. [Stock reset][reset] · [Insert dispatch][db-insert] · [MySQL reproduction][mysql-default] · [MariaDB JSON constraint][mariadb-json]

## Reproducible readback check

Run this model of the source’s formatting rules locally. It uses fictional fields and exercises no forum handler. GBK conversion behavior on the deployed PHP installation remains unmeasured.

```python
def export_row(first, second):
    return ",".join(("42", "fixture-member", first, second, "")) + "\n"


assert export_row("alpha,beta", "gamma") == export_row("alpha", "beta,gamma")
assert export_row("🪁", "").encode("gbk", errors="ignore") == export_row("", "").encode("gbk")
assert export_row("🪁", "").encode("gbk", errors="replace") == export_row("?", "").encode("gbk")


def display_space_name(explicit):
    return explicit or "fixture-member's Space"


assert display_space_name("") == display_space_name("fixture-member's Space")
print("Profile readback checks passed")
```

## Stock HTTPS reproduction

On December 12, 2026, the installed SDK opened the ordinary ACP, identified the disposable target, and read its Normal Status and offered profile selector. The harness submitted the served Ban form once with `clear[profile]`. The SDK independently reread the target’s restriction. A database observer checked the active profile and both extension tables. SQL and Redis agreed, and each trace made zero TSDMApp requests. [Replay receipt](native-profile-reset-stock-receipt.json)

| Disposable MariaDB case | Native result | Independent readback |
| --- | --- | --- |
| Stock profile schema | HTTP 503 with database error | Target profile row deleted. Both forum fields and both home fields retained their previous values. The target stayed at Normal Status with a new history entry. |
| Fixture-only default of `{}` on the profile JSON `fields` column | HTTP 200 with the stock success receipt | Target profile row recreated. The seeded ordinary field, hidden field and both extension tables were cleared, and the JSON field held `{}`. The target stayed at Normal Status with a new history entry. |

Both controls preserved the unrelated member’s rows. The paired outcomes isolate the fixture schema default. Active and archive behavior on the deployed database and a qualified native readback of stored reset state remain open.

### Replay

Use the [stock lab prerequisites](native-session-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACP_SDK_SESSION=1 TSDM_NATIVE_NOTICE_ACK=1
for mode in stock default; do
  TSDM_NATIVE_ACP_RESEARCH_PROFILE="$mode" sh "$replay" "$archive" > "profile-$mode-sql.json"
  TSDM_NATIVE_ACP_RESEARCH_PROFILE="$mode" TSDM_NATIVE_NOTICE_REDIS=1 sh "$replay" "$archive" > "profile-$mode-redis.json"
done
```

## Evidence needed for the full operation

- Obtain an operator-authorized native contract on the forum origin. Use the existing ACP authorization and exact UID, qualify the actual active or archived profile context, and verify the profile row exists after reset. An authoritative read can return the reset status of the row and of each extension field without returning the full personal record to the client. A native handler performing the reset needs to make row replacement and extension clearing succeed together on the deployed stores, or explicitly report the incomplete parts. The generic restriction receipt still needs an independent read. [Storage selection][members] · [Stock write order][reset]
- Qualify against an authorized disposable member with values in an enabled field, a disabled field, the JSON field and all four extension fields. Include a literal space name equal to the displayed fallback. Exercise a wrong UID, a role that can see the selector but cannot clear the profile, an absent profile row and a partial reset. A standalone native operation would need a separate check that it leaves the member’s restriction and moderation history intact. [Role gate][role] · [Editor visibility][editor-load] · [Space fallback][space-header]

The research uses fictional profile values and a direct authorized reset in disposable forums. The live forum and ACP export remain outside these observations. A typed visible-only check can describe ACP and space page observations, with exact reset parity still dependent on an authoritative read. A cross-account space visit can also update visitor state. An authority that returns only per-surface reset status reduces disclosure at the cost of field-level inspection. [Profile visit][profile-visit] · [Visitor handling][visitor]

[pin]: https://github.com/DiscuzTeam/DiscuzX/tree/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c
[restriction]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/ban.php#L417-L423
[role]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/ban.php#L220-L242
[reset]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/ban.php#L383-L388
[schema]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/install/sql/sql_install.php#L999-L1058
[upgrade]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/install/sql/sql_upgrade_3.5.php#L415-L419
[archive]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/install/sql/sql_upgrade_3.5.php#L628-L632
[mysqli]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/db/db_driver_mysqli.php#L80-L99
[pdo]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/db/db_driver_pdo.php#L65-L97
[members]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/module/members.php#L24-L62
[member-search]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/class_membersearch.php#L96-L253
[export-link]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/search.php#L111-L133
[profile-table]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/table/table_common_member_profile.php#L24-L59
[archive-fetch]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/table/table_common_member_profile_archive.php#L40-L70
[export]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/export.php#L13-L59
[encoding]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/function/function_core.php#L2127-L2152
[history]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/exphistory.php
[editor-load]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/edit.php#L51-L65
[editor-fields]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/edit.php#L151-L168
[signature]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/edit.php#L84-L85
[space-header]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/home/space_header.php#L64-L81
[space-settings]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/module/spacecp.php#L21-L47
[space-edit]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/home/spacecp_index.php#L620-L642
[profile-visit]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/space/profile.php#L174-L197
[visitor]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/function/function_home.php#L584-L608
[selector]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/ban.php#L73-L88
[db-insert]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/discuz/discuz_database.php#L60-L85
[mysql-default]: https://bugs.mysql.com/bug.php?id=98496
[mariadb-json]: https://mariadb.com/docs/server/reference/data-types/string-data-types/json
