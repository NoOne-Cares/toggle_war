# Predent × Flagsmith

**Changing a dental clinic SaaS safely with self-hosted, open-source Flagsmith.**
Built for the Toggle Wars hackathon (WeMakeDevs × Flagsmith).

Predent is a multi-clinic dental management app. For the hackathon we used
Flagsmith to test real changes to it, to limit what reaches the experiment
pipeline, to control features per clinic, and to roll back a harmful change
automatically.

> **All experiment results in this repository come from simulated traffic.** No
> real users or patients took part. See [About the results](#about-the-results).

## Contents

- [At a glance](#at-a-glance)
- [How it fits together](#how-it-fits-together)
- [Track 01: Test Something Real](#track-01-test-something-real)
- [Track 03: Build on Open Source Flagsmith](#track-03-build-on-open-source-flagsmith)
- [Flags, metrics and events](#flags-metrics-and-events)
- [What we learned about Flagsmith](#what-we-learned-about-flagsmith)
- [About the results](#about-the-results)
- [Quick start](#quick-start)
- [Tests](#tests)
- [Existing and new](#existing-and-new)
- [Licence](#licence)

## At a glance

| Folder | What it is |
|---|---|
| [backend/](backend/) | Predent API (Express, Prisma, PostgreSQL, Redis) with the Flagsmith integration |
| [frontend/](frontend/) | Predent web app (React, Vite) with the Flagsmith integration |
| [flagsmith/](flagsmith/) | Standalone tools for self-hosted Flagsmith, setup scripts, experiment write-ups |

| # | Feature | Track | In one line |
|---|---|---|---|
| 1 | [Smart Slots](#1-smart-slots) | 01 | A new appointment slot rule, canaried to 20% of clinics |
| 2 | [ChairSide Challenge](#2-chairside-challenge) | 01 | A 3D against 2D tooth chart experiment, played as a game |
| 3 | [Instant Demo Clinic](#3-instant-demo-clinic) | 01 | A server-side experiment on a new visitor's first screen, behind a kill switch |
| 4 | [Autopilot](#4-autopilot) | 03 | Watches experiments and rolls a harmful variant back |
| 5 | [ChartSafe](#5-chartsafe) | 03 | A privacy gateway in front of self-hosted Flagsmith |
| 6 | [Tenant Kit](#6-tenant-kit) | 03 | Flags per organisation and plan, for Express and React |
| 7 | [Per-clinic flags in Predent](#7-per-clinic-flags-in-predent) | 03 | Plan kill switches and a beta report, using the kit |
| 8 | [One-command starter](#8-one-command-starter) | 03 | Flagsmith, ChartSafe and a sample app with one command |
| 9 | [Setup and experiment scripts](#9-setup-and-experiment-scripts) | Both | Flags and experiments as code, traffic, results |
| 10 | [Upstream Flagsmith fix](#10-upstream-flagsmith-fix) | 03 | The sample ratio check reads the experiment's real split |

### Flagsmith capabilities used

| Capability | Where |
|---|---|
| Boolean flags | Demo sign-up switch, analytics beta, plan kill switch, fault injection |
| Multivariate flags with variant keys | Smart Slots, tooth chart, demo first screen |
| Experiments, exposures, metrics and results | Features 1 to 3 |
| JavaScript SDK | ChairSide Challenge, per-clinic flags in the web app |
| Node.js SDK | Smart Slots, demo experiment, per-clinic flags in the API |
| Identities and traits | The clinic is the identity; its plan is a trait |
| Segments and segment overrides | Plan targeting, written from a plan matrix |
| Admin REST API | Seeding, results, toggles, Autopilot's rollback |
| "Flagsmith database" warehouse (self-hosted) | Experiment events, read by Autopilot and the ChartSafe audit |

## How it fits together

```text
 Browser (JavaScript SDK) ─┐
                           ├─► ChartSafe :8787 ─► Flagsmith :8000 ─► events table (Postgres)
 Predent API (Node SDK) ───┘      disguises IDs,      flags, experiments,        │
                                  allowlists data     admin API ◄── Autopilot ◄──┘
                                                                    reads events, rolls back
```

---

## Track 01: Test Something Real

### 1. Smart Slots

**Question:** can a different slot rule leave doctors with less idle time,
without causing booking problems?

When a booking arrives without a start time, Predent's API puts it right after
the doctor's last one. (The web app's own form always asks for a time, so this
applies to API bookings that omit it.)

| | v1 (current) | v2 (new) |
|---|---|---|
| Rule | After the doctor's last appointment of the day | Earliest free gap long enough, from now to closing |
| Gaps before the last appointment | Skipped | Filled |
| Late in the day | Can pick a time that has passed | Starts from now |
| Day full | Books after closing | Falls back to v1 and records it |

Example, with a booking at 08:00 and another at 12:00: the next one goes to
**12:30** under v1 and **08:30** under v2.

**How it works**
- The multivariate flag `smart_slots` serves v2 to 20% of clinics.
- **Both rules run** on every such booking, so differences are recorded even for
  clinics still on v1 (shadow comparison).
- The change sits inside the app's single booking path.
- If Flagsmith is unreachable, v1 is used.
- The database's exclusion constraint still refuses any double booking.
- `smart_slots_fault` plants a bug in v2 for rollback drills. The code ignores it
  in production.

| Role | Event | Better |
|---|---|---|
| Primary | `gap_minutes`: idle minutes left in the doctor's day | lower |
| Secondary | `past_slot`: booked a time that has passed | lower |
| Guardrail | `booking_conflict`: the database refused the chosen slot | must not rise |
| Guardrail | `past_closing`: the slot ends after closing | must not rise |

**Result (simulated clinics, real API and booking code, 285 clinics)**

| | v1 (n=228) | v2 (n=57) | Flagsmith |
|---|---|---|---|
| Idle minutes left in the day | 393.9 | 331.0 | **−16.0%** [−20.0%, −11.9%] |
| Booking conflicts | 0 | 0 | |
| Slots after closing | 0 | 0 | |

The runs were at night, so v1's past-time problem shows only in unit tests.

Code: [slot-finder.ts](backend/src/modules/appointments/slot-finder.ts) ·
[smart-slots.ts](backend/src/modules/appointments/smart-slots.ts) ·
[design and results](flagsmith/docs/experiment-f5.md)

### 2. ChairSide Challenge

**Question:** does Predent's 3D tooth chart help people chart faster and more
accurately than a flat one, or does it only look better?

A public game at `/challenge`: find three teeth by their dental numbers and mark
a surface on each (36 occlusal, 11 mesial, 47 distal).

**How it works**
- The flag `tooth_chart_style` assigns a 2D SVG chart or the 3D chart, 50/50.
- The exposure is recorded on **Start**, before the chart loads, so people who
  give up waiting are still counted. Closing the page mid-game counts as giving up.
- Only a browser's first attempt is measured; replays are practice.
- The 3D library and model download only for players in the 3D variant.
- If the flag service is slow or down, the game still works (2D, nothing recorded).
- Both variants share the instructions and surface buttons, so only the chart differs.

| Event | Meaning |
|---|---|
| `challenge_completed` | Primary: all three marked |
| `wrong_tooth` | A tap on the wrong tooth |
| `task_ms` | Time from Start to the last surface |
| `challenge_abandoned` | Guardrail: gave up or left |

**Simulation results (400 simulated players per run)**

| Run | Completion, 2D → 3D | What Flagsmith found |
|---|---|---|
| A/A: identical behaviour | 71.7% → 75.9% | No clear difference on any metric |
| Planted effect | 70.8% → 49.5% | Completion −30.1%, wrong taps −33.2%, abandonment +72.9% |

This shows the pipeline detects a real difference and stays quiet without one.
It says **nothing about which chart real people do better with**.

Code: [features/challenge](frontend/src/features/challenge/) ·
[pre-registration](flagsmith/docs/experiment-f1.md)

### 3. Instant Demo Clinic

**Question:** does a new visitor take a first step more often when the demo opens
on a sample day of patients, compared with an empty clinic?

At `/demo`, one click creates a temporary clinic and signs the visitor in.

**How it works**
- The API assigns `demo_first_screen` (empty or sample day) with the Node SDK and
  records the exposure.
- `first_action` fires when the visitor opens or adds a patient, or books.
  `demo_error` is the guardrail.
- The sample day is six obviously fictional patients, booked through the same
  booking path as every other channel.

**Safety**
- **Kill switch:** demos are refused if `demo_signups_enabled` is off or
  Flagsmith is unreachable.
- 5 demos per hour per address (configurable) and 500 live demos in total.
- An hourly job deletes demos older than 24 hours. It refuses to delete any
  organisation that isn't marked as a demo.
- Creation is written to the audit log, and one demo cannot read another's data.

**Result:** none to claim. In local test runs both variants acted almost every
time, because the load script acts in each demo. The main metric also favours the
sample day by design, since it offers a patient to open
([why](flagsmith/docs/experiment-f2.md)).

Code: [modules/demo](backend/src/modules/demo/) ·
[demo page](frontend/src/features/demo/)

---

## Track 03: Build on Open Source Flagsmith

### 4. Autopilot

**Problem:** a harmful variant keeps running until someone looks.

Autopilot reads raw experiment events from Flagsmith's own Postgres every 30
seconds. When a variant is doing harm, it ends the experiment through the admin
API and everyone gets the old version.

| Check | Method |
|---|---|
| Guardrails | Sequential test (mSPRT) on per-identity means, valid however often it looks |
| Traffic split | Sequential sample ratio test against the experiment's real rollout split |

- **Actions:** complete with control, pause, or turn on a kill-switch flag.
- It waits for a minimum number of identities, and acts only in the harmful direction.
- It acts once, retries a failed action, and never acts on data it couldn't read.
- Dry-run mode, a JSON timeline with aggregates only, and a local report page
  with evidence curves.

**Why a sequential test:** in our simulation, re-checking an ordinary test raised
false alarms in **36%** of runs with no real difference. Autopilot's did in
**2%**, and it caught a planted harm after a median of 25 identities per arm.

**Rollback drill (simulated traffic)**
1. v2 slot rule canaried to 20% of clinics; healthy traffic, nothing happens.
2. A planted bug makes v2 offer taken times. The database refuses each clash.
3. About four minutes later, with 35 clinics on v2, Autopilot completes the
   experiment with control.
4. The next 33 bookings all use v1.

[Guide](flagsmith/autopilot/README.md) ·
[timeline](flagsmith/docs/evidence/autopilot-smart-slots-simulated.jsonl) ·
[saved report](flagsmith/docs/evidence/autopilot-report-simulated.html)

### 5. ChartSafe

**Problem:** the browser SDK attaches an identity's traits to experiment events,
and a self-hosted warehouse keeps them. For a health app, that can mean personal
data spreading into analytics.

ChartSafe sits between the SDKs and Flagsmith. Adopting it means changing two URLs.

- **Allowlist:** only events, traits, values and metadata listed in
  [chartsafe.yml](flagsmith/chartsafe/chartsafe.yml) pass. Rules that would allow
  any free text are refused at startup.
- **Pseudonyms:** identifiers become a keyed hash, the same on every route, so
  bucketing and conversion matching still work. The app still sees its own ID.
- **Safety net:** values that look like an email, phone number or 12-digit ID are
  removed even under an allowed key.
- **Small public surface:** only SDK routes are forwarded; the dashboard and admin
  API return 404.
- **Tools:** a live report page, `audit` (scans stored events for personal data),
  `hash` (find an identity in the dashboard) and `purge` (delete old events).

In our local run, an audit of more than 9,500 stored events found no raw
identifiers and no matches for personal data. The detectors match patterns, and
this is not a compliance certification.

[Guide and limits](flagsmith/chartsafe/README.md)

### 6. Tenant Kit

**Problem:** multi-tenant software needs flags per **organisation and plan**, not
per user.

```ts
const flags = createTenantFlags({
  environmentKey: process.env.FLAGSMITH_SERVER_KEY,
  resolveTenant: (req) => ({ id: req.auth.orgId, traits: { plan: req.auth.plan } }),
});

app.get("/beta", flags.requireFlag("new_reports"), handler);   // open while ON
app.get("/export", flags.killSwitch("kill_export"), handler);  // blocked while ON
```

| Behaviour | |
|---|---|
| Identity | The organisation (`org:<id>`), so no user data is sent |
| `requireFlag` when Flagsmith is down | Uses the fallback (closed by default) |
| `killSwitch` when Flagsmith is down | Blocks nothing |
| Speed | Flags cached per organisation; requests wait a limited time; a changed plan applies at once |
| React | `TenantFlagsProvider`, `useTenantFlag`, `<Flagged>`; flags never carry over between organisations |

[Guide](flagsmith/tenant-kit/README.md)

### 7. Per-clinic flags in Predent

The kit in real use. **The billing database stays the source of truth for paid
plans:** a flag can take a feature away or open a beta, and can never grant a
paid feature.

- **Kill switches:** turning `kill_<feature>` on switches a plan feature off for
  the matching clinics (`kill_analytics` is set up).
- **Beta:** `analytics_v2_beta` opens **Analytics → Highlights**, the three
  figures that moved most against the previous period. A segment opens it to the
  Pro+ plan.
- The API enforces it; the web app only hides the tab to match.
- Only the clinic's ID and plan code are sent: never a user or patient.

Code: [require-feature.ts](backend/src/middlewares/require-feature.ts) ·
[tenant-flags](backend/src/lib/tenant-flags/) ·
[clinic-flags.tsx](frontend/src/features/dashboard/components/clinic-flags.tsx)

### 8. One-command starter

```bash
cd flagsmith/starter
docker compose up --build
```

Starts open-source Flagsmith, ChartSafe and "Acme Clinic", a sample app with two
clinics on different plans. On first start it creates the admin account, project,
flags and plan segment, and prints the dashboard login. Switch `kill_reports` on
in Flagsmith and watch both clinics change.
[Guide](flagsmith/starter/README.md)

### 9. Setup and experiment scripts

In [flagsmith/setup](flagsmith/setup/):

| Script | What it does |
|---|---|
| `seed.ts` | Creates the project, environments, flags, metrics and experiments from [one file](flagsmith/setup/flagsmith-model.json); safe to rerun |
| `sync-plans.ts` | Turns [a plan matrix](flagsmith/setup/plans.json) into segments and overrides |
| `simulate.ts` | Seeded simulated players: A/A and planted-effect runs |
| `load-slots.ts` | Simulated clinics booking through Predent's real API |
| `results.ts` | Refreshes and prints results, with its own sample ratio check |
| `toggle.ts` | Turns a flag on or off in an environment |

Experiments were pre-registered or had their decision rules written down:
[chart](flagsmith/docs/experiment-f1.md), [demo](flagsmith/docs/experiment-f2.md),
[slots](flagsmith/docs/experiment-f5.md).

### 10. Upstream Flagsmith fix

Flagsmith's sample ratio mismatch check read the environment's default split
(usually 0%) instead of the experiment's rollout, a known `TODO` in
`_expected_variant_shares`. Our fix reads the rollout split, with two new tests.
Flagsmith's experimentation unit tests passed locally (915; ClickHouse tests not
run). **It has not been submitted upstream.**
[Write-up and patch](flagsmith/docs/upstream-srm-fix.md)

### Also fixed in Predent

Load testing showed the API opening a database connection pool **per
organisation**, even when organisations share a database, which exhausted
Postgres connections. Clients are now shared per database
([tenant-db.ts](backend/src/lib/tenant-db.ts)).

---

## Flags, metrics and events

| Flag | Type | Purpose |
|---|---|---|
| `smart_slots` | Multivariate (`v1` / `v2`, 20%) | Slot rule experiment |
| `smart_slots_fault` | Boolean | Planted bug for drills; ignored in production |
| `tooth_chart_style` | Multivariate (`2d` / `3d`, 50%) | Chart experiment |
| `demo_first_screen` | Multivariate (empty / sample day, 50%) | Demo experiment |
| `demo_signups_enabled` | Boolean | Kill switch for instant demos |
| `analytics_v2_beta` | Boolean + plan segment | Beta report |
| `kill_analytics` | Boolean | Switches analytics off |

Events: `gap_minutes`, `past_slot`, `past_closing`, `booking_conflict`,
`slot_differs`, `challenge_completed`, `wrong_tooth`, `task_ms`,
`challenge_abandoned`, `first_action`, `demo_error`.

## What we learned about Flagsmith

Observed on self-hosted 2.295.2:

- A **mean** metric counts identities that sent no value as 0. A variant we had
  planted to be slower looked faster, because more people abandoned it.
- The **sample ratio check** returned nothing for our rollout experiments (see
  the fix above). `results.ts` and Autopilot check the split themselves.
- Variant **keys are ignored** when a flag is created with its variants. Set them
  through the variant endpoint, or no exposures are recorded.
- Results show an inference only from 50 identities per variant, and can be
  refreshed once every 5 minutes.

## About the results

- **All traffic was simulated.** Smart Slots and the demo went through Predent's
  real API on a local machine; the chart simulation used a script with a known
  planted effect.
- These results show the methods working. They don't show how real clinics or
  dentists behave.
- The chart experiment has not been run with real players.
- The demo experiment's main metric favours the sample day by design.
- Don't change an experiment's split while Autopilot watches it; start a new
  experiment instead.

---

## Quick start

### Flagsmith tools only (needs Docker)

Use the [one-command starter](#8-one-command-starter).

### The full app

You need Node 22.18 or newer, Docker, and about 15 minutes.

**1. Flagsmith.** Run open-source Flagsmith with Docker Compose
([self-hosting guide](https://docs.flagsmith.com/deployment-self-hosting/getting-started))
with `EXPERIMENTATION_ENABLED=true`. We used version 2.295.2. Sign up at
http://localhost:8000, then create an admin key under
Organisation settings → API Access.

**2. Flags, metrics and experiments.**

```bash
cd flagsmith/setup
npm install
cp .env.example .env     # add the admin key and a 32+ character CHARTSAFE_KEY
node --env-file=.env seed.ts --start chart@local
node --env-file=.env seed.ts --start demo@local
node --env-file=.env seed.ts --start slots@local
node --env-file=.env --env-file=.env.keys sync-plans.ts local
```

The environment keys are written to `setup/.env.keys`.

**3. ChartSafe** (leave it running):

```bash
cd flagsmith/chartsafe
npm install
node --env-file=../setup/.env src/cli.ts serve
```

**4. Databases:**

```bash
docker run -d --name predent-pg -e POSTGRES_PASSWORD=postgres -p 127.0.0.1:5433:5432 postgres:15-alpine
docker run -d --name predent-redis -p 127.0.0.1:6380:6379 redis:7.4-alpine
docker exec predent-pg psql -U postgres -c "create database predent_control" -c "create database predent_tenant_shared"
```

**5. Backend:**

```bash
cd backend
npm install
cp .env.example .env
```

In `backend/.env` change the database ports to `5433`, set
`REDIS_URL=redis://localhost:6380`, set `JWT_SECRET` to any long random string,
set `FLAGSMITH_SERVER_KEY` to `SERVER_KEY_LOCAL` from step 2, and raise
`DEMO_STARTS_PER_HOUR` to `200` for load runs. Then:

```bash
npm run prisma:generate
npm run prisma:deploy:control
npm run prisma:deploy:tenant
npm run dev          # API on :4000
npm run worker       # in a second terminal
```

**6. Frontend:**

```bash
cd frontend
npm install
cp .env.example .env
cp public/flagsmith-config.example.json public/flagsmith-config.json
```

In `public/flagsmith-config.json` set `gatewayUrl` to `http://localhost:8787`
and `environmentKey` to `CLIENT_KEY_LOCAL`. Then `npm run dev`.

| Open | |
|---|---|
| http://localhost:5173/challenge | The tooth chart game |
| http://localhost:5173/demo | A temporary demo clinic, no sign-up |
| http://localhost:8000 | Flagsmith: flags, experiments, results |
| http://127.0.0.1:8788 | ChartSafe report |

### Run the rollback drill

```bash
cd flagsmith/setup
node load-slots.ts --clinics 150                   # healthy traffic
# start Autopilot: see ../autopilot/README.md
node --env-file=.env --env-file=.env.keys toggle.ts local smart_slots_fault on
node load-slots.ts --clinics 150 --seed 23         # repeat with a new seed until it rolls back
node --env-file=.env --env-file=.env.keys toggle.ts local smart_slots_fault off
```

## Tests

| Where | Covers | Command |
|---|---|---|
| ChartSafe (30) | Allowlist, pseudonyms, blocked routes, the real JavaScript SDK | `npm install && npm test` in `flagsmith/chartsafe` |
| Autopilot (19) | False alarm rate, detection, act once, dry run, failures | `npm install && npm test` in `flagsmith/autopilot` |
| Express kit (9) | Gates, kill switches, outages, caching | `npm install && npm test` in `flagsmith/tenant-kit/express` |
| Slot rules and plan flags (13) | Both rules; a flag can't grant an unpaid feature | `npx tsx --test tests/slot-finder.test.ts tests/tenant-flags.test.ts` in `backend` |
| Smart Slots and demo (11) | Parallel bookings never double-book, fallback, isolation, cleanup | Load `backend/.env`, then `npx tsx --test tests/smart-slots.test.ts tests/demo.test.ts` |
| Browser | The game, the beta tab and the demo page, among the app's tests | `npm run test:e2e` in `frontend` ([notes](frontend/README.md)) |

The Smart Slots and demo tests create and delete data, and run only against
databases on localhost. One demo test needs at least one non-demo organisation,
so it fails on an empty database.

## Existing and new

**Existed before the hackathon:** the Predent app (patients, appointments,
dental charting including the 3D chart, treatment, billing, labs, analytics).

**Built for the hackathon:**
- everything in `flagsmith/`,
- in `backend`: per-clinic flags and kill switches, the analytics highlights
  beta, instant demo clinics, slot rule v2 with its experiment, and the shared
  connection pool fix,
- in `frontend`: the ChairSide Challenge with its 2D chart, the demo page,
  per-clinic flags and the highlights tab.

## Licence

| Folder | Licence |
|---|---|
| [flagsmith/](flagsmith/): Autopilot, ChartSafe, Tenant Kit, starter, scripts and write-ups | **Open source, [MIT](flagsmith/LICENSE)** |
| [backend/](backend/), [frontend/](frontend/) and everything else | **All rights reserved** ([LICENSE](LICENSE)): published only for judging the hackathon |

The copies of the Tenant Kit inside `backend/` and `frontend/` fall under those
folders' terms; use the MIT originals in `flagsmith/tenant-kit/`. Third-party
material keeps its own licence.

## Notes

- For local trials. The Docker files and `.env.example` templates hold demo
  values only.
- The 3D tooth models in `frontend/src/assets/models` are third-party assets
  used under licence. Check their licence before reusing them.
