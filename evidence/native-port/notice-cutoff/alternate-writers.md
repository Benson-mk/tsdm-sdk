# Alternate stock X5 notice writers

Scope is pinned Discuz X5 `e5ccfa4cb134981ed7de1f7c0cd8f455224e213c` and the guarded cutoff evidence. The stock source manifests and retained receipt inputs were hash-verified. Existing receipts cover the guarded SQL protocol and the coordinated grouped writer over HTTPS. The [ordinary notice page replay](README.md#ordinary-notice-page-and-guarded-acknowledgment) qualifies the guarded page. The [follow cleanup replay](README.md#follow-feed-and-follower-cleanup) qualifies the two follow navigation handlers. The [individual deletion replay](README.md#individual-notice-deletion) qualifies `delnotice`. The [native greeting replay](../space-greetings.md) establishes the SDK’s send, reply and ignore journeys. The [Poke Ignore replay](README.md#poke-ignore) qualifies the two inbox and notice deletes under the member lock. The [Poke Reply replay](README.md#poke-reply) qualifies the sender-side pending and badge transaction with independent outbound and callback checks. The remaining alternate forms still need guarded storage qualification. The guarded POST clears account-wide only when every currently unread row has `dateline < cutoff`. Its transaction clears `new` and `from_num`, deletes the badge map, and zeroes `newprompt`. [SQL receipt][sql] · [HTTPS receipt][https] · [Guarded clear][cutoff]

## Stock mutations

The three projections are `home_notification` unread rows, the total `common_member.newprompt`, and the serialized `common_member_newprompt.data` badge map. The forum loads the map only when the total is nonzero. Its display rollup excludes `follow` and `follower`, which have dedicated controls. Pinned stock behavior permits differences across these projections. [Prompt loading][load] · [Display rollup][rollup] · [Header controls][header]

| Stock path | Effect on notices and badges |
| --- | --- |
| Notice page `home.php?mod=space&do=notice` | A visible unread row triggers clearing `new` and `from_num` for **every** unread row in the selected scope, including rows off the current page. Scope is all, one `mypost`/`interactive` subtype, or a category such as `system`, `manage`, or `app`. An implicit subtype prefers the first badged subtype. `isread` supplies no unread filter. The independent `update_newprompt` step runs even on a page with no unread row. It clears the selected map key or the whole map for an unfiltered view, then can set the total to the remaining map sum. A separate total-only fallback can zero the total when the pre-mutation display rollup is empty, including follow-only or map-less states. [Notice handler][notice] · [Row predicate][rows] · [Badge update][badges] |
| Explicit `ignore=all` | Runs the account-wide **row-only** clear before listing, then proceeds through the normal badge logic. The stock link is unfiltered and the first clear also runs if a `view` parameter is supplied. [Handler][notice] · [Stock link][ignore] |
| Follow feed and own follower page | Conditioned on the respective `follow` or `follower` map key. Each deletes all rows of that type for the recipient, including read history, then removes the key and recomputes or zeroes the total. The own follower page gathers IDs for its display before deletion. Another member’s follower page skips the cleanup. [Feed][feed] · [Followers][followers] · [Type delete][deletes] · [Badge update][badges] |
| Call magic and Visit → comment | Direct, ungrouped unread inserts plus `newprompt += 1` for each selected friend. Both leave the badge map alone. Call writes `magic` in category 3. Visit-comment adds a wall comment and writes type `comment` with the schema default category 0. Visit-poke uses `notification_add` for selected recipients. Plain Visit writes visitor records only. [Call][call] · [Visit][visit] · [Row defaults][schema] |
| Poke reply, Poke ignore, and `delnotice` | Reply decrements the replier’s **total only** after deleting the pending poke, then calls the grouped helper for the other member. The reply handler itself leaves the original notice row and badge map alone. The stock notice UI has a conditional follow-up `delnotice` request. Ignore deletes matching poke notice rows by recipient/type/author and leaves both badges alone. `delnotice` is an authenticated GET that deletes only the ID owned by the caller and leaves both badges alone. [Poke][poke] · [Reply callback][pokeform] · [AJAX deletion][ajaxui] · [Delete handler][ajax] |
| Expiration and account maintenance | Expiration deletes read rows older than 2 days and unread rows older than 30 days, without badge changes. Admin ban → “others” and member deletion delete notices where either the recipient UID or author ID matches. Surviving recipients’ badge stores are untouched. Full member deletion also removes the deleted member’s aggregate row and has no explicit badge-map delete. Member split/unarchive moves the aggregate with the member row. UCenter rename edits only the displayed author string. [Expiration][expiry] · [Delete predicates][deletes] · [Admin ban][ban] · [Member deletion][memberdelete] · [Badge DDL][mapddl] · [Split][split] · [Unarchive][unarchive] · [Rename][rename] |

## Integration order

1. The follow/follower clears now use the notice page’s verified transaction protocol. Acquire the existing recipient member row on the guarded writer’s primary connection before reading any state used for a mutation decision. Resolve the implicit subtype, page-unread predicate, and follow-key checks against that preimage. Keep the stock pre-clear page and follower display data, row predicates, badge-key arithmetic, and total-only fallback. Commit their database changes together. The signed SDK cutoff applies to `forum_notice:seen`, and the stock navigations retain their existing scope. [Shared lock][storage] · [Notice handler][notice] · [Followers][followers] · [Badge update][badges]
2. Call and Visit → comment now put their direct notice rows and total increments under the same protocol. Both lock recipients in UID order and retain the stock map omission and separate accounting. Visit preserves the preceding wall writes. Poke Reply serializes the sender’s pending removal and badge decrement using the same member-first order. Its outbound grouped notice and notice-page callback retain their separate operations. [Call replay][call-replay] · [Visit comment replay][visit-comment-replay] · [Poke][poke] · [Delete predicates][deletes]
3. Coordinate the remaining Poke writes and qualify enabled expiry and account-maintenance paths before enabling cutoff authority for affected accounts. Account deletion and ban cleanup can touch other recipients’ rows, so locking only the subject UID gives incomplete coverage. Account moves also affect the lock row’s existence. Keep a separate qualification for those broader operations. [Activation gate][gate] · [Delete predicates][deletes] · [Split][split]

## E2E forms to qualify

- **Notice navigation.** Replay All, explicit `ignore=all`, explicit and default subtype, and category links with mixed unread/read history, a second page, grouped counts and unrelated categories. Include a selected page with zero unread rows but a live badge key, plus a follow-only or magic-only preimage to exercise the total-only fallback. [Notice handler][notice] · [Notice UI][ajaxui] · [Bulk link][ignore]
- **Follow and follower navigation.** Use own feed and own followers with existing read and unread rows of both types, plus another member’s follower page as a control. Use native follow creation where practical and keep a separate normal notice so remaining-map arithmetic is observable. [Follow producer][followadd] · [Feed notice producer][followproduce] · [Feed][feed] · [Followers][followers]
- **Magic and poke forms.** Submit stock Call with two valid friends and Visit-comment with one deterministic friend. Exercise Poke Back from the poke page, then the notice-page variant while recording whether the separate AJAX delete fires. Submit the Ignore form and test authenticated `delnotice` against owned and foreign IDs independently. [Magic form][magicform] · [Call][call] · [Visit][visit] · [Poke form][pokeform] · [AJAX deletion][ajaxui]

- **Lifecycle controls if enabled.** Use disposable accounts for Admin → Ban → Others and member removal. Seed rows both to and from the subject, along with an unrelated row and projected badges on a surviving recipient. Record the exact deletions and badge effects. [Admin form][banform] · [Delete predicates][deletes] · [Member deletion][memberdelete]

Compare candidate runs with reset stock baselines. For a direct magic producer, exhaust a signed poll with older unread rows before the form, verify `newer-unread` for an insert at or after its cutoff, then clear from a fresh poll whose cutoff is strictly later than the insert. Record route and response, primary rows and `from_num`, raw total and map, separate notice and PM controls, other-member state, and zero SDK requests to TSDMApp. [Guarded clear][cutoff] · [HTTPS fixture][consumer] · [Header controls][header]

**Trade-offs.** Preserve route-specific stock deltas, including pre-existing projection differences, and assert each projection independently. A deterministic UID order bounds lock-order ambiguity for a magic batch while the transaction holds its recipients together. Stage high-traffic single-recipient handlers first and leave broad lifecycle qualification as an explicit activation dependency. The Call and Visit-comment replays cover both commit orders in the pinned stock lab. Poke Ignore also covers both exact-cutoff orders and acknowledgment-first with older history. The Poke Reply replay covers both lock orders, zero-total behavior, rollback, and the notice-page callback’s separate native delete.

[sql]: lab/receipt.json#L5
[https]: stock-lab/receipt.json#L22
[storage]: forum_notice/storage.php#L18
[cutoff]: forum_notice/storage.php#L68
[gate]: README.md#L65
[consumer]: stock-lab/consumer.mjs#L110
[load]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/discuz/discuz_application.php#L647
[rollup]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/helper/helper_notification.php#L170
[header]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/discuzx5/common/header_userstatus.php#L29
[notice]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/space/notice.php#L29
[rows]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/table/table_home_notification.php#L67
[badges]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/helper/helper_notification.php#L191
[ignore]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/home/space_notice.php#L100
[feed]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/follow/feed.php#L65
[followers]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/follow/follower.php#L14
[deletes]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/table/table_home_notification.php#L30
[visit-comment-replay]: README.md#visit-wall-message-notices
[call-replay]: README.md#call-magic-notices
[call]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/magic/magic_call.php#L39
[visit]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/magic/magic_visit.php#L77
[schema]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/install/sql/sql_install.php#L4041
[poke]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/spacecp/poke.php#L69
[pokeform]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/home/spacecp_poke.php#L24
[ajaxui]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/home/space_notice.php#L21
[ajax]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/misc/ajax.php#L162
[expiry]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/child/cron/cron_cleannotification.php#L13
[banform]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/ban.php#L85
[ban]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/admin/child/members/ban.php#L390
[memberdelete]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/function/function_delete.php#L53
[mapddl]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/install/sql/sql_install.php#L992
[split]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/table/table_common_member.php#L455
[unarchive]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/table/table_common_member_archive.php#L94
[rename]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/uc/extend_client.php#L60
[followadd]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/spacecp/follow.php#L52
[followproduce]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/function/function_member.php#L275
[magicform]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/home/space_magic_mybox_opreation.php#L12
