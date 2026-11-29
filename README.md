# Predent × Flagsmith

**Changing a dental clinic SaaS safely with self-hosted, open-source Flagsmith.**
Built for the Toggle Wars hackathon (WeMakeDevs × Flagsmith).

Predent is a multi-clinic dental management app. For the hackathon we used
Flagsmith to test real changes to it, to keep patient-adjacent data out of the
experiment pipeline, and to roll back a harmful change automatically.

| Folder | What it is |
|---|---|
| [backend/](backend/) | Predent API (Express, Prisma, PostgreSQL, Redis) with the Flagsmith integration |
| [frontend/](frontend/) | Predent web app (React, Vite) with the Flagsmith integration |
| [flagsmith/](flagsmith/) | Standalone tools for self-hosted Flagsmith, setup scripts, experiment write-ups |

## Features

### Track 01: Test Something Real

| Feature | What it tests | Flagsmith used | Code |
|---|---|---|---|
| **Smart Slots** | A new rule for picking appointment times, canaried to 20% of clinics | Multivariate flag, Node SDK exposures and events, experiment results | [slot-finder.ts](backend/src/modules/appointments/slot-finder.ts), [smart-slots.ts](backend/src/modules/appointments/smart-slots.ts) |
| **ChairSide Challenge** | Does a 3D tooth chart beat a flat one? A short public game at `/challenge` | Multivariate flag, JavaScript SDK, four metrics | [features/challenge](frontend/src/features/challenge/) |
| **Instant Demo Clinic** | Empty first screen against a sample day, at `/demo` | Server-side experiment, kill-switch flag, guardrail metric | [modules/demo](backend/src/modules/demo/) |

### Track 03: Build on Open Source Flagsmith

| Feature | What it does | Code |
|---|---|---|
| **Autopilot** | Watches running experiments and ends a harmful one, serving control to everyone | [autopilot](flagsmith/autopilot/) |
| **ChartSafe** | Privacy gateway: disguises identifiers and allows only listed events and traits | [chartsafe](flagsmith/chartsafe/) |
| **Tenant Kit and starter** | Flags per organisation and plan for Express and React; one-command starter | [tenant-kit](flagsmith/tenant-kit/), [starter](flagsmith/starter/) |
| **Upstream fix** | Makes Flagsmith's sample ratio check read the experiment's real split, with tests | [write-up and patch](flagsmith/docs/upstream-srm-fix.md) |

## Highlights

### Smart Slots

When a booking arrives without a start time, Predent's API puts it right after
the doctor's last one. That leaves gaps, and can pick a past time or run past
closing. (The web app's own form always asks for a time, so this applies to API
bookings that omit it.) The new
rule takes the earliest free gap between now and closing. Both rules run on
every such booking, inside the app's single booking path, and the clinic's flag
decides which one is used. If Flagsmith is unreachable, the old rule is used.

**Result:** 16% fewer idle minutes in a doctor's day (95% interval 12% to 20%),
with no booking conflicts, across 285 simulated clinics.
[Design and results](flagsmith/docs/experiment-f5.md)

### Autopilot

Autopilot reads raw events from Flagsmith's own Postgres every 30 seconds and
tests guardrails with a sequential test that stays valid however often it looks.
In our simulation, re-checking an ordinary test raised false alarms in 36% of
runs with no real difference; Autopilot's did in 2%.

**Drill:** we switched on a planted bug that made the new slot rule offer taken
times. The database refused every clashing booking, Autopilot saw conflicts rise
on the new rule only, and about four minutes later it completed the experiment
with control. The next 33 bookings all used the old rule.
[How it works](flagsmith/autopilot/README.md) ·
[timeline](flagsmith/docs/evidence/autopilot-smart-slots-simulated.jsonl)

### ChartSafe

Flagsmith's browser SDK sends identity traits with events, and a self-hosted
warehouse keeps them. ChartSafe sits in front of Flagsmith: identifiers become
keyed hashes, unlisted events and traits are removed, and the dashboard and
admin API aren't reachable through it. An audit command scans stored events for
personal data. [Details](flagsmith/chartsafe/README.md)

## About the results

- **All experiment results here come from simulated traffic.** No real users or
  patients took part. Smart Slots traffic went through Predent's real API and
  booking code; the chart experiment's simulation used a script with a planted
  effect.
- The instant demo's main metric favours the sample day by design
  ([why](flagsmith/docs/experiment-f2.md)).
- The pre-registered chart experiment ([design](flagsmith/docs/experiment-f1.md))
  has not been run with real players.

## Quick start

### Flagsmith tools only (needs Docker)

```bash
cd flagsmith/starter
docker compose up --build
```

Starts Flagsmith, ChartSafe and a small sample app. See the
[starter guide](flagsmith/starter/README.md).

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

| Where | Command |
|---|---|
| ChartSafe, Autopilot, Express kit | `npm install && npm test` in each folder |
| Slot rules and flags | `npx tsx --test tests/slot-finder.test.ts tests/tenant-flags.test.ts` in `backend` |
| Smart Slots and demo | Load `backend/.env`, then `npx tsx --test tests/smart-slots.test.ts tests/demo.test.ts` |
| Browser | `npm run test:e2e` in `frontend` ([notes](frontend/README.md)) |

The Smart Slots and demo tests create and delete data, and run only against
databases on localhost. One demo test needs at least one non-demo organisation,
so it fails on an empty database.

## Existing and new

**Existed before the hackathon:** the Predent app (patients, appointments,
dental charting including the 3D chart, treatment, billing, labs, analytics).

**Built for the hackathon:**
- everything in `flagsmith/`,
- in `backend`: per-clinic flags and kill switches, the analytics highlights
  beta, instant demo clinics, slot rule v2 with its experiment, and a fix so
  organisations sharing a database share one connection pool,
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
