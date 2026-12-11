import { record } from "./profile-forms.js";
import type { HostResponse } from "./types.js";

export const forumDeviceList = "/plugin.php?id=forum_device%3Adevices";
export const forumDeviceProbe = "/plugin.php?id=forum_device%3Aprobe";

export function deviceGeneration(value: unknown): value is string {
  return typeof value === "string" && /^[1-9][0-9]{0,18}$/.test(value);
}

export function deviceUUID(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
}

export function nativeDevicePayload(response: HostResponse): Record<string, unknown> | null {
  if (!/^application\/json(?:\s*;|$)/i.test(response.contentType)) return null;
  try {
    const data = record(JSON.parse(response.body));
    return data.type === "forum-device" && data.schema === 1 ? data : null;
  } catch {
    return null;
  }
}
