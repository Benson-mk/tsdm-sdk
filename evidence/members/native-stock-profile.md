# Native member lookup and profile reads

Pass `{ representation: "native" }` to `lookupMember` or `readMemberProfile`. Both calls open the full desktop `home.php?mod=space&do=profile` route by UID or current username. The profile heading establishes the owner, and the forum header establishes the signed-in viewer. [SDK guide](../../docs/members.md) · [Stock route][route] · [Ordinary and themed profiles][layout]

| Acceptance criterion | Installed result |
| --- | --- |
| Resolve a UID and a current username on the native profile route | UID and case-insensitive name lookup identify the same registered fixture member. A missing UID and unknown name return `invalid`. |
| Read someone else's profile, your own profile, and a profile as the founder | The owner and signed-in viewer agree with their respective fixture accounts. Both desktop layouts expose the expected avatar, group, friends and credits. The verification flag follows two separate stored values. |
| Match the profile fields and visibility supplied by the forum | The public linked site, custom title, formatted signature, activity and credits agree with the seeded data or native display. Only the owner sees the private bio in the tested roles. Only the founder sees the email address. The owner sees the two seeded IPs and the unrelated ordinary member sees neither. |
| Stop when identity, route or representation is unqualified | A historical name whose canonical name differs, a substituted UID, a returned Space index URL, and an App JSON projection are refused. |
| Verify the complete installed request trace | SQL and Redis each serve 13 native HTTPS GETs and zero App requests. Independent storage confirms one visitor row for each of the founder and unrelated member and none for self. |

The preceding package attempted `nodoc=1` and `tsdmapp=json` on the first supposedly native lookup. The replay refused it before network dispatch. The final package also passed the installed SDK smoke and the installed member regression suite with all 36 existing upstream file pins, including the Chinese native profile and the legacy structured profile controls. [Replay consumer](../native-port/notice-cutoff/stock-lab/native-member-profile-installed.mjs) · [Receipt](native-stock-profile-receipt.json)

## Replay

Use the [stock lab prerequisites](../admin/native-session-stock.md#replay) and Node 26.

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
export TSDM_MEMBERS_UPSTREAM=/path/to/pinned-tsdm-client-fixtures
export TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP=1 TSDM_NATIVE_ACCOUNT_CLEANUP_PATCH=0
export TSDM_NATIVE_STOCK_MEMBER_PROFILE=1
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/notice-cutoff/stock-lab/replay.sh
for cache in 0 1; do
  TSDM_NATIVE_NOTICE_REDIS=$cache sh "$replay" "$archive" > "native-profile-$cache.json"
done
node scripts/check-installed-members.mjs "$archive"
npm run test:install -- "$archive"
```

## Trade-offs

- Explicit native mode uses one full-profile request for identity lookup as well as profile reading. This works across both stock desktop layouts and avoids reliance on the founder's quick-view redirect. Callers using the existing default can still use the structured projection. The full native GET can also record a Space visit and run the stock visit credit rule. [Stock route][route] · [Visitor bookkeeping][visit]
- The returned canonical username must match the requested current name. Stock can resolve a historical alias, but the page only supplies the canonical identity. A member UID is the supported route through a rename. [Username resolver][route]
- Viewer identity in the themed layout comes from its top-level account navigation and sign-out control. The other layout uses the standard forum header. Unrecognized headers leave viewer identity unknown. [Themed account header][header]
- Typed fields use the observed English and existing Chinese captions within the relevant profile sections. Native fields and credit rows keep the displayed names and omit IDs the page does not supply. Dates and IPs retain the printed form. This replay covers stock layouts and the pinned TSDM profile fixture. Other deployed templates, plugin decorations and role configurations need their own evidence. [Profile rendering][body] · [Visibility rules][privacy]
- The fixture uses synthetic database fields and settings plus separate signed-in cookie jars to check what the website serves. Transport substitutions exercise route, owner and representation rejection without changing the stock profile code. The notice-lab Redis configuration enables its guard alongside Redis.

[route]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/module/space.php#L13-L77
[layout]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/home/space_profile.php#L2-L45
[header]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/home/space_header.php#L20-L36
[body]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/home/space_profile_body.php#L2-L190
[privacy]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/space/profile.php#L23-L138
[visit]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/function/function_home.php#L584-L608
