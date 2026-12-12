import {
  attr,
  descendants,
  element,
  hasClass,
  label,
  type Node,
} from "../html.js";
import { noticeHost, type NoticeSession } from "../notice-transport.js";
import type { PostClientOptions } from "../posts/client.js";
import { positive } from "../posts/forms.js";
import { readOwnedSpecialEdit, submitOwnedSpecialEdit } from "./native-edit-engine.js";
import {
  activityPairs,
  activitySnapshot,
  confirmsActivity,
} from "./activity-edit-values.js";
import { activityEditor } from "./activity-editor-form.js";
import type {
  ActivityEditForm,
  ActivityEditInput,
  SpecialThreadEditPreparation,
  SpecialThreadEditResult,
  SpecialThreadEditTarget,
} from "./types.js";

type Target = SpecialThreadEditTarget<"activity">;

function categoryRefusal(doc: Node) {
  const notices = descendants(
    doc,
    (node) => attr(node, "id") === "messagetext",
  );
  const notice = notices.length === 1 ? notices[0] : undefined;
  if (!notice || !hasClass(notice, "alert_error")) return false;
  return [
    "Sorry, the activity category cannot be empty",
    "抱歉，活动所属类别不能为空",
  ].includes(
    label(
      notice.childNodes.find((node) => element(node) && node.tagName === "p"),
    ),
  );
}

export function createActivityEditor(options: PostClientOptions) {
  const host = noticeHost(options);
  const forms = new WeakMap<
    ActivityEditForm,
    {
      session: NoticeSession;
      state: NonNullable<ReturnType<typeof activityEditor>>;
    }
  >();

  const readActivity = (target: Target, session: NoticeSession) =>
    readOwnedSpecialEdit(host, target, session, activityEditor);

  async function openActivity(
    target: Target,
  ): Promise<SpecialThreadEditPreparation<ActivityEditForm>> {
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
      threadType: "activity" as const,
      boardId,
      threadId,
      postId,
    });
    const ready = await readActivity(selected, session);
    if (ready.kind !== "qualified") return ready;
    const form = Object.freeze({
      target: selected,
      activity: ready.state.activity,
    });
    forms.set(form, { session, state: ready.state });
    return { kind: "post-form", form };
  }

  async function editActivity(
    form: ActivityEditForm,
    input: ActivityEditInput,
  ): Promise<SpecialThreadEditResult> {
    const prepared = forms.get(form);
    if (!prepared) return { kind: "invalid-input" };
    const { state, session } = prepared;
    if (!host.current(session)) return { kind: "session-changed" };
    if (!state.activity.canSubmit)
      return { kind: "unsupported", reason: "unqualified-activity-fields" };
    // Snapshot the caller's selection before yielding control.
    const fields = activityPairs(state, input);
    if (!fields) return { kind: "invalid-input" };
    forms.delete(form);
    const { target } = form;
    const refreshed = await readActivity(target, session);
    if (refreshed.kind === "session-changed")
      return { kind: "session-changed" };
    if (
      refreshed.kind !== "qualified" ||
      activitySnapshot(refreshed.state) !== activitySnapshot(state)
    )
      return { kind: "conflict" };
    const editor = refreshed.state.editor;
    const fresh = new URLSearchParams(editor.fields);
    // Copy just the rotating values from the exact qualified, re-read editor.
    for (const field of fields) {
      if (field[0] === "formhash" || field[0] === "posttime")
        field[1] = fresh.get(field[0])!;
    }
    return submitOwnedSpecialEdit(
      options,
      host,
      session,
      target,
      { editor, editURL: refreshed.editURL, fields },
      async () => {
        const stored = await readActivity(target, session);
        return stored.kind === "qualified" && confirmsActivity(stored.state, state, fields);
      },
      (doc) => categoryRefusal(doc) ? { kind: "refused", reason: "activity_sort_please" } : undefined,
    );
  }
  return { openActivity, editActivity };
}
