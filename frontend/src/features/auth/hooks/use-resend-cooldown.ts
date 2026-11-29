import { useCallback, useEffect, useState } from "react";

/** Matches the backend's OTP resend cooldown (RESEND_COOLDOWN_SECONDS in src/lib/otp.ts). */
export const RESEND_COOLDOWN_SECONDS = 2 * 60;

/** 125 -> "2:05" */
export function formatCountdown(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/**
 * Counts down from the moment a code was emailed. Works from a timestamp rather
 * than a ticking counter, so a refresh or a throttled background tab can't
 * leave the button disabled for longer (or shorter) than the real cooldown.
 */
export function useResendCooldown(
  initialSentAt?: number | null,
  /** The code was emailed just before this mounted, so start counting immediately. */
  startNow = false,
) {
  const [sentAt, setSentAt] = useState<number | null>(() =>
    startNow ? Date.now() : (initialSentAt ?? null),
  );
  const [now, setNow] = useState(() => Date.now());

  const secondsLeft =
    sentAt === null
      ? 0
      : Math.max(
          0,
          Math.ceil((sentAt + RESEND_COOLDOWN_SECONDS * 1000 - now) / 1000),
        );
  const running = secondsLeft > 0;

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);

  /** Call right after a code is emailed. Returns the timestamp so callers can persist it. */
  const start = useCallback(() => {
    const t = Date.now();
    setNow(t);
    setSentAt(t);
    return t;
  }, []);

  return { secondsLeft, canResend: !running, start };
}
