# Find members, make friends and save favourites

[SDK tasks](../README.md#tasks) · [Sign in and manage account security](account.md)

Use the ordinary forum origin and an authorized forum session. The forum determines which member records, visitors, online members and mentions it exposes. The SDK returns the displayed username and UID where available. It preserves anonymous visitors without a UID. Guest access depends on the deployment and operation. The authenticated examples require a signed-in member, their UID, and a transport bound to their cookie jar.

## TypeScript

Use `createForumClient` for page reads and `createMemberClient` with your account transport for mention queries and changes. Supply a fresh, non-secret continuity identifier whenever the cookie jar or signed-in account changes, including a new sign-in as the same account. Set the POST content type to `application/x-www-form-urlencoded` and send `X-Requested-With: XMLHttpRequest` on AJAX requests. Keep credentials on the forum origin and return the exact response URL and redirect disposition. The account transport must perform each effect request at most once and leave redirects unfollowed. `effect: false` also covers the two read-only ATPLUS POSTs.

```ts
import {
  createForumClient,
  createMemberClient,
  type ForumTransport,
  type MemberClientOptions,
  type MemberProfileResult,
} from "tsdm-sdk";

export function memberTools(
  origin: string,
  readTransport: ForumTransport,
  accountTransport: MemberClientOptions["transport"],
  session: MemberClientOptions["session"],
  accountId: string,
) {
  const forum = createForumClient({ origin, transport: readTransport });
  const account = createMemberClient({
    origin,
    transport: accountTransport,
    session,
  });
  return {
    byUID: (id: string) => forum.lookupMember({ id }),
    byName: (username: string) => forum.lookupMember({ username }),
    profileByUID: (id: string): Promise<MemberProfileResult> =>
      forum.readMemberProfile({ id }),
    profileByName: (username: string): Promise<MemberProfileResult> =>
      forum.readMemberProfile({ username }),
    ownFriends: (page = 1) =>
      forum.readFriends({ scope: "own", accountId, page }),
    memberFriends: (memberId: string) =>
      forum.readFriends({ scope: "member", memberId }),
    friendGroup: (groupId: string) =>
      forum.readFriends({ scope: "own", accountId, groupId }),
    visitors: () => forum.readFriends({ scope: "visitors", accountId }),
    onlineMembers: (page = 1) => account.readOnlineMembers({ accountId, page }),
    onlineFriends: () => account.readOnlineMembers({ accountId, scope: "friends" }),
    onlineByUIDs: (uids: readonly string[]) => account.readOnlineMembers({ accountId, scope: "uids", uids }),
    nativeOnlineMembers: (page = 1) => forum.readFriends({ scope: "online", page }),
    recentMentions: () => account.loadMentionCandidates(accountId),
    mentionSearch: (query: string) =>
      account.searchMentionMembers(accountId, query),
    nativeMentionNames: () => account.readNativeMentionNames(accountId),
    sendFriendRequest: (memberId: string, groupId?: string) =>
      account.sendFriendRequest({
        accountId,
        memberId,
        ...(groupId === undefined ? {} : { groupId }),
      }),
    approveFriendRequest: (noticeURL: string) =>
      account.approveFriendRequest({ accountId, noticeURL }),
    forumFavorites: (page = 1) =>
      forum.readFavorites({ accountId, kind: "forum", page }),
    threadFavorites: (page = 1) =>
      forum.readFavorites({ accountId, kind: "thread", page }),
    addForum: (targetId: string) =>
      account.addFavorite({ accountId, kind: "forum", targetId }),
    addThread: (targetId: string) =>
      account.addFavorite({ accountId, kind: "thread", targetId }),
    removeForum: (targetId: string, recordId: string) =>
      account.removeFavorite({ accountId, kind: "forum", targetId, recordId }),
    removeThread: (targetId: string, recordId: string) =>
      account.removeFavorite({ accountId, kind: "thread", targetId, recordId }),
  };
}
```

- A `member` result carries the looked-up identity and the separately observed viewer in `account`. Own friends include group IDs and labels when the forum supplies them. Continue a list with `nextPage`. A `permission` result means the forum withheld the view. An `incomplete` result leaves the list unresolved.
- `readMemberProfile` returns `member-profile` with the verified owner in `member` and the separately observed viewer in `account`. It reads schema 4 fields, then attempts the supplied native document or one fresh native page when the profile remains unresolved. `profile` includes the visible rows and their safe content, avatar, signature, titles, medals, managed forums, groups, activity, check-in, credits and viewer unread indicators. Missing values can reflect the forum's privacy rules. Structured activity and check-in times are Unix seconds with `timeOffsetHours` supplied separately. Native times retain the forum's printed clock text.
- Pass `{ representation: "native" }` to `lookupMember` or `readMemberProfile` to open `home.php?mod=space&do=profile` directly by UID or current username. Matching a current username is case-insensitive. Use the UID when a member has renamed their account. The profile only carries fields the forum serves to that viewer. Discuz can record a Space visit when a signed-in viewer opens another member's profile.
- `atplus` candidates contain recent mentions and friends. `members` contains search matches by name or UID. When the plugin endpoint is missing, candidate loading uses the stock mention list. The `native` result contains names only. The own friends list is available independently for hosts that combine a picker with the stock names.
- `readNativeMentionNames(accountId, { representation: "native" })` uses the ordinary settings page for viewer checks and the stock `getatuser` list for the names Discuz offers to that account.
- Pass `{ representation: "native" }` to `readFavorites`, `addFavorite` or `removeFavorite` to use the ordinary list and confirmation forms. For removal, supply the saved `recordId` from a fresh list and the corresponding board or thread `targetId`. After an approved write, the SDK checks the exact pair through a fresh native list. An `uncertain` result can be checked through that list before any further write.
- Pass `{ representation: "native" }` to `sendFriendRequest`, `approveFriendRequest` and `readFriends`. For approval, use the same-origin link served in the recipient’s native notice. Forward `request.headers.Referer` when offered. Each member can verify the other in their chosen group with `readFriends({ scope: "own", accountId, groupId }, { representation: "native" })`.
- Invoke a friend effect after the user selects a recipient or an incoming request. Approval requires the exact `from=notice` action URL obtained from the request notice for the same account. Use a group offered by the current form or let the forum's default apply. The optional request note is limited to 30 characters. `request-sent` means the forum acknowledged a request awaiting approval. `approved` means the forum acknowledged an incoming approval. `pending`, `already-friends` and `refused` are distinct outcomes.
- Both favourite lists show the forum record ID (`favid`) and the target ID (`fid` or `tid`). Use the matching pair from that kind's list for removal. Adding can store a description of up to 200 characters. `added` and `already-saved` require a matching record in a fresh list. `removed` and `already-absent` require a complete read of the matching list with the target absent. Verification follows up to 20 pages. Concurrent changes or an inaccessible page can leave the outcome uncertain.
- `stale` before dispatch leaves the effect unsent. `uncertain` means the effect may have occurred. Keep the original account and target. Read the appropriate list under that account before considering another action. Friends readback can establish an existing friendship. A missing friend cannot establish whether an outgoing request is pending. A list shows observed state and cannot attribute the state to a particular attempt.

## Browse structured online members

Use `forum.readNativeOnlineMembers({ accountId, scope: "members" })` for the website's member roster, or `scope: "friends"` for the signed-in member's online friends. Follow `nextPage` when the forum offers it. Each response identifies the viewer and active scope. Its member identities come from rows the forum marks online. This view supplies no selected-UID query, invisible roster, count metadata, or raw last-activity timestamps.

Call `readOnlineMembers({ accountId })` on the signed-in Member Client. Every call reads fresh `status` and requires an `actions` array and `online: 1` for the expected viewer before requesting schema 79 for `scope: "members"`. The status and list must identify the same viewer, and both requests use the same host session. Use `nextPage` for a new call with the same account. Each page is an observation at request time, so members can move between pages as their activity changes. The visible `total`, when provided, must allow the returned rows and any advertised continuation. It is independent of the live counts.

Use `scope: "friends"` for the viewer's visible online friends. Use `scope: "uids"` with `uids: ["204", "205"]` for a selected batch of 1–100 positive decimal ID strings. Only the `"members"` scope uses `page`. The SDK validates the whole batch before dispatch and uses a copy of the IDs for both the request and its response checks. A successful selected result can contain fewer IDs than requested. A missing UID means only that it is absent from the returned visible list. Its offline or hidden status remains unknown. Friends and selected-UID results have no paging fields.

An `online-members` result with `members: []` is a qualified empty page. `incomplete` means the forum did not establish a usable page. Other failures identify the `phase` that stopped the read. Forward `cf-mitigated`, `retry-after`, and `cf-ray` in `HostResponse.headers` so either request can report a challenge or rate limit with its own diagnostics. The host can complete interactive verification or wait and then choose to make a fresh call. If the capability is unavailable, the caller can explicitly use `forum.readFriends({ scope: "online" })` on the configured Forum Client. This native route offers the forum's ordinary online view.

`total` describes the paged list. `counts.members`, `counts.guests`, and `counts.invisible` describe independent forum counts. `null` means a count or visibility value is unknown. A response with `seeInvisible: true` supplies explicit permission to expose the invisible rows and count the forum returned. For a paginated read, an omitted member establishes absence from the returned page only. `lastActivity` is Unix seconds when known. The SDK rejects a page with malformed rows or an invisible row supplied without permission.

## Direct HTTP routes

Set `FORUM_ORIGIN` to the forum origin. Use the current account's authenticated `requests.Session`, or set `FORUM_COOKIE_JAR` to its private, local curl cookie jar. The examples print or return forum responses. Decode JSON if the forum serves it. Inspect `document` in legacy envelopes or parse raw HTML or XML for native responses. Handle challenges through the forum's normal sign-in flow. Respect a refusal or rate limit. Keep cookies, form hashes and visitor rows out of logs.

| Operation                       | Method and path                    | Query or POST fields                                                       | Observable forum response                                                                                      |
| ------------------------------- | ---------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Profile by UID or name          | GET `home.php`                     | `mod=space`, exactly one of `uid` or `username`                            | Schema 4 `user`, `profiles`, `stats`, `medals`, `manage_forums`, `groups`, `activity`, `checkin` and `unread`, or the native profile heading and sections. Top-level `uid` identifies the viewer. |
| Own or another member's friends | GET `home.php`                     | `mod=space`, `do=friend`, `uid=OWNER_UID`, optional `page`                 | Schema 10 `owner`, `friends`, paging and, for the owner, `groups`, or native friend rows.                      |
| Friends in a group              | GET `home.php`                     | Same as own friends plus `group=GID`                                       | The matching scope and rows.                                                                                   |
| Visitors                        | GET `home.php`                     | `mod=space`, `do=friend`, `view=visitor`, optional `page`                  | The signed-in account's visitor view. Anonymous rows have no usable identity.                                  |
| Structured online members       | GET `plugin.php`                   | `id=tsdmapp:api`, `action=status`, followed by `action=online` with `scope=members`, `scope=friends`, or `scope=uids`. For members after page one include `page`. For selected UIDs include comma-separated `uids`. | Qualified status with an `actions` array and `online: 1`, then a schema 79 list for the expected viewer and scope. |
| Native online members           | GET `home.php`                     | `mod=space`, `do=friend`, `view=online`, `type=member`, optional `page`    | Online member rows or a forum refusal.                                                                         |
| Recent mentions and friends     | POST `plugin.php?id=atplus:search` | Form body `op=init`                                                        | Plugin JSON `recent` and `friends`. This POST reads.                                                           |
| Search mention candidates       | POST `plugin.php?id=atplus:search` | Form body `op=search`, `q=NAME_OR_UID`                                     | Plugin JSON `list`. This POST reads.                                                                           |
| Stock mention names             | GET `misc.php`                     | `mod=getatuser`, `inajax=1`                                                | AJAX XML with comma-separated names.                                                                           |
| Favourite forums or threads     | GET `home.php`                     | `mod=space`, `do=favorite`, `type=forum` or `type=thread`, optional `page` | Schema 8 `items` with `favid` and `id`, or native list rows.                                                   |

For the three page families, try `tsdmapp=json&nodoc=1`, inspect a supplied `document` if applicable and use the native route when the representation is unavailable. A refusal ends the read. Check the returned scope, target and viewer before using results.

The direct `online_members` helpers below return qualified member IDs and either paging or scope information. Keep the Python session exclusive to the original login for both GETs and discard the result if its continuity changes. The shell helper copies a private, stable source jar at the start of the call and uses that copy for both GETs. Supply the original jar as a file, and write session changes by replacing the file atomically. For a qualified page, follow `nextPage` by invoking the helper again. Inspect `cf-mitigated`, `Retry-After`, and `CF-Ray` on the failed response when handling non-200s in your adapter. The member client provides the typed failure and full field qualification. To choose the native read separately, send `mod=space&do=friend&view=online&type=member` to `home.php`.

## Direct HTTP forms

Check the intended viewer first using `GET plugin.php?id=tsdmapp:api&action=status` or the identity in the native forum header. Fetch the exact dialog using the query below. Include `tsdmapp=json` for structured write envelopes. When status advertises the specific `friendadd` or `favorite` form in v4 `forms`, include `tsdmv=4&tsdmform=1&nodoc=1` on its dialog GET. The legacy dialog is XML or a schema 13 `page` containing the form. Use the returned same-origin form action and hidden fields. A dialog GET must carry neither a form hash nor a submit flag. In particular, a signed favourite GET can add a favourite.

| Deliberate operation             | Dialog GET on `home.php?mod=spacecp`                                                                           | Submit button and fields                         | Success evidence                                                                                                                                                    |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Request friendship               | `ac=friend&op=add&uid=UID&handlekey=addfriendhk_UID&inajax=1`                                                  | `addsubmit=true`, offered `gid`, optional `note` | `request_has_been_sent`, or the form's matching native callback with the sent notice. `waiting_for_the_other_test` means already pending.                           |
| Approve incoming request         | `ac=friend&op=add&uid=UID&from=notice&infloat=yes&handlekey=afr_UID&inajax=1` reached from the incoming notice | `add2submit=true`, offered `gid`, served `from`  | `friends_add`, or the matching native approval callback. When the receipt carries a target UID, it must match the request.                                          |
| Save forum or thread             | `ac=favorite&type=KIND&id=TARGET&infloat=yes&handlekey=k_favorite&inajax=1`                                    | `favoritesubmit=true`, optional `description`    | `favorite_do_success` or matching callback, followed by the matching target in that kind's list. `favorite_repeat` indicates an existing favourite.                 |
| Remove forum or thread favourite | `ac=favorite&op=delete&favid=RECORD&type=KIND&infloat=yes&handlekey=favdelete&inajax=1`                        | `deletesubmit=true`                              | `do_success` or matching delete callback, followed by absence of the target from that kind's complete list. Establish the record and target pair before submission. |

Immediately before the POST, check the same account and session again. Confirm that the response form shows the intended target and mode. Send the current form's `formhash`, `handlekey`, and other qualified hidden fields with the selected values. POST with `inajax=1&tsdmapp=json`; add `tsdmv=4` when posting a v4 small form. Preserve the supplied `spaceuid=0` on a native favourite add where present. Send once and inspect the receipt as data. Recheck the viewer afterward. A timeout, redirect, account change or ambiguous receipt leaves the effect uncertain. A redisplayed form requires inspection and a new deliberate choice. Use a fresh read of the corresponding list to check an uncertain result.

### Python requests

Pass in the same session for all steps. `page` and the two mention helpers are ready to call using the routes above. Call `submit` only with a verified form action and fields following the checks above. The helper returns the raw response so the caller can apply the result checks in the table.

```python
from re import fullmatch
from urllib.parse import urljoin, urlsplit


def page(session, origin, script, params, *, structured=True):
    query = dict(params)
    if structured:
        query.update(tsdmapp="json", nodoc="1")
    return session.get(origin.rstrip("/") + "/" + script, params=query,
                       headers={"X-Requested-With": "XMLHttpRequest"},
                       timeout=15, allow_redirects=False)


def online_members(session, origin, account_id, number=None, *, scope="members", uids=None):
    def positive_int(value):
        return type(value) is int and 0 < value <= 9007199254740991

    def get(action, **query):
        reply = page(session, origin, "plugin.php",
                     {"id": "tsdmapp:api", "action": action, **query}, structured=False)
        if reply.status_code != 200:
            raise ValueError(f"{action} returned HTTP {reply.status_code}")
        data = reply.json()
        if (not isinstance(data, dict) or type(data.get("ok")) is not int
                or data["ok"] != 1 or data.get("login") == 1):
            raise ValueError(f"Unqualified {action} response")
        uid = data.get("uid")
        if not (positive_int(uid) or isinstance(uid, str)) or str(uid) != account_id:
            raise ValueError("Viewer did not match")
        return data

    if not fullmatch(r"[1-9][0-9]*", account_id) or scope not in ("members", "friends", "uids"):
        raise ValueError("Expected an account ID and a supported scope")
    query = {"scope": scope}
    requested = set()
    if scope == "members":
        number = 1 if number is None else number
        if not positive_int(number) or uids is not None:
            raise ValueError("Expected a positive page number")
        if number > 1:
            query["page"] = number
    elif number is not None or (scope == "friends" and uids is not None):
        raise ValueError("Unexpected page or IDs for this scope")
    elif scope == "uids":
        if not isinstance(uids, (list, tuple)) or not 1 <= len(uids) <= 100:
            raise ValueError("Expected 1–100 member IDs")
        selected = tuple(uids)
        if not all(isinstance(uid, str) and fullmatch(r"[1-9][0-9]*", uid) for uid in selected):
            raise ValueError("Expected positive decimal ID strings")
        query["uids"] = ",".join(selected)
        requested = set(selected)
    status = get("status")
    if (not isinstance(status.get("actions"), list)
            or type(status.get("online")) is not int or status["online"] != 1
            or not positive_int(status.get("api"))
            or not isinstance(status.get("version"), str) or not status["version"].strip()):
        raise ValueError("Online capability unavailable")
    data = get("online", **query)
    rows = data.get("members")
    if (data.get("type") != "online" or data.get("schema") != 79
            or data.get("scope") != scope or not isinstance(rows, list)):
        raise ValueError("Unqualified online list")
    if scope == "members":
        size, more = data.get("perpage"), data.get("has_more")
        total = data.get("total")
        if (not positive_int(data.get("page")) or data["page"] != number
                or not positive_int(size) or len(rows) > size
                or type(more) is not int or more not in (0, 1)
                or (more and (not rows or not positive_int(number + 1)))):
            raise ValueError("Unqualified online page")
        if total is not None and (type(total) is not int or not 0 <= total <= 9007199254740991
                or total < len(rows) + more):
            raise ValueError("Unqualified visible total")
    else:
        more, reported_page = data.get("has_more", 0), data.get("page", 1)
        if type(more) is not int or more != 0 or type(reported_page) is not int or reported_page != 1:
            raise ValueError("Unexpected pagination in the scoped list")
    ids = set()
    for row in rows:
        uid = row.get("uid") if isinstance(row, dict) else None
        if (not (positive_int(uid) or isinstance(uid, str)) or not fullmatch(r"[1-9][0-9]*", str(uid))
                or not isinstance(row.get("username"), str) or not row["username"].strip()
                or (row.get("invisible") is not None
                    and (type(row["invisible"]) is not int or row["invisible"] not in (0, 1)))
                or (row.get("invisible") == 1
                    and (type(data.get("see_invisible")) is not int or data["see_invisible"] != 1))
                or str(uid) in ids or (scope == "uids" and str(uid) not in requested)):
            raise ValueError("Unqualified online row")
        ids.add(str(uid))
    visible_ids = [str(row["uid"]) for row in rows]
    if scope != "members":
        return {"scope": scope, "visibleMemberIds": visible_ids}
    return {"page": number, "nextPage": number + 1 if more else None, "visibleMemberIds": visible_ids}


def atplus(session, origin, query=None):
    fields = {"op": "init"} if query is None else {"op": "search", "q": query}
    return session.post(origin.rstrip("/") + "/plugin.php", params={"id": "atplus:search"},
                        data=fields, headers={"X-Requested-With": "XMLHttpRequest"},
                        timeout=15, allow_redirects=False)


def stock_mentions(session, origin):
    return page(session, origin, "misc.php", {"mod": "getatuser", "inajax": "1"}, structured=False)


def submit(session, origin, action, fields):
    destination = urljoin(origin.rstrip("/") + "/", action)
    expected, actual = urlsplit(origin), urlsplit(destination)
    if (actual.scheme, actual.netloc, actual.path) != (expected.scheme, expected.netloc, "/home.php") or actual.fragment:
        raise ValueError("Use the verified same-origin form action")
    return session.post(destination, data=fields, headers={"X-Requested-With": "XMLHttpRequest"},
                        timeout=15, allow_redirects=False)
```

For example, `page(session, origin, "home.php", {"mod": "space", "username": name})` looks up a username. Use `{"mod": "space", "do": "favorite", "type": "forum"}` to read back a saved forum. For a dialog use `structured=False` and pass the precise dialog parameters above, including the applicable representation flags.

### curl

Use the same cookie jar for all steps. Pass `get_page` an absolute-path suffix from the tables and one `--data-urlencode` argument per parameter. `atplus` accepts the mention fields. `submit_form` takes a verified relative `home.php` action with the appropriate result flags and its form fields. The shell functions use curl's default single attempt and keep redirects visible.

```sh
get_page() {
  script=$1
  shift
  curl --silent --show-error --max-time 15 --cookie "$FORUM_COOKIE_JAR" \
    --header 'X-Requested-With: XMLHttpRequest' --get "$FORUM_ORIGIN/$script" "$@"
}

online_get() (
  cookie_file=$1
  shift
  raw=$(curl -q --silent --show-error --max-time 15 --cookie "$cookie_file" \
    --header 'X-Requested-With: XMLHttpRequest' --write-out '\n%{http_code}' \
    --get "$FORUM_ORIGIN/plugin.php" --data-urlencode 'id=tsdmapp:api' "$@") || exit
  newline='
'
  [ "${raw##*"$newline"}" = 200 ] || exit 1
  printf '%s\n' "${raw%"$newline"*}"
)

online_members() (
  [ "$#" -ge 1 ] || exit 2
  account=$1
  shift
  scope=members
  number=1
  uids=
  case "${1-}" in
    friends) scope=friends; shift; [ "$#" -eq 0 ] || exit 2 ;;
    uids)
      scope=uids
      shift
      [ "$#" -ge 1 ] && [ "$#" -le 100 ] || exit 2
      for uid do
        case "$uid" in ''|0*|*[!0-9]*) exit 2 ;; esac
        uids=${uids:+$uids,}$uid
      done ;;
    *) [ "$#" -le 1 ] || exit 2; number=${1:-1} ;;
  esac
  jq -en --arg account "$account" --arg number "$number" '
    ($account | test("^[1-9][0-9]*$")) and
    ($number | test("^[1-9][0-9]*$") and (tonumber <= 9007199254740991))' >/dev/null || exit
  umask u=rwx,go=
  snapshot=$(mktemp -d "${TMPDIR:-/tmp}/tsdm-online.XXXXXXXX") || exit
  trap 'rm -f -- "$snapshot/cookies"; rmdir -- "$snapshot"' 0
  trap 'exit 1' HUP INT TERM
  cat < "$FORUM_COOKIE_JAR" > "$snapshot/cookies" || exit
  status=$(online_get "$snapshot/cookies" --data-urlencode 'action=status') || exit
  printf '%s\n' "$status" | jq -es --arg account "$account" '
    length == 1 and (.[0] | .ok == 1 and .login != 1 and (.uid | tostring) == $account and .online == 1 and
    (.actions | type == "array") and
    (.api | type == "number" and . > 0 and floor == . and . <= 9007199254740991) and
    (.version | type == "string" and test("[^[:space:]]")))' >/dev/null || exit
  set -- --data-urlencode 'action=online' --data-urlencode "scope=$scope"
  if [ "$number" != 1 ]; then set -- "$@" --data-urlencode "page=$number"; fi
  if [ "$scope" = uids ]; then set -- "$@" --data-urlencode "uids=$uids"; fi
  data=$(online_get "$snapshot/cookies" "$@") || exit
  printf '%s\n' "$data" | jq -ces --arg account "$account" --argjson page "$number" --arg scope "$scope" --arg uids "$uids" '
    def posint: type == "number" and . > 0 and floor == . and . <= 9007199254740991;
    def positive_uid:
      if type == "number" then posint
      elif type == "string" then test("^[1-9][0-9]*$")
      else false end;
    select(length == 1) | .[0] |
    select(.ok == 1 and .login != 1 and (.uid | tostring) == $account and .type == "online" and
      .schema == 79 and .scope == $scope and (.members | type == "array")) |
    select(if $scope == "members" then .page == $page and (.perpage | posint) and
      (.has_more == 0 or .has_more == 1) and (.members | length) <= .perpage and
      (.has_more == 0 or ((.members | length) > 0 and (.page + 1 | posint))) and
      (.total == null or ((.total == 0 or (.total | posint)) and
        (.total >= (.members | length) + .has_more)))
      else ((has("has_more") | not) or .has_more == 0) and ((has("page") | not) or .page == 1) end) |
    .see_invisible as $permission |
    select(all(.members[]; (.uid | positive_uid) and
      (.username | type == "string" and test("[^[:space:]]")) and
      (.invisible == null or .invisible == 0 or (.invisible == 1 and $permission == 1)))) |
    [.members[].uid | tostring] as $ids | select(($ids | unique | length) == ($ids | length)) |
    ($uids | split(",")) as $requested |
    select($scope != "uids" or all($ids[]; . as $id | $requested | index($id) != null)) |
    if $scope == "members"
    then {page, nextPage: (if .has_more == 1 then .page + 1 else null end), visibleMemberIds: $ids}
    else {scope: $scope, visibleMemberIds: $ids} end'
)

atplus() {
  curl --silent --show-error --max-time 15 --cookie "$FORUM_COOKIE_JAR" \
    --header 'X-Requested-With: XMLHttpRequest' "$FORUM_ORIGIN/plugin.php?id=atplus%3Asearch" "$@"
}

submit_form() {
  case "$1" in 'home.php?'*) action=$1 ;; *) return 2 ;; esac
  shift
  curl --silent --show-error --max-time 15 --cookie "$FORUM_COOKIE_JAR" \
    --header 'X-Requested-With: XMLHttpRequest' --request POST "$FORUM_ORIGIN/$action" "$@"
}
```

Call `online_members "$ACCOUNT_ID" 2` or `online_members(session, origin, account_id, 2)` for page two. For friends, use `online_members "$ACCOUNT_ID" friends` or pass `scope="friends"` in Python. For a selected batch, use `online_members "$ACCOUNT_ID" uids 204 205` or pass `scope="uids", uids=["204", "205"]` in Python. If the returned `visibleMemberIds` omit `205`, the example establishes only that `205` was absent from that visible result.

For stock mentions, call `get_page misc.php --data-urlencode 'mod=getatuser' --data-urlencode 'inajax=1'`. For a mention search, call `atplus --data-urlencode 'op=search' --data-urlencode "q=$NAME_OR_UID"`. For thread favourites set `JSON_MODE=json` and use `get_page home.php --data-urlencode 'mod=space' --data-urlencode 'do=favorite' --data-urlencode 'type=thread' --data-urlencode 'tsdmapp=json' --data-urlencode 'nodoc=1'`.

The SDK verification uses fictitious accounts and controlled responses. The fixtures establish request and result handling. Deployed availability and effects depend on the forum, the acting account and its permissions.
