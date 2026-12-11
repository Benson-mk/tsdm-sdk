# Native Call from an owned blog

`prepareBlogCall(blogId)` uses the signed-in member's ordinary blog page and qualifies the article and its offered Call control. It reads the card and quantity from native My Magic Items before fetching the HTML form served inside the stock XML window. `confirmBlogCall(form, usernames, true)` uses the original session, exact target and ordered form fields. It sends one request with one `fusername[]` entry per approved friend. The ordinary Call handler validates the blog and selects the eligible friend rows.

## Repeat the proof

Use Node.js 26, Docker Compose, OpenSSL and an exported Discuz X5 tree at `e5ccfa4cb134981ed7de1f7c0cd8f455224e213c`. The runner checks source hashes, installs stock Discuz in disposable containers and installs the supplied SDK into a clean consumer. The fixture creates a non-admin article owner, three reciprocal friendships, and three Call cards. Stock requests perform each use over loopback HTTPS. Independent fixture reads verify saved SQL rows. The transport blocks App requests, and the runner disposes of the database and consumer after each run.

```sh
export TSDM_DISCUZ_UPSTREAM=/path/to/DiscuzX-at-e5ccfa4
npm run pack:sdk
sh evidence/native-port/blog-call-lab/replay.sh dist/tsdm-sdk-0.2.1.tgz
node scripts/check-installed-tasks.mjs dist/tsdm-sdk-0.2.1.tgz
```

The parent package reaches the stock article but has no native Call preparation method. Its [control receipt](parent-control.json) records the first failed acceptance check. The fixture covers the App-free Call journey after stock login. It seeds the article, friendships and inventory to isolate the card action from publishing, friend requests and purchase workflows.

Two clean runs each made 25 SDK requests and three deliberate POSTs with zero App attempts. The replay verifies full and partial recipient sets, consumption of the final card, and uncertain delivery after a deliberately lost response. The independent database read found four notification rows for the three intended friends, the expected prompt increments, and three use-log rows for the exact blog. The installed task suite passed all 55 observations and the SDK typecheck passed on the same archive. [Replay receipt](receipt.json)

## Qualification and trade-offs

- Call uses a separate typed action since the approved object includes an owned blog and a list of recipients. The client preserves the ordered duplicate fields from the stock form, including its initial literal target tokens and the final canonical values. The one-shot handle gives the caller an explicit approval boundary. Unfamiliar windows can return to the native browser, and mismatched authority fails before the write.
- The SDK reads the exact named user links from a qualified script made of string literals. It never runs the stock script. A full or partial result requires a matching inventory decrement after dispatch. A lost or changed receipt remains `uncertain` even if inventory decreased. The follow-up read costs a request, and the inventory can change independently under other sessions. Each inventory search traverses up to 100 pages and reports an invalid response if the depth exceeds that limit.
- The Call operation's receipt identifies the recipients that the server accepted. Stock can accept a subset and use one card. The ordinary Use Log shows the card and use time while exact blog targets are verified in the database fixture. The article qualification can also register a stock view.
- The benchmark uses the pinned stock template and authentication. On December 12, 2026 in Singapore, the signed-in TSDM account's visible shop offered seven cards and the inventory was empty. Call availability for that member remains unverified. A separate stock-lab replay verifies Call’s direct notice writes against guarded acknowledgment in both commit orders. Qualification against TSDM deployment and other magic actions remains open. [Call notice coordination](../notice-cutoff/README.md#call-magic-notices)
