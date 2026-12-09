# tsdm-sdk

`tsdm-sdk` is an unofficial TypeScript SDK for the TSDM forum.

## Tasks

- [Create, edit, save and schedule posts](docs/posts.md)
- [Create and participate in special threads](docs/special-threads.md)
- [Publish an ordinary reply and check an uncertain send](docs/replies.md)
- [Read a public board and open a thread](#read-a-public-board-and-open-a-thread)
- [Find threads and explore forum activity](docs/discovery.md)
- [Sign in and manage account security](docs/account.md)
- [Manage profile, privacy, devices and forum sync](docs/profile.md)
- [Find members, make friends and save favourites](docs/members.md)
- [Poll unread notices and deliberately acknowledge them](docs/notices.md)
- [Read and send private messages](docs/messages.md)
- [Use member spaces, walls and follow feeds](docs/spaces.md)
- [Organize threads into collections](docs/collections.md)
- [Inspect and respond to post activity](docs/activity.md)
- [Upload media and retrieve attachments](docs/media.md)
- [Buy a paid thread or complete a trade order](docs/trades.md)
- [Complete forum tasks and use magic items](docs/tasks.md)
- [Run and reconcile a batch rating](docs/batch-ratings.md)
- [Use forum banking and loan services](docs/bank.md)
- [Check in and manage credits and group membership](docs/credits.md)
- [Acquire, display and grant medals, titles and backgrounds](docs/awards.md)
- [Claim and manage red packets](docs/packets.md)
- [Open a Pokémon session and manage a roster](docs/pokemon.md)
- [Shop and battle in Pokémon](docs/pokemon-battles.md)
- [Moderate threads, replies and attachments](docs/moderation.md)
- [Triage moderator queues, reports and recycle bins](docs/moderator-queues.md)
- [Manage moderator access and forum settings](docs/moderator-settings.md)
- [Use the administrator API under its own session](docs/admin.md)

## Install version 0.2.1

Use Node.js 26.x and npm. From a new project directory, install the versioned GitHub Release asset and import the ESM entry from `tsdm-sdk`.

```sh
npm init -y
npm install --save-exact --engine-strict https://github.com/Benson-mk/tsdm-sdk/releases/download/v0.2.1/tsdm-sdk-0.2.1.tgz
```

The tarball includes TypeScript declarations usable without DOM types, this README, and the notices for bundled `parse5` and `entities`. To build this checkout locally, run `npm ci` and `npm run pack:sdk`, then install the versioned tarball printed by npm by absolute path from a separate Node.js 26 project.

The immutable release includes `release.json`, which records the release tag, source commit and archive SHA-256. Compare it with `shasum -a 256 tsdm-sdk-0.2.1.tgz` before installing an archived download. Commit the consumer's `package.json` and `package-lock.json` to pin a published release. [Installation and distribution decision](https://github.com/Benson-mk/tsdm-sdk/issues/6#issuecomment-6977558151)

## Acknowledgments

- The [TSDM forum (天使动漫论坛)](https://www.tsdm39.com/) team and community for keeping the forum running.
- The contributors to [Carinoasd/tsdm_client](https://github.com/Carinoasd/tsdm_client) for their work on the cross-platform TSDM forum client.
- The authors and contributors of [parse5](https://github.com/inikulin/parse5), which the SDK bundles to parse HTML.
- The authors and contributors of [entities](https://github.com/fb55/entities), which the SDK bundles to decode character references.

## License

The SDK's first-party code is licensed under the [MIT License](./LICENSE). Bundled `parse5` and `entities` retain their own licenses and copyright notices in the package's `notices/` directory.

## Read a public board and open a thread

Use a signed-out session and a public board. The guest check starts with ordinary SDK GETs on one HTTPS origin. It checks the board and opens a thread returned by that board. The forum may count the thread view.

### Run the guest check from the SDK checkout

Use Node.js 26 and pass the exact tarball you want to qualify. The checker installs it in a clean temporary npm project and imports `tsdm-sdk` from that installation.

```sh
node scripts/check-live-guest-browser.mjs --direct-first \
  /absolute/path/to/tsdm-sdk-0.2.1.tgz https://www.tsdm39.com 17
```

Only the SDK's `site-challenge` result offers an attended browser handoff in the same process. Permission and login refusals end the check. Follow `docs/guest-document-handoff.md` in the SDK checkout to set up the public-document bookmark, navigate the exact emitted URLs in your existing signed-out Chrome tab, and share each page yourself. The receipt records the direct requests and any browser observations.

For a deployment and board where the maintainer expects signed-out access to be restricted, use the separate `--expect-signed-out-restriction` check in `docs/guest-document-handoff.md`. It verifies the refusal with one credential-free board GET. Its receipt records the restriction only.

### Standalone TypeScript HTTP example with the installed SDK

In the clean project where you installed the tarball, save the following as `check-live-guest.ts`. Run `node check-live-guest.ts https://www.tsdm39.com 17`. On a host configured to use an HTTP proxy through environment variables, run `node --use-env-proxy check-live-guest.ts https://www.tsdm39.com 17`.

```ts
import assert from "node:assert/strict";
import { createForumClient, type BoardReadResult, type ThreadReadResult } from "tsdm-sdk";

const [deployment, boardId] = process.argv.slice(2);
assert.ok(
  deployment && /^[1-9]\d*$/.test(boardId ?? ""),
  "Usage: node check-live-guest.ts https://forum.example BOARD_ID",
);
const origin = new URL(deployment).origin;
assert.equal(deployment, origin);
assert.equal(new URL(origin).protocol, "https:");

const requests: { url: string; status: number }[] = [];
const client = createForumClient({
  origin,
  transport: {
    async request(url, { fresh }) {
      const target = new URL(url);
      assert.equal(target.origin, origin);
      assert.equal(target.pathname, "/forum.php");
      assert.equal(
        target.searchParams.get("mod"),
        requests.length === 0 ? "forumdisplay" : "viewthread",
      );
      assert.ok(requests.length < 2);
      const response = await fetch(url, {
        method: "GET",
        credentials: "omit",
        cache: fresh ? "no-store" : "default",
        redirect: "manual",
        signal: AbortSignal.timeout(20_000),
      });
      requests.push({ url, status: response.status });
      const redirect = response.status >= 300 && response.status < 400;
      return {
        status: response.status,
        url: response.url,
        contentType: response.headers.get("content-type") ?? "",
        body: redirect ? "" : await response.text(),
        redirect: redirect ? "opaque" : "none",
        headers: {
          "cf-mitigated": response.headers.get("cf-mitigated") ?? undefined,
          "retry-after": response.headers.get("retry-after") ?? undefined,
          "cf-ray": response.headers.get("cf-ray") ?? undefined,
        },
      };
    },
  },
});

function reportFailure(result: BoardReadResult | ThreadReadResult) {
  if (result.kind === "board" || result.kind === "thread" || result.kind === "document-navigation") return;
  console.error(JSON.stringify({
    kind: result.kind,
    sourceURL: result.sourceURL,
    ...result.diagnostics,
  }));
}

const listing = await client.readBoard(
  `${origin}/forum.php?mod=forumdisplay&fid=${boardId}`,
  { representation: "native" },
);
reportFailure(listing);
assert.equal(
  listing.kind,
  "board",
  "message" in listing ? listing.message : undefined,
);
assert.notEqual(listing.account.kind, "member");
assert.equal(listing.board.id, boardId);
const row = listing.board.threads.find(
  (item) => !item.moved && !item.restriction,
);
assert.ok(row, "The board returned no eligible thread");
const opened = await client.readThread(row.url, { representation: "native" });
reportFailure(opened);
assert.equal(
  opened.kind,
  "thread",
  "message" in opened ? opened.message : undefined,
);
assert.notEqual(opened.account.kind, "member");
assert.equal(opened.thread.id, row.id);
assert.ok(opened.thread.posts.length > 0);
assert.equal(requests.length, 2);
console.log(
  JSON.stringify(
    {
      observedAt: new Date().toISOString(),
      origin,
      board: listing.board.id,
      thread: opened.thread.id,
      rows: listing.board.threads.length,
      session: "signed-out",
      boardViewer: listing.account.kind,
      threadViewer: opened.account.kind,
      posts: opened.thread.posts.length,
      requests,
    },
    null,
    2,
  ),
);
```

The receipt includes the date, deployment, board ID, selected thread ID, visible post count, viewer evidence from each page and the two GET statuses. The selected thread can change as the public listing changes.

`readHomepage()` exposes board groups and favorite-board links when supplied. Follow a group’s `sourceURL` to read its section. Request `{ representation: "native" }` to read homepage activity links. `readBoard(url)` exposes subforums, category and filter destinations, thread rows and pagination. For monitoring, read the same board with `orderby=dateline&forumdefstyle=yes` and compare returned thread IDs between calls. Pass `{ previews: true }` to request listing excerpts when the deployment supports them.

Read a thread row’s `url`, its `lastPost.url` when available, or an exact post’s `url` with `readThread`. For updates in reverse order, use `ordertype=1`. An author filter uses `authorid`. Returned pagination may wrap or clamp. An empty `pages.current` or absent `pages.total` means the response did not establish that value. Promoted rows can repeat, so count distinct posts by `post.id`. A post can include visible content and a restriction. Poll, activity, debate, reward and trade responses can carry special-thread display data.

The SDK reads structured thread schemas 3 and later when the returned thread ID and post rows establish the view. Rendered post bodies can carry image attachments and media destinations. A visible Bilibili link in the post’s message cell can also yield a video destination in either representation. The SDK leaves opening that destination to the host.

The host supplies the origin and the session-bound GET transport. Keep the session continuous across the read, honor `fresh`, and supply the actual response URL. Report a redirect as `followed` after the host has resolved it, or `opaque` when the destination is unavailable. A `document-navigation` result offers the original destination to the host for deliberate navigation. `account.kind` can be `unknown`.

Supply the failed request’s `cf-mitigated`, `Retry-After`, and `CF-Ray` headers when the transport has them. Header names are case-insensitive. Pass repeated values as arrays if the transport exposes them. The SDK qualifies the response URL and redirect evidence before reading diagnostics. A transport that omits redirect evidence receives the legacy result without header diagnostics. A qualified 403 or 503 with `cf-mitigated: challenge` returns `site-challenge`. A recognized verification page without the marker can still return `challenge`. HTTP 429 returns `limited`. An ordinary 403 can still return `permission`, and an unresolved plain 503 can use the normal fallback and end as `incomplete`.

Read `diagnostics` on failure for the request’s optional `requestId` and `retryAfter`. A delay is expressed in seconds, and a date is returned in UTC ISO 8601 format. `site-challenge`, `challenge`, and `limited` end the read without another GET. The host can offer interactive verification and explicitly repeat the read after verification, or use `retryAfter` to decide when to make a fresh read after a rate limit. For an interrupted submission, use its existing effect result and reconciliation flow. [Check an uncertain reply](docs/replies.md#publish-an-ordinary-reply-and-check-an-uncertain-send)

The SDK first checks supported structured responses and usable HTML in the same response. It can make one native fallback GET with the original target, page, filters and order. `{ representation: "native" }` starts with a single native GET. Inspect `kind` before displaying results. `incomplete` means the response did not establish a usable view, and `invalid` includes a conflicting resource or post identity.

### Python `requests`

Use Python 3 with `requests` and `beautifulsoup4`. The example reads native HTML on a public board, extracts a returned thread link and prints both IDs. Set `FORUM_ORIGIN` and `BOARD_ID` if using a different public deployment or board.

```python
import os
from urllib.parse import parse_qs, urljoin, urlsplit

import requests
from bs4 import BeautifulSoup

origin = os.environ.get("FORUM_ORIGIN", "https://www.tsdm39.com")
board_id = os.environ.get("BOARD_ID", "17")


def read(url, **kwargs):
    response = requests.get(url, timeout=20, allow_redirects=False, **kwargs)
    if response.url != response.request.url or response.history:
        raise SystemExit("The response did not match the forum request")
    status = response.status_code
    if status != 200:
        mitigated = response.headers.get("cf-mitigated", "").strip()
        reason = (
            "site-challenge" if status in (403, 503) and mitigated == "challenge"
            else "limited" if status == 429
            else f"HTTP {status}"
        )
        details = {name: response.headers[name] for name in ("Retry-After", "CF-Ray") if name in response.headers}
        raise SystemExit(f"GET {reason} ({status}) {details}")
    return BeautifulSoup(response.content, "html.parser")


board = read(f"{origin}/forum.php", params={"mod": "forumdisplay", "fid": board_id})
board_link = board.select_one("#pt a[href*='mod=forumdisplay']:last-of-type")
assert board_link and parse_qs(urlsplit(board_link["href"]).query).get("fid") == [board_id]
row = board.select_one("#threadlisttableid a.xst, #threadlisttableid a.kmtit")
assert row, "No thread in the returned listing"
thread_url = urljoin(f"{origin}/forum.php", row["href"])
thread = urlsplit(thread_url)
assert f"{thread.scheme}://{thread.netloc}" == origin and thread.path == "/forum.php"
parameters = parse_qs(thread.query)
assert parameters.get("mod") == ["viewthread"]
thread_id, = parameters["tid"]
page = read(thread_url)
canonical = page.select_one("link[rel=canonical][href]")
assert canonical and parse_qs(urlsplit(canonical["href"]).query).get("tid") == [thread_id]
assert page.select_one("#postlist [id^=post_]")
print(board_id, thread_id)
```

### curl

Use `curl` and inspect the returned HTML. Confirm the board ID in the board heading or breadcrumb, copy the `href` of a thread in its listing as an absolute same-origin URL, and decode any HTML `&amp;` separators. Inspect the thread’s canonical link for the selected `tid` and check that the page contains posts.

```sh
FORUM_ORIGIN=https://www.tsdm39.com
BOARD_ID=17
curl -q --fail --silent --show-error --get --max-time 20 \
  "$FORUM_ORIGIN/forum.php" --data-urlencode mod=forumdisplay \
  --data-urlencode "fid=$BOARD_ID" --dump-header board.headers --output board.html --write-out '%{http_code}\n'
# Set THREAD_URL to the same-origin viewthread href in board.html after checking HTTP 200.
curl -q --fail --silent --show-error --max-time 20 \
  "$THREAD_URL" --dump-header thread.headers --output thread.html --write-out '%{http_code}\n'
```

Inspect the status and headers for each individual request. Treat 403 or 503 with `cf-mitigated: challenge` as a verification stop. Treat 429 as a rate-limit stop. `Retry-After` can be a delay in seconds or an HTTP date, and `CF-Ray` identifies that request. Leave redirects to the host and stop the journey on any non-200 status. Resume with a deliberate fresh GET after verification or the chosen wait.

On a deployment that supports structured reads, add `tsdmapp=json&nodoc=1` to a direct request. Compare `forum.fid` or `thread.tid` with the intended ID and inspect the corresponding `threads` or `posts` list. The native commands above work with returned HTML and leave cookies and redirects to the caller.
