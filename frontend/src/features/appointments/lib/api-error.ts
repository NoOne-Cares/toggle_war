import { isAxiosError } from "axios";

export type ApiFailure = {
  status?: number;
  message: string;
  /** Per-field messages from a 400 `details` object, keyed by request field. */
  fields: Record<string, string>;
};

function firstMessage(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return firstMessage(value[0]);
  return undefined;
}

// `details` is zod's flatten(): { formErrors: ["msg"], fieldErrors: { field: ["msg"] } }.
// formErrors aren't about one field, so they are left out here (see formMessage).
function flattenDetails(details: unknown): Record<string, string> {
  const fields: Record<string, string> = {};
  if (!details || typeof details !== "object") return fields;
  for (const [key, value] of Object.entries(details)) {
    if (key === "formErrors") continue;
    if (key === "fieldErrors" || key === "errors") {
      Object.assign(fields, flattenDetails(value));
      continue;
    }
    const message = firstMessage(value);
    if (message) fields[key] = message;
  }
  return fields;
}

/** A whole-request validation message, e.g. "At least one field must be provided". */
function formMessage(details: unknown) {
  return details && typeof details === "object" && "formErrors" in details
    ? firstMessage((details as { formErrors: unknown }).formErrors)
    : undefined;
}

/** Turns any thrown request error into something a person can act on. */
export function parseApiError(error: unknown, fallback: string): ApiFailure {
  if (!isAxiosError(error)) return { message: fallback, fields: {} };
  if (!error.response) {
    return {
      message: "Can't reach the server. Check your connection and try again.",
      fields: {},
    };
  }
  const { status, data } = error.response;
  const details = (data as { details?: unknown } | undefined)?.details;
  const fields = flattenDetails(details);
  const apiMessage =
    formMessage(details) ?? (data as { error?: string } | undefined)?.error;

  if (status === 401) {
    return {
      status,
      message: "Your session has expired. Please sign in again.",
      fields,
    };
  }
  if (status === 403) {
    return {
      status,
      message: apiMessage ?? "You don't have permission to do that.",
      fields,
    };
  }
  if (status === 404) {
    return {
      status,
      message: apiMessage ?? "That record no longer exists.",
      fields,
    };
  }
  if (status === 409) {
    return {
      status,
      message:
        apiMessage ??
        "This dentist already has an appointment overlapping that time.",
      fields,
    };
  }
  return { status, message: apiMessage ?? fallback, fields };
}

/**
 * One line for a toast or an alert. A 400's generic "Validation failed" is
 * replaced by the first field's own message, which says what to fix.
 */
export function apiErrorText(error: unknown, fallback: string) {
  const { message, fields } = parseApiError(error, fallback);
  const [first] = Object.entries(fields);
  return first && /validation failed/i.test(message)
    ? `${first[0]}: ${first[1]}`
    : message;
}
