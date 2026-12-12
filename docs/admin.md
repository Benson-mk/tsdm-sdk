# Use the administrator API under its own session

Use an authenticated administrator on the canonical HTTPS forum origin. Keep the ordinary member session and administrator authorization separate. `AdminClientOptions.session()` identifies the current member and supplies a continuity value that changes whenever the cookie session changes. `transport.request` must honor the fresh request, preserve its headers, send POST bodies as `application/x-www-form-urlencoded`, report redirects without following them, and send each effect once. Keep the raw admin traffic out of logs. The host sees the password, security answer, token and form hash on the requests that need them.

## TypeScript

```ts
import {
  createAdminClient,
  type AdminClientOptions,
  type AdminCredentials,
  type AdminReport,
  type ModeratorReportDeletionHandoff,
} from "tsdm-sdk";

export async function inspectPendingReports(
  host: AdminClientOptions,
  approve: () => Promise<boolean>,
  credentials: () => Promise<AdminCredentials>,
) {
  const client = createAdminClient(host);
  const access = await client.discoverAdmin();
  if (access.kind !== "admin-access" || !access.eligible || !access.capabilities.adminreport?.read)
    return access;
  if (!(await approve())) return { kind: "not-confirmed" } as const;
  const opened = await client.openAdminSession(await credentials(), true);
  if (opened.kind !== "admin-opened") return opened;
  try {
    return await client.readAdminReports("pending");
  } finally {
    // This approval covers ending the separate authorization opened above.
    await client.closeAdminSession(true);
  }
}

export async function completeReportDeletion(
  administrator: AdminClientOptions,
  selection: ModeratorReportDeletionHandoff,
  adminPage: number,
  operationId: string,
  approveLogin: () => Promise<boolean>,
  credentials: () => Promise<AdminCredentials>,
  approveDeletion: (reports: readonly AdminReport[]) => Promise<boolean>,
) {
  if (selection.kind !== "admin-report-deletion" || selection.origin !== administrator.origin ||
      selection.reportIds.length === 0 || new Set(selection.reportIds).size !== selection.reportIds.length)
    return { kind: "invalid-input" } as const;
  const client = createAdminClient(administrator);
  const access = await client.discoverAdmin();
  if (access.kind !== "admin-access" || !access.eligible || !access.capabilities.adminreport?.write)
    return access;
  if (!(await approveLogin())) return { kind: "not-confirmed" } as const;
  const opened = await client.openAdminSession(await credentials(), true);
  if (opened.kind !== "admin-opened") return opened;
  try {
    const page = await client.readAdminReports("pending", adminPage);
    if (page.kind !== "admin-reports") return page;
    const reports: AdminReport[] = [];
    for (const id of selection.reportIds) {
      const observed = page.reports.find((report) => report.id === id && report.forumId === selection.forumId);
      if (!observed) return { kind: "invalid-input" } as const;
      reports.push(observed);
    }
    if (!(await approveDeletion(reports))) return { kind: "not-confirmed" } as const;
    return await client.deleteAdminReports(page, selection.reportIds, operationId, true);
  } finally {
    await client.closeAdminSession(true);
  }
}

```

`discoverAdmin` reads the deployment switch before asking for read and write capabilities. Review its login state before requesting the login password and, if the server requests it, the selected security question and answer. `openAdminSession` keeps the returned token only in memory. A matching member ID and continuity value are required for each request. The SDK sends the token only in `X-Tsdmapp-Admin` to its configured plugin route and discards it on expiry or session replacement. Close the administrator session deliberately before replacing the member session. A failed close still drops the local token, and may leave the server-side token active until it expires.

| Read first | Approved effect |
| --- | --- |
| `readAdminCredits({ memberIds, usernames })` gives balances, offered currencies, missing lookups and limits. | `adjustAdminCredits(page, { memberIds, deltas, reason, notify, operationId }, true)` changes the selected observed members' balances. The result reports the returned balances, deltas and notified count. |
| `readAdminGroup({ memberId })` gives current, available and restricted group settings, expiry and administrator levels. Group and member lookups also accept `{ username }`. | `changeAdminGroup(page, desiredState, true)` replaces the main and extended group selection. Supply the whole `extendedGroups` list, the desired `groupId`, and optional `adminId`, `expiry`, reason and notification. Omitting expiry clears it. `group-acknowledged` can be followed by a new group read to verify current state. |
| `readAdminReports("pending" | "resolved", page)` gives the specified report queue and offered reward and message limits. | `resolveAdminReports(page, decisions, operationId, true)` can resolve pending reports and send rewards or messages. `deleteAdminReports(page, ids, operationId, true)` can remove the selected reports. Review the returned applied, skipped and unreported IDs. |
| `readAdminMemberState({ memberId })` gives bans, history, content counts, offered cleanup choices and whether a post cleanup is pending. | `changeAdminBan(page, intent, true)` may restrict posting, visiting or status, or lift a ban with `ban: ""`. The `clear` choices can immediately remove comments, avatar or profile data, or start a separate post cleanup. Review `cleared` and any `cleanup` checkpoint separately. |
| Use the checkpoint from a ban or progress result, or a fresh member result that reports a pending cleanup. | `stepAdminCleanup(source, true)` sends one approved batch. `cleanup-progress` gives the next checkpoint. `cleanup-complete` requires the forum's confirmation for that member and zero remaining. After interruption, read the member again before resuming. |

For a [moderator panel handoff](moderator-queues.md), pass the selection to a separate administrator host as in `completeReportDeletion`. The handoff carries the origin, forum and report IDs. The administrator opens its own session, independently locates those IDs in that forum and confirms deletion separately. Select the administrator queue page containing the reports before confirming. If reports span pages, review and approve each applicable page separately. The example always drops its separately opened session at the end.

Each effect uses a read returned by this client under the current admin token. An approved dispatch consumes that read or checkpoint. Choose a unique 8–64 character `operationId` for each new credit, group, report or ban effect. The forum uses `opid` to identify duplicate submissions. A `duplicate` response records the server's duplicate verdict, while an `uncertain` result calls for a separate read of the original targets. Preserve the operation ID and exact intent if you later decide to submit the same action again. The SDK sends no automatic retry and never starts a new ban from a cleanup failure. `refused` carries the action and recognized forum code, with the retry interval when supplied.

## Native ACP sessions

`createNativeAdminClient` uses ordinary ACP pages on the forum’s HTTPS origin. Give it the user’s existing forum cookie jar and its native ACP entry link. Keep `session().continuity` tied to the ordinary forum member session during the client’s ACP login and logout. Change it when that member session or cookie jar changes. Initiate ACP discovery deliberately. ACP navigations carry `NativeAdminRequest.effect: true` because the server can initialize a pending session or refresh its activity. Stock logout uses an effectful `GET`. The independent ordinary forum identity reads carry `effect: false`. Preserve the original request URL and any visible `Location` when reporting a redirect. Keep credentials, cookies and form values private.

```ts
import { createNativeAdminClient, type AdminCredentials, type NativeAdminClientOptions, type NativeAdminLogin } from "tsdm-sdk";

export async function openNativeReportSession(
  options: NativeAdminClientOptions,
  entry: string,
  reviewLogin: (offer: NativeAdminLogin) => Promise<AdminCredentials | null>,
) {
  const admin = createNativeAdminClient(options);
  const state = await admin.readNativeAdminSession(entry);
  if (state.kind !== "native-admin-login") return { admin, state };
  const credentials = await reviewLogin(state);
  if (!credentials) return { admin, state: { kind: "not-confirmed" } as const };
  return { admin, state: await admin.openNativeAdminSession(state, credentials, true) };
}
```

Show the offer’s member and question choices before approving login. A required or unknown question caption calls for an explicitly selected offered question and its answer. The password form can use either the existing forum authentication or a separate ACP cookie. Provide `separateAdminCookieBound(session)` for both layouts. Return `true` only when the effective jar has no separate ACP cookie or its current ACP cookie belongs to that same member. Track the effective cookie’s origin, path and replacement in the adapter and dispatch with the checked jar. Rotate the ordinary session continuity on external login, logout or replacement, including relogin to the same member. The SDK refreshes the form and checks the ordinary forum viewer again before sending credentials. It verifies the returned authorization on the original ACP entry. QR sign-in and other browser challenges use the forum UI. After a successful browser sign-in, `readNativeAdminAccess(entry)` qualifies the authorized frame. If the stock frame displays a generic avatar without a member ID, the SDK requires the host binding and a fresh ordinary forum page with the exact member UID and username. It repeats that check before logout. Exact name qualification can decline custom layouts and names whose displayed form collapses whitespace. A frame with a conflicting or unrecognized identity cannot grant access.

Approve `closeNativeAdminSession(access, true)` against the current ACP grant. It refreshes the frame, opens the exact logout link, and checks for a native login prompt at the ACP entry and the same ordinary forum member. The readback can initialize a fresh pending ACP session. An attempted login or logout consumes prior local ACP grants and prepared effects. If the result is `uncertain`, inspect the current native ACP session before choosing another effect.

## Native ACP member restrictions

`readNativeAdminMemberRestriction` accepts a UID, `{ memberId }`, or `{ username }`. It reads the exact member’s Ban form and group editor. Review the current restriction, visible moderation history, offered status and duration, and `groupTerms` before approving a change. The group editor shows the main expiry, saved restoration group when visible, candidate credits-derived groups, and dates for visible extended memberships.

```ts
import { createNativeAdminClient, type AdminMemberLookup, type NativeAdminClientOptions,
  type NativeAdminMemberRestrictionChange, type NativeAdminMemberRestrictionReview } from "tsdm-sdk";

export async function reviewNativeMemberRestriction(
  options: NativeAdminClientOptions,
  entry: string,
  target: string | AdminMemberLookup,
  review: (page: NativeAdminMemberRestrictionReview) => Promise<NativeAdminMemberRestrictionChange | null>,
) {
  const admin = createNativeAdminClient(options);
  const access = await admin.readNativeAdminAccess(entry);
  if (access.kind !== "native-admin-access") return access;
  const page = await admin.readNativeAdminMemberRestriction(access, target);
  if (page.kind !== "native-admin-member-restriction") return page;
  const intent = await review(page);
  if (!intent) return { kind: "not-confirmed" } as const;
  return admin.changeNativeAdminMemberRestriction(page, intent, true);
}
```

Posting (`post`) and access (`visit`) restrictions require an offered `days` value and `acknowledgeReplyCommentDeletion: true`. `0` requests an indefinite restriction. Visible timed terms require `acknowledgeRetainedExpiryTerms: true` for a timed change and prevent indefinite submission. Retained terms may expire earlier than the offered main date. A transition from posting or access restriction to locked (`status`) or normal (`""`) requires `acknowledgeGroupReassignment: true`. Stock Discuz assigns the current credits-derived group with role `0`. The SDK requires one qualified credits-derived group and a visible restoration choice when a main term exists.

The SDK refreshes authorization and both editors before one approved POST. `native-admin-restriction-observed` verifies the status, an additional matching history entry, group, displayed role and visible terms. `expiryDate` is the main calendar-day expiry displayed by the editor. Effective expiry and private records need independent server evidence. A copied or consumed review cannot authorize a write. After `uncertain`, obtain a fresh observation before deciding on another operation.

## Native ACP avatar reset

Read `readNativeAdminMemberAvatar(access, memberId)` under the same ACP access as the restriction review. The SDK qualifies the exact UID and its served middle-size asset. Show the observed avatar and the planned effect before passing the original custom-avatar observation as `avatarReset` in `changeNativeAdminMemberRestriction`.

```ts
import { createNativeAdminClient, type NativeAdminClientOptions, type NativeAdminMemberAvatar } from "tsdm-sdk";

export async function reviewNativeAvatarReset(
  options: NativeAdminClientOptions,
  entry: string,
  memberId: string,
  approve: (avatar: NativeAdminMemberAvatar) => Promise<boolean>,
) {
  const admin = createNativeAdminClient(options);
  const access = await admin.readNativeAdminAccess(entry);
  if (access.kind !== "native-admin-access") return access;
  const member = await admin.readNativeAdminMemberRestriction(access, memberId);
  if (member.kind !== "native-admin-member-restriction" || member.ban !== "") return member;
  const avatar = await admin.readNativeAdminMemberAvatar(access, memberId);
  if (avatar.kind !== "native-admin-member-avatar" || avatar.state !== "custom") return avatar;
  const approved = await approve(avatar);
  return admin.changeNativeAdminMemberRestriction(member, { ban: "", avatarReset: avatar, reason: "Reviewed avatar reset" }, approved);
}
```

A reset sends the served avatar cleanup selector through the Ban form. It can record a new Normal Status history item. Any simultaneous restriction follows its own approval rules. The SDK refreshes the member and asset before sending and checks for a reachable default at the same member's displayed size afterward. If the forum only applies part of an approved action, the SDK can report `uncertain`. Inspect the current state before choosing another write.

The host transport must preserve image status and content type as well as manual redirect `Location`. The SDK can qualify local static and lazy rendering and an exact same-origin dynamic redirect. The observation identifies the member and asset route. The stock replay also verifies local UCenter file removal at three sizes and the stored avatar flag. External storage, opaque image responses, and deployed permissions need separate qualification.

## Native ACP post-comment cleanup

Use `readNativeAdminPostComments(access, memberId)` to search the ACP’s post-comment table by exact author UID. The stock page calls these rows ratings or 點評. The SDK qualifies an all-age search, with 20 results per page. A scope refusal means the administrator’s active scope cannot support that search. Use `openNextNativeAdminPostComments(page)` to continue when another page is offered.

```ts
import { createNativeAdminClient, type NativeAdminClientOptions, type NativeAdminPostComments } from "tsdm-sdk";

export async function reviewNativePostCommentCleanup(
  options: NativeAdminClientOptions,
  entry: string,
  memberId: string,
  review: (page: NativeAdminPostComments) => Promise<readonly string[] | null>,
) {
  const admin = createNativeAdminClient(options);
  const access = await admin.readNativeAdminAccess(entry);
  if (access.kind !== "native-admin-access") return access;
  const page = await admin.readNativeAdminPostComments(access, memberId);
  if (page.kind !== "native-admin-post-comments" || page.total === 0) return page;
  const ids = await review(page);
  if (!ids?.length) return { kind: "not-confirmed" } as const;
  return admin.deleteNativeAdminPostComments(page, ids, true);
}
```

Each approved selection sends one deletion POST containing only the selected IDs from the reviewed page. The SDK refreshes the ACP viewer and exact search page before dispatch. It checks the iframe receipt as text and independently searches the current result pages for the expected remaining count and absence of the selected IDs. Success returns a fresh first page. Review it for another batch or restart the author search after an ambiguous response. This separate ACP operation covers the post-comment table. Authored posts, home comments, profile fields and avatars have separate cleanup contracts.

## Native ACP authored-post inventory

Use the founder’s ACP grant with `readNativeAdminAuthoredPosts(access, memberId, { beforeForumDate })`. Give an earlier forum date as `YYYY-MM-DD`. The date covers timestamps strictly before midnight at the start of that date in the forum’s configured search timezone. The SDK can refuse recent or future dates when the forum’s local day cannot be qualified. Stock Discuz can interpret its current day as a moving cutoff. The SDK reads the exact member’s offered search, checks its table picker against the founder’s Split Table Management page, then reads every matching result page for each table. The returned list includes the table, forum, thread and post IDs.

```ts
import { createNativeAdminClient, type NativeAdminClientOptions } from "tsdm-sdk";

export async function inspectAuthoredPosts(
  options: NativeAdminClientOptions,
  entry: string,
  memberId: string,
  beforeForumDate: string,
) {
  const admin = createNativeAdminClient(options);
  const access = await admin.readNativeAdminAccess(entry);
  if (access.kind !== "native-admin-access") return access;
  return admin.readNativeAdminAuthoredPosts(access, memberId, { beforeForumDate });
}
```

For a separately authorized removal batch, keep the original inventory in the same client. Pass it and the exact removed post IDs to `verifyNativeAdminAuthoredPostRemoval(inventory, ids)`. The SDK repeats the scan and requires the expected IDs to disappear while all other post IDs, table slots, threads and boards match. A recognized empty result establishes zero matches within the qualified search scope. An observed transition establishes storage-search disappearance. Post and thread recycle state, credits, counters, concurrent attribution and any server-owned checkpoint require separate evidence. Use the existing [native ModCP selection workflow](moderator-queues.md#native-batch-post-deletion) for reviewed effect dispatch and recycle observation.

## Native ACP member deletion

Use the native ACP session to prepare deletion for one to 50 distinct members by exact UID. `prepareNativeAdminMemberDeletion(access, memberIds)` requires an eligible operator with access to Members Search and Clean. The preview lists the matching UIDs and usernames and indicates whether the confirmation requires, offers, or omits UCenter deletion. Review those details with the operator before approving the irreversible action.

Call `deleteNativeAdminMembers(preview, { includeUCenter }, true)` with that original preview and an explicit UCenter choice. The SDK refreshes the same members and confirmation before its final submission. Stock Clean can delete from active and archive storage and cascades through associated records such as relationships, notices, profile data, blogs, albums and pictures. The SDK omits the optional additional forum-post deletion field. The initial implementation recognizes the observed English stock confirmation and selected-result form.

The result `native-admin-members-deleted` means the stock handler reported the exact count and the SDK independently observed forum-member absence by each UID. `ucenter: "requested"` records the selected control. Confirm actual UCenter deletion separately. Refresh the native state after an `uncertain` result before deciding whether to submit any further request.

## Native ACP Miscellaneous cleanup

`prepareNativeAdminOthersCleanup(access, memberId, reason)` reads the stock Ban editor for an exact member UID and verifies administrator level `1` in the operator’s own group editor. It prepares the served **Miscellaneous** (`clear[others]`) action for a member whose current restriction is Normal Status. The preview names the member and reason and identifies that the submit will write a Normal Status history entry.

Approve with `applyNativeAdminOthersCleanup(preview, true)`. The SDK refreshes the same target and operator before it submits the exact form once. The stock action removes matching reactions, visitors, follows, friendships and friend requests, feed entries, notices, Poke state, and promotions. It also writes Normal Status and records the reviewed reason. A separate change to the target’s restriction during dispatch can race with the stock form.

`native-admin-others-submitted` confirms the native receipt and a new matching history entry under the same operator. Use an authorized forum-side observation for confirmation of the private-record deletions. The disposable stock replay verifies these deletions and unrelated survivors independently. When a result is `uncertain`, reconcile the current native state before deciding whether to submit again.

### Combine a restriction with Miscellaneous cleanup

Pass an explicit `NativeAdminOthersRestrictionIntent` in place of the reason string. Review the current and requested restriction, the submitted duration, and the main expiry shown in the preview. The normal-status and lock choices omit `days`. Posting and access restrictions require an offered `days` value, including `0` for indefinite duration, and `acknowledgeReplyCommentDeletion: true`. Lock, posting, and access require `acknowledgeRestrictionNoticeRemoval: true`. In one stock submission the forum can create the restriction notice, delete it during cleanup, and retain its stored prompt count.

Timed restrictions over visible existing expiry terms require `acknowledgeRetainedExpiryTerms: true`. Existing terms can trigger earlier changes than the new main term shown in ACP. The indefinite choice requires clear visible expiry terms. Moving from a posting or access restriction to Normal Status or Lock User requires `acknowledgeGroupReassignment: true`. The forum chooses a member group by current credits. The preview includes that group when the stock form offers one eligible member-group candidate. The SDK declines the change when a populated main term has an unqualified restoration group.

```ts
import type { createNativeAdminClient, NativeAdminAccess } from "tsdm-sdk";

export function prepareTimedCleanup(
  admin: ReturnType<typeof createNativeAdminClient>,
  access: NativeAdminAccess,
  memberId: string,
  reason: string,
) {
  return admin.prepareNativeAdminOthersCleanup(access, memberId, {
    ban: "post", days: 1, reason,
    acknowledgeReplyCommentDeletion: true,
    acknowledgeRestrictionNoticeRemoval: true,
  });
}
```

Approve the original preview through the same SDK client. The submission checks the stock receipt, the exact member’s restriction and history, and the displayed group and main expiry date. `result.restriction.mainExpiresOn` is the observed calendar-day main term. Server-side effective expiry, the private cleanup records, and notice delivery need separate evidence.

## Native ACP member groups

Use the same `createNativeAdminClient` and authorized access object to call `readNativeAdminGroup(access, target)` with a UID string, `{ memberId }`, or `{ username }`. A name lookup resolves the member first and qualifies the current group terms from the UID-bound editor. Review the member’s current main group, displayed administrator role, primary expiry, and extended groups. The editor returns the group and expiry choices it serves for that member. An absent explicit administrator selection is returned as `null`.

Call `changeNativeAdminGroup(page, intent, true)` after confirming the full requested state. Supply `groupId`, `expiry` and the complete replacement `extendedGroups` array. Use `expiry: null` to clear the main expiry. Use `extendedGroups: []` to clear all extended groups. Dates use `YYYY-MM-DD` in the forum’s calendar. For a special group with a selectable `relatedAdminId`, pass `0` to explicitly request no related role. Read with `{ includeFixedRoles: true }` to obtain and review the fixed roles served by the separate administrator-group catalogue. The SDK refreshes that catalogue before a fixed-role assignment or expiry when it qualified the original editor with that option.

The SDK refreshes the ACP viewer and member editor, and checks the account’s forum clock for timed terms. One approved POST submits the replacement. `native-group-verified` returns the fresh editor once its stored main group, administrator role, expiry, and extended memberships match. `changed: false` reports an already matching editor without a POST. Preserve `uncertain` when an attempted effect lacks a matching receipt or readback. The server decides permissions and can refuse a protected target.

## Native ACP credit editor

Use `readNativeAdminCredits(access, target)` with the access object from `createNativeAdminClient`. Accept a UID string, `{ memberId }`, or `{ username }`. A username lookup resolves the member first and opens the exact UID editor before returning the current balances and the served currency IDs, titles and units.

Review the target member and desired absolute balances with the operator. Supply only the selected currency IDs in `balances` and pass their signed integer target values. `reason` and `notify` are optional. The SDK refreshes the ACP authorization and editor, then submits only changed, enabled balance fields. A verified result includes the fresh editor and the changed IDs. An equal-value request with the same fresh terms returns an empty `changed` list without a credit POST. `stale` requires a fresh review. After `uncertain`, open the exact editor again to inspect the outcome before deciding whether to make another change.

```ts
import { createNativeAdminClient, type AdminMemberLookup,
  type NativeAdminAccess, type NativeAdminCredits, type NativeAdminCreditSet } from "tsdm-sdk";

export async function reviewNativeCreditEdit(
  client: ReturnType<typeof createNativeAdminClient>,
  access: NativeAdminAccess,
  target: string | AdminMemberLookup,
  review: (page: NativeAdminCredits) => Promise<NativeAdminCreditSet | null>,
) {
  const page = await client.readNativeAdminCredits(access, target);
  if (page.kind !== "native-admin-credits") return page;
  const intent = await review(page);
  if (!intent) return { kind: "not-confirmed" } as const;
  return client.setNativeAdminCredits(page, intent, true);
}
```

The result verifies the complete displayed vector. The stock handler computes a delta from its own snapshot and sends a generic acknowledgement. A competing writer can still alter the observed outcome after preflight. The result gives no independent measurement of notification delivery.

## Native ACP reports

Use `readNativeAdminReports(access, "pending")` or `readNativeAdminReports(access, "resolved")` with the authorized `createNativeAdminClient` access. These are forum-wide ACP scopes. Each page contains the report IDs and the display fields served by that tab. A pending row identifies the displayed reporter and any offered credit choices. A resolved row carries the handler, displayed processing time and result. Treat the displayed report target as untrusted text. Follow a continuation with `openNextNativeAdminReports(page)`.

Approve the exact report IDs on one reviewed page before calling `resolveNativeAdminReports(page, decisions, true)` for pending reports or `deleteNativeAdminReports(page, ids, true)` for either scope. An optional signed `reward` must be offered by that row. Omitting it requests zero where the form permits zero. An optional `message` requires an offered message control. The SDK refreshes the operator and the source page before one submission. Use a fresh page for another action.

```ts
import { createNativeAdminClient, type NativeAdminAccess,
  type NativeAdminReport, type AdminReportDecision } from "tsdm-sdk";

export async function reviewPendingReport(
  client: ReturnType<typeof createNativeAdminClient>,
  access: NativeAdminAccess,
  review: (reports: readonly NativeAdminReport[]) => Promise<AdminReportDecision | null>,
) {
  const page = await client.readNativeAdminReports(access, "pending");
  if (page.kind !== "native-admin-reports") return page;
  const decision = await review(page.reports);
  if (!decision) return { kind: "not-confirmed" } as const;
  return client.resolveNativeAdminReports(page, [decision], true);
}
```

A `native-reports-observed` resolution has matching rows in fresh resolved history. For deletion it means the IDs were absent across fresh complete scans of both scopes. A generic ACP success message is only an acknowledgement. Reconcile fresh state after `uncertain` before deciding whether to submit again. Offset pages can shift under competing writes. The result does not verify credit ledger entries, notification delivery or server-side deduplication.

## Native ACP batch credit rewards

Read `readNativeAdminCredits` for each selected active member under the same ACP access. Use those exact editor results with `prepareNativeAdminCreditReward(access, members, deltas)`. Each selected currency receives the same nonzero signed delta for every selected member. Review the member identities, original balances and deltas in the plan. Then call `applyNativeAdminCreditReward(plan, true)` after approval. The SDK refreshes the exact master-table selection, member balances and each member's `RPR` ledger before one native reward submission.

```ts
import { createNativeAdminClient, type NativeAdminAccess, type NativeAdminCreditReward,
  type NativeAdminCredits } from "tsdm-sdk";

export async function reviewNativeCreditReward(
  client: ReturnType<typeof createNativeAdminClient>,
  access: NativeAdminAccess,
  members: readonly NativeAdminCredits[],
  deltas: Readonly<Record<string, number>>,
  approve: (plan: NativeAdminCreditReward) => Promise<boolean>,
) {
  const plan = await client.prepareNativeAdminCreditReward(access, members, deltas);
  if (plan.kind !== "native-admin-credit-reward") return plan;
  return client.applyNativeAdminCreditReward(plan, await approve(plan));
}
```

A `native-credit-reward-observed` result requires the expected new balance vectors and one new matching ledger entry for each selected UID. The SDK supports up to 50 distinct members and requires complete English `RPR` pages. A baseline with 50 rows or an offered continuation cannot establish the ledger change. The stock handler writes balances before ledger entries, so a failed observation after dispatch yields `uncertain`. Inspect fresh balances and ledgers before deciding on any further operation. This flow submits no notification continuation. Production schema, App reason requirements and durable request deduplication require separate evidence.

## Direct Python requests

Use an authenticated `requests.Session` with retries disabled and a fixed canonical origin. Review the status, capability, target and limits before sending an effect. Keep passwords, the returned token and form hashes private. The helper keeps them in memory and returns the private HTTP response only to the caller responsible for decoding it. The caller must reauthenticate deliberately after loss of authorization and drop the token before changing the member session.

```python
from urllib.parse import urlsplit

ACTIONS = {"admincredit", "admingroup", "adminreport", "adminban"}
WRITES = {"admin": {"login", "logout"}, "admincredit": {None}, "admingroup": {None},
          "adminreport": {"resolve", "delete"}, "adminban": {"ban", "clear"}}


def admin_request(session, origin, actor_id, action, *, query=None, fields=None,
                  token=None, capabilities=None, approved=False):
    if action not in ACTIONS | {"status", "admin"}:
        raise ValueError("Unknown administrator action")
    base = urlsplit(origin)
    if not base.netloc or base.path or base.query or base.fragment or base.username or base.password:
        raise ValueError("Use a canonical origin")
    params = dict(query or {})
    if set(params) - {"uids", "usernames", "uid", "username", "op", "page"}:
        raise ValueError("Unexpected read fields")
    url = origin + "/plugin.php"
    params = {"id": "tsdmapp:api", "action": action, **params}
    if fields is not None and approved is not True:
        return None
    body = list(fields) if fields is not None else None
    values = dict(body or ())
    op = values.get("op")
    if action in ACTIONS:
        permission = (capabilities or {}).get(action, {})
        if not token or permission.get("read") != 1 or (body is not None and permission.get("write") != 1):
            raise ValueError("No observed administrator capability")
    if body is not None and (query or action not in WRITES or op not in WRITES[action]
                             or len(body) != len(values) or not values.get("formhash")
                             or set(values) & {"token", "admintoken"}):
        raise ValueError("Use the approved admin form and form hash")
    if action == "admin" and body is not None and ((op == "logout") != bool(token)):
        raise ValueError("Use the administrator token only when closing the session")
    headers = {"X-Tsdmapp-Admin": token} if token and action != "status" else {}
    if body is None:
        response = session.get(url, params=params, headers=headers, timeout=20, allow_redirects=False)
    else:
        response = session.post(url, params=params, data=body, headers=headers, timeout=20, allow_redirects=False)
    if response.is_redirect:
        return response
    data = response.json()
    if str(data.get("uid")) != actor_id and not (data.get("uid") == 0 and data.get("error") in {"login", "admin_login"}):
        raise ValueError("Response does not belong to the acting member")
    return response
```

GET `status`, then GET `admin` when `status.admin` is `1`. The `actions` object is the capability argument for private calls. POST `admin` with `op=login`, the member's `password`, and `questionid` and `answer` when required. Include `formhash` from the current response in every POST. Keep the token from the successful login response beside the same member session in memory. Observe `session.active`, `expires` and `ttl`. POST `admin` with `op=logout` and its token before changing sessions.

| `action` | Read query | Form fields in addition to `formhash` |
| --- | --- | --- |
| `admincredit` | `uids` comma-delimited and `usernames` newline-delimited | `uids`, `credits[id]`, `opid`, optional `reason` and `notify` |
| `admingroup` | `uid` or `username` | `uid`, `groupid`, `expiry`, `opid`, reviewed `adminid`, `expgroupid`, `expadminid`, `extgroupids[index]`, `extexpiry[id]`, `reason` and `notify` when applicable |
| `adminreport` | `op=new` or `op=resolved`, optional `page` | `op=resolve` or `op=delete`, `ids[index]`, `opid`, optional served `credits[id]` and `msg[id]` for resolution |
| `adminban` | `uid` or `username` | `op=ban`, `uid`, `bannew`, `opid`, possible `banexpirynew`, `reason`, `clear[index]`. For an authorized cleanup batch use `op=clear`, `uid` and the served `cursor`. A newly read pending cleanup starts at `0-0`. |

Read successful responses from the current actor. A cleanup response has a separate `target_uid` and requires `done=1` with `remaining=0` to confirm completion. Keep a refused or incomplete result distinct from an acknowledged effect. Inspect the relevant state after a lost response.

## Direct curl

Use a private directory and a private cookie jar. Set `FORUM_ORIGIN`, `FORUM_COOKIE_JAR`, `ACTION`, `METHOD` and a new `RESPONSE_FILE`. For a token-bearing call provide `ADMIN_HEADER_FILE` containing the single `X-Tsdmapp-Admin` header line. Leave it unset for the status lookup, first entry and login. For POST, set `APPROVED_EFFECT` to the specific `INTENT` after reviewing the permission and targets. Put the exact form encoding in a new private `ADMIN_FORM_FILE`. These paths keep the token and credentials out of command arguments and output. Remove the files when done. `READ_QUERY` is an optional encoded query for the inspected GET, without a leading `&`. Never put credentials in it.

```sh
case "$ACTION" in status|admin|admincredit|admingroup|adminreport|adminban) ;; *) exit 2 ;; esac
url="$FORUM_ORIGIN/plugin.php?id=tsdmapp%3Aapi&action=$ACTION"
case "$ACTION" in
  status) unset ADMIN_HEADER_FILE ;;
  admin) ;;
  *) [ -n "${ADMIN_HEADER_FILE-}" ] || exit 2 ;;
esac
case "$METHOD:$ACTION:${INTENT-}" in
  GET:*) [ -z "${READ_QUERY-}" ] || url="$url&$READ_QUERY" ;;
  POST:admin:login|POST:admin:logout|POST:admincredit:reward|POST:admingroup:group|POST:adminreport:resolve|POST:adminreport:delete|POST:adminban:ban|POST:adminban:clear)
    [ "${APPROVED_EFFECT-}" = "$INTENT" ] || exit 0
    [ -n "${ADMIN_FORM_FILE-}" ] || exit 2
    case "$INTENT" in
      login) [ -z "${ADMIN_HEADER_FILE-}" ] || exit 2 ;;
      logout) [ -n "${ADMIN_HEADER_FILE-}" ] || exit 2 ;;
    esac ;;
  *) exit 2 ;;
esac
umask 077
(set -C; : > "$RESPONSE_FILE") || exit 2
set -- --disable --silent --show-error --max-time 20 --cookie "$FORUM_COOKIE_JAR" \
  --include --output "$RESPONSE_FILE"
if [ -n "${ADMIN_HEADER_FILE-}" ]; then set -- "$@" --header "@$ADMIN_HEADER_FILE"; fi
if [ "$METHOD" = POST ]; then
  set -- "$@" --header 'Content-Type: application/x-www-form-urlencoded' --data-binary "@$ADMIN_FORM_FILE"
fi
curl "$@" -- "$url"
```

Read the response file privately. Enter the returned token into the private header file for the same actor and remove it on logout or expiry. After an ambiguous submission, consult the relevant read endpoint before deciding how to proceed.
