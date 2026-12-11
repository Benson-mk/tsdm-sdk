# Visit from the signed-in member's Home view

The stock Visit card is available through the recent-visitors control on the member's Home view when the owner enables that view and offers the card. The pinned install uses the card's stock `useevent=0`, which omits a Use link in the bag. `prepareVisitMagic()` reads the owned stock from My Magic Items, qualifies the member and the offered control, and opens the numeric Use form. The numeric request skips the named shortcut’s free-acquisition behavior. [Stock Home](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/home/space_home.php#L206-L216) · [Stock shortcut](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/module/magic.php#L42-L60)

## Repeat the proof

Use Node.js 26, Docker Compose, OpenSSL and an exported Discuz X5 tree at `e5ccfa4cb134981ed7de1f7c0cd8f455224e213c`. The runner checks source fingerprints, installs stock Discuz in disposable containers and installs the supplied SDK into a clean consumer. Use the same command with the default mode to exercise the independently prepared stock forms. [Fixture](fixture.php) · [Cases](effects.mjs) · [Receipt](receipt.json)

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/DiscuzX-at-e5ccfa4
npm run pack:sdk
sh evidence/native-port/visit-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
TSDM_VISIT_REPLAY=sdk sh evidence/native-port/visit-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
TSDM_VISIT_REPLAY=sdk TSDM_VISIT_LOSE_LAST_RESPONSE=1 sh evidence/native-port/visit-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
sh evidence/native-port/blog-call-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
```

The fixture gives the actor three owned cards and two eligible friends. It enables the stock Home view and wall and seeds a recent visitor, plus one pre-existing visitor row to verify refresh. The independent recipient sessions verify the native visitor list, greeting inbox and wall. Primary SQL verifies the exact two recipients, timestamps, stock debit, actor-target use log, all notice rows and counters, the serialized category map and PM isolation. The separate no-friends member retains their card and the earlier effects. All discovery, form preparation, submission and readback use the same forum origin. The installed transport rejects App requests. The parent SDK control stops at the missing native Visit preparation method. [Stock effect handler](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/class/magic/magic_visit.php#L46-L157) · [Receipt](receipt.json)

## Qualification and trade-offs

- The Home control authorizes the operation and the fresh bag supplies the exact numeric card. This costs separate page reads and depends on a visible contextual control. The fixture qualifies an owned card with the stock desktop rendering. Deployed TSDM availability and template variants remain unverified.
- The approved choice covers the method and its offered icon or message. Discuz selects the actual friends at submission, and the prepared form grants one dispatch. Confirmation reads quantity again before and after the POST. A concurrent external inventory edit can leave the result `uncertain`. A lost response stays uncertain even when the debit and recipient effects landed.
- The result uses the stock XML recipient receipt and unchanged form semantics. It parses literal markup and skips script execution. A receipt with a recognized heading for the wrong method yields `uncertain`. The English no-friends refusal is recognized when the bag stays the same. Different refusal text can yield `uncertain`. Recipient effects are verified in the bench with separate authenticated sessions and exact SQL effects, while the public result uses the sender's receipt and inventory.
- Visit → Poke uses the grouped notice writer when enabled. Visit → comment still uses the stock direct notice writer in this replay. Coordination of that writer with signed cutoff acknowledgment is a separate operator-side milestone. [Notice writer inventory](../notice-cutoff/alternate-writers.md)
