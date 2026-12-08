# Read public guest documents with the installed SDK

Agree on a time and the existing signed-out tab with the person operating Chrome. The operator chooses their own profile and tab, takes care of any site verification in Chrome, and approves sharing each public page. This tool runs a temporary clean npm installation of the specified SDK tarball. The browser remains open and independent of that installation.

## Share each page from your existing Chrome tab

Use Node.js 26 and Chrome's normal bookmark editor. No browser connection, extension, debugging port, or security-setting change is needed. The bookmark exports a small public projection containing the board heading and one linked row with its original href, or the heading inside the identified thread and one visible post excerpt. It includes no scripts, form input, cookies, headers or clearance. The workflow currently supports the native desktop board and thread layout. If the bookmark cannot establish the URL, public response or visible guest evidence, it leaves the check open.

1. Run `node scripts/make-guest-share-bookmarklet.mjs`. Copy its complete one-line output into the URL field of a bookmark named **Share public TSDM page**. Use the bookmark editor rather than the address bar.
2. Start the checker below from the SDK checkout with the exact archive. It prints a JSON `request` for the board. Leave the checker running.
3. In the chosen signed-out Chrome tab, make the exact requested public board visible. An open page at that exact URL can be shared as-is. Click **Share public TSDM page**, paste the current JSON request into its prompt, and confirm the share only if the expected public page and signed-out state are visible. Chrome downloads `tsdm-guest-board-….json` locally. Enter the absolute path to that file on its own line in the checker terminal, without shell quotes.
4. Copy the new JSON request, open its exact thread URL in the **same tab**, and repeat the bookmark, confirmation, and file import for `tsdm-guest-thread-….json`. The thread must have an unrestricted visible post. The installed SDK must return the linked thread ID, guest identity, and the same readable excerpt on the identified post. The receipt retains IDs and the excerpt length.

```sh
node scripts/check-live-guest-browser.mjs --attended-files \
  /absolute/path/to/tsdm-sdk-0.2.1.tgz https://www.tsdm39.com 17
```

A site verification prompt stays in your tab. You can type `cancel` in the checker or close its input to stop. If Chrome blocks the bookmark on the current page or required evidence is missing, leave the check open. Do not change browser security settings. Delete the two temporary public download files when you no longer need them.

The bookmark reads the selected top-level page after a click. It keeps a one-run marker in that tab's session storage and removes it when the thread is shared. It only accesses the marker that it creates. Keep the same tab and do not duplicate or restore it during the journey. The operator confirms tab continuity. The runner verifies the request ID, exact URL, marker and timestamps. These are operator-attested captures. The protocol is not an independent browser audit and copied tab state cannot prove continuity.

If both current-run captures report top-level network navigation starting at or after their respective SDK requests, the checker emits `operator-attested-fresh-navigation`. A pre-opened, cached, restored or otherwise unproven navigation yields `operator-attested-visible-documents`, even when the SDK decodes both pages successfully. To pursue the fresh live check, agree on the run first and navigate each exact URL after its request. Live qualification still needs the operator's observed real browser journey and its receipt.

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
