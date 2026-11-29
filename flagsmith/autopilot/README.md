# Autopilot

Guardrail monitoring and automatic rollback for **self-hosted Flagsmith**
experiments.

Autopilot reads experiment events straight from Flagsmith's own Postgres
warehouse. It checks each guardrail every 30 seconds with a test that stays
valid however often you look. When a variant is doing harm, it ends the
experiment and serves control to everyone through Flagsmith's admin API, then
logs why.

```text
SDK events → ChartSafe → Flagsmith ─┐
                                    ├─ events table (Postgres) ─→ Autopilot ─→ admin API: complete with control
                                    └─ experiment + rollout split ───┘                      (or pause, or a kill switch)
```

## Why

Flagsmith's results page refreshes on demand. Re-running an ordinary test each
time inflates false alarms. In our simulation, checking a standard z-test every
20 identities flagged a difference in **36%** of A/A experiments (no real
difference). Autopilot's test flagged **2%**, under its 5% setting, and still
caught a planted harm after a median of 25 identities per arm.

Two problems in Flagsmith 2.295.2 also mean a bad variant can run unnoticed:
- Its sample ratio check reads the environment default (0%) rather than the
  experiment's rollout, so it returns nothing. Autopilot reads the real split;
  an upstream fix is in [../docs/upstream-srm-fix.md](../docs/upstream-srm-fix.md).
- Nothing acts on results: someone has to be watching.

## How it decides

| Check | Method | Valid at every look |
|---|---|---|
| Guardrail, per variant | mSPRT on the difference in per-identity means (Johari et al., *Always Valid Inference*), normal mixture scaled to the pooled SD | yes |
| Traffic split | Dirichlet-multinomial sequential test against the rollout's split (Lindon & Malek, 2022) | yes |

- A breach needs both: the evidence crosses log(1/α), and the difference points
  the harmful way (`worseWhen`). An improvement never triggers it.
- It waits until every variant has `minPerVariant` identities.
- It acts once per experiment. A failed action is retried on the next check.
- It never acts on data it couldn't read.

Units follow Flagsmith's definitions:
- One unit per identity.
- Identities exposed to more than one variant are left out.
- Events count from each identity's first exposure, filtered by experiment ID.

## Run

```bash
npm install
export FLAGSMITH_API_URL=http://localhost:8000
export FLAGSMITH_API_KEY=...           # admin key: Organisation settings → API Access
export FLAGSMITH_DATABASE_URL=postgresql://postgres:password@localhost:5432/flagsmith
export CLIENT_KEY_LOCAL=...            # used in autopilot.yml
node src/cli.ts watch --dry-run        # report only
node src/cli.ts watch                  # act
```

Flagsmith's Docker Compose doesn't publish Postgres to your machine. Run
Autopilot on its network instead:

```bash
docker run --rm --network flagsmith_default -p 127.0.0.1:8789:8789 \
  -v "$PWD:/app" -w /app -e AUTOPILOT_REPORT_HOST=0.0.0.0 \
  -e FLAGSMITH_API_URL=http://flagsmith:8000 -e FLAGSMITH_API_KEY -e CLIENT_KEY_LOCAL \
  -e FLAGSMITH_DATABASE_URL=postgresql://postgres:password@postgres:5432/flagsmith \
  node:24-alpine node src/cli.ts watch
```

- The report is at http://127.0.0.1:8789: evidence curves against the threshold,
  the latest numbers and every decision.
- Each check is appended to `state/timeline.jsonl`. It holds aggregates only,
  never identifiers.

## Configure

```yaml
alpha: 0.05
intervalSeconds: 30
experiments:
  - name: smart-slots
    environmentKey: ${CLIENT_KEY_LOCAL}
    feature: smart_slots        # watches this feature's running experiment
    minPerVariant: 5
    srm: true
    action: complete_control    # or pause, or kill_flag with killFlag: <flag>
    guardrails:
      - event: booking_conflict
        worseWhen: higher
```

## Tests

`npm test` covers:
- the A/A false alarm rate over 1,000 seeded experiments,
- detection of a planted harm,
- the sequential split check,
- acting once, dry run, a failed action, and an unreachable warehouse,
- configuration errors,
- HTML escaping in the report.

## Limits

- **Variances are estimated from the data.** The test's guarantee is
  approximate for small samples; `minPerVariant` sets the floor.
- **It reads the "Flagsmith database" warehouse only.** Flagsmith's docs
  describe that warehouse as suited to evaluation, not large production
  volumes.
- **Don't change the split mid-experiment.** Earlier traffic no longer matches
  the new split, so the split check would fire. Start a new experiment
  instead.
- **It needs an admin API key.** Keep it and the report private.
