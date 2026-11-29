# Predent × Flagsmith

Built for Toggle Wars on **Predent**, a multi-clinic dental SaaS, with
**self-hosted open-source Flagsmith**.

| Folder | What it is |
|---|---|
| [chartsafe/](chartsafe/) | Privacy gateway: pseudonymises identities and allowlists what reaches experiment events |
| [autopilot/](autopilot/) | Watches running experiments and rolls a harmful variant back automatically |
| [tenant-kit/](tenant-kit/) | Per-organisation flags for Express and React, with plan targeting and kill switches |
| [starter/](starter/) | Flagsmith + ChartSafe + a sample app, in one command |
| [setup/](setup/) | Scripts that create the flags, metrics and experiments, simulate traffic and read results |
| [docs/](docs/) | Experiment pre-registration and results |

## Fastest way to see it

```bash
cd starter && docker compose up --build
```

## How Flagsmith is used

- **Experimentation:** a multivariate flag A/B tests Predent's 3D tooth chart
  against a 2D one, with exposures and four metrics from the JavaScript SDK.
- **Flags per clinic:** the organisation is the identity and its plan is a trait;
  segments open betas and kill switches turn features off.
- **A server-side experiment:** Predent's instant demo opens either an empty
  clinic or a sample day, assigned and tracked with the Node SDK, behind a kill
  switch flag ([design](docs/experiment-f2.md)).
- **A real backend change, canaried:** Predent's booking slot engine v2 goes to
  20% of clinics through a multivariate flag. Both engines run on every
  booking, so v2 is compared even where v1 is served
  ([design and results](docs/experiment-f5.md)).
- **Guardrails that act:** Autopilot reads raw events from Flagsmith's own
  Postgres every 30 seconds, tests guardrails with an always-valid sequential
  test, and completes a harmful experiment with control through the admin API.
- **Self-hosting:** all SDK traffic goes through ChartSafe, so the dashboard and
  admin API stay private.

## The rollback drill

Predent's new slot engine was canaried to 20% of clinics, then a planted bug
was switched on with a flag. The database refused the clashing bookings,
Autopilot saw conflicts rise on v2 only. About four minutes after the fault
went on, once 35 clinics had reached v2, it ended the experiment with control. The next 33 bookings all used v1. This is simulated
traffic through Predent's real API; see [docs/experiment-f5.md](docs/experiment-f5.md).

```bash
cd setup
node --env-file=.env seed.ts --start slots@local
node load-slots.ts --clinics 150                       # healthy traffic
# start Autopilot (see ../autopilot/README.md), then plant the bug:
node --env-file=.env --env-file=.env.keys toggle.ts local smart_slots_fault on
node load-slots.ts --clinics 150 --seed 23             # repeat with a new seed until it rolls back
node --env-file=.env --env-file=.env.keys toggle.ts local smart_slots_fault off
```

## Full setup

1. Start Flagsmith with `EXPERIMENTATION_ENABLED=true`.
2. Create an admin API key (Organisation settings → API Access) and put it in
   `setup/.env` (copy `setup/.env.example`; add a 32+ character `CHARTSAFE_KEY`).
3. ```bash
   cd setup && npm install
   node --env-file=.env seed.ts
   node --env-file=.env --env-file=.env.keys sync-plans.ts local
   cd ../chartsafe && npm install
   node --env-file=../setup/.env src/cli.ts serve
   ```
4. Simulated experiment runs:
   ```bash
   cd setup
   node --env-file=.env seed.ts --start chart@simulation-aa
   node --env-file=.env seed.ts --start chart@simulation-effect
   node --env-file=.env.keys simulate.ts aa
   node --env-file=.env.keys simulate.ts effect
   node --env-file=.env --env-file=.env.keys results.ts simulation-effect
   ```

## What we learned about Flagsmith Experimentation (2.295.2)

- A **mean** metric counts identities that sent no value as 0. In our
  simulation a variant planted to be slower looked faster, because more people
  abandoned it.
- The **sample ratio check** returned nothing for our experiments with 400
  identities: the split lives in a segment override while the check reads the
  environment default, which is 0%. `setup/results.ts` runs its own.
- The sample ratio check reading the environment default is a known `TODO` in
  `_expected_variant_shares`. We wrote a fix with tests
  ([docs/upstream-srm-fix.md](docs/upstream-srm-fix.md)).
- Re-checking an ordinary test every few minutes inflates false alarms: 36% of
  our simulated A/A runs "found" a difference. Autopilot's sequential test: 2%.
- Variant **keys are ignored** when a flag is created with its variants. Set them
  through the variant endpoint, or no exposures are recorded.

## Existing and new

See the [root README](../README.md#existing-and-new).

## Licence

Everything in this folder is open source under the [MIT License](LICENSE). The
Predent app in `../backend` and `../frontend` is not.
