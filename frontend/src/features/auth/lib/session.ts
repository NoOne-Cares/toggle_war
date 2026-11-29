import Cookies from "js-cookie";
import {
  AUTH_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  REMEMBER_COOKIE,
  REMEMBER_DAYS,
} from "@/lib/axios";
import { queryClient } from "@/lib/queryClient";
import type { AuthUser, TokenPair } from "@/features/auth/api/auth-api";
import type { Role } from "@/types/role";

export function saveTokens(tokens: TokenPair, remember = false) {
  // A new sign-in must never see the previous account's cached data.
  queryClient.clear();
  const expires = remember ? REMEMBER_DAYS : undefined;
  Cookies.set(AUTH_TOKEN_COOKIE, tokens.accessToken, { expires });
  Cookies.set(REFRESH_TOKEN_COOKIE, tokens.refreshToken, { expires });
  if (remember) Cookies.set(REMEMBER_COOKIE, "1", { expires });
  else Cookies.remove(REMEMBER_COOKIE);
}

export function clearTokens() {
  queryClient.clear();
  clearPendingVerification();
  Cookies.remove(AUTH_TOKEN_COOKIE);
  Cookies.remove(REFRESH_TOKEN_COOKIE);
  Cookies.remove(REMEMBER_COOKIE);
}

export function hasSession() {
  return Boolean(
    Cookies.get(REFRESH_TOKEN_COOKIE) ?? Cookies.get(AUTH_TOKEN_COOKIE),
  );
}

export function getRefreshToken() {
  return Cookies.get(REFRESH_TOKEN_COOKIE);
}

const ROLE_MAP: Record<string, Role> = {
  "Org Admin": "admin",
  "Clinic Admin": "admin",
  Doctor: "dentist",
  Receptionist: "receptionist",
  Staff: "assistant",
};

const ROLE_PRIORITY: Role[] = ["admin", "dentist", "receptionist", "assistant"];

export function getPrimaryRole(user: Pick<AuthUser, "roles">): Role {
  const mapped = user.roles.map((r) => ROLE_MAP[r]).filter(Boolean);
  return ROLE_PRIORITY.find((r) => mapped.includes(r)) ?? "assistant";
}

export function getHomePath(user: Pick<AuthUser, "roles">) {
  return `/${getPrimaryRole(user)}`;
}

/** Where to go after signing in: the page that sent the user to sign in, query included. */
export function returnPath(state: unknown) {
  const from = (state as { from?: { pathname?: string; search?: string } } | null)
    ?.from;
  return from?.pathname ? `${from.pathname}${from.search ?? ""}` : undefined;
}

export function getApiErrorMessage(error: unknown, fallback: string) {
  const data = (error as { response?: { data?: { error?: string } } })?.response
    ?.data;
  return data?.error ?? fallback;
}

const PENDING_KEY = "predent_pending_verification";

export type PendingVerification = {
  organizationSlug: string;
  email: string;
  /** When a code was last emailed (ms). Absent if none was just sent, e.g. after a login redirect. */
  otpSentAt?: number;
};

/** Pass `codeJustSent` when a verification code was emailed right now, so the resend countdown starts. */
export function setPendingVerification(
  value: PendingVerification,
  options: { codeJustSent?: boolean } = {},
) {
  const stored = options.codeJustSent
    ? { ...value, otpSentAt: Date.now() }
    : value;
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify(stored));
  } catch {
    /* storage unavailable */
  }
}

export function getPendingVerification(): PendingVerification | null {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    return raw ? (JSON.parse(raw) as PendingVerification) : null;
  } catch {
    return null;
  }
}

export function clearPendingVerification() {
  try {
    sessionStorage.removeItem(PENDING_KEY);
  } catch {
    /* storage unavailable */
  }
}

/** Only an Org Admin may change organization settings (PATCH /organization). */
export function isOrgAdmin(user: Pick<AuthUser, "roles"> | null | undefined) {
  return Boolean(user?.roles.includes("Org Admin"));
}

/**
 * Holds the Doctor role and nothing broader (the backend's own test for scoping a
 * doctor to their patients). Such a user's appointment views open on their own work.
 */
export function isDoctorOnly(user: Pick<AuthUser, "roles"> | null | undefined) {
  const roles = user?.roles ?? [];
  return (
    roles.includes("Doctor") &&
    !roles.some((r) => ["Org Admin", "Clinic Admin", "Receptionist", "Staff"].includes(r))
  );
}
