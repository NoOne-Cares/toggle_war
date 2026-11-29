# Pre-registration: Instant demo first screen

Written before the `production` experiment is started. Runs in the `local` and
test environments are trials of the pipeline, not results.

## Question

Does a new visitor act sooner when their demo clinic opens on a sample day of
patients, compared with an empty clinic?

## Hypothesis

A clinic that opens on a sample day gets a first action more often than an empty
one.

## Design

| | |
|---|---|
| Flag | `demo_first_screen` (multivariate) |
| Control | Empty clinic (`control`, value `empty`) |
| Treatment | Six sample patients booked from the current time (`sample_day`) |
| Split | 50 / 50 |
| Unit | The demo organization (`org:<id>`), pseudonymised by ChartSafe |
| Exposure | Recorded by the server when the demo clinic is created |
| Kill switch | `demo_signups_enabled`; demos are refused if it is off or Flagsmith is unreachable |

## Metrics

| Role | Event | Aggregation | Better |
|---|---|---|---|
| Primary | `first_action`: opening a patient, adding one, or booking | occurrence | higher |
| Guardrail | `demo_error`: the sample day failed to load | count | should not increase |

## Decision rule

Make the sample day the default only if Flagsmith shows at least a 95% chance
that it beats control, with no sample ratio mismatch (computed by
`setup/results.ts`). Otherwise report **inconclusive** and keep the empty clinic.

Target: at least 100 demo clinics per variant.

## Known limits

- **The primary metric favours the treatment by construction.** A sample day
  offers a patient to open in one click, while an empty clinic requires adding
  one first. A higher rate shows the sample day makes a first step easier, not
  that it makes visitors more likely to adopt the product.
- One person can open several demos; each counts as a separate organization.
- The server records the exposure even if the visitor closes the tab at once.
