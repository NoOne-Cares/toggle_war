// Smart Slots: a new slot engine (v2) rolled out per clinic with a Flagsmith
// experiment, while both engines run on every booking without a start time.
//
// Flags (both optional; without Flagsmith every clinic stays on v1):
//   smart_slots        multivariate; variant key "v2" serves the new engine
//   smart_slots_fault  demo only: makes v2 pick a taken slot, so the
//                      booking_conflict guardrail has something to catch.
//                      Ignored when NODE_ENV is production.
//
// Events, all against the clinic's pseudonymised ID:
//   slot_differs      v1 and v2 would choose differently (shadow comparison)
//   gap_minutes       idle minutes left in the doctor's day (primary metric)
//   past_slot         the served slot starts before now (v1 does this late in
//                     the day: it follows the last appointment, even a past one)
//   past_closing      the served slot ends after closing (guardrail)
//   booking_conflict  the served slot was already taken (guardrail; book())
import { tenantFlags } from "@/lib/tenant-flags";
import { experiments } from "@/lib/tenant-flags/experiments";
import {
  findSlotV1,
  findSlotV2,
  findSlotV2Faulty,
  gapMinutes,
  type SlotInput,
} from "@/modules/appointments/slot-finder";

export const SMART_SLOTS = "smart_slots";
export const SMART_SLOTS_FAULT = "smart_slots_fault";
export type SlotEngine = "v1" | "v2";

async function faultInjected(organizationId: string): Promise<boolean> {
  if (process.env.NODE_ENV === "production") return false;
  const flags = await tenantFlags.forTenant({ id: organizationId });
  return flags.enabled(SMART_SLOTS_FAULT, false);
}

export async function chooseSlot(
  organizationId: string,
  input: SlotInput,
): Promise<{ startsAt: Date; engine: SlotEngine }> {
  const variant = await experiments.assignVariant(SMART_SLOTS, organizationId, {});
  const engine: SlotEngine = variant === "v2" ? "v2" : "v1";

  const v1 = findSlotV1(input);
  const v2 = findSlotV2(input);
  if (v1.getTime() !== v2?.getTime()) experiments.track("slot_differs", organizationId);

  let served = v1;
  if (engine === "v2") {
    const candidate = (await faultInjected(organizationId)) ? findSlotV2Faulty(input) : v2;
    // A full day: keep the old behaviour rather than refuse the booking.
    served = candidate ?? v1;
  }

  experiments.track("gap_minutes", organizationId, gapMinutes(input, served));
  if (served.getTime() < input.now.getTime() - 60_000) experiments.track("past_slot", organizationId);
  if (served.getTime() + input.durationMs > input.closing.getTime()) {
    experiments.track("past_closing", organizationId);
  }
  return { startsAt: served, engine };
}

export function recordBookingConflict(organizationId: string) {
  experiments.track("booking_conflict", organizationId);
}
