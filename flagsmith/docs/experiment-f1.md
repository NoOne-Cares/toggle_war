# Pre-registration: ChairSide Challenge

Written and committed **before** the experiment is started. Changes after the
start are added at the bottom with a date, never edited above.

## Question

Does Predent's 3D tooth chart help people chart faster and more accurately than
a flat 2D chart?

## Hypothesis

The 3D chart lowers completion on phones, because its model is about 20 MB to
download, but cuts wrong-tooth taps on desktop.

## Design

| | |
|---|---|
| Flag | `tooth_chart_style` (multivariate) |
| Control | 2D SVG chart (`control`, value `2d`) |
| Treatment | 3D odontogram (`three_d`, value `3d`) |
| Split | 50 / 50, all identities enrolled |
| Unit | Anonymous random ID per browser, pseudonymised by ChartSafe |
| Task | Find three teeth by FDI number and mark one surface on each |
| Exposure | Recorded on the **Start** click, before the chart loads |
| Measured | A browser's first attempt only; replays are practice |

Both variants share the same instructions and the same surface buttons. Only the
tooth chart differs.

## Metrics

| Role | Event | Aggregation | Better |
|---|---|---|---|
| Primary | `challenge_completed` | occurrence | higher |
| Secondary | `wrong_tooth` | count | lower |
| Secondary | time from Start to last surface, including chart loading, **among finishers** (from `task_ms`) | computed by `setup/results.ts` | lower |
| Guardrail | `challenge_abandoned` | occurrence | should not increase |

Flagsmith's mean metric counts a player who sent no value as 0, so its own
`task_ms` figure would make a chart that more people abandon look *faster*. It
is marked informational. We divide the total by the number of finishers instead.
Time among finishers is descriptive only: the two groups of finishers are not
randomised.

## Decision rule

- Roll out the 3D chart only if Flagsmith shows at least a 95% chance that it
  beats control on the primary metric and there is no sample ratio mismatch
  (chi-square p of at least 0.001, computed by `setup/results.ts`).
- If control reaches 95% instead, keep the 2D chart.
- Otherwise report **inconclusive** and keep control.

## Sample

Target: at least 100 identities per variant, which can detect a difference of
roughly 20 percentage points in completion. About 175 per variant would be needed
for 15 points. Results are read once, at the planned stop (Sunday 29 November
2026, 14:00 IST).

## Found in the simulation, before the start

Both were seen on Flagsmith 2.295.2 with simulated traffic:

- Mean metrics count identities with no value as 0 (see above).
- Flagsmith's sample ratio check returned nothing with 400 identities. Starting
  an experiment puts the split in a segment override and leaves the environment
  default at 0%, which is what the check reads. We therefore run the check
  ourselves.

## Known limits

- `challenge_abandoned` is sent on "Give up" and on page close. Browsers may
  drop the request sent while closing, so it undercounts. The primary metric
  does not depend on it.
- Players are recruited through our own channels, not a sample of dentists.
- The mobile / desktop split is a secondary, exploratory reading.
