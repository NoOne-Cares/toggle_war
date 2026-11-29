# Flagsmith Tenant Kit

Multi-tenant SaaS needs flags per **organisation and plan**, not per user. This
kit makes the organisation the Flagsmith identity, sends its plan as a trait,
and gives you an Express middleware and a React hook.

## Express

```ts
import { createTenantFlags } from "@predent-flagsmith/express";

const flags = createTenantFlags({
  environmentKey: process.env.FLAGSMITH_SERVER_KEY, // without it: fallbacks only
  apiUrl: "http://localhost:8787/api/v1/",
  resolveTenant: (req) => ({ id: req.auth.orgId, traits: { plan: req.auth.plan } }),
});

app.get("/beta", flags.requireFlag("new_reports"), handler);   // open while ON
app.get("/export", flags.killSwitch("kill_export"), handler);  // blocked while ON

const set = await flags.forTenant({ id: "42", traits: { plan: "pro" } });
set.enabled("new_reports");
```

| | Flagsmith unreachable, or flag missing |
|---|---|
| `requireFlag` | uses `fallback` (default: closed) |
| `killSwitch` | blocks nothing |

Flags are cached per tenant (30 seconds by default), and a changed trait takes
effect immediately. A request waits at most `timeoutMs` (default 2 seconds).

## React

```tsx
import { TenantFlagsProvider, useTenantFlag, Flagged } from "@predent-flagsmith/react";

<TenantFlagsProvider tenantId={org.id} traits={{ plan: org.plan }} environmentKey={KEY} apiUrl={URL}>
  <App />
</TenantFlagsProvider>;

const show = useTenantFlag("new_reports");
```

Hiding something in the browser is not access control: gate the API too.

## Paid plans

Keep your billing database as the source of truth. Use Flagsmith to take a
feature away (`killSwitch`) or to open betas (`requireFlag`), so a flag edit can
never give away something unpaid:

```ts
router.use(requirePlanFeature("analytics"), flags.killSwitch("kill_analytics"));
```

`setup/sync-plans.ts` turns a plan matrix into segments and segment overrides:

```json
{ "analytics_v2_beta": ["pro_plus"] }
```

## Server and browser agreeing

Both sides use the identity `org:<id>`. Behind
[ChartSafe](../chartsafe/) both are pseudonymised the same way, so percentage
rollouts match. `localEvaluation: true` hashes the raw ID in your server, so
splits would then differ from the browser's.

## Status

Not published to npm. Copy `src/` into your project, or build with
`npm run build`. Tests: `cd express && npm test`.
