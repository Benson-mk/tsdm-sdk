# SDK #54: native seller-attachment purchase evidence

The maintainer captured these native observations on November 29, 2026
(Asia/Hong_Kong) in a signed-in test profile on thread `1266151`. Only the
public fixture IDs and filenames are retained. Viewer equality is recorded
without an ID. There are no credentials, hidden-field values, signed links
or other buyers' rows here.

## Form, acknowledgement and independent observations

| Observation | Target `511426` (`test1.txt`) | Target `511427` (`test2.txt`) |
| --- | --- | --- |
| Before submitting | Same-viewer thread showed both targets locked; exact quote was 1 天使币. | Another same-viewer thread GET showed this exact target locked at 2 天使币; the first target remained accessible. |
| Read-only native quote | Exact form action and hidden `aid`; viewer matched the thread; 1 天使币. | The full-page quote GET returned HTTP 200 HTML, same viewer, exact form action and hidden `aid`; 2 天使币. |
| Native activation | Approved `paysubmit` activation with `buyall` unchecked. | An initial gesture left the quote URL unchanged and the next read still showed it locked. After that check, one approved native activation brought up the POST action URL. |
| Immediate response | Automatic navigation to the signed attachment destination was blocked by Chrome. No acknowledgement body or navigation mechanism was retained. | The renderer exposed the exact attachment acknowledgement before the automatic attachment navigation was blocked. Observable DOM projection below. |
| Independent thread GET | Original viewer; exact target changed to a signed attachment link, no matching purchase link. The separate neighbor remained locked. | Original viewer; exact target changed to a signed attachment link, no matching purchase link. First target remained accessible. |
| Independent `viewattachpayments` GET | Exact attachment `511426`; recent matching buyer row recorded 1 天使币. | Exact attachment `511427`; recent matching buyer row recorded 2 天使币. |

Both full-page quotes used `form#attachpayform`, `method=post`, action
`/forum.php?mod=misc&action=attachpay&tid=1266151`, hidden `aid`,
`formhash` and `referer`, and an unchecked `buyall` checkbox. The second
capture recorded the enabled `button[name=paysubmit]` with `value=true`,
no submission handler or target override, and a terms row of
`售价(天使币)` / `2`. The native form did not submit a price, currency or
version. The browser quote URL used `tsdm-native=1`; the POST action
did not include that parameter or a query `aid`. `tsdm-native=1` bypasses
the TSDM UI userscript: the `tsdm-ui` mount guard (`src/main.ts`), userscript
exclude pattern (`vite.config.ts`) and README describe browser behavior,
not a forum protocol option. The SDK sends no such parameter.

The second capture provides the decisive sanitized **application response**:

```text
Document URL: /forum.php?mod=misc&action=attachpay&tid=1266151
DOM: #messagetext .alert_info
Notice: matched the attachment-specific “附件购买成功 … test2.txt” signature
Notice link: /forum.php?mod=attachment&aid=<redacted signed aid>
Body script: included the attachment destination
Meta refresh: absent
Purchase form: absent
Known refusal marker: absent
```

Chrome dropped the top-level request/response events across navigation.
The live payment HTTP status, headers and network request count remain
**unverified**. The quoted HTTP 200 was for the read-only form GET, not
the payment. No file delivery or separate `attachcredit` confirmation was
observed.

Read-only inspection of both unlocked `dl.tattl p.attnm a#aid…` links
confirmed that each signed `aid` decoded to the exact attachment, thread
and original viewer in the SDK's five-field format. The same-account
schema-23 thread identified the exact viewer and thread, omitted both
`posts[].attachments[]` rows, and included the exact native anchors in
`posts[].body_html`, **not** `posts[].message`. No download was needed.

## Interpretation before implementation

- **Acknowledgement:** match the whole visibly rendered notice, using the
  [upstream `attachment_buy` wording](https://raw.githubusercontent.com/Discuz-X/DiscuzX/Common/source/language/lang_message.php),
  the exact quoted filename from the preflight thread and the same-origin
  signed destination. A longer filename or the continuation link's
  label does not match. The replay uses the upstream wording; the deployed
  capture retains only the sanitized signature above. Never navigate to
  the destination or execute the script. Independently
  verify the exact attachment under the original viewer; neither the
  acknowledgement alone nor the combination attributes the actual debit.
- **Refusal:** require a recognized denial in the notice and exact
  attachment context, not just an HTTP failure or a still-locked row.
  There is no deployed refusal capture for #54. The refusal replay is a
  controlled combination of the explicit permission wording already
  recognized by the inspector and an exact return link; unfamiliar forms
  of refusal remain uncertain.
- **Unrelated:** a generic or conflicting notice, a response pointing to
  another attachment or viewer, or an unrelated destination does not
  acknowledge this purchase. Even accessible neighbors do not verify the
  selected attachment.
- **Ambiguous:** a lost, redirected, unavailable or unrecognized response
  cannot establish whether payment occurred. Unrelated responses also
  leave payment uncertain. Recovery can establish access, not attribute an
  uncorrelated debit or authorize another submission.

The supported proof requires an exact target and viewer; an absolute
balance comparison, a quote, a generic success message, a download link
from another account, or an uncorrelated ledger row cannot prove a debit.
The live correlation above was separate from the SDK replay. Upstream
Discuz corroborates that the handler re-reads the price and that
`attachcredit` is separate, but does not establish TSDM's live transport
or deployed refusal text. See [#53 inspection evidence](paid-attachment-inspection.md)
for its pinned fixtures and upstream comparison.

## Installed-package replay

Use Node.js **26.0.0** (npm **11.12.1**) and a regular `node_modules`
for the byte-for-byte comparison, including metadata and archive hash:

```sh
npm run pack:sdk
node scripts/check-installed-paid-attachment-purchase.mjs dist/tsdm-sdk-0.1.1.tgz \
  > /tmp/paid-attachment-purchase.jsonl
cmp /tmp/paid-attachment-purchase.jsonl evidence/media/paid-attachment-purchase.jsonl
```

On another Node 26 release, run the same replay and compare scenario records
without the first metadata line; the run still verifies its own archive's
lockfile integrity.

The runner installs the archive in a clean offline consumer and checks its
lockfile integrity. All forum responses are controlled, not raw captures;
the replay uses a reserved `.example` origin. The
[sanitized trace](paid-attachment-purchase.jsonl) records the package hash,
exact public target IDs, outcomes, payment counts, and tuples of method,
route, thread ID, attachment ID, effect flag, freshness, exact session
assertion, and exact destination assertion. The form assertions check the
fresh token, exact `aid`, native `referer` and sole submit field; they do not
print the token or other hidden values. Neither the payloads nor signed
destinations are retained. The synthetic HTTP statuses do not substitute
for the missing payment-response status in the native capture.

The approved seam is the installed package's public media client with a
controlled host transport. The baseline failed on the missing preparation
method. Subsequent red → green checks caught a concurrent stale review,
drift hidden by a disabled submit button, overly strict filename matching
in the notice, a renamed selected attachment, and an exact signed link
on a permission-restricted row. The replay verifies
normal acknowledgement with exact access, prior access before preparation
or submission, known and unknown term changes, missing or invalid
approval, account and same-member login changes, exact and mismatched
response evidence, lost responses, and read-only recovery and download.
The post-merge replay additionally binds approval to its exact review,
rejects hidden terms and anchors, checks access while a payment result is
pending, and shows that another member can buy without clearing the
original member's reservation. The two members' request phases are
recorded separately to preserve the one-payment-per-member assertion.
