# Smart Slots: testing a real booking change with a canary

Every run below used **simulated traffic** (`setup/load-slots.ts`) through
Predent's real API and booking code, on a local machine. They show the method
working, not how real clinics behave.

## The change

Bookings made without a start time get one from a slot engine, inside
`appointmentService.book()`, the only booking path.

| | v1 (current) | v2 (new) |
|---|---|---|
| Rule | Right after the doctor's last appointment of the day | Earliest free gap long enough, from now to closing |
| Gaps before the last appointment | Skipped | Filled |
| Late in the day | Can book a time that has already passed | Starts from now |
| Day full | Books after closing | Falls back to v1, and `past_closing` records it |

Both engines run on every such booking. The clinic's Flagsmith variant decides
which one is served, so v2's decisions are recorded even for clinics that still
get v1 (`slot_differs`).

## Design

The design and decision rule were fixed in `setup/flagsmith-model.json` before
the healthy run below. This document was written while it ran.

| | |
|---|---|
| Flag | `smart_slots`: control `v1`, variant key `v2` |
| Split | 20% v2 (canary) |
| Unit | Clinic (`org:<id>`), pseudonymised by ChartSafe |
| Exposure | The first booking the engine picks a time for |
| Fail safe | Flagsmith unreachable: v1 |
| Watched by | Autopilot (`autopilot/autopilot.yml`) |

| Role | Event | Aggregation | Better |
|---|---|---|---|
| Primary | `gap_minutes`: idle minutes left in the doctor's day after the booking | mean | lower |
| Secondary | `past_slot`: booked at a time already passed | count | lower |
| Guardrail | `booking_conflict`: the database refused an engine-picked slot | count | must not rise |
| Guardrail | `past_closing`: the slot ends after closing | count | must not rise |

**Decision rule:**
- Widen v2 only if Flagsmith shows at least a 95% chance that `gap_minutes` falls.
- No guardrail may be breached under Autopilot's sequential test (α = 0.05).
- The split must match.

## Run 1: fault drill (experiment 9, rolled back by Autopilot)

1. Healthy traffic first: 40 clinics, no conflicts.
2. Then `smart_slots_fault` was turned on. The planted bug makes v2 forget an
   appointment, so it offers a slot that is already taken.
3. Postgres's exclusion constraint refused those bookings, and each refusal was
   recorded as `booking_conflict`.

What Autopilot saw (checking every 30 seconds):

| Time (UTC) | Clinics v1 / v2 | Conflicts per v2 clinic | log Λ (threshold 3.00) |
|---|---|---|---|
| 20:16:09 | 74 / 15 | 0.58 | 0.23 |
| 20:18:39 | 105 / 24 | 0.96 | 2.03 |
| **20:19:09** | 134 / 35 | 1.23 | **5.87: breach** |

At 20:19:09 Autopilot completed the experiment with rollout decision `control`.
The next 10 clinics made 33 engine-picked bookings, all on v1, with no
conflicts. No patient got a double booking at any point: the database refused
every conflicting slot.
Evidence: [timeline](evidence/autopilot-smart-slots-simulated.jsonl),
[report page](evidence/autopilot-report-simulated.html).

This run's metrics aren't a valid result for v2: they mix fault and healthy
traffic. Its "slots booked in the past" also includes a bug in our load script,
which had dated bookings in UTC, so some fell on the clinic's previous day.

## Run 2: healthy canary (experiment 11)

Run on 29 Nov from 01:52 IST: 310 simulated demo clinics. Results from Flagsmith as of
20:27:55 UTC:

| Metric | v1 (control) | v2 | Flagsmith |
|---|---|---|---|
| Idle minutes left in the doctor's day (primary) | 393.9 (n=228) | 331.0 (n=57) | **−16.0%** [−20.0%, −11.9%], 100% chance better |
| Slots booked in the past | 0 | 0 | |
| Slots ending after closing | 0 | 0 | |
| Booking conflicts | 0 | 0 | |

- The split was 228 / 57 against an expected 80 / 20 (our check: p = 1.00).
- Flagsmith's own split check returned nothing, as noted above.
- Autopilot checked every 30 seconds and found no breach.

**Decision under the rule: widen v2.** The next step is a new experiment at
50%. That isn't done here, because the traffic is simulated.

Why v2 wins: front desks book some patients for set times, which leaves gaps.
v1 always books after the last appointment, so those gaps stay empty. v2 fills
them first.

## Known limits

- **Traffic is simulated.** It shows Predent's booking code and Flagsmith
  working together, not how front desks really book.
- **The runs were at night in India** (about 02:00 IST). No booking fell late in
  the clinic's day, so v1's past-slot bug doesn't show here. It is covered by
  `tests/slot-finder.test.ts`.
- **One booking engine choice per clinic, many bookings.** `gap_minutes` is
  averaged per clinic first, as Flagsmith does for mean metrics.
- **Don't change the split mid-experiment.** Autopilot tests the split against
  the experiment's current rollout. After a ramp from 20% to 50%, earlier
  traffic no longer matches, and it would flag a mismatch. Ramp by starting a
  new experiment.
- The demo clinics used for traffic also count in the instant demo experiment
  (F2) in `local`, which is a pipeline trial anyway.
