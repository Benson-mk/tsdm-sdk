import type { Editor, Pair } from "../posts/forms.js";
import {
  profileField,
  rangeEnd,
  rangeStart,
  singleStart,
} from "./activity-editor-form.js";
import type { ActivityEditFields, ActivityEditInput } from "./types.js";

type State = {
  editor: Editor;
  activity: ActivityEditFields;
  genders: string[];
};
const numericControls = [
  ["capacity", "activitynumber", 65535],
  ["cost", "cost", 16777215],
  ["credit", "activitycredit", 65535],
] as const;
const keys = new Set([
  "time",
  "place",
  "category",
  "capacity",
  "gender",
  "cost",
  "expiresAt",
  "requiredProfileFields",
  "credit",
]);

function forumDate(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    !/^[1-9]\d{3}-\d{2}-\d{2} (?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
  )
    return false;
  const date = new Date(value.replace(" ", "T") + ":00Z");
  return (
    date.getTime() >= 50400000 &&
    date.getTime() <= 0xffffffff * 1000 - 50400000 &&
    date.toISOString().slice(0, 16).replace("T", " ") === value
  );
}

function forumLine(value: unknown) {
  return (
    typeof value === "string" &&
    !/[\r\n\0\uD800-\uDFFF]/u.test(value) &&
    [
      ...value
        .trim()
        .replaceAll("&", "&amp;")
        .replaceAll('"', "&quot;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;"),
    ].length <= 255
  );
}

export function activityPairs(
  state: State,
  input: ActivityEditInput,
): Pair[] | null {
  if (!input || typeof input !== "object")
    return null;
  const names = Object.keys(input);
  if (!names.length || names.some((name) => !keys.has(name))) return null;
  const { activity, editor, genders } = state;
  const changes = new Map<string, string>();
  if (Object.hasOwn(input, "time")) {
    const time = input.time;
    if (
      !time ||
      !forumDate(time.startsAt) ||
      !["single", "range"].includes(time.mode) ||
      time.mode !== activity.time.mode
    )
      return null;
    // Both start controls are offered, but the hook reads only the selected endpoint.
    if (time.mode === "range") {
      if (!forumDate(time.endsAt) || time.endsAt < time.startsAt) return null;
      changes.set(rangeStart, time.startsAt);
      changes.set(rangeEnd, time.endsAt);
    } else changes.set(singleStart, time.startsAt);
  }
  for (const [property, name] of [
    ["place", "activityplace"],
    ["category", "activityclass"],
  ] as const) {
    if (!Object.hasOwn(input, property)) continue;
    const value = input[property];
    if (
      typeof value !== "string" ||
      !forumLine(value) ||
      (property === "place" && !value.trim())
    )
      return null;
    changes.set(name, value.trim());
  }
  for (const [property, name, cap] of numericControls) {
    if (!Object.hasOwn(input, property)) continue;
    const value = input[property];
    if (
      typeof value !== "number" ||
      !Number.isInteger(value) ||
      value < 0 ||
      value > cap
    )
      return null;
    if (property === "credit") {
      const credit = activity.credit!;
      // The native hook assigns a credit amount only when it is positive.
      if (
        (value === 0 && Number(credit.amount.value) > 0) ||
        (credit.min !== null && value < credit.min) ||
        (credit.max !== null && value > credit.max)
      )
        return null;
    }
    changes.set(name, String(value));
  }
  if (Object.hasOwn(input, "gender")) {
    if (
      !input.gender ||
      !["0", "1", "2"].includes(input.gender) ||
      !genders.includes(input.gender)
    )
      return null;
    changes.set("gender", input.gender);
  }
  if (Object.hasOwn(input, "expiresAt")) {
    if (input.expiresAt !== "" && !forumDate(input.expiresAt)) return null;
    changes.set("activityexpiration", input.expiresAt);
  }
  let fields = editor.fields.map<Pair>(([name, value]) => [
    name,
    changes.get(name) ?? value,
  ]);
  if (Object.hasOwn(input, "requiredProfileFields")) {
    const requested = input.requiredProfileFields;
    if (
      !Array.isArray(requested) ||
      new Set(requested).size !== requested.length ||
      Array.from(requested).some(
        (value) =>
          !activity.profileFields.some(
            (field) => field.value === value && !field.disabled,
          ),
      )
    )
      return null;
    const selected = activity.profileFields.filter(({ value }) =>
      requested.includes(value),
    );
    const first = fields.findIndex(([name]) => name === profileField);
    const beforeCredit = fields.findIndex(
      ([name]) => name === "activitycredit",
    );
    fields = fields.filter(([name]) => name !== profileField);
    fields.splice(
      first === -1 ? beforeCredit : first,
      0,
      ...selected.map<Pair>(({ value }) => [profileField, value]),
    );
  }
  return fields;
}

export function activitySnapshot({ editor, activity, genders }: State) {
  return JSON.stringify([
    editor.url,
    activity,
    genders,
    editor.fields.filter(
      ([name]) => name !== "formhash" && name !== "posttime",
    ),
  ]);
}

export function confirmsActivity(saved: State, opened: State, fields: Pair[]) {
  const stored = new URLSearchParams(saved.editor.fields);
  const submitted = new URLSearchParams(fields);
  const range = submitted.get("activitytime") === "1";
  const active = range ? rangeStart : singleStart;
  const unchanged = [
    "subject",
    "message",
    "typeid",
    "activityplace",
    "activityclass",
    "gender",
    "activityexpiration",
    "extfield",
  ];
  const normalized = (value: string | null) =>
    value?.replace(/\r\n?/g, "\n") ?? null;
  const creditTerms = (credit: ActivityEditFields["credit"]) =>
    credit && [credit.title, credit.id, credit.unit, credit.min, credit.max];
  return (
    saved.activity.canSubmit &&
    JSON.stringify(saved.activity.image) ===
      JSON.stringify(opened.activity.image) &&
    JSON.stringify(creditTerms(saved.activity.credit)) ===
      JSON.stringify(creditTerms(opened.activity.credit)) &&
    saved.activity.time.mode === (range ? "range" : "single") &&
    stored.get(active) === submitted.get(active) &&
    (!range || stored.get(rangeEnd) === submitted.get(rangeEnd)) &&
    unchanged.every(
      (name) => stored.get(name) === normalized(submitted.get(name)),
    ) &&
    numericControls.every(
      ([, name]) =>
        stored.has(name) &&
        Number(stored.get(name)) === Number(submitted.get(name)),
    ) &&
    JSON.stringify(stored.getAll(profileField)) ===
      JSON.stringify(submitted.getAll(profileField))
  );
}
