import { nativeIdentity } from "../account-forms.js";
import {
  attr,
  descendants,
  element,
  hasClass,
  hiddenInMarkup,
  label,
  type Node,
} from "../html.js";
import { noticeHost, type NoticeSession } from "../notice-transport.js";
import type { PostClientOptions } from "../posts/client.js";
import {
  editorURL,
  positive,
  query,
  type Editor,
  type Pair,
} from "../posts/forms.js";
import { multipartEdit, openingPost } from "../posts/native-special-edit.js";
import { documentBody } from "../posts/native.js";
import { writeOutcome } from "../posts/results.js";
import { bountyBadge, bountyEditor } from "./bounty-editor-form.js";
import { matchesSpecialEditTarget } from "./native-edit-engine.js";
import type {
  BountyEditFields,
  BountyEditForm,
  BountyEditInput,
  BountyEditTarget,
  SpecialThreadEditPreparation,
  SpecialThreadEditResult,
} from "./types.js";

function snapshot(editor: Editor, skipPrice = false) {
  return JSON.stringify([
    editor.url,
    editor.fields.filter(
      ([name]) =>
        !["formhash", "posttime"].includes(name) &&
        !(skipPrice && name === "rewardprice"),
    ),
  ]);
}

function creditTerms({
  credit,
  min,
  max,
  tax,
  expirationDays,
}: BountyEditFields) {
  return JSON.stringify([credit, min, max, tax, expirationDays]);
}

function amountRefusal(doc: Node, terms: BountyEditFields, submitted: number) {
  const notices = descendants(
    doc,
    (node) => attr(node, "id") === "messagetext",
  );
  const notice = notices.length === 1 ? notices[0] : undefined;
  if (!notice || !hasClass(notice, "alert_error")) return null;
  const paragraph = notice.childNodes.find(
    (node) => element(node) && node.tagName === "p",
  );
  if (!paragraph || !element(paragraph) || hiddenInMarkup(paragraph)) return null;
  const message = label(paragraph);
  const { min, max, price } = terms;
  const outsideRange = submitted < min || (max > 0 && submitted > max);
  switch (message) {
    case "Sorry, reward credits cannot be reduced":
    case "抱歉，悬赏积分不能减少":
      return "reward_credits_fall" as const;
    case "Sorry, the reward credit setting is unreasonable":
      return "reward_credits_invalid" as const;
    case `Sorry, the reward credits must be between ${min} and ${max}`:
      return submitted > price && outsideRange
        ? ("reward_credits_between" as const)
        : null;
    case "Sorry, credit balance is insufficient":
      return submitted > price && !outsideRange
        ? ("reward_credits_shortage" as const)
        : null;
    default:
      return null;
  }
}

export function createBountyEditor(options: PostClientOptions) {
  const host = noticeHost(options);
  const forms = new WeakMap<
    BountyEditForm,
    { editor: Editor; session: NoticeSession; rejectsBlankPrice: boolean }
  >();

  async function readPage(url: string, session: NoticeSession) {
    const result = await host.request(url, session);
    if (result.kind !== "response") return result;
    const { status, body, contentType } = result.response;
    if ([401, 403, 429].includes(status)) return { kind: "refused" } as const;
    const doc =
      status === 200 &&
      /^text\/html(?:;|$)/i.test(contentType) &&
      documentBody(body, null);
    if (!doc) return { kind: "invalid-response" } as const;
    if (nativeIdentity(body, new URL(url)) !== session.memberId)
      return { kind: "session-changed" } as const;
    return { kind: "page", doc } as const;
  }

  async function readBounty(target: BountyEditTarget, session: NoticeSession) {
    const threadURL = query(`${host.origin}/forum.php`, {
      mod: "viewthread",
      tid: target.threadId,
    });
    const handoff = {
      kind: "browser-handoff",
      destination: editorURL(host.origin, target),
    } as const;
    const thread = await readPage(threadURL, session);
    if (thread.kind !== "page") return thread;
    const opening = openingPost(thread.doc, threadURL, target);
    const badge = opening?.editURL && bountyBadge(opening.post);
    if (!opening?.editURL || !badge) return handoff;
    const editURL = opening.editURL;
    const page = await readPage(editURL, session);
    if (page.kind !== "page") return page;
    const qualified = bountyEditor(
      page.doc,
      editURL,
      target,
      badge,
      opening.authorId === session.memberId,
    );
    return qualified
      ? { kind: "qualified" as const, ...qualified, editURL }
      : handoff;
  }

  async function openBounty(
    target: BountyEditTarget,
  ): Promise<SpecialThreadEditPreparation<BountyEditForm>> {
    const { boardId, threadId, postId } = target;
    if (
      ![boardId, threadId, postId].every(
        (id) => typeof id === "string" && positive(id),
      )
    )
      return { kind: "invalid-input" };
    const session = host.session();
    if (!session) return { kind: "refused" };
    const selected = Object.freeze({
      threadType: "bounty" as const,
      boardId,
      threadId,
      postId,
    });
    const qualified = await readBounty(selected, session);
    if (qualified.kind !== "qualified") return qualified;
    const form = Object.freeze({ target: selected, bounty: qualified.bounty });
    forms.set(form, {
      editor: qualified.editor,
      session,
      rejectsBlankPrice: qualified.rejectsBlankPrice,
    });
    return { kind: "post-form", form };
  }

  async function editBounty(
    form: BountyEditForm,
    input: BountyEditInput,
  ): Promise<SpecialThreadEditResult> {
    const ready = forms.get(form);
    if (
      !ready ||
      form.bounty.state !== "open" ||
      !input ||
      Object.keys(input).length !== 1
    )
      return { kind: "invalid-input" };
    const price = input.rewardprice;
    if (price === "" && ready.rejectsBlankPrice) {
      if (!host.current(ready.session)) return { kind: "session-changed" };
      return { kind: "invalid-input", reason: "reward_credits_please" };
    }
    if (
      typeof price !== "number" ||
      !Number.isSafeInteger(price) ||
      price < 0 ||
      price > 32767 ||
      price === form.bounty.price
    )
      return { kind: "invalid-input" };
    const { editor, session } = ready;
    if (!host.current(session)) return { kind: "session-changed" };
    const { target } = form;
    forms.delete(form);
    const refreshed = await readBounty(target, session);
    if (refreshed.kind === "session-changed")
      return { kind: "session-changed" };
    if (
      refreshed.kind !== "qualified" ||
      snapshot(refreshed.editor) !== snapshot(editor) ||
      JSON.stringify(refreshed.bounty) !== JSON.stringify(form.bounty)
    )
      return { kind: "conflict" };
    const latest = refreshed.editor;
    const fields: Pair[] = latest.fields.map(([name, value]) => [
      name,
      name === "rewardprice" ? String(price) : value,
    ]);
    let sent;
    try {
      if (!host.current(session)) return { kind: "session-changed" };
      sent = await options.transport.request(latest.url, {
        method: "POST",
        fresh: true,
        session,
        referer: refreshed.editURL,
        ...multipartEdit(fields),
      });
    } catch {
      return { kind: "uncertain" };
    }
    if (
      !host.current(session) ||
      sent.url !== latest.url ||
      sent.redirect !== "none" ||
      (sent.status === 200 && !/^text\/html(?:;|$)/i.test(sent.contentType))
    )
      return { kind: "uncertain" };
    if (sent.status === 200) {
      const doc = documentBody(sent.body, null);
      if (!doc) return { kind: "uncertain" };
      const reason = amountRefusal(doc, refreshed.bounty, price);
      if (reason) return { kind: "refused", reason };
    }
    const outcome = writeOutcome(sent, latest.url, session.memberId);
    // A generic rejection can follow the stock special edit hook.
    if (
      outcome.kind !== "candidate" ||
      !matchesSpecialEditTarget(outcome, target)
    )
      return { kind: "uncertain" };

    const stored = await readBounty(target, session);
    if (
      stored.kind !== "qualified" ||
      stored.bounty.state !== "open" ||
      stored.bounty.price !== price ||
      creditTerms(stored.bounty) !== creditTerms(form.bounty) ||
      snapshot(stored.editor, true) !== snapshot(latest, true)
    )
      return { kind: "uncertain" };
    const { threadId, postId } = target;
    return {
      kind: "edited",
      post: {
        threadId,
        postId,
        url: `${host.origin}/forum.php?mod=redirect&goto=findpost&ptid=${threadId}&pid=${postId}`,
      },
      bounty: stored.bounty,
    };
  }

  return { openBounty, editBounty };
}
