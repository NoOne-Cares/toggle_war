import crypto from "node:crypto";
import { redis } from "@/lib/redis";
import { sha256, safeCompare } from "@/lib/hash";

// Emailed one-time codes, kept only in Redis (hashed) — they expire on
// their own, so nothing needs a table or a cleanup job.
export type OtpPurpose = "verify" | "reset";

const OTP_TTL_SECONDS = 10 * 60;
export const RESEND_COOLDOWN_SECONDS = 2 * 60;
const MAX_ATTEMPTS = 5;

export const OTP_TTL_MINUTES = OTP_TTL_SECONDS / 60;

interface StoredOtp {
  hash: string;
  attempts: number;
}

function otpKey(purpose: OtpPurpose, organizationId: string, email: string) {
  return `otp:${purpose}:${organizationId}:${email.toLowerCase()}`;
}

function cooldownKey(purpose: OtpPurpose, organizationId: string, email: string) {
  return `otp-cooldown:${purpose}:${organizationId}:${email.toLowerCase()}`;
}

export function generateOtp(): string {
  return crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
}

// Returns the plain code to email, or null while the resend cooldown from
// the previous code is still running. A new code replaces any earlier one.
export async function issueOtp(purpose: OtpPurpose, organizationId: string, email: string): Promise<string | null> {
  const acquired = await redis.set(cooldownKey(purpose, organizationId, email), "1", "EX", RESEND_COOLDOWN_SECONDS, "NX");
  if (acquired !== "OK") return null;

  const otp = generateOtp();
  const stored: StoredOtp = { hash: sha256(otp), attempts: 0 };
  await redis.set(otpKey(purpose, organizationId, email), JSON.stringify(stored), "EX", OTP_TTL_SECONDS);
  return otp;
}

// Single-use: a correct code is deleted on success. Wrong guesses are
// counted and the code is thrown away after MAX_ATTEMPTS, so a 6-digit code
// can't be brute-forced inside its TTL.
export async function consumeOtp(
  purpose: OtpPurpose,
  organizationId: string,
  email: string,
  otp: string,
): Promise<boolean> {
  const key = otpKey(purpose, organizationId, email);
  const raw = await redis.get(key);
  if (!raw) return false;

  const stored = JSON.parse(raw) as StoredOtp;
  if (safeCompare(sha256(otp), stored.hash)) {
    await redis.del(key);
    return true;
  }

  const attempts = stored.attempts + 1;
  if (attempts >= MAX_ATTEMPTS) {
    await redis.del(key);
  } else {
    await redis.set(key, JSON.stringify({ ...stored, attempts }), "KEEPTTL");
  }
  return false;
}
