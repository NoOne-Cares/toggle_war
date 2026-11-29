# ChartSafe

A privacy gateway for **self-hosted Flagsmith**.

The Flagsmith JavaScript SDK attaches an identity's traits to every experiment
event, and the events are stored in your warehouse. If your app knows a user's
email or phone number as a trait, each tracked click carries a copy. ChartSafe
sits between your SDKs and Flagsmith and only lets through what you listed.

```
SDKs ──► ChartSafe :8787 ──► Flagsmith :8000 (stays private)
              └─► report page :8788 (local only)
```

## What it does

- **Allowlist.** Events, traits, values and metadata not in `chartsafe.yml` are
  removed. A rule that would allow any free text is refused at startup.
- **Pseudonyms.** Identifiers become a keyed hash (HMAC-SHA256), the same on
  identity requests, trait writes and events, so bucketing and conversion
  matching still work. Your app still sees its own identifier.
- **Safety net.** Values that look like an email, a phone number or a 12-digit ID
  are removed even under an allowed key.
- **Small public surface.** Only the SDK routes are forwarded. The dashboard and
  admin API return 404.
- **Report.** Live counts of what passed, was removed and was blocked. Removed
  values are never stored or logged.

## Run it

Needs Node 22.18 or newer (it runs the TypeScript directly).

```bash
npm install
CHARTSAFE_KEY=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))") \
  node src/cli.ts serve
```

Keep the key. Changing it gives every user a new identity.

## Point your SDK at it

```ts
flagsmith.init({
  environmentID: "<client-side key>",
  api: "https://chartsafe.example.com/api/v1/",
  enableEvents: true,
  eventProcessorConfig: { eventsApiUrl: "https://chartsafe.example.com/api/" },
});
```

## Commands

| Command | What it does |
|---|---|
| `serve` | Gateway and report page |
| `hash <identifier>` | The pseudonym to search for in the dashboard |
| `audit --db <postgres url>` | Counts personal data already in the events table (exit code 1 if found) |
| `purge --older-than 30 [--apply]` | Deletes old events; a dry run without `--apply` |

`audit` and `purge` work with the "Flagsmith database" warehouse, which Flagsmith
documents as being for evaluation.

## Settings

| Variable | Default |
|---|---|
| `CHARTSAFE_KEY` | required, 32+ characters |
| `FLAGSMITH_URL` | `http://localhost:8000` |
| `CHARTSAFE_POLICY` | `chartsafe.yml` |
| `CHARTSAFE_PORT` | `8787` |
| `CHARTSAFE_REPORT_HOST` / `CHARTSAFE_REPORT_PORT` | `127.0.0.1` / `8788` |
| `CHARTSAFE_ALLOWED_ORIGINS` | `*` (comma-separated list to restrict) |
| `CHARTSAFE_ENVIRONMENT_DOCUMENT` | off; `true` for server-side local evaluation |
| `CHARTSAFE_DATABASE_URL` | used by `audit` and `purge` |

## Limits

- It is not a compliance certification. Pseudonymised data can still be personal
  data under privacy law.
- Detectors match patterns. They cannot recognise a name in free text, which is
  why free text is not allowed.
- Segments can only target traits you allow.
- Identity overrides in the dashboard must use the pseudonym (`hash`). With
  server-side local evaluation, identity overrides therefore do not match.
- Flag names and variant keys are passed through; don't put personal data in them.
- No rate limiting. Put it behind a proxy or tunnel that provides it.

## Tests

```bash
npm test          # includes a run with the real Flagsmith JavaScript SDK
npm run typecheck
```
