import {
  attr,
  controlDisabled,
  descendants,
  hasClass,
  hiddenInMarkup,
  type Element,
  type Node,
} from "../html.js";
import { noticeHost, type NoticeSession } from "../notice-transport.js";
import type { PostClientOptions } from "../posts/client.js";
import { positive, sameOrigin, validText, type Pair } from "../posts/forms.js";
import { qualifiedSpecialEditor } from "../posts/native-special-edit.js";
import {
  readOwnedSpecialEdit,
  submitOwnedSpecialEdit,
} from "./native-edit-engine.js";
import type {
  PollEditFields,
  PollEditForm,
  PollEditInput,
  SpecialThreadEditPreparation,
  SpecialThreadEditResult,
  SpecialThreadEditTarget,
} from "./types.js";

type PollTarget = SpecialThreadEditTarget<"poll">;
const has = (node: Element, name: string) =>
  node.attrs.some((item) => item.name === name);

function readPollEditor(
  doc: Node,
  source: string,
  target: PollTarget,
  thread: Node,
  threadURL: string,
) {
  const prepared = qualifiedSpecialEditor(doc, source, target, "1");
  if (!prepared) return null;
  const { form, editor } = prepared;
  const fields = new URLSearchParams(editor.fields);
  if (fields.getAll("polls").length !== 1 || fields.get("polls") !== "yes")
    return null;
  const named = new Map<string, Element[]>();
  for (const input of descendants(form, (node) =>
    Boolean(attr(node, "name")),
  )) {
    const name = attr(input, "name");
    const matches = named.get(name);
    if (matches) matches.push(input);
    else named.set(name, [input]);
  }
  function control(name: string, type: "text" | "checkbox") {
    const matches = named.get(name);
    const input = matches?.length === 1 ? matches[0] : undefined;
    if (
      !input ||
      input.tagName !== "input" ||
      attr(input, "type").toLowerCase() !== type ||
      hiddenInMarkup(input) ||
      !has(input, "value")
    )
      return;
    if (type === "checkbox" && attr(input, "value") !== "1") return;
    return {
      value: attr(input, "value"),
      checked: has(input, "checked"),
      writable: !has(input, "readonly") && !controlDisabled(input),
    };
  }
  const text = (name: string) => {
    const input = control(name, "text");
    return (
      input && Object.freeze({ value: input.value, writable: input.writable })
    );
  };
  const checkbox = (name: string) => {
    const input = control(name, "checkbox");
    return (
      input && Object.freeze({ value: input.checked, writable: input.writable })
    );
  };
  const options = [];
  for (const name of named.keys()) {
    const id = /^polloptionid\[([1-9]\d*)\]$/.exec(name)?.[1];
    if (!id) continue;
    const matches = named.get(name)!;
    const input = matches.length === 1 ? matches[0] : undefined;
    if (
      !input ||
      input.tagName !== "input" ||
      attr(input, "type") !== "hidden" ||
      hiddenInMarkup(input) ||
      fields.getAll(name).length !== 1 ||
      fields.get(name) !== id
    )
      return null;
    const label = text(`polloption[${id}]`);
    const displayOrder = text(`displayorder[${id}]`);
    options.push(
      Object.freeze({
        id,
        ...(label && { label }),
        ...(displayOrder && { displayOrder }),
      }),
    );
  }
  if (options.length < 2) return null;
  const expiry = control("expiration", "text");
  const expiration =
    expiry && Object.freeze({ value: expiry.value, writable: false as const });
  const maxChoices = text("maxchoices");
  const resultsAfterVoting = checkbox("visibilitypoll");
  const publicVoters = checkbox("overt");
  const poll: PollEditFields = Object.freeze({
    options: Object.freeze(options),
    ...(expiration && { expiration }),
    ...(maxChoices && { maxChoices }),
    ...(resultsAfterVoting && { resultsAfterVoting }),
    ...(publicVoters && { publicVoters }),
  });
  return {
    editor,
    poll,
    noExpiry:
      expiration?.value === "0" &&
      noExpiryPoll(
        thread,
        threadURL,
        target,
        options.map(({ id }) => id),
      ),
  };
}

function noExpiryPoll(
  doc: Node,
  source: string,
  target: PollTarget,
  ids: string[],
) {
  const posts = descendants(
    doc,
    (node) => attr(node, "id") === `post_${target.postId}`,
  );
  if (posts.length !== 1) return false;
  const forms = descendants(posts[0]!, (node) => attr(node, "id") === "poll");
  const form = forms.length === 1 ? forms[0] : undefined;
  if (
    !form ||
    form.tagName !== "form" ||
    attr(form, "name") !== "poll" ||
    attr(form, "method") !== "post" ||
    hiddenInMarkup(form) ||
    attr(form, "onsubmit") !==
      `if($('post_${target.postId}')) {ajaxpost('poll', 'post_${target.postId}', 'post_${target.postId}');return false}`
  )
    return false;
  let postBody = false;
  for (
    let parent: Node | null = form.parentNode;
    parent && parent !== posts[0];
    parent = "parentNode" in parent ? parent.parentNode : null
  ) {
    if (
      /^post(?:message)?_/.test(attr(parent, "id")) ||
      hasClass(parent, "t_f")
    )
      return false;
    if (hasClass(parent, "pcb")) postBody = true;
  }
  if (!postBody) return false;
  const action = sameOrigin(attr(form, "action"), source);
  const query = {
    mod: "misc",
    action: "votepoll",
    fid: target.boardId,
    tid: target.threadId,
    pollsubmit: "yes",
    quickforward: "yes",
  };
  if (
    !action ||
    action.pathname !== "/forum.php" ||
    action.hash ||
    action.searchParams.size !== Object.keys(query).length ||
    Object.entries(query).some(
      ([name, value]) => action.searchParams.get(name) !== value,
    )
  )
    return false;
  // In stock an active deadline emits a timer. At the exact deadline the
  // timer can be absent, but eligible vote controls are no longer rendered.
  if (
    descendants(form, (node) => hasClass(node, "ptmr")).length ||
    descendants(form, (node) => hasClass(node, "pinf")).length !== 1
  )
    return false;
  const panels = descendants(
    form,
    (node) =>
      node.tagName === "table" && attr(node, "summary") === "poll panel",
  );
  if (panels.length !== 1) return false;
  const answers = descendants(
    panels[0]!,
    (node) => attr(node, "name") === "pollanswers[]",
  );
  return (
    answers.length === ids.length &&
    new Set(answers.map((node) => attr(node, "value"))).size === ids.length &&
    answers.every(
      (node) =>
        node.tagName === "input" &&
        ["checkbox", "radio"].includes(attr(node, "type")) &&
        ids.includes(attr(node, "value")) &&
        !controlDisabled(node) &&
        !hiddenInMarkup(node),
    )
  );
}

type PollState = NonNullable<ReturnType<typeof readPollEditor>>;
const stockFields = new Set([
  "formhash",
  "posttime",
  "delattachop",
  "wysiwyg",
  "fid",
  "tid",
  "pid",
  "page",
  "special",
  "subject",
  "message",
  "editsubmit",
  "save",
  "typeid",
  "tags",
  "hiddenreplies",
  "ordertype",
  "allownoticeauthor",
  "usesig",
  "htmlon",
  "parseurloff",
  "smileyoff",
  "bbcodeoff",
  "imgcontent",
  "polls",
  "maxchoices",
  "expiration",
  "visibilitypoll",
  "overt",
]);
const settings = [
  ["maxChoices", "maxchoices"],
  ["resultsAfterVoting", "visibilitypoll"],
  ["publicVoters", "overt"],
] as const;
const offeredText = (value: string) =>
  value === value.trim() &&
  value !== "0" &&
  !/[\r\n\0\uD800-\uDFFF]/u.test(value) &&
  validText(value, { value: "", min: 1 });
const orderValue = (value: string) =>
  /^(?:0|-?[1-9]\d*)$/.test(value) &&
  Number(value) >= -128 &&
  Number(value) <= 127;
const maxChoicesValue = (value: string, size: number) =>
  /^[1-9]\d*$/.test(value) && Number(value) <= Math.min(size, 255);

function pollChanges(poll: PollEditFields, input: PollEditInput) {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).some(
      (key) => key !== "options" && !settings.some(([name]) => name === key),
    )
  )
    return null;
  if (input.options !== undefined && !Array.isArray(input.options)) return null;
  const changes = new Map<string, string | null>();
  const seen = new Set<string>();
  for (const option of input.options ?? []) {
    if (
      !option ||
      typeof option !== "object" ||
      Array.isArray(option) ||
      Object.keys(option).some(
        (key) => !["id", "label", "displayOrder"].includes(key),
      ) ||
      typeof option.id !== "string" ||
      seen.has(option.id) ||
      (option.label === undefined && option.displayOrder === undefined)
    )
      return null;
    const offered = poll.options.find(({ id }) => id === option.id);
    if (!offered) return null;
    seen.add(option.id);
    if (option.label !== undefined) {
      if (
        !offered.label?.writable ||
        typeof option.label !== "string" ||
        !offeredText(option.label) ||
        !validText(option.label, { value: "", hardMax: 80 })
      )
        return null;
      changes.set(`polloption[${option.id}]`, option.label);
    }
    if (option.displayOrder !== undefined) {
      if (
        !offered.displayOrder?.writable ||
        typeof option.displayOrder !== "string" ||
        !orderValue(option.displayOrder)
      )
        return null;
      changes.set(`displayorder[${option.id}]`, option.displayOrder);
    }
  }
  for (const [key, name] of settings) {
    const value = input[key];
    if (value === undefined) continue;
    if (!poll[key]?.writable) return null;
    if (key === "maxChoices") {
      if (
        typeof value !== "string" ||
        !maxChoicesValue(value, poll.options.length)
      )
        return null;
      changes.set(name, value);
    } else {
      if (typeof value !== "boolean") return null;
      changes.set(name, value ? "1" : null);
    }
  }
  return changes.size ? changes : null;
}

function writeFields(
  state: PollState,
  changes: ReadonlyMap<string, string | null>,
): Pair[] | null {
  const { poll, editor } = state;
  const ids = new Set(poll.options.map(({ id }) => id));
  const offered = new URLSearchParams(editor.fields);
  for (const [name, value] of editor.fields) {
    if (name === "fid") continue; // Already checked as one or two matching hidden controls.
    if (offered.getAll(name).length !== 1) return null;
    // The stock plain-text editor's checked mode switch accompanies wysiwyg=0.
    if (name === "checkbox" && value === "0") continue;
    if (stockFields.has(name)) continue;
    if (["displayorder[]", "polloption[]"].includes(name) && value === "")
      continue;
    const option =
      /^(polloptionid|displayorder|polloption|pollimage)\[([1-9]\d*)\]$/.exec(
        name,
      );
    if (
      !option ||
      !ids.has(option[2]!) ||
      (option[1] === "pollimage" && !["0", ""].includes(value))
    )
      return null;
  }
  for (const { id, label, displayOrder } of poll.options) {
    if (
      !label ||
      !offeredText(label.value) ||
      offered.get(`polloption[${id}]`) !== label.value ||
      !displayOrder ||
      !orderValue(displayOrder.value) ||
      offered.get(`displayorder[${id}]`) !== displayOrder.value
    )
      return null;
  }
  if (
    !poll.maxChoices ||
    !maxChoicesValue(poll.maxChoices.value, ids.size) ||
    offered.get("maxchoices") !== poll.maxChoices.value ||
    (poll.maxChoices.value === "1" && !changes.has("maxchoices")) ||
    !poll.resultsAfterVoting?.writable ||
    !poll.publicVoters?.writable ||
    offered.get("expiration") !== "0"
  )
    return null;
  const fields = editor.fields.flatMap(([name, value]): Pair[] => {
    const next = changes.has(name) ? changes.get(name) : value;
    return next == null ? [] : [[name, next]];
  });
  for (const [name, value] of changes) {
    if (!offered.has(name) && value !== null) fields.push([name, value]);
  }
  return fields;
}

function snapshot(state: PollState) {
  return JSON.stringify([
    state.editor.url,
    state.noExpiry,
    state.poll,
    state.editor.fields.filter(
      ([name]) => name !== "formhash" && name !== "posttime",
    ),
  ]);
}

function confirmsPoll(state: PollState, fields: Pair[]) {
  if (!state.noExpiry) return false;
  const expected = new URLSearchParams(fields);
  const observed = new URLSearchParams(state.editor.fields);
  const optionNames =
    /^(?:polloptionid|polloption|displayorder|pollimage)\[[1-9]\d*\]$/;
  const comparable = new Set([
    "subject",
    "message",
    "typeid",
    "expiration",
    ...settings.map(([, name]) => name),
  ]);
  return [...new Set([...expected.keys(), ...observed.keys()])]
    .filter((name) => comparable.has(name) || optionNames.test(name))
    .every(
      (name) =>
        JSON.stringify(observed.getAll(name)) ===
        JSON.stringify(
          expected.getAll(name).map((value) => value.replace(/\r\n?/g, "\n")),
        ),
    );
}

export function createPollThreadEditor(options: PostClientOptions) {
  const host = noticeHost(options);
  const forms = new WeakMap<
    PollEditForm,
    { state: PollState; session: NoticeSession }
  >();
  async function openPollEdit(
    target: PollTarget,
  ): Promise<SpecialThreadEditPreparation<PollEditForm>> {
    if (
      target?.threadType !== "poll" ||
      ![target.boardId, target.threadId, target.postId].every(
        (id) => typeof id === "string" && positive(id),
      )
    )
      return { kind: "invalid-input" };
    const session = host.session();
    if (!session) return { kind: "refused" };
    const selected = Object.freeze({
      threadType: "poll" as const,
      boardId: target.boardId,
      threadId: target.threadId,
      postId: target.postId,
    });
    const qualified = await readOwnedSpecialEdit(
      host,
      selected,
      session,
      readPollEditor,
    );
    if (qualified.kind !== "qualified") return qualified;
    const form = Object.freeze({
      target: selected,
      poll: qualified.state.poll,
    });
    forms.set(form, { state: qualified.state, session });
    return { kind: "post-form", form };
  }

  async function editPoll(
    form: PollEditForm,
    input: PollEditInput,
  ): Promise<SpecialThreadEditResult> {
    const prepared = forms.get(form);
    if (!prepared) return { kind: "invalid-input" };
    const { session, state } = prepared;
    if (!host.current(session)) return { kind: "session-changed" };
    const changes = pollChanges(state.poll, input);
    if (!changes) return { kind: "invalid-input" };
    if (!state.noExpiry)
      return { kind: "unsupported", reason: "unqualified-expiration" };
    if (!writeFields(state, changes))
      return { kind: "unsupported", reason: "unqualified-poll-fields" };
    forms.delete(form);
    const target = form.target;
    const refreshed = await readOwnedSpecialEdit(
      host,
      target,
      session,
      readPollEditor,
    );
    if (refreshed.kind === "session-changed")
      return { kind: "session-changed" };
    if (
      refreshed.kind !== "qualified" ||
      snapshot(state) !== snapshot(refreshed.state)
    )
      return { kind: "conflict" };
    const fields = writeFields(refreshed.state, changes);
    if (!fields) return { kind: "conflict" };
    return submitOwnedSpecialEdit(
      options,
      host,
      session,
      target,
      { editor: refreshed.state.editor, editURL: refreshed.editURL, fields },
      async () => {
        const readback = await readOwnedSpecialEdit(
          host,
          target,
          session,
          readPollEditor,
        );
        return (
          readback.kind === "qualified" && confirmsPoll(readback.state, fields)
        );
      },
    );
  }
  return { openPollEdit, editPoll };
}
