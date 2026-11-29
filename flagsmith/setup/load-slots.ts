// Simulated traffic for the Smart Slots experiment, through Predent's REAL API
// (local only). Each simulated clinic is an instant demo clinic. It books a
// couple of appointments for set times, the way a front desk does, then several
// "next free slot" bookings, which is where the two slot engines differ. Every
// event comes from Predent's booking code; nothing here talks to Flagsmith.
//
//   node load-slots.ts [--clinics 40] [--parallel 4] [--api http://localhost:4000/api/v1]
//
// Label anything produced by this script as simulated.
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    clinics: { type: "string", default: "40" },
    parallel: { type: "string", default: "4" },
    api: { type: "string", default: "http://localhost:4000/api/v1" },
    seed: { type: "string", default: "7" },
    // Demo clinics are created in this timezone; "today" means today there.
    timezone: { type: "string", default: "Asia/Kolkata" },
  },
});

const api = values.api!;
if (!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(api)) throw new Error("Only a local Predent API, please");

// Small seeded generator, so a run can be repeated.
let state = Number(values.seed);
const random = () => ((state = (state * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)]!;

const runId = Date.now().toString(36);
let sequence = 0;
const tally = { clinics: 0, booked: 0, conflicts: 0, failed: 0, v1: 0, v2: 0 };

async function post(path: string, body: unknown, token?: string, ip?: string) {
  const response = await fetch(api + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token && { authorization: `Bearer ${token}` }),
      ...(ip && { "x-forwarded-for": ip }),
    },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json().catch(() => ({}))) as any };
}

const day = (offset: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: values.timezone }).format(new Date(Date.now() + offset * 86_400_000));

async function simulateClinic(index: number) {
  const ip = `10.77.${Math.floor(index / 250) % 250}.${(index % 250) + 1}`;
  const started = await post("/demo/start", {}, undefined, ip);
  if (started.status !== 201) {
    tally.failed++;
    console.warn(`clinic ${index}: demo refused (${started.status}) ${started.body?.message ?? ""}`);
    return;
  }
  tally.clinics++;
  const { accessToken, user } = started.body.data;
  const date = day(random() < 0.5 ? 0 : 1);

  const book = async (startTime?: string) => {
    const result = await post(
      "/appointments",
      {
        doctorId: user.id,
        date,
        ...(startTime && { startTime }),
        durationMinutes: pick([15, 30, 30, 45]),
        firstName: "Simulated",
        lastName: `Patient ${++sequence}`,
        phone: `+9188${runId.slice(-4)}${String(sequence).padStart(5, "0")}`.slice(0, 16),
      },
      accessToken,
    );
    if (result.status === 201) {
      tally.booked++;
      if (result.body.data.slotEngine) tally[result.body.data.slotEngine as "v1" | "v2"]++;
    } else if (result.status === 409) tally.conflicts++;
    else tally.failed++;
  };

  // Set-time bookings first, leaving gaps.
  for (const time of [pick(["10:00", "10:30", "11:00"]), pick(["14:00", "15:30", "16:00"])]) await book(time);
  // Then "next free slot" bookings.
  const auto = 2 + Math.floor(random() * 4);
  for (let i = 0; i < auto; i++) await book();
}

const total = Number(values.clinics);
const parallel = Number(values.parallel);
let next = 0;
const startedAt = Date.now();
await Promise.all(
  Array.from({ length: parallel }, async () => {
    while (next < total) await simulateClinic(next++);
  }),
);
console.log(
  `Simulated ${tally.clinics} clinics in ${Math.round((Date.now() - startedAt) / 1000)}s: ` +
    `${tally.booked} bookings (auto: v1 ${tally.v1}, v2 ${tally.v2}), ${tally.conflicts} conflicts, ${tally.failed} failed`,
);
