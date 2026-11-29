// Picks the start time of a booking made without one. Pure functions, so both
// engines can run side by side on the same data (see resolveStartsAt).
//
// v1 is the original behaviour: right after the doctor's last appointment of
// the day. It skips any gap before that appointment (left, for example, by a
// booking made for a set later time), and it can land in the past or after
// closing. (Cancellations already pull the rest of the day forward.)
// v2 takes the earliest free gap that is long enough, from now (or opening) to
// closing. It returns null when the day is full.

export interface Busy {
  startsAt: Date;
  endsAt: Date;
}

export interface SlotInput {
  /** The doctor's non-cancelled appointments that day. */
  busy: Busy[];
  opening: Date;
  closing: Date;
  durationMs: number;
  now: Date;
}

const ROUND_MS = 5 * 60_000;

/** The earliest moment worth offering: opening, or now rounded up to 5 minutes. */
export function earliestStart({ opening, now }: Pick<SlotInput, "opening" | "now">): Date {
  const rounded = Math.ceil(now.getTime() / ROUND_MS) * ROUND_MS;
  return new Date(Math.max(opening.getTime(), rounded));
}

export function findSlotV1({ busy, opening }: SlotInput): Date {
  if (busy.length === 0) return opening;
  return new Date(Math.max(...busy.map((b) => b.endsAt.getTime())));
}

export function findSlotV2(input: SlotInput): Date | null {
  const { busy, closing, durationMs } = input;
  let cursor = earliestStart(input).getTime();
  const sorted = [...busy].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  for (const b of sorted) {
    if (b.endsAt.getTime() <= cursor) continue;
    if (b.startsAt.getTime() - cursor >= durationMs) break;
    cursor = Math.max(cursor, b.endsAt.getTime());
  }
  return cursor + durationMs <= closing.getTime() ? new Date(cursor) : null;
}

/**
 * Idle minutes left in the doctor's remaining day once `chosen` is booked:
 * the gaps between appointments, from the earliest start to the last end.
 * Lower means a tighter day.
 */
export function gapMinutes(input: SlotInput, chosen: Date): number {
  const all = [...input.busy, { startsAt: chosen, endsAt: new Date(chosen.getTime() + input.durationMs) }]
    .map((b) => [b.startsAt.getTime(), b.endsAt.getTime()] as const)
    .sort((a, b) => a[0] - b[0]);
  let cursor = earliestStart(input).getTime();
  let idle = 0;
  for (const [start, end] of all) {
    if (end <= cursor) continue;
    if (start > cursor) idle += start - cursor;
    cursor = Math.max(cursor, end);
  }
  return Math.round(idle / 60_000);
}

/**
 * A deliberately broken v2 used only to demonstrate guardrails: it forgets the
 * first appointment it would have had to skip, so it can pick a taken slot.
 */
export function findSlotV2Faulty(input: SlotInput): Date | null {
  const cursor = earliestStart(input).getTime();
  const sorted = [...input.busy].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const skip = sorted.findIndex((b) => b.endsAt.getTime() > cursor);
  return findSlotV2({ ...input, busy: sorted.filter((_, i) => i !== skip) });
}
