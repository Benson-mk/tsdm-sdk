# Check a public board and its linked thread with the installed SDK

Use Node.js 26 from the SDK checkout. The checker installs the specified tarball in a temporary clean npm project, verifies its integrity and uses the installed `tsdm-sdk` public import. Its first read uses ordinary, credential-free HTTPS with manual redirect handling.

```sh
node scripts/check-live-guest-browser.mjs --direct-first \
  /absolute/path/to/tsdm-sdk-0.2.1.tgz https://www.tsdm39.com 17
```

If direct reads succeed, the receipt records the linked thread and a readable post. Only the installed SDK's qualified `site-challenge` result offers a browser handoff. A permission or login refusal ends the check with exit 1. A challenge at the board lets the installed SDK select a thread from the shared board. A challenge at the thread pins its ID and exact requested URL. Reopen the board in your chosen tab for continuity. The checker requires the original row even when its position in the listing changes. An unavailable row or changed URL ends the check before a thread share.

## Check an expected signed-out restriction

Use this explicit mode when the maintainer expects the deployment to refuse signed-out access. The December 9 observation used board `17` on `https://www.tsdm39.com`. SDK 0.2.1 qualification now uses the installed loopback replay.

```sh
node scripts/check-live-guest-browser.mjs --expect-signed-out-restriction \
  /absolute/path/to/tsdm-sdk-0.2.1.tgz https://www.tsdm39.com 17
```

The checker makes one native board GET through the installed SDK, omitting credentials and using no browser session. It issues no redirect follow, retry, thread request or handoff. Exit `0` requires `login` or `permission` from a direct response at the exact requested URL with usable HTML or JSON and HTTP `200`, `401` or `403`. A readable board, challenge, redirect, malformed response or network failure exits `1`. A bare HTTP status with a missing or unusable body leaves the check inconclusive.

Keep the final JSON receipt with the archive digest. Look for `check: "expected-signed-out-restriction"`, `outcome: "signed-out-restriction"`, `restriction: "login"` or `"permission"`, one `directRequests` entry, and an empty `requests` array. The receipt establishes the observed refusal for this mode. The public-content check above still requires the installed SDK to return a board, its linked thread and a readable post.

## Prepare the existing signed-out Chrome tab

Agree on a time and a tab with the operator. They choose the profile and tab and approve each share. Use Chrome's normal bookmark editor. The bookmark exports a small public projection containing the board heading and one linked row with its original href, or the heading inside the identified thread and one visible post excerpt. It supports the native desktop layout. Cookies and clearance stay browser-owned.

1. Run `node scripts/make-guest-share-bookmarklet.mjs`. Copy its complete one-line output into the URL field of a bookmark named **Share public TSDM page**. Use the bookmark editor rather than the address bar.
2. Start the checker with `--direct-first`. If it offers the handoff, leave it running and copy the complete JSON `request` line for the board.
3. Paste the exact `url` from the request into the address bar of the chosen signed-out Chrome tab and use normal navigation. Use the resulting visible public page for the fresh check. Click **Share public TSDM page**, paste the complete JSON request into its prompt, and confirm the share only if the expected public page and signed-out state are visible. Chrome downloads `tsdm-guest-board-….json` locally. Enter the absolute path to that file on its own line in the checker terminal, without shell quotes.
4. Copy the new JSON request, open its exact thread URL in the **same tab**, and repeat the bookmark, confirmation, and file import for `tsdm-guest-thread-….json`. The thread must have an unrestricted visible post. The installed SDK must return the linked thread ID, guest identity, and the same readable excerpt on the identified post. The receipt retains IDs and the excerpt length.

A verification prompt stays entirely in Chrome. If it persists, type `cancel` in the checker or close its input. If the bookmark recognizes the visible members-only wall at the requested URL, it offers to export a `tsdm-guest-refusal-….json` file. Confirm and import it to record `login-required` and end the check with exit 1. If the pinned row is no longer available on the visible board, the bookmark offers a `tsdm-guest-target-unavailable-….json` file. Confirm and import it to record `thread-target-missing` and exit 1. Neither file contains page content. Stop with `cancel` if the bookmark is blocked or cannot establish the observation. Delete the temporary download files when you no longer need them.

The direct-first receipt's `directRequests` array contains HTTP outcomes from the installed SDK. Its `requests` array records operator-supplied browser observations. An empty `requests` array means no handoff request was issued. A browser success checks the installed SDK's interpretation of the supplied pages, including the returned link and visible post. The archive's standalone TypeScript HTTP example remains a separate check.

## Browser-only check

Use the same bookmark and share steps to start directly with browser documents. This mode issues no HTTP requests to the forum from the checker.

```sh
node scripts/check-live-guest-browser.mjs --attended-files \
  /absolute/path/to/tsdm-sdk-0.2.1.tgz https://www.tsdm39.com 17
```

The bookmark reads the selected top-level page after a click. It keeps a one-run marker in that tab's session storage and removes it when the thread is shared. It only accesses the marker that it creates. Keep the same tab and do not duplicate or restore it during the journey. The operator confirms tab continuity. The runner verifies the request ID, exact URL, marker and timestamps. These are operator-attested captures. The protocol is not an independent browser audit and copied tab state cannot prove continuity.

For a successful public share, the bookmark requires the exact URL, a reported HTTP 200 navigation with zero reported redirects, visible signed-out evidence and recognizable public content. If both captures report top-level network navigation starting at or after their respective SDK requests, the checker emits `operator-attested-fresh-navigation`. A pre-opened or cached document that meets the public share checks yields `operator-attested-visible-documents`. Live qualification needs the operator's real browser observation and its receipt.

## Optional read-only bridge

Use Node.js 26 and an approved read-only bridge that can identify the selected existing tab across navigations and relay explicitly authorized public document data to the runner. The checker also provides a stdin/stdout protocol for an independently approved bridge. A tab-sharing integration must be able to observe real top-level navigation timing, response status, redirect evidence, and visible guest state. If it cannot do that, use offline replay and keep live qualification open.

```sh
node scripts/check-live-guest-browser.mjs --attended \
  /absolute/path/to/tsdm-sdk-0.2.1.tgz https://www.tsdm39.com 17 CHOSEN_TAB_ID
```

1. Bind `CHOSEN_TAB_ID` to the operator's selected tab in the approved bridge. The runner emits a JSON `request` with an `id`, `issuedAt` in epoch milliseconds, the bound `tab`, and the URL requested by the installed SDK.
2. In that same tab, the operator navigates in Chrome to the exact URL **after** the request is emitted. A page left open from before the request can be used for offline replay. Continue only after the actual public page is visible and the operator confirms the browser is signed out. A verification screen may be left in the browser. The bridge can cancel by sending `{"type":"cancel"}` or closing stdin.
3. For each authorized document, the bridge sends a single JSON line with the fields below. The operator navigates again only after the SDK emits the second request. That URL comes from the decoded board listing.

| Field | Attended input |
| --- | --- |
| `type`, `requestId`, `tab` | `document`, the exact current request ID, and the same approved tab identity. |
| `url`, `status`, `redirected` | The exact top-level document URL, observed HTTP `200`, and `false` for a navigation without a redirect. |
| `navigatedAt`, `capturedAt` | The observed top-level navigation start and document capture time in epoch milliseconds. Navigation starts at or after `issuedAt`, and capture follows navigation. Use a bridge on the same clock. |
| `guest`, `visible` | `true` only with actual signed-out evidence and the requested public page visible to the operator. |
| `html` | Inert HTML for the authorized public document. Retain the native board or thread identity, listing or post structure, and a real guest marker such as the ID of the visible login form. Strip scripts, input values, private forms and unrelated page data. Share no cookies, clearance, storage, request headers, or profile files. |
| `post` | For the thread only, `{ "id": "123", "excerpt": "visible post text" }`. Supply an excerpt of at most 512 characters directly observed in that visible, unrestricted post. The SDK must return the same post ID and matching text. |

Bind the tab using the bridge's real tab identity, rather than assigning a new identity to an arbitrary document. The protocol checks the supplied request binding and times. It cannot authenticate a manually constructed record as browser evidence. An attended receipt is labelled `operator-attested-fresh-navigation`. It needs the corresponding approved browser observation to support a live qualification decision. Receipts omit document content, tab identifiers, and excerpts.

## Offline replay

For previously shared and redacted public documents, place the board and thread document objects in order in a JSON array. Use the same `tab` label throughout. Omit `requestId`, `navigatedAt`, and `capturedAt`. Only run the replay if the files contain the usable guest and public content evidence above.

```sh
node scripts/check-live-guest-browser.mjs --offline \
  /absolute/path/to/tsdm-sdk-0.2.1.tgz https://www.tsdm39.com 17 documents.json
```

A receipt labelled `offline-document-replay` establishes what the exact installed SDK decoded from those files. When the approved bridge or the live public document is unavailable, the live check stays open.
