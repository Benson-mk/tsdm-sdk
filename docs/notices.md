# Poll unread notices and deliberately acknowledge them

[Back to SDK tasks](../README.md#tasks)

Use Node.js 26 and the installed `tsdm-sdk` package. For member operations, the host supplies a canonical HTTPS forum origin, an authenticated member session and a transport. Use the same cookie jar throughout a scan and any subsequent acknowledgement. Give each login a new `NoticeSession.continuity` value, including re-login as the same member. Send `fresh` requests without cached responses. Report the actual response URL and stop at redirects. For POSTs set `Content-Type: application/x-www-form-urlencoded`. Disable transport retries on effectful requests.

## Observe unread notices

`pollUnreadNotices({ since })` takes an inclusive Unix timestamp in seconds. Read `rows`, `window`, `accountCoverage`, `stop`, `forumUnreadCount` and `nextSince` together. Store the lower bound per account. A failed continuation returns the accepted rows and retains the previous bound. A first-page rate limit leaves the window unknown. A retry may show the same IDs, so merge displayed rows by notice ID within the account. `forumUnreadCount` is the total reported by the first page when present. Count distinct unread IDs across all accepted pages, including notices older than `since`, when checking that total. Later totals can change as notices arrive.

The default window scan can stop when it sees a strictly older unread row. For account-wide coverage, request `coverage: "account"`. The SDK follows the supplied cursors through an explicit last page or checks that a legacy response contains the reported number of distinct unread rows. The default budget is ten pages. Set `maxPages` explicitly if the host can afford more requests. A continuation can hit a plugin rate limit, so space requests in the host transport if the deployment requires it. Polling dispatches only `notify` GETs.

For a qualified HTTP 403 or 503, `stop: "site-challenge"` means the edge marked the response as a challenge. Let the member complete interactive verification in a host-managed browser or WebView. Then let the host deliberately start a fresh poll with the applicable session and retained lower bound. A plain 403 yields `refused`, a plain 503 yields `invalid-response`, and HTTP 429 yields `rate-limited` even when the server gives no retry time. The SDK stops at the failed request.

Forward the failed request's `cf-mitigated`, `retry-after`, and `cf-ray` as optional `HostResponse.headers`, along with its actual URL, status and redirect evidence. A Fetch adapter can use `headers: Object.fromEntries(response.headers)` or forward only these three fields. Use a single string or a one-element array for a single field value. Preserve repeated fields as arrays when available. Names are case-insensitive. Repeated, ambiguous or malformed values are ignored independently. Transports may omit `headers`.

`poll.diagnostics?.requestId` contains the qualified failed HTTP request's `cf-ray` when usable. `poll.diagnostics?.retryAfter` is either `{ kind: "delay", seconds }` for a nonnegative integer delay or `{ kind: "date", at }` for a standard IMF-fixdate converted to an ISO timestamp. Retry guidance is available on challenges, HTTP 429, HTTP 503, and a structured plugin `busy` response that matches any viewer and action it identifies. On a failed continuation, use these diagnostics for that request and keep any accepted rows and the prior `nextSince`. The host chooses whether and when to poll again.

## Select the polling route

Pass `policy: "regular"` to use `/plugin.php?id=tsdmapp:api&action=notify`. Omitting `policy` also uses this route. A regular poll may update the member's visible presence, last-visit time, or online time.

Pass `policy: "quiet-required"` to use the plugin 4.2 quiet endpoint at `/source/plugin/tsdmapp/poll.php?action=notify`. The upstream contract describes this endpoint as avoiding those presence updates. A qualified first-page 404 or a structured `ok: 0, error: "action"` response with consistent viewer and action evidence yields `quiet-unavailable`. Pass `policy: "quiet-with-fallback"` only when the member accepts the possible presence effects of regular polling. This policy allows one regular-route attempt after definite first-page unavailability. The SDK begins directly with `notify` on the selected route. It binds the whole scan to the same origin and continuous session.

On a forum with the experimental `forum_notice:unread` module and its quiet bootstrap integration, use `pollUnreadNotices({ since, policy: "native-quiet-required" })`. The SDK uses the member’s existing session at `/plugin.php?id=forum_notice%3Aunread` and reports `route: "native-quiet"`. A blocked, missing, or incompatible route ends the scan without an App request. A read-only installation supplies no cutoff authority and `acknowledgeAllUnreadNotices(poll)` returns `not-dispatched`. The experimental acknowledgment requires the separate writer integration and explicit operator configuration.

`poll.route` reports `none` before any dispatch, `regular` for a regular poll, `quiet` when only the quiet route was attempted, `regular-fallback` after a regular request was sent following the quiet probe, or `native-quiet` for the native module. `maxPages` limits accepted pages. An authorized fallback can add one request to that budget. A challenge, rate limit, refusal, session change, network failure, ambiguous response, or unsupported continuation ends the poll on its current route. Use the returned coverage, accepted rows, and retained `nextSince` to continue later. Quiet-route availability and presence effects on the live deployment remain unverified.

## Acknowledge all unread notices

Show the member the scope of the action and ask for a separate choice. Acknowledgement can clear older notices outside the displayed time window. Keep the original poll object on the same SDK client. After `accountCoverage: "exhausted"` and the member's choice, call `acknowledgeAllUnreadNotices(poll)`. A usable forum time and form hash from the first accepted page and the same continuous session are required. The separately chosen `seen` POST uses regular forum initialization and may update presence. In native mode, the SDK requires the signed cutoff from the first accepted page and submits it once to `/plugin.php?id=forum_notice%3Aseen`. Native acknowledgment verifies a reply for the same member and exact cutoff. A native poll or acknowledgment sends zero TSDMApp requests. A terminal page must have an empty or absent `next`. A nonempty terminal continuation must advance past the incoming cursor and contribute an unread ID. A known first-page total must be covered before sending `seen`. `cleared` is explicit forum confirmation for that account. `newer-unread` means the forum left the entire unread set intact because at least one stored notice timestamp was at or after the cutoff, including a refreshed notice with the same ID. `unknown-effect` means the dispatch may have cleared the notices. Start a fresh poll and get a fresh deliberate choice before trying again. `not-dispatched` means the SDK made no acknowledgement request for that call.

### TypeScript with the installed SDK

Save this as `notice-guide.ts` in the project that installed the tarball. Run `node notice-guide.ts` to print the unread rows and coverage. Pass `--quiet-required` to exercise the quiet route and `--acknowledge` to exercise the separate acknowledgement. The example uses an in-memory fixture and makes zero network requests.

```ts
import assert from "node:assert/strict";
import { createNoticeClient } from "tsdm-sdk";

const origin = "https://controlled.example.invalid";
const session = { memberId: "34", continuity: "fixture-login" };
const policy = process.argv.includes("--quiet-required") ? "quiet-required" : "regular";
const notices = createNoticeClient({
  origin,
  session: () => session,
  transport: {
    async request(url, request) {
      const target = new URL(url);
      assert.equal(target.origin, origin);
      assert.deepEqual(request.session, session);
      assert.equal(request.fresh, true);
      let body;
      if (request.method === "GET") {
        const path = policy === "quiet-required"
          ? "/source/plugin/tsdmapp/poll.php?action=notify"
          : "/plugin.php?id=tsdmapp%3Aapi&action=notify";
        assert.equal(target.href, origin + path + "&since=1793491200&limit=200");
        body = {
          ok: 1, uid: 34, time: 1794534229, formhash: "fixture-first",
          notices: [{ id: 26771, dateline: 1794278273, new: 1, text: "Fixture notice" }],
          has_more: 0,
        };
      } else {
        assert.equal(target.href, origin + "/plugin.php?id=tsdmapp%3Aapi&action=seen");
        assert.equal(request.body, "formhash=fixture-first&notice=1794534229");
        body = { ok: 1, uid: 34, notice: 1, newer: 0 };
      }
      return { url, status: 200, redirect: "none", contentType: "application/json", body: JSON.stringify(body) };
    },
  },
});

const poll = await notices.pollUnreadNotices({ since: 1793491200, coverage: "account", policy });
console.log(poll.rows.map(({ id }) => id), poll.window, poll.accountCoverage);
if (policy === "quiet-required") console.log(`route=${poll.route}`);
if (process.argv.includes("--acknowledge") && poll.accountCoverage === "exhausted") {
  console.log((await notices.acknowledgeAllUnreadNotices(poll)).kind);
}
```

## Open a native category or read history

Call `prepareNativeNoticePage()` for the inbox or pass a returned `categories` or `pages.links` URL for the next category or page. Display the handoff's `warning` before calling `openNativeNoticePage(handoff)`. **The GET may mark notices read**, including entries outside the displayed page. The host receives `effect: true` and should dispatch once. A returned page reports `readEffect: "possible"`. When the forum chooses a My Posts or Interactive subtype, the SDK follows typed page links only when they agree with the single selected subtype tab. After a dispatch with unusable evidence, it reports `readEffect: "unknown"`. From a notice row, pass a `postDestinations` entry to `noticePostDestination` and give the resulting URL to the host to open deliberately. That handoff sends zero SDK requests.

## Reply to a Poke from notices

Open the native **Interactive → Poke** category with `prepareNativeNoticePage` and `openNativeNoticePage`. Show the handoff's read-effect warning before opening it. A row with `pokeReply` offers a reply to the displayed member. Keep the original result from this client and pass it to `prepareNativePokeReply(page, { noticeId, iconId, note })`. Pass the exact string from the row's `id` field. Preparation reads the addressed native dialog under the same signed-in session. An unsupported icon or unavailable dialog returns `not-dispatched`.

Show the prepared member, icon, note and warning, then get approval to send the reply and remove the selected notice. Call `submitNativePokeReply(form, { deliberate: true })` once. The host forwards `X-Requested-With` from `NoticeRequest.headers` for the native dialog, POST and cleanup. The cleanup GET carries `effect: true`. The SDK confirms the addressed native reply before issuing that GET, and reports its outcome separately.

- `confirmed` with `cleanup: "acknowledged"` means the forum confirmed the reply and acknowledged cleanup of the selected ID. Verify absence independently if it matters. The stock handler can acknowledge an already absent row and can remove a newer update stored under the same ID.
- `confirmed` with `cleanup: "uncertain"` or `"not-dispatched"` preserves the known reply result when cleanup could not be confirmed or sent. Use fresh evidence to reconcile the row before choosing any further action.
- `uncertain` means the reply could have been sent without a usable confirmation. Resolve the reply state before choosing whether to try again.

Stock Discuz cleanup accepts IDs up to the signed 64-bit integer limit. Keep a notice ID as a string throughout. The SDK binds the form and cleanup to the original client and continuous session. Within that client, one observation can authorize one reply dispatch. The forum can truncate or censor the note and can filter the recipient’s outgoing notice while still acknowledging the reply.

## Manage notice-ignore rules

Call `loadNoticeIgnoreRules()` to read current rules and `loadNoticeIgnoreForm(row.ignoreTarget)` for the scopes offered by the forum. After a deliberate choice, call `addNoticeIgnoreRule(target, "author")` or `addNoticeIgnoreRule(target, "everybody")`. Use `removeNoticeIgnoreRule(target)` to remove a listed rule. Removing a rule submits the privacy form with the other checked filters preserved. Keep privacy writes for the same account serialized across host clients. `applied` includes the rules returned by fresh readback. On an `unknown-effect`, read the rules again before making another choice.

The SDK checks the current member’s `status` for `v4: 1` and `ignore` in `forms` before opening the structured window. If the form is unadvertised or the response uses an unsupported representation, `loadNoticeIgnoreForm` returns `handoff` with the native destination. Explicit refusal, rate limit or session change ends the attempt. `addNoticeIgnoreRule` rechecks before attempting a structured form and leaves native submission to the host.

Pass `{ representation: "native" }` to `loadNoticeIgnoreRules`, or as the last argument to `loadNoticeIgnoreForm`, `addNoticeIgnoreRule` or `removeNoticeIgnoreRule`. The SDK uses the account's privacy filter page and the native ignore window. Additions check the offered author scopes against the same-session privacy form. Removals keep the other checked fields. `applied` requires a recognized acknowledgement and matching readback. This changes a rule for future notifications. Quiet polling and acknowledgement of existing notices are separate operations.

For native forms, `prepareNativeNoticeIgnoreForm(target)` returns the add form destination and `prepareNativeNoticeIgnoreRules()` returns the privacy filter destination for removal. Let the forum display, submit and report the form in the host browser. The handoffs themselves send zero SDK requests.

## Direct HTTP with Python requests and curl

The runnable examples below use a controlled loopback origin, Python `requests` or Bash with curl and jq, and synthetic account 34. They send actual HTTP requests to the local fixture service. The installed SDK offers the full result and session contract above. These direct examples demonstrate the wire requests with bounded fixture inputs. For a forum integration, use the host's authenticated HTTPS session, validate the returned account on each step, keep the previous lower bound on failure, and handle rate limits and uncertain effects as above. Never forward a session cookie or form fields to a redirected origin.

For a failed GET, inspect response headers before decoding the body. `cf-mitigated: challenge` on HTTP 403 or 503 calls for host-managed interactive verification. HTTP 429 calls for host-controlled waiting and a new poll if the host chooses to retry. Keep `Retry-After` from the failed response for retry guidance and `cf-ray` for support. Python's `response.raw.headers.getlist(name)` preserves repeated fields. In curl, `--dump-header` captures the fields independently of the response body. These examples print a single usable field value per name and leave retry timing to the host. A failed `seen` response remains an uncertain effect.

Both examples default to observing a two-page unread list on the regular route. Pass `--quiet-required` to use the quiet endpoint exclusively or `--quiet-with-fallback` to allow a regular poll on definite first-page unavailability. The opt-in examples print `route=quiet` or `route=regular-fallback` on success. A strict unavailable quiet route prints `quiet-unavailable` and stops. A regular fallback and a deliberate acknowledgement may update presence. `--acknowledge` is the deliberate choice to mark the entire fixture account's unread notices read, with the first page's `time` and `formhash`. A successful scan prints `26771 26545` and, when the acknowledgement flag is used, `cleared`. Follow the server's cursor. Omit `pm` from the POST. A missing, lost or ambiguous response leaves the effect unknown. Run a fresh scan and make another deliberate choice before any retry.

### Python requests

Save as `notice-http.py`. Set `NOTICE_FIXTURE_ORIGIN` to the fixture service and run `python3 notice-http.py`. Use `python3 notice-http.py --acknowledge` for a separately chosen effect.

```python
import argparse
import os
import re
import sys

import requests

origin = os.environ["NOTICE_FIXTURE_ORIGIN"]
assert re.fullmatch(r"http://127\.0\.0\.1:[0-9]+", origin)
parser = argparse.ArgumentParser()
policy = parser.add_mutually_exclusive_group()
policy.add_argument("--quiet-required", action="store_true")
policy.add_argument("--quiet-with-fallback", action="store_true")
parser.add_argument("--acknowledge", action="store_true")
options = parser.parse_args()
quiet = options.quiet_required or options.quiet_with_fallback
route = "quiet" if quiet else "regular"
since = 1793491200
params = {"action": "notify", "since": since, "limit": 200}

with requests.Session() as session:
    session.trust_env = False

    def api(method, query, fields=None, *, use_quiet=False, probe=False):
        path = "/source/plugin/tsdmapp/poll.php" if use_quiet else "/plugin.php"
        if not use_quiet:
            query = {"id": "tsdmapp:api", **query}
        response = session.request(method, origin + path, params=query, data=fields,
                                   allow_redirects=False, timeout=10)
        if probe and response.status_code == 404:
            return None
        if response.status_code != 200:
            status = response.status_code
            if method == "GET" and 400 <= status < 600:
                def single_header(name):
                    values = response.raw.headers.getlist(name)
                    if len(values) == 1 and re.fullmatch(r"[\t -~]+", values[0]):
                        return values[0].strip()
                    return ""

                challenge = status in (403, 503) and single_header("cf-mitigated") == "challenge"
                reason = ("site-challenge" if challenge else "rate-limited" if status == 429
                          else "refused" if status in (401, 403) else "invalid-response")
                print(reason, file=sys.stderr)
                retry = single_header("retry-after")
                ray = single_header("cf-ray")
                if (challenge or status in (429, 503)) and re.fullmatch(
                    r"[0-9]+|[A-Za-z]{3}, [^,]+ GMT", retry
                ):
                    print(f"Retry-After: {retry}", file=sys.stderr)
                if re.fullmatch(r"[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*", ray):
                    print(f"CF-Ray: {ray}", file=sys.stderr)
            raise RuntimeError(f"HTTP {status}")
        data = response.json()
        if (probe and isinstance(data, dict) and type(data.get("ok")) is int
                and data["ok"] == 0 and data.get("error") == "action"
                and ("uid" not in data or (type(data["uid"]) in (int, str) and str(data["uid"]) == "34"))
                and ("login" not in data or (type(data["login"]) is int and data["login"] == 0))
                and data.get("action", "notify") == "notify"):
            return None
        if not isinstance(data, dict) or data.get("ok") != 1 or data.get("uid") != 34:
            raise ValueError("Unqualified response")
        return data

    ids, all_ids = {}, set()
    incoming = None
    oldest = float("inf")
    for index in range(10):
        page = api("GET", params, use_quiet=quiet, probe=quiet and index == 0)
        if page is None:
            if not options.quiet_with_fallback:
                sys.exit("quiet-unavailable")
            quiet = False
            route = "regular-fallback"
            page = api("GET", params)
        if index == 0:
            first = page
        assert page["has_more"] in (0, 1)
        unread = [row for row in page["notices"] if row["new"] == 1]
        previously_seen = len(all_ids)
        for row in unread:
            all_ids.add(row["id"])
            assert 0 < row["dateline"] <= oldest
            oldest = row["dateline"]
            if oldest >= since:
                ids[row["id"]] = None
        tail = (unread[-1]["dateline"], unread[-1]["id"]) if unread else None
        if tail is not None and incoming is not None:
            if not tail < incoming:
                raise ValueError("Notice cursor did not advance")
        if page["has_more"] == 0:
            total = first.get("counts", {}).get("notice")
            if (page.get("next") not in (None, "")
                    or (incoming is not None and unread and len(all_ids) == previously_seen)
                    or (isinstance(total, int) and len(all_ids) < total)):
                raise ValueError("Unread coverage remains unproven")
            break
        cursor = page["next"]
        if tail is None or cursor != f"{tail[0]}_{tail[1]}":
            raise ValueError("Invalid notice cursor")
        incoming = tail
        params.pop("since", None)
        params["before"] = cursor
    else:
        raise RuntimeError("Page budget exhausted")

    if route != "regular":
        print(f"route={route}")
    print(*ids)
    if options.acknowledge:
        assert first["formhash"] and first["time"] > 0
        outcome = "unknown-effect"
        try:
            result = api("POST", {"action": "seen"},
                         {"formhash": first["formhash"], "notice": first["time"]})
            if result.get("newer") == 1:
                outcome = "newer-unread"
            elif result.get("notice") == 1 and result.get("newer", 0) == 0:
                outcome = "cleared"
        except (requests.RequestException, ValueError, RuntimeError):
            pass
        print(outcome)
```

### curl

Save as `notice-http.sh` and run `bash notice-http.sh` or explicitly choose `bash notice-http.sh --acknowledge`. This version expects the fixture's two pages. It checks the account, order and terminal page before it can send `seen`.

```sh
set -eu
[[ $NOTICE_FIXTURE_ORIGIN =~ ^http://127\.0\.0\.1:[0-9]+$ ]]
policy=regular
acknowledge=no
for flag in "$@"; do
  case $flag in
    --acknowledge) acknowledge=yes ;;
    --quiet-required|--quiet-with-fallback)
      [[ $policy == regular ]] || exit 2
      policy=$flag ;;
    *) exit 2 ;;
  esac
done
api="$NOTICE_FIXTURE_ORIGIN/plugin.php?id=tsdmapp%3Aapi"
regular="$api&action=notify"
notify=$regular
route=regular
probe=no
if [[ $policy != regular ]]; then
  notify="$NOTICE_FIXTURE_ORIGIN/source/plugin/tsdmapp/poll.php?action=notify"
  route=quiet
  probe=yes
fi
request() {
  local method=$1 probe=$2 output headers status
  shift 2
  output=$(mktemp)
  headers=$(mktemp)
  status=$(curl --noproxy '*' --silent --show-error --max-time 10 --dump-header "$headers" \
    -o "$output" -w '%{http_code}' "$@") || status=000
  if [[ $probe == yes ]] && { [[ $status == 404 ]] || {
    [[ $status == 200 ]] && jq -e 'type == "object" and .ok == 0 and .error == "action"
      and ((has("uid") | not) or .uid == 34 or .uid == "34")
      and ((has("action") | not) or .action == "notify")
      and ((has("login") | not) or .login == 0)' "$output" >/dev/null 2>&1
  }; }; then
    rm -f "$output" "$headers"
    return 44
  fi
  if [[ $status == 200 ]]; then
    cat "$output"
  elif [[ $method == GET && $status == [45][0-9][0-9] ]]; then
    LC_ALL=C awk -v status="$status" '
      /^HTTP\// { for (name in count) delete count[name]; next }
      {
        colon = index($0, ":")
        if (!colon) next
        name = tolower(substr($0, 1, colon - 1))
        value = substr($0, colon + 1)
        sub(/\r$/, "", value)
        sub(/^[ \t]+/, "", value)
        sub(/[ \t]+$/, "", value)
        count[name]++
        field[name] = value
      }
      END {
        challenge = ((status == 403 || status == 503) && count["cf-mitigated"] == 1 && field["cf-mitigated"] == "challenge")
        reason = "invalid-response"
        if (challenge) reason = "site-challenge"
        else if (status == 429) reason = "rate-limited"
        else if (status == 401 || status == 403) reason = "refused"
        print reason
        retry = field["retry-after"]
        if ((challenge || status == 429 || status == 503) && count["retry-after"] == 1 &&
            retry ~ /^[ -~]+$/ && (retry ~ /^[0-9]+$/ || retry ~ /^[A-Za-z][A-Za-z][A-Za-z], [^,]+ GMT$/))
          print "Retry-After: " retry
        ray = field["cf-ray"]
        if (count["cf-ray"] == 1 && ray ~ /^[a-zA-Z0-9]+(-[a-zA-Z0-9]+)*$/)
          print "CF-Ray: " ray
      }' "$headers" >&2
  fi
  rm -f "$output" "$headers"
  [[ $status == 200 ]]
}
if first=$(request GET "$probe" "$notify&since=1793491200&limit=200"); then
  :
else
  status=$?
  [[ $status == 44 ]] || exit "$status"
  if [[ $policy == --quiet-required ]]; then
    printf '%s\n' quiet-unavailable >&2
    exit 1
  fi
  notify=$regular
  route=regular-fallback
  first=$(request GET no "$notify&since=1793491200&limit=200")
fi
cursor=$(jq -er 'select(.ok == 1 and .uid == 34 and .has_more == 1) |
  .next as $next | [.notices[] | select(.new == 1)] | last |
  select($next == "\(.dateline)_\(.id)") | $next' <<<"$first")
last=$(request GET no --get --data-urlencode "before=$cursor" "$notify&limit=200")
rows=$(printf '%s\n' "$first" "$last" | jq -ers '
  select(.[1].ok == 1 and .[1].uid == 34 and .[1].has_more == 0
    and (.[1].next == null or .[1].next == "")) |
  .[0].counts.notice as $total |
  [.[0].notices[] | select(.new == 1)] as $initial |
  [.[1].notices[] | select(.new == 1)] as $terminal |
  ($initial + $terminal) as $rows |
  select(($terminal | length) == 0 or
    (([$terminal[-1].dateline, $terminal[-1].id] < [$initial[-1].dateline, $initial[-1].id])
      and (($rows | map(.id) | unique | length) > ($initial | map(.id) | unique | length)))) |
  select($total == null or (($rows | map(.id) | unique | length) >= $total)) |
  ($rows | map(.dateline)) as $times |
  select($times == ($times | sort | reverse)) |
  [$rows[] | select(.dateline >= 1793491200) | .id] | unique | reverse | join(" ")')
if [[ $route != regular ]]; then printf 'route=%s\n' "$route"; fi
printf '%s\n' "$rows"
if [[ $acknowledge == yes ]]; then
  hash=$(jq -er '.formhash | strings | select(length > 0)' <<<"$first")
  time=$(jq -er '.time | numbers | select(. > 0 and floor == .)' <<<"$first")
  if result=$(request POST no --data-urlencode "formhash=$hash" --data-urlencode "notice=$time" "$api&action=seen"); then
    jq -er 'if .ok == 1 and .uid == 34 and .newer == 1 then "newer-unread"
      elif .ok == 1 and .uid == 34 and .notice == 1 and (.newer // 0) == 0 then "cleared"
      else "unknown-effect" end' <<<"$result" || printf '%s\n' unknown-effect
  else
    printf '%s\n' unknown-effect
  fi
fi
```

For both HTTP clients, the other operations use the following requests. In Python use `session.get(url, allow_redirects=False, timeout=10)` or a single `session.post(url, data=fields, allow_redirects=False, timeout=10)`. In curl use `curl --silent --show-error --max-time 10 "$url"` or add one `--data-urlencode 'name=value'` for each encoded form field. Use the authenticated host session for member data. Observe the status and response before deciding whether to proceed.

| Operation | Direct request and observable result |
| --- | --- |
| Native category or history | After warning that the GET can mark notices read, GET `/home.php?mod=space&do=notice`. Follow a supplied category such as `view=system`, the `isread=1` history destination, or a supplied `page` link. Inspect the returned category and page. A failed GET or decode leaves the effect uncertain. |
| Notice-to-post | Hand the same-origin `forum.php?mod=redirect&goto=findpost` URL from a notice to the browser with its `pid` and supplied thread parameters. The browser can resolve the redirect to the post. |
| List ignore rules | GET `/home.php?mod=spacecp&ac=privacy&op=filter`. Inspect the checked `privacy[filter_note]` controls for the active account. |
| Add an ignore rule | Open the notice's `/home.php?mod=spacecp&ac=common&op=ignore` link with its `type` and `authorid`. Check same-account `status` before adding `tsdmapp=json&tsdmv=4&tsdmform=1&nodoc=1`. Require `v4: 1` and `ignore` in `forms`; otherwise use the native URL. Inspect the offered author choices. After consent, POST the supplied same-origin form action using its hidden fields, including `formhash` and `ignoresubmit`, and the chosen `authorid`. Read the privacy form again and verify the new rule. |
| Remove an ignore rule | After consent, POST the active privacy form's supplied action with its hidden fields, including `formhash` and `privacy2submit`, and all the checked notice, feed and group controls except the selected notice rule. Reload the privacy form and verify that the rule disappeared and the other checked filters remain. |
