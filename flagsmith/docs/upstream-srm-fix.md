# Upstream fix: the sample ratio check reads the wrong split

**Status:** written and tested locally against Flagsmith `main` (899aa3836).
Not yet submitted. Patch: [upstream-srm-fix.patch](upstream-srm-fix.patch).

## The problem

Flagsmith checks each experiment for a sample ratio mismatch: traffic that
doesn't match the configured split, a sign of a broken assignment or a broken
event pipeline. The check gets its expected split from
`_expected_variant_shares` in `api/experimentation/services.py`, which carried
this note:

```python
# TODO: read the split from the percentage-split segment override feature
# state once that's implemented, rather than the environment default.
```

- Experiments created with a rollout (the normal way since rollouts exist)
  serve their split from the rollout segment's override.
- The environment default usually allocates 0% to every option.

So the check either compared traffic against the wrong split or found nothing
to compare. On our self-hosted 2.295.2, it returned no value for every
experiment, including ones with 400 identities.

## The fix

- With a rollout segment, read the multivariate allocations from that
  segment's live override, the same feature state `get_experiment_rollout`
  already reads for the API.
- Without one, read the environment default, as before.
- If the experiment has a rollout but its override is gone, skip the check
  rather than test against a split the experiment never served.

## Tests

Two new tests in `api/tests/unit/experimentation/test_services.py`:

| Test | Shows |
|---|---|
| `test_expected_variant_shares__experiment_with_rollout__reads_rollout_split` | Default 0%, rollout 20%: expected split is 20 / 80 |
| `test_expected_variant_shares__rollout_override_removed__returns_empty` | Override deleted: the check is skipped, not run against the default's 30% |

We ran Flagsmith's own experimentation unit tests in Docker (Python 3.12,
Postgres 15):
- All 915 pass, the existing `_expected_variant_shares` and SRM tests
  included.
- ClickHouse-marked tests were not run.

## Until it is merged

Both of our tools work around the problem:
- `setup/results.ts` runs its own split check.
- Autopilot reads the split from the experiment's rollout (`GET
  /experiments/{id}/` → `experiment_rollout`).
