import { attr, controlDisabled, descendants, label, type Element } from "../html.js";
import { byId } from "./native-panel.js";

const roleIds = [0, 1, 2, 3];
const hasAttribute = (node: Element, name: string) => node.attrs.some((item) => item.name === name);

interface GroupOptions {
  options: { id: string; title: string; type: string }[];
  selected: string | null;
  select: Element;
}

export function groupOptions(select: Element | undefined): GroupOptions | null {
  if (!select || select.tagName !== "select" || hasAttribute(select, "multiple") || controlDisabled(select)) return null;
  const entries = descendants(select, (node) => node.tagName === "option");
  const ids = new Set<string>();
  const options = [];
  let selected: string | null = null;
  for (const option of entries) {
    const id = attr(option, "value");
    const title = label(option);
    if (!/^(?:0|[1-9]\d{0,17})$/.test(id) || !title || ids.has(id) || controlDisabled(option)) return null;
    if (hasAttribute(option, "selected")) {
      if (selected !== null) return null;
      selected = id;
    }
    ids.add(id);
    options.push({ id, title, type: attr(option, "gtype") });
  }
  return options.length ? { options, selected, select } : null;
}

export function selectedRole(select: Element | undefined): GroupOptions | null {
  const result = groupOptions(select);
  return result && result.options.length === roleIds.length && result.options.every(({ id }) => roleIds.includes(Number(id))) ? result : null;
}

export function groupEditorRole(form: Element, groupId: string): { related: Element; role: GroupOptions } | null {
  const related = byId(form, "relatedadminid");
  const role = selectedRole(related && byId(related, "adminidnew"));
  return related?.tagName === "tbody" && role && attr(role.select, "name") === `adminidnew[${groupId}]` ? { related, role } : null;
}
