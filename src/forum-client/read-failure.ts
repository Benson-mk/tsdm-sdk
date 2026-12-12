import type { HostResponse, ReadFailureDiagnostics, ReadRetryAfter } from "./types.js";

type HttpReadFailure = {
  readonly kind: "site-challenge" | "rate-limited" | "refused" | "invalid-response";
  readonly diagnostics?: ReadFailureDiagnostics;
};

export function singleHeader(headers: HostResponse["headers"], name: string): string | undefined {
  const matches = Object.entries(headers ?? {}).filter(([key]) => key.toLowerCase() === name);
  if (matches.length !== 1) return;
  const value = matches[0]?.[1];
  const single: unknown = Array.isArray(value) && value.length === 1 ? value[0] : value;
  if (typeof single === "string" && /^[\t\x20-\x7e]*$/.test(single)) {
    return single.trim() || undefined;
  }
}

function parseRetryAfter(value: string | undefined): ReadRetryAfter | undefined {
  if (value === undefined) return;
  if (/^\d+$/.test(value)) {
    const seconds = Number(value);
    if (Number.isSafeInteger(seconds)) return { kind: "delay", seconds };
    return;
  }
  const date = new Date(value);
  // Round-trip the HTTP-date to reject permissive parsing and invalid calendar dates.
  if (Number.isFinite(date.getTime()) && date.toUTCString() === value) {
    return { kind: "date", at: date.toISOString() };
  }
}

/** Extract metadata after a qualified response establishes a failure. */
export function readFailureDiagnostics(
  headers: HostResponse["headers"], withRetry: boolean,
): ReadFailureDiagnostics | undefined {
  const retryAfter = withRetry ? parseRetryAfter(singleHeader(headers, "retry-after")) : undefined;
  const ray = singleHeader(headers, "cf-ray");
  const requestId = ray && /^[a-z\d]+(?:-[a-z\d]+)*$/i.test(ray) ? ray : undefined;
  if (retryAfter || requestId) return { ...(retryAfter && { retryAfter }), ...(requestId && { requestId }) };
}

/** Classify a response after the caller has qualified its URL, redirects and session. */
export function classifyReadFailure({ status, headers }: HostResponse): HttpReadFailure | undefined {
  if (status < 400 || status >= 600) return;
  let kind: HttpReadFailure["kind"];
  if ((status === 403 || status === 503) && singleHeader(headers, "cf-mitigated") === "challenge") {
    kind = "site-challenge";
  } else if (status === 429) {
    kind = "rate-limited";
  } else if (status === 401 || status === 403) {
    kind = "refused";
  } else {
    kind = "invalid-response";
  }

  const diagnostics = readFailureDiagnostics(headers, status === 429 || status === 503 || kind === "site-challenge");
  return { kind, ...(diagnostics && { diagnostics }) };
}
