import { numericId } from "../notice-transport.js";
import { unsupportedV4 } from "../v4-selection.js";
import { operationURL, unwrap } from "../account-forms.js";
import { positive, record } from "../discovery/shared.js";
import {
  attr,
  byId,
  controlDisabled,
  descendants,
  documentFrom,
  hiddenInMarkup,
  label,
  text,
  type Element,
  type Node,
} from "../html.js";
import { documentScripts } from "./native.js";
import { readAccount } from "../structured-read.js";
import type { HostResponse } from "../../index.js";
import type {
  NativeSpaceClientOptions,
  PreparedSpaceWrite,
  PrepareSpaceWrite,
  SpaceClientOptions,
  SpaceCommand,
  SpaceEffect,
  SpacePage,
  SpacePreparation,
  SpaceRead,
  SpaceReadIntent,
} from "./model.js";
import { forumURL, spaceRoute, type SpaceRoute } from "./routes.js";
import { flag, str } from "./structured.js";

type Fields = Record<string, unknown>;
type Identify = (doc: Node, base: string) => ReturnType<typeof readAccount>;
export interface SpaceObservation {
  payload: Fields | null;
  doc: Node | null;
  route: SpaceRoute;
}
type Plan = {
  ac: string;
  submit?: URL;
  query?: Record<string, string>;
  fields: Record<string, string>;
  key: string;
  success: string;
  target: string | null;
  receiptFields?: Record<string, string>;
  nativeBlogPrivacy?: string | null;
  statusPublication?: { url: string; previousIds: Set<string> };
  statusRemoval?: { url: string; actorUrl: string; id: string; reply: boolean };
};
const formHash = (value: unknown) =>
  typeof value === "string" && /^[a-z0-9]{8}$/i.test(value) ? value : null;
const field = (node: Node, name: string) =>
  descendants(
    node,
    (item) => attr(item, "name") === name && !controlDisabled(item),
  );
const can = (value: unknown) => record(value) !== null || flag(value);
const validId = (value: unknown) =>
  typeof value === "string" && Boolean(positive(value));
const textInput = (value: unknown, max = Infinity) =>
  typeof value === "string" &&
  value.trim().length > 0 &&
  [...value.trim()].length <= max;

const lists = {
  statuses: "doings",
  "status-replies": "comments",
  timeline: "feeds",
  following: "users",
  followers: "users",
  wall: "comments",
  greetings: "pokes",
} as const;
function sourceRow(
  page: SpacePage,
  observation: SpaceObservation,
  id: string,
) {
  const key = lists[page.view as keyof typeof lists];
  const rows = observation.payload?.[key];
  const idKey =
    page.view === "statuses"
      ? "doid"
      : page.view === "status-replies"
        ? "id"
        : page.view === "timeline"
          ? "feedid"
          : page.view === "wall"
            ? "cid"
            : "uid";
  return Array.isArray(rows)
    ? rows.map(record).find((item) => positive(item?.[idKey]) === id)
    : undefined;
}
function nativeAction(
  observed: SpaceObservation,
  ac: string,
  op: string,
  keys: Record<string, string>,
  selector?: string,
) {
  if (!observed.doc) return false;
  return descendants(
    observed.doc,
    (item) =>
      item.tagName === "a" && (!selector || attr(item, "id") === selector),
  ).some((item) => {
    const raw = attr(item, "href");
    const url = raw && forumURL(raw, observed.route.url.origin);
    return (
      url &&
      url.pathname === "/home.php" &&
      url.searchParams.get("mod") === "spacecp" &&
      url.searchParams.get("ac") === ac &&
      url.searchParams.get("op") === op &&
      Object.entries(keys).every(
        ([key, value]) => url.searchParams.get(key) === value,
      )
    );
  });
}

function observedHash(doc: Node, base: string): string | null {
  const input = field(doc, "formhash")[0];
  if (input) return formHash(attr(input, "value"));
  for (const link of descendants(doc, (node) => node.tagName === "a")) {
    const href = attr(link, "href");
    const url = href && forumURL(href, base);
    if (
      url &&
      url.pathname === "/member.php" &&
      url.searchParams.get("mod") === "logging" &&
      url.searchParams.get("action") === "logout"
    ) {
      const token = formHash(url.searchParams.get("formhash"));
      if (token) return token;
    }
  }
  return formHash(
    /\bformhash\s*=\s*['"]([a-z0-9]{8})['"]/i.exec(documentScripts(doc))?.[1],
  );
}

function sourceFor(
  input: PrepareSpaceWrite,
  base: string,
): SpaceRoute | null {
  if (!input.source) return null;
  const route = spaceRoute(input.source, base);
  if (!route) return null;
  const c = input.command;
  const params = route.url.searchParams;
  switch (c.action) {
    case "post-status":
      return route.view === "statuses" ? route : null;
    case "reply-status":
      return route.view === "status-replies" &&
        params.get("doid") === c.statusId
        ? route
        : null;
    case "delete-status":
      return c.replyId
        ? route.view === "status-replies" && params.get("doid") === c.statusId
          ? route
          : null
        : route.view === "statuses"
          ? route
          : null;
    case "post-wall":
      return route.view === "wall" &&
        (route.owner ?? input.accountId) === c.memberId
        ? route
        : null;
    case "reply-wall":
      return route.view === "wall" &&
        (route.owner ?? input.accountId) === input.accountId
        ? route
        : null;
    case "delete-wall":
      return route.view === "wall" ? route : null;
    case "ignore-greeting":
    case "ignore-all-greetings":
      return route.view === "greetings" ? route : null;
    case "follow":
      return route.view === "following" &&
        route.owner === c.memberId &&
        c.memberId !== input.accountId
        ? route
        : null;
    case "unfollow":
    case "rename-follow":
      return route.view === "following" &&
        (route.owner ?? input.accountId) === input.accountId &&
        c.memberId !== input.accountId
        ? route
        : null;
    case "relay":
    case "delete-feed":
      return route.view === "timeline" ? route : null;
    default:
      return null;
  }
}

function planFor(
  c: SpaceCommand,
  page: SpacePage,
  observed: SpaceObservation,
  accountId: string,
): Plan | null {
  const payload = observed.payload;
  const doc = observed.doc;
  const target =
    "statusId" in c
      ? (c.replyId ?? c.statusId)
      : "commentId" in c
        ? c.commentId
        : "feedId" in c
          ? c.feedId
          : "memberId" in c
            ? c.memberId
            : null;
  const row = target ? sourceRow(page, observed, target) : undefined;
  const displayed = page.entries.find((item) => item.id === target);
  const post = (
    ac: string,
    key: string,
    fields: Plan["fields"],
    query?: Plan["query"],
    success = "do_success",
  ): Plan => ({
    ac,
    key,
    fields,
    ...(query ? { query } : {}),
    success,
    target,
  });
  const remove = { deletesubmit: "true" };
  switch (c.action) {
    case "post-status":
      return (can(payload?.post) || (doc && byId(doc, "mood_addform"))) &&
        textInput(c.message, 200)
        ? post("doing", "doing", {
            addsubmit: "true",
            message: c.message.trim(),
          })
        : null;
    case "reply-status": {
      const allowed = c.replyId
        ? displayed &&
          (can(row?.reply) ||
            (doc &&
              descendants(
                doc,
                (node) => attr(node, "id") === `comment_${c.replyId}_li`,
              ).some(
                (item) =>
                  descendants(item, (link) =>
                    /^docomment_form\(/.test(attr(link, "onclick")),
                  ).length,
              )))
        : can(payload?.reply) ||
          (doc && field(doc, "commentsubmit").length > 0);
      return allowed && textInput(c.message, 200)
        ? post(
            "doing",
            `doing_${c.statusId}`,
            { commentsubmit: "true", message: c.message.trim() },
            { op: "comment", doid: c.statusId, docid: c.replyId ?? "0" },
          )
        : null;
    }
    case "delete-status": {
      const keys = {
        doid: c.statusId,
        ...(c.replyId ? { docid: c.replyId } : {}),
      };
      const allowed =
        displayed &&
        (can(row?.delete) ||
          flag(row?.can_delete) ||
          nativeAction(observed, "doing", "delete", keys));
      return allowed
        ? post(
            "doing",
            `doinghk_${c.statusId}${c.replyId ? "_" + c.replyId : ""}`,
            remove,
            { op: "delete", ...keys },
          )
        : null;
    }
    case "post-wall": {
      const fields = record(record(payload?.post)?.fields);
      const structured =
        can(payload?.post) &&
        (!fields || !("id" in fields) || positive(fields.id) === c.memberId);
      return (structured ||
        (doc && byId(doc, `quickcommentform_${c.memberId}`))) &&
        textInput(c.message)
        ? post("comment", `qcwall_${c.memberId}`, {
            id: c.memberId,
            idtype: "uid",
            commentsubmit: "true",
            quickcomment: "true",
            message: c.message.trim(),
          })
        : null;
    }
    case "reply-wall": {
      const author = displayed?.author?.id;
      const fields = record(record(row?.reply)?.fields);
      const allowed =
        (can(row?.reply) &&
          (!fields?.id || positive(fields.id) === author) &&
          (!fields?.cid || positive(fields.cid) === c.commentId)) ||
        nativeAction(
          observed,
          "comment",
          "reply",
          { cid: c.commentId },
          `c_${c.commentId}_reply`,
        );
      return author && author !== accountId && allowed && textInput(c.message)
        ? post(
            "comment",
            `replycommenthk_${c.commentId}`,
            {
              id: author,
              idtype: "uid",
              commentsubmit: "true",
              cid: c.commentId,
              message: c.message.trim(),
            },
            undefined,
            "note_wall_reply_success",
          )
        : null;
    }
    case "delete-wall":
      return displayed &&
        (can(row?.delete) ||
          flag(row?.can_delete) ||
          nativeAction(
            observed,
            "comment",
            "delete",
            { cid: c.commentId },
            `c_${c.commentId}_delete`,
          ))
        ? post("comment", `delcommenthk_${c.commentId}`, remove, {
            op: "delete",
            cid: c.commentId,
          })
        : null;
    case "ignore-greeting":
      return displayed &&
        (can(row?.ignore) ||
          nativeAction(observed, "poke", "ignore", { uid: c.memberId }))
        ? post(
            "poke",
            "pokeignore",
            { ignoresubmit: "true", from: "" },
            { op: "ignore", uid: c.memberId },
            "has_been_hailed_overlooked",
          )
        : null;
    case "ignore-all-greetings":
      return can(payload?.ignore_all) ||
        nativeAction(observed, "poke", "ignore", {}, "a_poke")
        ? post(
            "poke",
            "allignore",
            { ignoresubmit: "true", from: "" },
            { op: "ignore" },
            "has_been_hailed_overlooked",
          )
        : null;
    case "follow":
      return page.owner?.id === c.memberId
        ? post(
            "follow",
            "followmod",
            {},
            { op: "add", fuid: c.memberId },
            "follow_add_succeed",
          )
        : null;
    case "unfollow":
      return displayed &&
        (row?.unfollow_url ||
          nativeAction(observed, "follow", "del", { fuid: c.memberId }))
        ? post(
            "follow",
            "followmod",
            {},
            { op: "del", fuid: c.memberId },
            "follow_cancel_succeed",
          )
        : null;
    case "rename-follow":
      return displayed &&
        (row?.note_url ||
          nativeAction(observed, "follow", "bkname", { fuid: c.memberId })) &&
        typeof c.name === "string"
        ? post(
            "follow",
            `fbkname_${c.memberId}`,
            { editbkname: "true", bkname: c.name.trim() },
            { op: "bkname", fuid: c.memberId },
            "follow_remark_succeed",
          )
        : null;
    case "relay": {
      const thread = record(row?.thread);
      const link = displayed?.links.find((item) => item.relation === "relay");
      const advertised = link && forumURL(link.url, observed.route.url.origin);
      const tid = positive(
        thread?.tid ?? (advertised ? advertised.searchParams.get("tid") : null),
      );
      return advertised &&
        advertised.pathname === "/home.php" &&
        advertised.searchParams.get("mod") === "spacecp" &&
        advertised.searchParams.get("ac") === "follow" &&
        advertised.searchParams.get("op") === "relay" &&
        advertised.searchParams.get("tid") === tid &&
        advertised.searchParams.get("feedid") === c.feedId &&
        tid &&
        typeof c.reply === "boolean" &&
        typeof c.note === "string" &&
        Buffer.byteLength(c.note.trim()) <= 140
        ? post(
            "follow",
            `qrelay_${tid}`,
            {
              relaysubmit: "true",
              tid,
              note: c.note.trim(),
              ...(c.reply ? { addnewreply: "1" } : {}),
            },
            { op: "relay", tid },
            "relay_feed_success",
          )
        : null;
    }
    case "delete-feed":
      return displayed &&
        (can(row?.delete) ||
          nativeAction(observed, "follow", "delete", { feedid: c.feedId }))
        ? post("follow", `c_delete_${c.feedId}`, remove, {
            op: "delete",
            feedid: c.feedId,
          })
        : null;
    default:
      return null;
  }
}

function documentForm(
  doc: Node,
  destination: URL,
  submit: string,
): Element | null {
  const forms = descendants(
    doc,
    (node) =>
      node.tagName === "form" &&
      attr(node, "method").toLowerCase() === "post" &&
      field(node, submit).some((item) => attr(item, "value") === "true"),
  );
  const matches = forms.filter((node) => {
    const action = forumURL(attr(node, "action"), destination.origin);
    return (
      action?.pathname === destination.pathname &&
      [...destination.searchParams].every(
        ([key, value]) =>
          action.searchParams.getAll(key).length === 1 &&
          action.searchParams.get(key) === value,
      ) &&
      [...action.searchParams.keys()].every(
        (key) =>
          destination.searchParams.has(key) ||
          ["handlekey", "inajax"].includes(key),
      )
    );
  });
  return matches.length === 1 ? matches[0]! : null;
}

function statusPublishPlan(
  observed: SpaceObservation,
  page: SpacePage,
  message: string,
) {
  const form = observed.doc && byId(observed.doc, "mood_addform");
  if (!form || form.tagName !== "form" || hiddenInMarkup(form) ||
    attr(form, "method").toLowerCase() !== "post" || !textInput(message, 200))
    return null;
  const source = observed.route.url;
  const submit = operationURL(attr(form, "action"), source, "/home.php", {
    mod: "spacecp", ac: "doing",
  });
  if (!submit || [...submit.searchParams.keys()].some(key => !["mod", "ac", "view"].includes(key)))
    return null;
  const value = (name: string) => {
    const [control, extra] = field(form, name);
    return control && !extra && control.tagName === "input"
      ? attr(control, "value") : null;
  };
  const [editor, duplicate] = field(form, "message");
  const token = formHash(value("formhash"));
  const refer = value("refer");
  const topicid = value("topicid");
  if (!token || !editor || duplicate || editor.tagName !== "textarea" ||
    value("addsubmit") !== "true" || value("videoposter") !== "" ||
    !refer || !forumURL(refer, source.origin) || !["", "0"].includes(topicid ?? "-") ||
    field(form, "id").length || field(form, "type").length) return null;
  const plan: Plan = {
    ac: "doing", submit, key: "", success: "do_success", target: null,
    fields: { addsubmit: "true", message: message.trim(), refer, topicid: topicid!, videoposter: "" },
    statusPublication: {
      url: page.url, previousIds: new Set(page.entries.map(row => row.id)),
    },
  };
  return { plan, token };
}

function followOffer(
  observed: SpaceObservation,
  page: SpacePage,
  memberId: string,
  op: "add" | "del" | "bkname",
): URL | null {
  if (!observed.doc) return null;
  const header = op === "add" ? byId(observed.doc, "uhd") : null;
  const root = header
    ? (byId(header, "unfollowflag") ?? header)
    : op !== "add"
      ? byId(observed.doc, "ct")
      : null;
  if (!root || /(?:^|;)\s*display\s*:\s*none\b/i.test(attr(root, "style")))
    return null;
  if (
    op === "add"
      ? page.owner?.id !== memberId
      : !page.entries.some((row) => row.id === memberId)
  )
    return null;
  const offers = descendants(root, (node) => {
    const id = attr(node, "id");
    const matches =
      op === "bkname"
        ? id === `fbkname_${memberId}`
        : id === `a_followmod_${memberId}` || id === "followmod";
    return node.tagName === "a" && matches;
  }).flatMap((node) => {
    const url = operationURL(attr(node, "href"), observed.route.url, "/home.php", {
      mod: "spacecp",
      ac: "follow",
      op,
      fuid: memberId,
    });
    if (!url) return [];
    const fields = ["mod", "ac", "op", "fuid", ...(op === "bkname" ? ["handlekey"] : ["hash", "from"])];
    if ([...url.searchParams.keys()].some((key) => !fields.includes(key)))
      return [];
    return [url];
  });
  return offers.length === 1 ? offers[0]! : null;
}

type WallCommand = Extract<SpaceCommand, { action: "post-wall" | "reply-wall" | "delete-wall" }>;

function nativeWallPlan(command: WallCommand, owner: string): Plan | null {
  if (command.action === "delete-wall") {
    return {
      ac: "comment", key: `delcommenthk_${command.commentId}`, success: "do_success",
      fields: { deletesubmit: "true" }, target: command.commentId,
    };
  }
  if (!textInput(command.message)) return null;
  const reply = command.action === "reply-wall";
  return {
    ac: "comment", key: reply ? `replycommenthk_${command.commentId}` : `qcwall_${owner}`,
    success: reply ? "note_wall_reply_success" : "do_success",
    // Discuz finds the original comment on this wall before routing the
    // quoted reply to its author.
    fields: {
      id: owner, idtype: "uid", commentsubmit: "true", message: command.message.trim(),
      ...(reply ? { cid: command.commentId } : { quickcomment: "true" }),
    },
    target: reply ? command.commentId : owner,
  };
}

function nativeWallOffer(observed: SpaceObservation, plan: Plan, op: "reply" | "delete"): URL | null {
  const root = observed.doc && byId(observed.doc, `comment_${plan.target}_li`);
  if (!root || hiddenInMarkup(root) || root.tagName !== "dl") return null;
  const [link, extra] = descendants(root,
    (node) => node.tagName === "a" && attr(node, "id") === `c_${plan.target}_${op}`,
  );
  if (!link || extra || hiddenInMarkup(link)) return null;
  const offer = operationURL(attr(link, "href"), observed.route.url, "/home.php", {
    mod: "spacecp", ac: "comment", op, cid: plan.target!, handlekey: plan.key,
  });
  if (!offer) return null;
  const params = offer.searchParams;
  if (params.size === 5 || (op === "reply" && params.size === 6 && params.get("feedid") === "")) return offer;
  return null;
}

function nativeWallForm(doc: Node, source: URL, plan: Plan) {
  const remove = plan.fields.deletesubmit === "true";
  const reply = Boolean(plan.fields.cid);
  const submitField = remove ? "deletesubmit" : "commentsubmit";
  const query = {
    mod: "spacecp", ac: "comment", ...(remove ? { op: "delete", cid: plan.target! } : {}),
  };
  const action = new URL("/home.php", source);
  action.search = new URLSearchParams(query).toString();
  const form = documentForm(doc, action, submitField);
  if (!form || hiddenInMarkup(form)) return null;
  const offered = operationURL(attr(form, "action"), action, action.pathname, query);
  if (offered?.searchParams.size !== Object.keys(query).length) return null;
  const id = attr(form, "id");
  const formName = remove ? "deletecommentform" : reply ? "replycommentform" : "quickcommentform";
  if (id !== `${formName}_${plan.target}` && !(reply && id === "replycommentform_")) return null;

  const hidden = (name: string) => {
    const [control, extra] = field(form, name);
    return control && !extra && control.tagName === "input" && attr(control, "type") === "hidden"
      ? attr(control, "value") : null;
  };
  const token = formHash(hidden("formhash"));
  const referer = hidden("referer");
  const { message, ...fields } = plan.fields;
  if (!token || !referer || !forumURL(referer, source.origin) || hidden("handlekey") !== plan.key ||
    Object.entries(fields).some(([name, value]) => hidden(name) !== value) ||
    (!reply && field(form, "cid").length) || (reply && field(form, "quickcomment").length)) return null;

  const [button, extraButton] = field(form, remove ? "deletesubmitbtn" : "commentsubmit_btn");
  if (!button || extraButton || button.tagName !== "button" || hiddenInMarkup(button) ||
    attr(button, "type") !== "submit" || attr(button, "value") !== "true") return null;
  if (!remove) {
    const [area, extraArea] = field(form, "message");
    if (!area || extraArea || area.tagName !== "textarea" || hiddenInMarkup(area) ||
      area.attrs.some(({ name }) => name === "readonly")) return null;
  }
  offered.searchParams.set("inajax", "1");
  return { plan: { ...plan, submit: offered, fields: { ...fields, ...(message !== undefined && { message }), referer } }, token };
}

function nativeIgnoreOffer(
  observed: SpaceObservation,
  page: SpacePage,
  memberId: string | null,
): URL | null {
  const root = observed.doc && byId(observed.doc, memberId ? `poke_${memberId}` : "ct");
  if (
    !root || hiddenInMarkup(root) ||
    (memberId && !page.entries.some((entry) => entry.id === memberId))
  ) return null;
  const id = memberId ? `a_p_i_${memberId}` : "a_poke";
  const [link, extra] = descendants(root,
    (item) => item.tagName === "a" && attr(item, "id") === id,
  );
  if (!link || extra || hiddenInMarkup(link)) return null;
  const query = {
    mod: "spacecp", ac: "poke", op: "ignore",
    ...(memberId ? { uid: memberId, handlekey: "pokeignore" } : {}),
  };
  const offer = operationURL(attr(link, "href"), observed.route.url, "/home.php", query);
  return offer?.searchParams.size === Object.keys(query).length ? offer : null;
}

function nativeWindowForm(
  doc: Node,
  destination: URL,
  plan: Plan,
  submitField: string,
) {
  const action = new URL(destination);
  const ignore = submitField === "ignoresubmit";
  const statusReply = submitField === "commentsubmit" && plan.ac === "doing";
  const statusDelete = submitField === "deletesubmit" && plan.ac === "doing";
  if (ignore) {
    action.searchParams.delete("handlekey");
    action.searchParams.set("uid", plan.target ?? "0");
  }
  const form = documentForm(doc, action, submitField);
  if (!form) return null;
  const input = (key: string, tag = "input") => {
    const controls = field(form, key);
    return controls.length === 1 && controls[0]!.tagName === tag
      ? controls[0]!
      : null;
  };
  const value = (key: string, tag?: string) => {
    const control = input(key, tag);
    return control ? attr(control, "value") : null;
  };
  const token = formHash(value("formhash"));
  const referer = value("referer");
  if (
    !token ||
    value("handlekey") !== plan.key ||
    (!statusReply && (!referer || !forumURL(referer, destination.origin))) ||
    value(submitField, statusDelete ? "button" : "input") !== "true"
  )
    return null;
  if (ignore) {
    const offered = operationURL(
      attr(form, "action"), action, action.pathname, Object.fromEntries(action.searchParams),
    );
    const button = input("ignoresubmit_btn", "button");
    const hiddenFields = ["formhash", "referer", "handlekey", "from", submitField].every((key) => {
      const control = input(key);
      return control && attr(control, "type") === "hidden";
    });
    if (
      offered?.searchParams.size !== action.searchParams.size || hiddenInMarkup(form) ||
      attr(form, "id") !== `friendform_${plan.target ?? "0"}` || value("from") !== "" ||
      !hiddenFields || !button || hiddenInMarkup(button) ||
      attr(button, "type") !== "submit" || attr(button, "value") !== "true"
    ) return null;
  }
  if (submitField === "editbkname" && !input("bkname")) return null;
  if (statusReply && !input("message", "textarea")) return null;
  if (statusDelete &&
    (attr(form, "id") !== `doingform_${action.searchParams.get("doid")}_${action.searchParams.get("docid")}` ||
      attr(input(submitField, "button")!, "type") !== "submit"))
    return null;
  if (submitField === "relaysubmit") {
    if (value("tid") !== plan.fields.tid || !input("note", "textarea"))
      return null;
    const reply = input("addnewreply");
    if (
      plan.fields.addnewreply === "1" &&
      (!reply || attr(reply, "type") !== "checkbox" || attr(reply, "value") !== "1")
    )
      return null;
  }
  action.searchParams.set("inajax", "1");
  return { plan: { ...plan, submit: action, fields: { ...plan.fields, ...(referer ? { referer } : {}) } }, token };
}

function greetingOffer(
  payload: Fields,
  destination: URL,
  command: Extract<
    SpaceCommand,
    { action: "send-greeting" | "reply-greeting" }
  >,
) {
  const operation = command.action === "reply-greeting" ? "reply" : "send";
  const submit = record(payload.submit);
  const fields = record(submit?.fields);
  const token = formHash(fields?.formhash);
  const key = str(fields?.handlekey);
  const referer = str(fields?.referer);
  const controls = record(payload.iconid);
  const url = operationURL(str(submit?.url) ?? "", destination, "/home.php", {
    mod: "spacecp",
    ac: "poke",
    op: operation,
    uid: command.memberId,
  });
  if (
    payload.ok !== 1 ||
    payload.type !== "form" ||
    payload.schema !== 17 ||
    payload.form !== "poke" ||
    payload.op !== operation ||
    numericId(payload.touid) !== command.memberId ||
    submit?.method !== "POST" ||
    submit.enctype !== "application/x-www-form-urlencoded" ||
    !url ||
    [...url.searchParams].some(
      ([name, value]) =>
        !destination.searchParams.has(name) &&
        !(name === "inajax" && value === "1"),
    ) ||
    !fields ||
    !token ||
    !key ||
    !/^[a-zA-Z0-9_]{1,128}$/.test(key) ||
    fields.pokesubmit !== "true" ||
    fields.from !== "" ||
    Object.keys(fields).some(
      (name) =>
        !["formhash", "handlekey", "pokesubmit", "from", "referer"].includes(
          name,
        ),
    ) ||
    (fields.referer !== undefined &&
      (!referer || !forumURL(referer, destination.origin))) ||
    (submit.lists !== undefined &&
      (!record(submit.lists) || Object.keys(record(submit.lists)!).length)) ||
    [payload.hook_fields, payload.unsupported].some(
      (value) =>
        value !== undefined && (!Array.isArray(value) || value.length),
    ) ||
    controls?.name !== "iconid" ||
    controls.type !== "radio" ||
    !Array.isArray(controls.choices) ||
    !controls.choices.some((value) => {
      const choice = record(value);
      return str(choice?.value) === command.iconId && !flag(choice?.disabled);
    }) ||
    record(payload.note)?.name !== "note" ||
    typeof command.note !== "string" ||
    [...command.note.trim()].length > 50
  )
    return null;
  url.searchParams.set("inajax", "1");
  url.searchParams.set("tsdmapp", "json");
  url.searchParams.set("tsdmv", "4");
  const plan: Plan = {
    ac: "poke",
    submit: url,
    fields: {
      ...(referer && { referer }),
      pokesubmit: "true",
      from: "",
      iconid: command.iconId,
      note: command.note.trim(),
    },
    key,
    success: "poke_success",
    target: command.memberId,
  };
  return { plan, token };
}

function blogPlan(
  c: Extract<SpaceCommand, { action: "publish-blog" }>,
  form: Element,
): Plan | null {
  const offered = (name: string, value: string) =>
    field(form, name).filter((node) => node.tagName === "select").flatMap((select) =>
      descendants(select, (option) => option.tagName === "option" &&
        !controlDisabled(option) && attr(option, "value") === value),
    )[0];
  const category = c.category ?? "0";
  const privacy = offered("friend", c.privacy);
  if (
    !textInput(c.subject, 255) ||
    !textInput(c.message) ||
    !privacy ||
    !["0", "1", "2", "3", "4"].includes(c.privacy) ||
    c.privacy === "2" ||
    (c.privacy === "4" && !textInput(c.password, 100)) ||
    (!c.newCategory && !offered("classid", category)) ||
    (c.newCategory && !textInput(c.newCategory, 100)) ||
    (c.systemCategory && !offered("catid", c.systemCategory)) ||
    !field(form, "subject").length ||
    !field(form, "message").length
  )
    return null;
  const ownerOnly = c.privacy === "3" ? label(privacy) : "";
  return {
    ac: "blog",
    // The public article has no privacy badge. The owner-only label comes from the stock form.
    ...(c.privacy === "0" ? { nativeBlogPrivacy: null } : ownerOnly ? { nativeBlogPrivacy: ownerOnly } : {}),
    key: "",
    target: null,
    success: "do_success",
    query: { blogid: "" },
    fields: {
      blogsubmit: "true",
      plaintext: "1",
      subject: c.subject.trim(),
      message: c.message
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replace(/\r\n?/g, "\n"),
      classid: c.newCategory ? `new:${c.newCategory.trim()}` : category,
      friend: c.privacy,
      tags: "",
      ...(c.privacy === "4" && c.password ? { password: c.password } : {}),
      ...(c.systemCategory ? { catid: c.systemCategory } : {}),
    },
  };
}

function nativeGreetingReceipt(
  response: HostResponse, doc: Node, url: URL, plan: Plan,
): boolean {
  if (
    !/^(?:text|application)\/xml\b/i.test(response.contentType) ||
    unwrap(response.body) === response.body
  ) return false;
  const [script, extra] = descendants(doc, (node) => node.tagName === "script");
  if (
    !script || extra || attr(script, "type") !== "text/javascript" ||
    attr(script, "reload") !== "1" || attr(script, "src")
  ) return false;
  const uid = plan.target ?? "0";
  const ignore = plan.fields.ignoresubmit === "true";
  if (!/^\w+$/.test(plan.key) || !/^\d+$/.test(uid)) return false;

  // Discuz chooses the callback from the forwarding URL. Ignore has no
  // forward and reports success through errorhandle plus the right dialog.
  const handler = `${ignore ? "error" : "succeed"}handle_${plan.key}`;
  const literal = String.raw`(?:[^'\\\r\n]|\\['"\\])*`;
  const forward = ignore ? "" : String.raw`'(?<forward>${literal})',\s*`;
  const username = ignore ? "" : `'username':'${literal}',`;
  const callback = new RegExp(
    String.raw`^\s*if\(typeof ${handler}=='function'\)\s*\{${handler}\(${forward}'(?<message>${literal})',\s*\{${username}'uid':'${uid}','from':''\}\);\}\s*` +
    String.raw`hideWindow\('${plan.key}'\);showDialog\('\k<message>',\s*'right', null, null, 0, null, null, null, null, (?:null|\d+), null\);\s*$`,
  );
  const result = callback.exec(script.childNodes.map(text).join(""));
  const href = result?.groups?.forward;
  return Boolean(result?.groups?.message &&
    (ignore || (href && forumURL(href.replaceAll("&amp;", "&"), url.origin))));
}

function nativeWallReceipt(response: HostResponse, doc: Node, url: URL, plan: Plan): boolean {
  if (!/^(?:text|application)\/xml\b/i.test(response.contentType) || unwrap(response.body) === response.body)
    return false;
  const [script, extra] = descendants(doc, (node) => node.tagName === "script");
  if (!script || extra || attr(script, "type") !== "text/javascript" || attr(script, "reload") !== "1" || attr(script, "src"))
    return false;

  const remove = plan.fields.deletesubmit === "true";
  const reply = Boolean(plan.fields.cid);
  if (!/^\w+$/.test(plan.key) || !plan.target || !/^\d+$/.test(plan.target)) return false;
  const handler = `succeedhandle_${plan.key}`;
  const literal = String.raw`(?:[^'\\\r\n]|\\['"\\])`;
  // Stock includes the recipient name only after resolving a quoted reply.
  const username = reply ? `'username':'${literal}+',` : "";
  const cid = remove ? plan.target : String.raw`[1-9]\d*`;
  const dialog = remove || reply
    ? String.raw`hideWindow\('${plan.key}'\);showDialog\('\k<message>',\s*'right', null, null, 0, null, null, null, null, (?:null|\d+), null\);`
    : "";
  const callback = new RegExp(
    String.raw`^\s*if\(typeof ${handler}=='function'\)\s*\{${handler}\('(?<forward>${literal}+)',\s*'(?<message>${literal}+)',\s*\{${username}'cid':'${cid}'\}\);\}\s*${dialog}\s*$`,
  );
  const forward = callback.exec(script.childNodes.map(text).join(""))?.groups?.forward;
  return Boolean(forward && forumURL(forward.replaceAll("&amp;", "&"), url.origin));
}

function nativeBlogDestination(response: HostResponse, source: URL, owner: string) {
  if (response.url !== source.href || response.redirect === "followed" || response.status !== 301)
    return null;
  const locations = Object.entries(response.headers ?? {}).filter(([name]) => name.toLowerCase() === "location");
  const value = locations.length === 1 ? locations[0]?.[1] : undefined;
  const location = typeof value === "string" ? value : value?.length === 1 ? value[0] : undefined;
  const url = location && forumURL(location, source.origin);
  if (!url || url.pathname !== "/home.php" || url.hash) return null;
  const p = url.searchParams;
  if ([...p.keys()].length !== 5 || p.get("quickforward") !== "1" ||
    p.get("mod") !== "space" || p.get("do") !== "blog" || p.get("uid") !== owner ||
    !positive(p.get("id"))) return null;
  p.delete("quickforward");
  return url;
}

function writeResult(
  response: HostResponse,
  url: URL,
  plan: Plan,
  prepared: PreparedSpaceWrite,
  json: (response: HostResponse) => Fields | null,
  identify: Identify,
  nativeOnly: boolean,
): SpaceEffect {
  if (response.redirect !== "none" || response.url !== url.href)
    return { kind: "uncertain" };
  const payload = json(response);
  const nativeGreeting = nativeOnly && plan.ac === "poke";
  const nativeWall = nativeOnly && plan.ac === "comment";
  const strictNative = nativeGreeting || nativeWall || (nativeOnly && plan.ac === "blog");
  const key = str(payload?.message_key);
  const message = str(payload?.message) ?? "";
  const viewer = readAccount(payload ?? {});
  if (viewer.kind === "member" && viewer.id !== prepared.accountId)
    return { kind: "uncertain" };
  if (response.status === 429) return { kind: "limited" };
  if (response.status === 401 || payload?.login === 1 || key === "to_login")
    return { kind: "login" };
  if (response.status === 403) return { kind: "refused" };
  if (response.status !== 200) return { kind: "uncertain" };
  if (!strictNative && payload?.type === "result" && payload.schema === 13) {
    const explicitGreetingSuccess =
      plan.ac === "poke" && key === plan.success && payload.handlekey === "";
    if (
      payload.kind === "handle" &&
      payload.handlekey !== plan.key &&
      !explicitGreetingSuccess
    )
      return { kind: "uncertain" };
    if (payload.ok === 0 || payload.alert === "error")
      return {
        kind: "refused",
        ...(key ? { messageKey: key } : {}),
        ...(message ? { message } : {}),
      };
    if (
      payload.ok === 1 &&
      key === plan.success &&
      ["message", "handle", "redirect"].includes(String(payload.kind)) &&
      viewer.kind === "member"
    ) {
      const destination =
        typeof payload.url === "string"
          ? spaceRoute(payload.url, url.origin)
          : null;
      const blog =
        destination?.view === "blog" &&
        (!destination.owner || destination.owner === prepared.accountId)
          ? destination.url.href
          : null;
      if (prepared.action === "publish-blog" && !blog)
        return { kind: "uncertain" };
      return {
        kind: "confirmed",
        action: prepared.action,
        messageKey: key,
        destination: prepared.action === "publish-blog" ? blog : null,
        savedName: str(record(payload.values)?.bkname),
      };
    }
  }
  const source = payload ? (str(payload.document) ?? "") : response.body;
  const native = documentFrom(unwrap(source));
  const nativeViewer = identify(native, url.href);
  if (nativeViewer.kind === "member" && nativeViewer.id !== prepared.accountId)
    return { kind: "uncertain" };
  const ownHandler =
    !strictNative && plan.key &&
    new RegExp(
      String.raw`^\s*(?:if\s*\(\s*typeof\s+(?:succeed|error)handle_${plan.key}\s*={2,3}\s*['"]function['"]\s*\)\s*\{\s*)?(succeed|error)handle_${plan.key}\s*\(\s*(['"])`,
    );
  const scripts = ownHandler
    ? descendants(native, (node) => node.tagName === "script")
        .map((node) => node.childNodes.map(text).join(""))
        .filter((script) => ownHandler.test(script))
    : [];
  const handler = ownHandler ? ownHandler.exec(scripts[0] ?? "")?.[1] : null;
  if (
    handler === "succeed" &&
    plan.receiptFields &&
    (scripts.length !== 1 ||
      Object.entries(plan.receiptFields).some(([field, expected]) =>
        !new RegExp(`['"]${field}['"]\\s*:\\s*['"]${expected}['"]`).test(scripts[0]!),
      ))
  )
    return { kind: "uncertain" };
  if (handler === "succeed" ||
    (nativeGreeting && !payload && nativeGreetingReceipt(response, native, url, plan)) ||
    (nativeWall && !payload && nativeWallReceipt(response, native, url, plan)))
    return {
      kind: "confirmed",
      action: prepared.action,
      messageKey: null,
      destination: null,
      savedName: null,
    };
  if (handler === "error" || source.trim() === "Access Denied")
    return { kind: "refused" };
  const notice = byId(native, "messagetext");
  if (
    byId(native, "messagelogin") ||
    (notice && /先登[录錄入]|sign in|log in/i.test(label(notice)))
  )
    return { kind: "login" };
  if (notice && /权限|權限|不存在|太快/.test(label(notice)))
    return { kind: "refused", message: label(notice) };
  return { kind: "uncertain" };
}

export function spaceEffects(
  options: SpaceClientOptions | NativeSpaceClientOptions,
  base: string,
  read: (
    destination: string,
    intent?: SpaceReadIntent,
    capture?: (value: SpaceObservation) => void,
  ) => Promise<SpaceRead>,
  json: (response: HostResponse) => Fields | null,
  identify: Identify,
  capability: (
    group: "forms",
    name: string,
    continuity: string,
    memberId: string,
  ) => Promise<{ kind: "session-changed" | "limited" | "legacy" | "v4" }>,
) {
  const nativeOnly = options.mode === "native";
  const prepared = new WeakMap<
    PreparedSpaceWrite,
    {
      plan: Plan;
      token: string;
      session: string;
      identity: PreparedSpaceWrite;
    }
  >();
  const failure = (
    kind:
      | "invalid"
      | "incomplete"
      | "login"
      | "permission"
      | "missing"
      | "limited"
      | "unavailable",
    url: string,
    message: string,
  ): SpacePreparation => ({ kind, url, message });
  function remember(
    plan: Plan,
    token: string,
    continuity: string,
    accountId: string,
    action: SpaceCommand["action"],
  ) {
    const identity: PreparedSpaceWrite = {
      kind: "prepared",
      action,
      accountId,
      targetId: plan.target,
    };
    const handle = Object.freeze({ ...identity });
    prepared.set(handle, { plan, token, session: continuity, identity });
    return handle;
  }
  async function loadWindowForm(
    destination: URL,
    plan: Plan,
    submitField: string,
    continuity: string,
    accountId: string,
    floating: boolean,
    windowParams?: Record<string, string>,
  ): Promise<{ plan: Plan; token: string } | SpacePreparation> {
    const formKind =
      plan.ac === "comment" ? "wall"
      : plan.ac === "poke" ? "greeting"
      : plan.ac === "doing" ? "status"
      : "follow";
    const url = new URL(destination);
    for (const [name, value] of Object.entries(windowParams ?? {}))
      url.searchParams.set(name, value);
    url.searchParams.set("handlekey", plan.key);
    url.searchParams.set("inajax", "1");
    if (floating) url.searchParams.set("infloat", "yes");
    const address = url.href;
    let response: HostResponse;
    try {
      response = await options.transport.request(address, {
        fresh: true,
        session: continuity,
        effect: false,
        method: "GET",
      });
    } catch {
      return options.session() === continuity
        ? failure("unavailable", address, `The host could not load the ${formKind} form.`)
        : { kind: "stale" };
    }
    if (options.session() !== continuity) return { kind: "stale" };
    if (response.status === 401)
      return failure("login", address, "Sign in through the forum.");
    if (response.status === 429)
      return failure("limited", address, "The forum is limiting requests.");
    if (response.status !== 200 || response.redirect !== "none" || response.url !== address)
      return failure("incomplete", address, `The forum did not return this ${formKind} form.`);
    const doc = documentFrom(unwrap(response.body));
    const viewer = identify(doc, address);
    if (viewer.kind === "guest" || byId(doc, "messagelogin"))
      return failure("login", address, "Sign in through the forum.");
    if (viewer.kind === "member" && viewer.id !== accountId) return { kind: "stale" };
    if (byId(doc, "seccode") || byId(doc, "secqaa"))
      return {
        kind: "document-navigation", url: address, destination: address,
        message: `Open the ${formKind} form to complete the forum challenge.`,
      };
    const form = plan.ac === "comment" ? nativeWallForm(doc, destination, plan) :
      nativeWindowForm(doc, destination, plan, submitField);
    return form ?? failure("incomplete", address, `The forum did not offer this ${formKind} form.`);
  }
  return {
    async prepare(request: PrepareSpaceWrite): Promise<SpacePreparation> {
      const input = { ...request, command: { ...request.command } };
      const { accountId, command } = input;
      const continuity = options.session();
      const source = input.source ?? base;
      const identifierKeys = [
        "memberId",
        "statusId",
        "replyId",
        "commentId",
        "feedId",
      ] as const;
      if (
        !validId(accountId) ||
        identifierKeys.some(
          (key) =>
            key in command &&
            !validId((command as Record<string, unknown>)[key]),
        )
      )
        return failure(
          "invalid",
          source,
          "Invalid account or space identifier.",
        );
      if (!continuity) return { kind: "stale" };
      let plan: Plan | null;
      let token: string | null;
      if (
        command.action === "publish-blog" ||
        command.action === "send-greeting" ||
        command.action === "reply-greeting"
      ) {
        if (
          input.source !== null ||
          ("memberId" in command && command.memberId === accountId)
        )
          return failure(
            "invalid",
            source,
            "The requested form scope is invalid.",
          );
        const blog = command.action === "publish-blog";
        const destination = new URL("/home.php", base);
        const operation =
          command.action === "reply-greeting" ? "reply" : "send";
        destination.search = new URLSearchParams({
          mod: "spacecp",
          ...(blog
            ? { ac: "blog" }
            : { ac: "poke", op: operation, uid: command.memberId }),
        }).toString();
        const formURL = destination.href;
        const handoff = (): SpacePreparation => ({
          kind: "document-navigation",
          url: formURL,
          destination: formURL,
          message: "Open this forum form in the original session.",
        });
        let structuredOffer: ReturnType<typeof greetingOffer> = null;
        if (!blog && !nativeOnly) {
          const status = await capability(
            "forms",
            "poke",
            continuity,
            accountId,
          );
          if (status.kind === "session-changed") return { kind: "stale" };
          if (status.kind === "limited")
            return failure(
              "limited",
              formURL,
              "The forum is limiting requests.",
            );
          if (status.kind === "v4") {
            const window = new URL(formURL);
            window.searchParams.set(
              "handlekey",
              operation === "reply"
                ? "pokereply"
                : `propokehk_${command.memberId}`,
            );
            for (const [key, value] of Object.entries({
              infloat: "yes",
              inajax: "1",
              tsdmapp: "json",
              tsdmv: "4",
              tsdmform: "1",
              nodoc: "1",
            }))
              window.searchParams.set(key, value);
            let response: HostResponse | undefined;
            try {
              response = await options.transport.request(window.href, {
                fresh: true,
                session: continuity,
                effect: false,
                method: "GET",
              });
            } catch {
              // The full page can still supply the form after an unavailable window.
            }
            if (options.session() !== continuity) return { kind: "stale" };
            if (response) {
              if (response.redirect === "opaque") return handoff();
              if (
                response.redirect !== "none" ||
                response.url !== window.href
              )
                return failure(
                  "invalid",
                  formURL,
                  "The returned form destination did not match.",
                );
              const payload = json(response);
              if (response.status === 429 || payload?.error === "busy")
                return failure(
                  "limited",
                  formURL,
                  "The forum is limiting requests.",
                );
              if (
                response.status === 401 ||
                payload?.login === 1 ||
                payload?.message_key === "to_login"
              )
                return failure(
                  "login",
                  formURL,
                  "Sign in through the forum.",
                );
              const viewer = numericId(payload?.uid);
              if (viewer !== null && viewer !== accountId)
                return { kind: "stale" };
              if (
                response.status === 403 ||
                (payload?.ok === 0 && !unsupportedV4(payload))
              )
                return failure(
                  "permission",
                  formURL,
                  str(payload?.message) || "The forum denied this form.",
                );
              if (response.status === 404)
                return failure(
                  "missing",
                  formURL,
                  "The forum form is missing.",
                );
              if (response.status === 200 && payload && viewer === accountId)
                structuredOffer = greetingOffer(
                  payload,
                  destination,
                  command,
                );
            }
          }
        }
        if (structuredOffer)
          return remember(
            structuredOffer.plan,
            structuredOffer.token,
            continuity,
            accountId,
            command.action,
          );
        let response: HostResponse;
        try {
          response = await options.transport.request(formURL, {
            fresh: true,
            session: continuity,
            effect: false,
            method: "GET",
          });
        } catch {
          return options.session() === continuity
            ? failure(
                "unavailable",
                formURL,
                "The host could not load the forum form.",
              )
            : { kind: "stale" };
        }
        if (options.session() !== continuity) return { kind: "stale" };
        if (response.redirect === "opaque") return handoff();
        if (response.redirect !== "none" || response.url !== formURL)
          return failure(
            "invalid",
            formURL,
            "The returned form destination did not match.",
          );
        if (response.status === 429)
          return failure(
            "limited",
            formURL,
            "The forum is limiting requests.",
          );
        if (response.status === 401)
          return failure("login", formURL, "Sign in through the forum.");
        if (response.status === 403)
          return failure(
            "permission",
            formURL,
            "The forum denied this form.",
          );
        if (response.status === 404)
          return failure("missing", formURL, "The forum form is missing.");
        if (response.status !== 200)
          return failure(
            "unavailable",
            formURL,
            "The forum could not load this form.",
          );
        const payload = json(response);
        const doc = documentFrom(
          unwrap(payload ? (str(payload.document) ?? "") : response.body),
        );
        if (
          byId(doc, "challenge-form") ||
          byId(doc, "seccode") ||
          byId(doc, "secqaa")
        )
          return handoff();
        const nativeViewer = identify(doc, formURL);
        const envelopeViewer = readAccount(payload ?? {});
        const viewer =
          envelopeViewer.kind === "unknown" ? nativeViewer : envelopeViewer;
        const notice = byId(doc, "messagetext");
        if (
          viewer.kind === "guest" ||
          nativeViewer.kind === "guest" ||
          payload?.login === 1 ||
          byId(doc, "messagelogin")
        )
          return failure("login", formURL, "Sign in through the forum.");
        if (notice || payload?.ok === 0)
          return failure(
            "permission",
            formURL,
            label(notice) ||
              str(payload?.message) ||
              "The forum denied this form.",
          );
        if (
          viewer.kind !== "member" ||
          viewer.id !== accountId ||
          (nativeViewer.kind === "member" && nativeViewer.id !== accountId)
        )
          return { kind: "stale" };
        if (blog) destination.searchParams.set("blogid", "");
        const form = documentForm(
          doc,
          destination,
          blog ? "blogsubmit" : "pokesubmit",
        );
        if (!form) return handoff();
        const hashes = field(form, "formhash");
        token =
          hashes.length === 1 ? formHash(attr(hashes[0]!, "value")) : null;
        if (blog) {
          if (command.privacy === "2") return handoff();
          plan = blogPlan(command, form);
        } else {
          const icon = field(form, "iconid").find(
            (item) =>
              attr(item, "type") === "radio" &&
              attr(item, "value") === command.iconId,
          );
          const note = command.note;
          plan =
            icon && typeof note === "string" && [...note.trim()].length <= 50
              ? {
                  ac: "poke",
                  query: { op: operation, uid: command.memberId },
                  fields: {
                    pokesubmit: "true",
                    iconid: command.iconId,
                    note: note.trim(),
                    from: "",
                  },
                  key:
                    operation === "reply"
                      ? "pokereply"
                      : `propokehk_${command.memberId}`,
                  success: "poke_success",
                  target: command.memberId,
                }
              : null;
        }
      } else {
        const route = sourceFor(input, base);
        if (!route)
          return failure(
            "invalid",
            source,
            "The operation requires a matching space page.",
          );
        let observation: SpaceObservation | undefined;
        const page = await read(route.url.href, { acknowledge: input.acknowledge === true }, (value) => {
          observation = value;
        });
        if (options.session() !== continuity) return { kind: "stale" };
        if (page.kind !== "page") return page;
        if (page.account.kind === "guest")
          return failure("login", source, "Sign in through the forum.");
        if (nativeOnly && (command.action === "reply-status" || command.action === "delete-status")) {
          if (!observation?.doc ||
            (page.account.kind === "member" && page.account.id !== accountId))
            return failure("incomplete", source, "The forum did not offer this status operation.");
          const detail = new URL("/home.php", base);
          detail.search = new URLSearchParams({
            mod: "space", do: "doing", view: "all", doid: command.statusId,
          }).toString();
          let full: SpaceObservation | undefined;
          const parent = await read(detail.href, undefined, captured => { full = captured; });
          if (options.session() !== continuity) return { kind: "stale" };
          if (parent.kind !== "page") return parent;
          if (parent.account.kind !== "member" || parent.account.id !== accountId)
            return { kind: "stale" };
          if (!parent.entries.some(row => row.id === command.statusId))
            return failure("incomplete", source, "The forum did not show the selected status.");
          const replyId = command.replyId ?? "0";
          const replyRow = command.replyId && byId(observation.doc, `comment_${replyId}_li`);
          if (command.action === "delete-status") {
            const target = command.replyId ?? command.statusId;
            if (!page.entries.some(row => row.id === target && !row.deleted))
              return failure("incomplete", source, "The forum did not show the selected status row.");
            const key = `doinghk_${command.statusId}${command.replyId ? `_${replyId}` : ""}`;
            const root = command.replyId ? replyRow : observation.doc;
            const links = root ? descendants(root, node => node.tagName === "a" && !hiddenInMarkup(node)) : [];
            const fields = { mod: "spacecp", ac: "doing", op: "delete", doid: command.statusId };
            const offers = links.flatMap(node => {
              const action = operationURL(attr(node, "href"), route.url, "/home.php", {
                ...fields, handlekey: key, ...(command.replyId ? { docid: replyId } : {}),
              });
              return action && action.searchParams.size === (command.replyId ? 6 : 5) ? [action] : [];
            });
            if (offers.length !== 1)
              return failure("incomplete", source, "The forum did not offer this status deletion.");
            const destination = new URL(offers[0]!);
            destination.searchParams.delete("handlekey");
            destination.searchParams.set("docid", replyId);
            const opened = await loadWindowForm(destination, {
              ac: "doing", key, success: "doing_delete_success", target,
              fields: { deletesubmit: "true" },
              statusRemoval: {
                url: command.replyId ? page.url : detail.href,
                actorUrl: detail.href, id: target, reply: Boolean(command.replyId),
              },
            }, "deletesubmit", continuity, accountId, true);
            if ("kind" in opened) return opened;
            return remember(opened.plan, opened.token, continuity, accountId, command.action);
          }
          const statusButton = full?.doc && descendants(full.doc, node =>
            node.tagName === "a" && attr(node, "data-doid") === command.statusId &&
            !hiddenInMarkup(node) && attr(node, "onclick").startsWith(`docomment_get(${command.statusId},`),
          )[0];
          const replyButton = replyRow && descendants(replyRow, node =>
            node.tagName === "a" && !hiddenInMarkup(node) &&
            new RegExp(`^docomment_form\\(\\s*${command.statusId}\\s*,\\s*${replyId}\\s*,`).test(attr(node, "onclick")),
          )[0];
          const key = statusButton && attr(statusButton, "data-key");
          if (!key || !/^[a-zA-Z0-9_]{1,40}$/.test(key) || !textInput(command.message, 200) ||
            (command.replyId && (!replyButton || !page.entries.some(entry => entry.id === replyId && entry.author && !entry.deleted))))
            return failure("incomplete", source, "The forum did not offer this status reply.");
          const destination = new URL("/home.php", base);
          destination.search = new URLSearchParams({
            mod: "spacecp", ac: "doing", op: "comment", doid: command.statusId, docid: replyId,
          }).toString();
          const opened = await loadWindowForm(destination, {
            ac: "doing", key: `msg_${replyId}`, success: "do_success", target: command.replyId ?? command.statusId,
            fields: { commentsubmit: "true", message: command.message.trim() },
            receiptFields: { doid: command.statusId },
          }, "commentsubmit", continuity, accountId, false, { op: "docomment", key });
          if ("kind" in opened) return opened;
          return remember(opened.plan, opened.token, continuity, accountId, command.action);
        }
        if (
          page.account.kind === "unknown" &&
          observation?.doc &&
          ["status-replies", "timeline"].includes(page.view)
        ) {
          const destination = new URL("/home.php", base);
          if (page.view === "status-replies") {
            destination.search = new URLSearchParams({
              mod: "space",
              do: "doing",
              doid: route.url.searchParams.get("doid")!,
            }).toString();
          } else {
            destination.search = new URLSearchParams({
              mod: "follow",
              ...(route.owner
                ? { uid: route.owner, do: "view" }
                : { view: route.scope ?? "follow" }),
            }).toString();
          }
          return {
            kind: "document-navigation",
            url: page.url,
            destination: destination.href,
            message:
              "Open the full forum page to continue in the original account.",
          };
        }
        if (
          page.account.kind !== "member" ||
          page.account.id !== accountId ||
          !observation
        )
          return { kind: "stale" };
        const { payload, doc } = observation;
        if (nativeOnly && command.action === "post-status") {
          const own = new URL("/home.php", base);
          own.search = new URLSearchParams({ mod: "space", do: "doing", uid: accountId, view: "me" }).toString();
          const before = page.url === own.href ? page : await read(own.href);
          if (options.session() !== continuity) return { kind: "stale" };
          if (before.kind !== "page") return before;
          if (before.account.kind !== "member" || before.account.id !== accountId)
            return { kind: "stale" };
          const post = statusPublishPlan(observation, before, command.message);
          plan = post?.plan ?? null;
          token = post?.token ?? null;
        } else if (nativeOnly && (command.action === "post-wall" || command.action === "reply-wall" || command.action === "delete-wall")) {
          const wallPlan = nativeWallPlan(command, route.owner ?? accountId);
          const incomplete = () => failure("incomplete", source, "The forum did not offer this wall operation.");
          if (!wallPlan || !doc) return incomplete();
          if (command.action === "post-wall") {
            const opened = nativeWallForm(doc, route.url, wallPlan);
            if (!opened) return incomplete();
            ({ plan, token } = opened);
          } else {
            const row = page.entries.find((entry) => entry.id === command.commentId);
            const reply = command.action === "reply-wall";
            if (!row || (reply && (!row.author?.id || row.author.id === accountId))) return incomplete();
            const offer = nativeWallOffer(observation, wallPlan, reply ? "reply" : "delete");
            if (!offer) return incomplete();
            const opened = await loadWindowForm(offer, wallPlan, reply ? "commentsubmit" : "deletesubmit", continuity, accountId, true);
            if ("kind" in opened) return opened;
            ({ plan, token } = opened);
          }
        } else if (nativeOnly && (command.action === "ignore-greeting" || command.action === "ignore-all-greetings")) {
          const target = command.action === "ignore-greeting" ? command.memberId : null;
          const offer = nativeIgnoreOffer(observation, page, target);
          if (!offer)
            return failure("incomplete", source, "The forum did not offer this greeting control.");
          const opened = await loadWindowForm(offer, {
            ac: "poke", key: target ? "pokeignore" : "allignore", success: "has_been_hailed_overlooked",
            target, fields: { ignoresubmit: "true", from: "" },
          }, "ignoresubmit", continuity, accountId, true);
          if ("kind" in opened) return opened;
          ({ plan, token } = opened);
        } else if (nativeOnly &&
          (command.action === "follow" || command.action === "unfollow" || command.action === "rename-follow")) {
          const op = command.action === "follow" ? "add" : command.action === "unfollow" ? "del" : "bkname";
          const offer = followOffer(observation, page, command.memberId, op);
          if (!offer)
            return failure("incomplete", source, "The forum did not offer this follow action.");
          if (command.action === "rename-follow") {
            if (typeof command.name !== "string" ||
              offer.searchParams.get("handlekey") !== `followbkame_${command.memberId}`)
              return failure("incomplete", source, "The forum did not offer this follow remark form.");
            offer.searchParams.delete("handlekey");
            const rename = await loadWindowForm(offer, {
              ac: "follow", key: `followbkame_${command.memberId}`, success: "follow_remark_succeed",
              target: command.memberId, fields: { editbkname: "true", bkname: command.name.trim() },
            }, "editbkname", continuity, accountId, true);
            if ("kind" in rename) return rename;
            ({ plan, token } = rename);
          } else {
            token = formHash(offer.searchParams.get("hash"));
            offer.searchParams.delete("hash");
            offer.searchParams.set("inajax", "1");
            plan = {
              ac: "follow", submit: offer, key: "followmod", fields: {},
              success: op === "add" ? "follow_add_succeed" : "follow_cancel_succeed",
              target: command.memberId, receiptFields: { fuid: command.memberId, type: op },
            };
          }
        } else {
          const nativeHash = doc && observedHash(doc, base);
          token = formHash(payload?.formhash ?? nativeHash);
          plan = planFor(command, page, observation, accountId);
          if (plan && nativeOnly &&
            (command.action === "relay" || command.action === "delete-feed")) {
            const relay = command.action === "relay";
            if (!relay &&
              !nativeAction(observation, "follow", "delete", { feedid: command.feedId }, `c_delete_${command.feedId}`))
              return failure("incomplete", source, "The forum did not offer this feed deletion form.");
            const destination = new URL("/home.php", base);
            destination.search = new URLSearchParams({ mod: "spacecp", ac: "follow", ...plan.query }).toString();
            const opened = await loadWindowForm(destination, {
              ...plan,
              key: relay ? `qrelay_${command.feedId}` : plan.key,
              receiptFields: relay ? { tid: plan.fields.tid! } : { feedid: command.feedId },
            }, relay ? "relaysubmit" : "deletesubmit", continuity, accountId, !relay, relay ? { feedid: command.feedId } : undefined);
            if ("kind" in opened) return opened;
            ({ plan, token } = opened);
          }
        }
      }
      if (!plan || !token)
        return failure(
          "incomplete",
          source,
          "The forum did not offer the requested operation for this target and input.",
        );
      return remember(plan, token, continuity, accountId, command.action);
    },
    async submit(
      handle: PreparedSpaceWrite,
      intent: { deliberate: boolean },
    ): Promise<SpaceEffect> {
      if (intent.deliberate !== true) return { kind: "invalid" };
      const record = prepared.get(handle);
      if (!record) return { kind: "stale" };
      prepared.delete(handle);
      if (options.session() !== record.session) return { kind: "stale" };
      const { plan, token, identity } = record;
      const url = plan.submit ?? new URL("/home.php", base);
      if (!plan.submit)
        url.search = new URLSearchParams({
          mod: "spacecp",
          ac: plan.ac,
          ...plan.query,
          ...(plan.ac === "blog" ? {} : { inajax: "1" }),
          ...(nativeOnly ? {} : { tsdmapp: "json" }),
        }).toString();
      const followHash =
        identity.action === "follow" ||
        (nativeOnly && identity.action === "unfollow");
      const body = new URLSearchParams({
        [followHash ? "hash" : "formhash"]: token,
        ...plan.fields,
        ...(plan.key ? { handlekey: plan.key } : {}),
      }).toString();
      try {
        const response = await options.transport.request(url.href, {
          fresh: true,
          session: record.session,
          method: "POST",
          effect: true,
          body,
        });
        if (options.session() !== record.session) return { kind: "uncertain" };
        if (nativeOnly && plan.nativeBlogPrivacy !== undefined && response.status === 301) {
          const destination = nativeBlogDestination(response, url, identity.accountId);
          if (!destination) return { kind: "uncertain" };
          const observed = await read(destination.href);
          if (options.session() !== record.session || observed.kind !== "page" || observed.view !== "blog" ||
            observed.account.kind !== "member" || observed.account.id !== identity.accountId)
            return { kind: "uncertain" };
          const article = observed.entries[0];
          if (!article || article.id !== destination.searchParams.get("id") ||
            article.author?.id !== identity.accountId || article.pending ||
            article.title !== plan.fields.subject!.replace(/\s+/g, " ") ||
            article.text !== label(documentFrom(plan.fields.message!)) ||
            !article.content.every((node) => node.kind === "text" || (node.kind === "element" && node.tag === "br")) ||
            article.privacy !== plan.nativeBlogPrivacy)
            return { kind: "uncertain" };
          return { kind: "confirmed", action: identity.action, messageKey: null, destination: destination.href, savedName: null };
        }
        const statusReadback = plan.statusPublication ?? plan.statusRemoval;
        if (statusReadback && response.url === url.href &&
          response.redirect === "opaque" && [301, 302, 303].includes(response.status)) {
          const observed = await read(statusReadback.url);
          if (options.session() !== record.session || observed.kind !== "page")
            return { kind: "uncertain" };
          let actor = observed.account;
          if (actor.kind === "unknown" && plan.statusRemoval?.reply) {
            const detail = await read(plan.statusRemoval.actorUrl);
            if (options.session() !== record.session || detail.kind !== "page")
              return { kind: "uncertain" };
            actor = detail.account;
          }
          if (actor.kind !== "member" || actor.id !== identity.accountId)
            return { kind: "uncertain" };
          if (plan.statusPublication) {
            const { previousIds } = plan.statusPublication;
            const matches = observed.entries.filter(row => row.author?.id === identity.accountId &&
              row.text === plan.fields.message && !previousIds.has(row.id));
            if (matches.length !== 1) return { kind: "uncertain" };
          } else if (plan.statusRemoval) {
            const selected = observed.entries.find(row => row.id === plan.statusRemoval!.id);
            if (selected ? !selected.deleted : observed.next !== null)
              return { kind: "uncertain" };
          }
          return { kind: "confirmed", action: identity.action, messageKey: null, destination: null, savedName: null };
        }
        return writeResult(response, url, plan, identity, json, identify, nativeOnly);
      } catch {
        return { kind: "uncertain" };
      }
    },
  };
}
