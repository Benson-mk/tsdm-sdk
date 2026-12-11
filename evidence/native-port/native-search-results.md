# Native TSDM search results

On December 12, 2026, the signed-in desktop forum rendered a POST search form at `/search.php?mod=forum`. It exposed `srchtxt`, the session’s form hash, and the controls `ss_fid`, `ss_user`, `ss_uid`, `ss_range`, `ss_from`, and `ss_to`. The form disables the dates unless the user selects its custom period. The current result page also offered a `Post` link with the ordinary `srchtxt` and `searchsubmit=yes` GET contract. Opening the served GET link for `论坛公告` returned 47 results, matching the count displayed after the form submission. The pinned Flutter search uses that same GET contract for keyword search. [Forum search](https://www.tsdm39.com/search.php?mod=forum) · [Flutter search request](https://github.com/Carinoasd/tsdm_client/blob/b071aa4ec93502458f0988ff2a5febff811a62e7/lib/features/search/repository/search_repository.dart#L35-L95)

| Observation | Evidence from the signed-in browser |
| --- | --- |
| Initial result | `/search.php?mod=forum&searchid=…&orderby=…&ascdesc=…&searchsubmit=yes&kw=…` had a numeric cursor. The heading used `Results` and `Found N items related to`, with the keyword inside `.sttl h2 .emfont`. Result rows linked to ordinary threads with a `highlight` parameter. |
| Populated pager | For `论坛`, the heading showed 1,500 results and page one displayed 50 rows. Its `Next Page` link retained the cursor and sort, added `page=2`, and omitted `kw`. The served second page displayed 50 rows, the same count and keyword, and a previous-page link. |
| Empty result | The ordinary results for `mp3 附件` showed zero and displayed “Sorry, no matching results found.” A separate native `txtsearch` widget supplied title matches on the same screen. The installed decoder reads the ordinary result list and its own summary. |

## Date-only search and board scope

On December 12, 2026, the signed-in forum accepted an empty `srchtxt` with `srchfrom=604800` over its ordinary GET. The result URL included an empty `kw`, and its heading displayed 596 related topics with no echoed keyword. The offered next page retained the cursor, displayed the same count and returned 50 rows. A separate keyword GET with `srchfid[]=31` returned a current page of 50 rows, all with visible links to board 31. This sample establishes the served single-board result scope. The pinned search handler requires a criterion beyond board scope alone and has a positive-age-only branch. [Forum search](https://www.tsdm39.com/search.php?mod=forum) · [Stock input and age-only branch](https://github.com/DiscuzTeam/DiscuzX/blob/e5ccfa4cb134981ed7de1f7c0cd8f455224e213c/upload/source/app/search/module/forum.php#L211-L260) · [Flutter search options](https://github.com/Carinoasd/tsdm_client/blob/b071aa4ec93502458f0988ff2a5febff811a62e7/lib/features/search/repository/search_repository.dart#L83-L95)

The installed journey sends three native GETs for a populated date-only search, its next page, and a synthetic zero-result outcome. It asserts the count, null keyword, exact continuation and rejection of invalid lookbacks before transport. The last archive rejected a valid date-only search before the first GET. The upgraded validation accepts a positive lookback in the existing `SearchQuery` shape and retains the existing no-criteria and board-only rejection. The replay uses the deployed count heading. Per-row age and the exact search horizon remain forum-owned. [Installed discovery consumer](../../tests/install/discovery.mjs) · [Installed replay receipt](native-search-receipt.json)

## Installed replay

The installed `createForumClient` first attempts `submitSearch({ keyword }, { representation: "native" })` and then follows the offered page with `continueSearch`. The consumer uses HTML modelled on the inspected DOM. It verifies the first result URL, displayed count and keyword, exact page-two link and row, refusal on URL or heading keyword drift, and a zero-result page. The old archive fails on the first result URL. The new archive passes with five ordinary forum GETs and zero TSDMApp requests in this trace. The browser check establishes the deployed page and navigation. The controlled replay establishes SDK behavior. [Installed discovery consumer](../../tests/install/discovery.mjs) · [Archive and replay receipt](native-search-receipt.json)

To repeat the installed check, pack the SDK, set `TSDM_DISCOVERY_FIXTURES` to the pinned Flutter checkout’s `test/data`, and run `node scripts/check-installed-sdk.mjs dist/tsdm-sdk-0.2.1.tgz`. The consumer verifies the pinned fixture hashes before using them. [Fixture pins](../../tests/install/discovery-pins.json)

## Repeat the installed replay

Use Node.js 26 and the pinned Flutter checkout with the fixture hashes in the [receipt](native-search-receipt.json). From the SDK root run:

```sh
npm run pack:sdk
TSDM_DISCOVERY_FIXTURES=/path/to/tsdm_client/test/data node scripts/check-installed-sdk.mjs dist/tsdm-sdk-0.2.1.tgz
```

The isolated milestone passed all 34 discovery observations. Its three native search journeys made 11 requests with zero TSDMApp requests. Running the same consumer against the parent archive failed at native search form dispatch.

## Trade-offs

- Keep the existing public SDK search interface and ordinary keyword GET. Decode the deployed result shape while leaving the separate POST-only date controls and the `txtsearch` widget available through the forum. The typed results leave effective full-text mode unknown when the page supplies no proof.
- Trust the forum-supplied pager for navigation and carry the known keyword across pages. A page may omit an echo, which keeps the deployed pager usable. When both sides supply the keyword, compare them after whitespace normalization and reject a mismatch. The same cursor, ordering, page and viewer checks still apply to native continuations.
