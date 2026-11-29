// One-off migration: appointments booked before the timezone-aware fix (see
// src/modules/appointments/appointment.util.ts) had their starts_at/ends_at
// computed by treating the LOCAL wall-clock date+time as literal UTC,
// instead of converting it via the organization's actual `timezone`. For any
// org ahead of UTC (e.g. the default, Asia/Kolkata, +5:30) this stored every
// appointment's instant later than intended by exactly that offset.
//
// This corrects every NOT-YET-TERMINAL appointment (requested / confirmed /
// checked_in / in_consultation / rescheduled) by shifting BOTH starts_at and
// ends_at earlier by the organization's fixed UTC offset — safe because
// neither field has been touched by any real-time-derived logic yet for
// those statuses.
//
// Deliberately SKIPS completed/no_show appointments: their endsAt was set to
// the real instant they were marked (via `new Date()` in
// finishAndReflowQueue), which was NEVER subject to the naive-encoding bug —
// shifting it would corrupt a genuinely correct timestamp. Cancelled
// appointments are also skipped by default (their timestamps WERE subject to
// the bug and could safely be corrected the same way, but they're excluded
// out of caution for historical records — pass --include-cancelled to
// include them too).
//
// Assumes a fixed, non-DST-observing timezone per org (true for the default,
// Asia/Kolkata) — the offset is computed once from `new Date()` and applied
// uniformly to every affected row regardless of that row's actual date.
//
// Usage:
//   npx tsx scripts/fix-legacy-appointment-times.ts               # dry run
//   npx tsx scripts/fix-legacy-appointment-times.ts --apply       # applies it
//   npx tsx scripts/fix-legacy-appointment-times.ts --apply --include-cancelled

import { controlDb } from "@/lib/control-prisma";
import { getTenantDb } from "@/lib/tenant-db";
import { redis } from "@/lib/redis";

const APPLY = process.argv.includes("--apply");
const INCLUDE_CANCELLED = process.argv.includes("--include-cancelled");

function tzOffsetMs(timezone: string, instant: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const hour = get("hour") % 24;
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), hour, get("minute"), get("second"));
  return asUtc - instant.getTime();
}

async function main() {
  const orgs = await controlDb.organization.findMany({
    where: { deletedAt: null },
    select: { id: true, name: true, timezone: true },
  });

  console.log(
    `${orgs.length} organization(s) found. Mode: ${APPLY ? "APPLY" : "DRY RUN"}${
      INCLUDE_CANCELLED ? " (including cancelled)" : ""
    }\n`,
  );

  const eligibleStatuses = INCLUDE_CANCELLED
    ? (["requested", "confirmed", "checked_in", "in_consultation", "rescheduled", "cancelled"] as const)
    : (["requested", "confirmed", "checked_in", "in_consultation", "rescheduled"] as const);

  for (const org of orgs) {
    try {
      const offsetMs = tzOffsetMs(org.timezone, new Date());
      if (offsetMs === 0) {
        console.log(`- ${org.name} (${org.timezone}): offset is 0, nothing to correct.`);
        continue;
      }

      const tenantDb = await getTenantDb(org.id);

      const eligible = await tenantDb.appointment.findMany({
        where: { organizationId: org.id, status: { in: [...eligibleStatuses] } },
        select: { id: true },
      });

      if (eligible.length === 0) {
        console.log(`- ${org.name} (${org.timezone}, offset ${offsetMs / 60_000}min): no eligible appointments.`);
        continue;
      }

      console.log(
        `- ${org.name} (${org.timezone}, offset ${offsetMs / 60_000}min): ${eligible.length} appointment(s) ${
          APPLY ? "being corrected" : "would be corrected"
        }.`,
      );

      if (APPLY) {
        const offsetSeconds = Math.round(offsetMs / 1000);
        // One UPDATE per appointment rather than a single bulk statement —
        // correcting one appointment's time can legitimately reveal a REAL
        // overlap that the encoding bug was masking (e.g. against a doctor's
        // already-completed appointment, correctly left untouched). A single
        // bulk statement would abort ALL of an org's corrections over ONE
        // such conflict; doing it per-row lets every non-conflicting
        // appointment still get fixed, and surfaces the real conflict
        // instead of silently working around it.
        let corrected = 0;
        for (const { id } of eligible) {
          try {
            await tenantDb.$executeRaw`
              UPDATE "appointments"
              SET "starts_at" = "starts_at" - make_interval(secs => ${offsetSeconds}),
                  "ends_at" = "ends_at" - make_interval(secs => ${offsetSeconds})
              WHERE "id" = ${id}::uuid
            `;
            corrected += 1;
          } catch (err) {
            const message = err instanceof Error ? err.message.split("\n").pop() : String(err);
            console.log(`  -> appointment ${id}: FAILED (needs manual review) — ${message}`);
          }
        }
        console.log(`  -> ${corrected}/${eligible.length} appointment(s) corrected.`);
      }
    } catch (err) {
      // One org's database being broken/unmigrated shouldn't block correcting
      // every other org.
      console.log(`- ${org.name} (${org.id}): SKIPPED due to error —`);
      console.log(err);
    }
  }

  console.log(`\n${APPLY ? "Done." : "Dry run complete — re-run with --apply to actually update the database."}`);
  await controlDb.$disconnect();
  redis.disconnect();
}

main();
