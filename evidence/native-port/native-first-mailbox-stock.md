# Native first-mailbox binding

The stock account center offers an editable email field when the exact signed-in member has no address. The forum sends a code to the supplied mailbox. The approved code POST is the binding write and marks that address verified. [Stock form][form] · [Stock sender][send] · [Stock binding handler][bind]

The installed success replay made 18 SDK requests with zero TSDMApp attempts. One code was delivered to the supplied address. An incorrect submission left the address empty and a fresh review with the captured code stored and verified it. The SDK checked the full address in the subsequent served form. Discuz, UCenter and fresh signed-in settings agreed. The stale, race, lost-reply, same-mask, duplicate-address and CAPTCHA variants also recorded zero App attempts. All five existing email-code regressions, both mailbox activation regressions and the installed package checks passed. [Receipt](native-first-mailbox-stock-receipt.json)

## Acceptance cases

| Failure to detect | Required observation |
| --- | --- |
| A wrong UID, copied offer, changed session, or declined approval sends mail or binds an address | The SDK qualifies the exact UID and offered empty-address form. Copied and wrong-session offers, and declined approvals, dispatch no effects. An existing-mailbox operation cannot use a first-binding offer. |
| An intervening mailbox changes the meaning of the write | Rechecking the empty-address form before sending or submitting refuses an intervening address, including one with the same displayed mask. A separate race changes the address after preflight. The attempt keeps the intervening address and returns `uncertain` without following the resulting signed editor. |
| A wrong code or separate activation changes state | One approved send delivers the code to the supplied address. An incorrect submission increments the attempt counter and leaves both stores empty. A newly approved correct submission stores and verifies the address in both stores. Fresh installed reads confirm the exact address and verified marker without an editor or activation request. |
| The binding reply is lost or the status page only corroborates the mask | A lost post response returns `uncertain`. A simulated same-mask mismatch during fresh readback also returns `uncertain`. Both consumed handles send no retry, and independent storage reports the effect. |
| Another member already owns the supplied address | The code POST reports the stock duplicate-address refusal. The exact member stays empty in both stores and the existing owner stays unchanged. |
| The native send returns a CAPTCHA form | The installed SDK returns a same-origin browser handoff. The fixture records no mail, code submission or binding. |

## Replay

Use the [stock lab prerequisites](native-credential-stock.md#replay).

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/pinned-discuz
npm run pack:sdk
archive=dist/tsdm-sdk-0.2.1.tgz
replay=evidence/native-port/space-stock-lab/replay.sh
for mode in first-regular first-stale first-race first-loss first-readback-mismatch first-duplicate first-challenge; do
  TSDM_NATIVE_EMAIL_CODE_MODE="$mode" sh "$replay" "$archive" email-code > "$mode.json"
done
for mode in regular credential question loss challenge; do
  TSDM_NATIVE_EMAIL_CODE_MODE="$mode" sh "$replay" "$archive" email-code > "regression-$mode.json"
done
sh "$replay" "$archive" mailbox > mailbox-regression.json
TSDM_NATIVE_MAILBOX_RESPONSE_LOSS=1 sh "$replay" "$archive" mailbox > mailbox-loss-regression.json
```

## Trade-offs

- The member reviews the supplied address before sending and separately approves the binding write. Separate offer types keep existing-mailbox verification from approving a first write. An approved send and a code submission each consume their respective attempt. A fresh review can reuse a code already in the inbox.
- Fresh account settings and the editable empty-address form are required before both effects. The last read and the write are separate HTTP requests. An intervening address can still take the stock handler into its signed-editor branch. That response leaves the first binding uncertain and is never followed.
- `mailbox-bound` requires the native acknowledgement, the verified settings marker for the exact UID and the full address echoed by the subsequent native code form. These are separate reads. A same-mask mismatch or an unavailable address read leaves the outcome uncertain.
- The fixture seeds an empty mailbox in Discuz and UCenter, uses local mail capture, and preserves the stock sender and binding handler. It covers the English desktop layout and the characters accepted by the stock sender. CAPTCHA completion, deployed layout, other security settings and external mail delivery require separate verification.

[form]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/template/default/home/spacecp_account_security_verify_email.php
[send]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/misc/module/secemailseccode.php
[bind]: https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/home/child/spacecp/account.php#L592-L627
