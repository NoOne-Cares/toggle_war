# Architecture

This document describes how this backend is actually built and how requests flow through it, based on the code as it exists today — not the aspirational architecture in `.claude/CLAUDE.md`/`DCMS_Architecture_Proposal.md`. Where the two disagree, that's called out explicitly.

## Contents

- [Tech stack](#tech-stack)
- [Multi-tenancy: two databases](#multi-tenancy-two-databases)
- [Request lifecycle](#request-lifecycle)
- [Auth: two separate systems](#auth-two-separate-systems)
- [Domain modules and flows](#domain-modules-and-flows)
- [Audit logging](#audit-logging)
- [Subscriptions, plans and access](#subscriptions-plans-and-access)
- [Background workers / queues](#background-workers--queues)
- [Data model](#data-model)
- [Full route table](#full-route-table)
- [End-to-end lifecycle: org registration → multi-phase treatment completion](#end-to-end-lifecycle-org-registration--multi-phase-treatment-completion)
- [Edge cases, gotchas, and known gaps](#edge-cases-gotchas-and-known-gaps)

---

## Tech stack

| Layer | Choice |
|---|---|
| Runtime | Node.js + Express (modular monolith, feature-folder structure, no DI framework) |
| Language | TypeScript |
| ORM | Prisma — **two separate schemas/clients** (control + tenant, see below) |
| Primary DB | PostgreSQL (Neon), with a hand-added GIST exclusion constraint for double-booking |
| Cache/Queue | Redis + BullMQ |
| Object storage | S3-compatible (Cloudflare R2) |
| Validation | Zod |
| Docs | `openapi/openapi.yaml`, served at `/api/v1/docs` via `swagger-ui-express` |

---

## Multi-tenancy: two databases

There is **no host-header/subdomain tenant resolver**. Tenant identity comes entirely from the JWT.

### Control DB (`prisma/control/schema.prisma` → `src/generated/control-client`, `src/lib/control-prisma.ts`)

One shared database for the whole platform (`CONTROL_DATABASE_URL`). Holds only:

- **`Organization`** — the tenant registry: identity, address, `status` (trial/active/suspended/cancelled), `timezone`/`openingTime`/`closingTime` (used for appointment scheduling defaults), `storageUsedBytes`/`extraStorageBytes` (quota), `planId` → `Plan`, `cancelledAt`/`purgeAfter`/`dataPurgedAt` (when the org became eligible for a wipe, and whether one ran; nothing wipes automatically), and critically **`databaseUrl`** — which physical Postgres database this org's actual clinic data lives in. `databaseUrl` is a credential and must never be returned from any API response. `dedicatedDatabaseName` is `null` while the org shares a database with others, and set once it's been split out onto its own DB.
- **`SuperAdmin`** / **`SuperAdminSession`** — platform operator accounts, entirely separate from tenant `User`.
- **`Plan`**, **`PricingRegion`**, **`PlanPrice`**, **`Addon`**, **`AddonPrice`**, **`Subscription`**, **`SubscriptionAddon`**, **`MessageCredit`**, **`UsageCounter`**, **`PaymentWebhookEvent`**, **`BillingInvoice`** — SaaS plans, regional price books and Razorpay billing state. See [Subscriptions, plans and access](#subscriptions-plans-and-access).

### Tenant DB (`prisma/tenant/schema.prisma` → `src/generated/tenant-client`, `src/lib/tenant-db.ts`)

Holds all clinic data: users, patients, appointments, clinical records, billing, etc. — every row scoped by `organizationId`.

By default, **many organizations share one physical database** (`tenant_shared`), distinguished purely by the `organizationId` column on every table (defense-in-depth is also intended via RLS policies per the schema's own header comment). An org can later be **separated** onto its own dedicated database — same schema, same migrations, just `organizationId` constant across every row.

`getTenantDb(organizationId)` (`src/lib/tenant-db.ts`):
1. Checks an in-memory `Map<organizationId, PrismaClient>` cache.
2. On a miss, looks up `Organization.databaseUrl` in the control DB, builds a new `PrismaClient` pointed at it, caches it indefinitely.

The cache is deliberately never expired ("rarely, if ever, changes once provisioned") — which means **repointing an org's `databaseUrl` requires an explicit `invalidateTenantDb(organizationId)` call**, and a full server restart if you want every process's cache cleared. `separate-tenant-database.ts` (below) does *not* call this itself — cache invalidation is a manual operational step after running it.

### Separating an org onto its own database (`scripts/separate-tenant-database.ts`)

`npm run separate-tenant-database -- --slug=<org-slug>`:

1. Look up the org; refuse if already separated.
2. Provision a brand-new Postgres database and apply the full tenant migration history to it (`src/lib/tenant-provisioning.ts`).
3. Copy **identity tables only** — `Role` → `RolePermission`/`Permission` → `User` → `UserRole` → `Invite` — from the shared DB into the new one, preserving primary keys.
4. Repoint `Organization.databaseUrl`/`dedicatedDatabaseName` in the control DB.
5. Delete the copied rows from the shared DB.
6. Log a manual-step warning: existing sessions don't carry over (affected users must log in again), and running server processes must be restarted to drop their stale cached shared-DB connection for that org.

> **Gap to be aware of:** step 3 only migrates identity data. If the org already has `Patient`/`Appointment`/`ClinicalEncounter`/`TreatmentPlan`/`Payment`/etc. rows in the shared DB at the time of separation, **this script leaves them behind** — it was written for separating a brand-new org before it accumulates clinical data, not for splitting an already-active one. Confirm intent before running it against an org with real patient history.

---

## Request lifecycle

`src/app.ts`, in order:

1. `helmet()`
2. `cors()` — default (all origins), no allow-list configured
3. `express.json()` / `express.urlencoded({ extended: true })`
4. `morgan("dev")` request logging
5. `/api/v1/docs` — Swagger UI over `openapi/openapi.yaml`
6. `/api/v1` → the main router (`src/routes/index.ts`)
7. `notFoundHandler` — catch-all 404 JSON
8. `errorHandler` — final error middleware (see below)

Per-route, the actual chain is composed at declaration time, not as one global pipeline:

```
[authenticate | authenticatePlatform]  (router-level .use(), applied once per feature router)
  → [validate(zodSchema)]              (only on routes with a body)
  → [requireRole(...roles)]            (only on admin-gated routes — order vs validate() is inconsistent across modules)
  → controller handler
  → (service layer resolves the tenant DB via getTenantDb(req.auth.organizationId) and enforces org scoping in every query)
```

**There is no dedicated tenant-resolution or authorization-scope middleware.** `organizationId` scoping happens because every service function takes it as a parameter and includes it in every `where` clause — it is an application-layer convention, not something the middleware chain enforces structurally. `requireRole` checks role-name membership on the JWT's `roles` array only; the `Permission`/`RolePermission` tables exist in the schema but are **not** consulted anywhere in the middleware — they look designed-for but unwired.

**Why clinical/treatment/billing routers are mounted at real prefixes, not `/`:** Express matches `.use()` by prefix before route matching. If `encounterRouter.use(authenticate)` were mounted at `/`, it would intercept *every* unmatched request across the whole API, turning what should be a 404 into a 401. See the comment in `clinical.routes.ts`.

### Error handling (`src/middlewares/error-handler.ts`)

- `AppError(message, statusCode = 500)` — the one error type services throw for expected failures (404 not found, 400 validation, 403 forbidden, 409 conflict).
- `errorHandler` returns `err.message` verbatim for any 4xx, but masks 5xx as `"Internal server error"` (only 5xx gets logged via `logger.error`).
- Malformed JSON bodies from `express.json()` are special-cased (checked structurally via `err.type.startsWith("entity.parse")`, not just `instanceof SyntaxError`) so a client typo becomes a clean 400, not a 500.
- **`rethrowAsAppError`** (`src/lib/prisma-errors.ts`) is the shared translator from raw Prisma DB errors to `AppError`, used via `.catch(rethrowAsAppError)` on most `.create()`/`.update()` calls:
  - `P2002` (unique constraint) → 409 `"<Field> is already in use in this organization"`.
  - `P2003` (foreign key violation) → 400 `"Invalid reference: the record pointed to by "<constraint>" does not exist"`.
  - Anything else is rethrown as-is and falls through to the generic 500 path.

  Any write path that does **not** route its Prisma call through this catch will surface a raw DB error as an opaque 500 instead of a clean 4xx — this has been the direct cause of more than one "internal server error" report in practice (see [Edge cases](#edge-cases-gotchas-and-known-gaps)).

---

## Auth: two separate systems

There are two independent JWT types, two secrets, two middlewares, and no shared code path between them.

### Tenant auth (`authenticate.ts`, `authRouter` at `/auth`)

```ts
// TenantAccessTokenPayload
{ type: "tenant", sub: <userId>, orgId: <organizationId>, roles: string[] }
```
`verifyAccessToken()` rejects any token where `type !== "tenant"` (defense against a platform token being replayed against tenant routes). Populates `req.auth = { userId, organizationId, roles }`. Used by every normal feature route.

### Platform auth (`authenticate-platform.ts`, `platformAuthRouter` at `/admin/auth`)

```ts
// PlatformAccessTokenPayload
{ type: "platform", sub: <superAdminId> }
```
No `orgId`/`roles` at all — super-admins aren't scoped to any org and don't participate in the tenant role system. Populates `req.platformAuth = { superAdminId }`. Used only by `/admin/*` (SaaS back-office: list/suspend organizations, assign plans).

### Roles vs. permissions

`requireRole(...roles)` is a flat string-membership check against the JWT's `roles` claim (e.g. `DEFAULT_ADMIN_ROLE` = "Org Admin"). A user's role is **per-clinic-membership**, not global — see `clinic_memberships` in the broader architecture proposal — but note the JWT bakes in `roles` once at login/refresh time; there is no re-resolution of role-per-clinic-context inside `requireRole` itself in this pass of the code.

---

## Domain modules and flows

### Patients (`patients/`)

CRUD + duplicate-detection-adjacent fields (`referredByPatientId`/`referrals`). `GET /patients` is org-wide for broad-access roles, but narrowed to "patients this doctor has an appointment with" for a caller who holds *only* the Doctor role (`restrictedDoctorId` pattern, reused across appointments/clinical/billing — see CLAUDE.md rule #4). `age`/`gender` are plain fields, not enums.

### Appointments (`appointments/`) — the one shared booking path

**Every** booking — staff UI, WhatsApp bot (once built), public booking link, or an internal helper like `bookPhaseAppointment` — goes through `appointmentService.book()`. There is deliberately no second code path that inserts into `appointments`.

Key mechanics:
- **`BookingActor`** is a discriminated union (`{channel:"staff",...}` / `{channel:"whatsapp_bot"}` / `{channel:"booking_link"}`) that both derives `source` (never trusted from the client) and determines `bookedById`.
- **Auto-scheduling**: if `startTime` is omitted, `resolveStartsAt()` queues the new appointment right after that doctor's last appointment that day, or the clinic's opening time if they have none yet — this is what makes back-to-back booking "just work" without the caller doing any math.
- **Double-booking defense, two layers**: the application checks first, but the **actual backstop is a Postgres GIST exclusion constraint** on `(doctor_id, time_range)` — added by hand-written SQL in a migration (`appointments_no_double_booking`), **not expressible in `schema.prisma` itself**. `isExclusionViolation()` detects it by string-matching the constraint name in the raw Postgres error (Prisma has no dedicated error code for exclusion violations — confirmed empirically, not from docs) and turns it into a clean 409.
- **Status transitions** (`updateStatus`) are gated: terminal statuses (`completed`/`cancelled`/`no_show`) can't be changed further (400). Moving into `in_consultation`, or into a terminal status, triggers **queue reflow**: the rest of that doctor's day is shifted forward/backward via a raw SQL `UPDATE ... make_interval(...)` (`shiftQueue`/`shiftRest`) to absorb the actual delta between planned and real timing — see [Edge cases](#edge-cases-gotchas-and-known-gaps) for the 409s this can produce.
- **Reschedule** (`PATCH /:id`) changes doctor/date/time/duration in place; it does *not* reflow the rest of either doctor's queue — the exclusion constraint is the only backstop there.
- **`AppointmentStatusHistory`** is append-only — every transition is a new row, never an update of a past one.

### Clinical (`clinical/`) — encounters, findings, diagnoses

`startEncounter` optionally links to an `Appointment`; if it does, it calls `appointmentService.updateStatus(..., "in_consultation", ...)` — the same shared transition path, not a parallel way to flip appointment status. This is why an encounter-start 409 is actually an appointment-queue conflict surfacing through the clinical layer (see edge cases).

`ToothFinding`/`ToothDiagnosis` both allow either a catalog reference (`Finding`/`Diagnosis`, global or org-custom) or pure free text — the catalog is a convenience, never a hard requirement.

### Dental chart (`dental-chart/`) — append-only

`DentalChartEntry` is never `UPDATE`d or `DELETE`d. A correction is a new row; the previous one is linked via `supersededBy`. History for a given tooth is a plain ordered query, not a computed "current state" column.

### Treatment (`treatment/`) — plans, items, phases

- **`TreatmentPlan`** — `estimatedVisits` is just the top-line estimate. A patient can have any number of plans simultaneously and independently, with no exclusivity constraint — there is no unique index or service-layer check preventing a brand-new, wholly unrelated plan while another is still `proposed`/`active`. This is intentional (a running ortho plan and a one-off extraction plan can coexist), not an oversight.
- **`TreatmentPlanItem`** — one line item (tooth/surfaces/procedure), with `agreedPrice` defaulting to the procedure's catalog `defaultPrice`; if the caller overrides it, `priceOverrideReason` is required — enforced in the service as the primary check, with a DB CHECK constraint as the backstop (same "app check first, DB constraint as last line of defense" pattern as the booking exclusion constraint).
- **What an item covers (`scope`) — one item is always one price.**
  - `tooth`: `toothNumber` (+ surfaces). The default, and the only scope with surfaces.
  - `teeth`: a hand-picked group, e.g. a bridge on 14–16, charged once.
  - `quadrant` (`region` `UR|UL|LL|LR`), `arch` (`region` `upper|lower`), `mouth`: charged once for the region.
  - Every item lists its teeth in `coveredTeeth` (`[toothNumber]` for a tooth item). `listPlanItemsForTooth` matches on it, so a quadrant item appears in each covered tooth's history.
  - Rules are validated in `createPlanItemSchema` (teeth must lie in the named region, checked with `quadrantRegionOf` / `archRegionOf` in `src/lib/tooth.ts`). CHECK constraints in the `add_item_scope` migration are the backstop.
  - **A region item and per-tooth items inside it coexist.** Scaling for the UR quadrant and an RCT on 16 are two items and two charges. Nothing on the server blocks the *same* procedure twice; the frontend warns before charging a tooth again.
  - Billing needs no special case: `getBillableTotal` sums `agreedPrice` per item, so a quadrant is one charge on the balance.
- **`Procedure.pricingUnit`** (`tooth | quadrant | arch | mouth`) says what `defaultPrice` is the price for.
  - The item's default-price snapshot is `defaultPrice × coveredTeeth` for a per-tooth procedure covering several teeth, otherwise `defaultPrice` as-is (`defaultPriceFor` in `treatment.service.ts`). Accepting the suggestion needs no override reason; changing it does.
  - The frontend also uses it to choose the starting "one price" vs "price per tooth".
  - A custom procedure saved to the catalog from a region item gets that region as its unit. One saved from a hand-picked group gets no default price, since a group price isn't a per-tooth price.
- **`phase`** is a plain integer grouping label on each item — "which visit (of `estimatedVisits`) this belongs to." Multiple items can share a phase. `findTreatmentPlanById` always returns items ordered `phase asc, priority asc`.
- **`POST /treatment-plans/:id/phases/:phase/appointment`** (`bookPhaseAppointment`) is the bridge from planning to scheduling: finds every item in that phase, books one appointment via the shared `AppointmentService.book()` path, then `updateMany`s every item in that phase to set `appointmentId`. After that, "which appointment covers phase 2" is a direct FK lookup instead of matching free-text notes. Nothing prevents reassigning an item to a different phase afterward, which can leave a phase with zero items or `appointmentId` pointing at an appointment whose "phase" grouping has since changed — it's a soft link, not enforced by the schema.

### Billing (`billing/`) — derived balances, append-only ledger

Mounted at `/patients/:patientId` (not its own top-level prefix). `Payment` rows are `type: "payment" | "refund"`, append-only — a mistaken payment is corrected with an offsetting refund row, never edited or deleted. **Balance is never stored**: `getBalance()` computes `totalCharged (sum of billable TreatmentPlanItem.agreedPrice, status in accepted/in_progress/completed) − totalPaid + totalRefunded` fresh on every read, by calling into `treatmentService.getBillableTotal()` rather than querying that table directly (module boundary — billing doesn't reach into treatment's tables itself).

### Dashboard & Analytics (`analytics/`) — derived, read-only, orchestration only

Mounted at `/dashboard` and `/analytics`. Nothing is stored; every number is computed at read time. The analytics service **never queries another module's tables**. It composes read-only aggregate functions that each owning module exports, the same way billing asks `treatmentService.getBillableTotal` (rule #11):

| Owning service | Aggregates it exports |
|---|---|
| `appointmentService` | `countBy` (status/source/type), `statusSeries`, `doctorStats` (booked minutes, working days), `heatmap`, `visitingPatientStats`, `getScheduleSettings` |
| `billingService` | `collectionTotals`, `collectionsByMethod`, `collectionsSeries`, `flowsByPatient` |
| `treatmentService` | `billableCharges`, `planFunnel`, `plansByDoctor`, `completedWorkByDoctor`/`Series`, `topProcedures`, `planStatusCounts`, `plansAwaitingAcceptance` |
| `labService` | `billableCharges`, `attentionItems`, `caseFacts` (sent/received recovered from status history), `caseSeries`, `labPaymentTotals` |
| `patientService` | `countNew`, `newPatientStats`, `newPatientSeries`, `namesByIds` |
| `clinicalService` | `encounterCountsByDoctor`, `countInProgressEncounters` |

**Time handling.**
- `from`/`to` are org-local calendar dates. `localDateRangeToUtc()` in `appointment.util.ts` turns them into half-open UTC instants.
- Series are bucketed in SQL with `date_trunc(granularity, col AT TIME ZONE <org tz>)`, built by `src/lib/date-buckets.ts`, and zero-filled in TypeScript.
- Bucket SQL always uses `GROUP BY 1`, because Postgres treats two copies of a parameterized expression as different expressions.
- `patients.created_at` and `appointments.created_at` are legacy *naive* timestamps holding UTC. `bucketSql`/`inRangeSql` take a `naiveUtc` flag for them; every other column is `timestamptz`.

**Access.**
- `/dashboard/overview`, `/analytics/revenue` and `/analytics/receivables` are Org Admin / Clinic Admin only (route-level `requireRole`).
- `/dashboard/my-overview` is Doctor-only and always pinned to the caller's own id (no `doctorId` parameter). Its lab section comes from `labService.doctorCaseOverview`, a separate select that never reads the lab vendor, `labCost`, `patientCharge` or lab payments, so the clinic's profit on lab work can't leak to the doctor who ordered it.
- The other reports go through `analyticsService.resolveScope`. Admins see the whole org, optionally narrowed by `?doctorId`. A Doctor-only caller is pinned to their own id and never receives money fields. Receptionist / Staff get 403.

**Definitions worth knowing.**
- *Collections* are payments − refunds by `recordedAt`. They are always org-wide, because payments aren't attributed to a doctor.
- *Production* is the value of plan items moved to `completed` in range (`treatment_plan_items.completed_at`), plus lab charges.
- *A doctor's plans* are plans they created.
- *Receivables* use the same formula as `getBalance` across all patients. Aging is FIFO: payments settle the oldest charges, so what's owed is aged by the newest charges.
- *Utilization* is booked minutes ÷ (`openingTime`→`closingTime`) on days that doctor had appointments.
- *Lab turnaround* is the time from `sent_to_lab` to `received`.

### Organization / User / Invites / Admin

- **`organization/`** — `GET /` returns the caller's own org; `PATCH /` (Org-Admin-only) updates its details.
- **`user/`** — staff directory, role assignment (`POST /:id/roles`, `PATCH /:id/role`), profile photo upload (streamed to R2 via `multer` memory storage, never touches local disk), soft-delete (can't delete yourself).
- **`invites/`** — email-invite flow: `POST /accept` is deliberately public (no `authenticate`) since the invitee doesn't have an account yet; everything else (`create`/`list`/`revoke`) is Org-Admin-gated.
- **`admin/`** — the SaaS back-office, entirely on the platform auth system: list/inspect/suspend/delete organizations, assign plans.

---

## Audit logging

Two append-only tables record **important events only** — not reads, and not every write:

- **`audit_logs`** (tenant DB, `AuditLog`) — clinic-side events, org-scoped, with RLS.
- **`platform_audit_logs`** (control DB, `PlatformAuditLog`) — super-admin events. These rows are kept after an org is purged: they hold no patient data and record that the org existed and was removed.

### How entries are written

- **`auditService.record(dbOrTx, entry)`** (`src/modules/audit/audit.service.ts`) returns the unawaited Prisma `create`. It can be awaited inside an interactive `$transaction` or placed in an array-form one. Every call passes the same transaction as the change it describes, so the change and its audit row commit or roll back together.
  - The one deliberate exception is `organization.update`. The org row lives in the control DB and the audit row in the tenant DB, so it is written after the update.
  - The other exception is failed logins. They're written just before the 401/403 is thrown.
- **`platformAuditService.record(entry, tx?)`** is the control-DB equivalent.
- **Request context** (`src/lib/request-context.ts`) is an `AsyncLocalStorage` store. It holds the caller's IP, user agent and actor id: `authenticate`/`authenticatePlatform` put the id there. `record` falls back to these values, which is why services don't need to thread IP/UA through their signatures.
  - The middleware is mounted **after** the body parsers, because their stream callbacks would otherwise lose the store.
  - Anything that runs after `multer` (file uploads) can't rely on the store either. No audited event is on an upload route today.
- `app.set("trust proxy", 1)` means `req.ip` is the client's address, not the load balancer's.
- `changes` holds `{ field: { from, to } }` for whitelisted, changed fields only (`auditService.diff`). `metadata` holds small context such as amount, method, role or attempted email.
- Never logged: passwords, OTPs, tokens or `databaseUrl`. For `medicalHistory` and `insuranceInfo`, only "changed" is recorded, never their content.

### Append-only enforcement

A `BEFORE UPDATE OR DELETE` trigger rejects all changes to existing rows, because `REVOKE` is ineffective while the app connects as the table owner. On `audit_logs` only, a `DELETE` is allowed when the transaction has run `set_config('app.audit_purge', 'on', true)`. Only `purgeTenantData` (`src/lib/tenant-purge.ts`, a manual purge helper) does that.

### What is audited

| Area | Actions |
|---|---|
| Access | `auth.login`, `auth.login_failed` (actor `anonymous` if the email is unknown), `organization.owner_verified`, `invite.create` / `invite.accept` / `invite.revoke`, `user.role_add`, `user.role_change`, `user.delete`, `organization.update` |
| Patient identity | `patient.create` (actor type follows the booking channel for bot/link bookings), `patient.update` (field diff) |
| Clinical integrity | `encounter.complete`, `encounter.cancel`, `dental_chart.correction` (only when an entry supersedes another), `treatment_image.delete` |
| Money | `payment.record`, `refund.record`, `treatment_plan.status_change`, `treatment_item.price_override` (on create, price ≠ catalog default), `treatment_item.price_change`, `treatment_item.cancel`, `lab_case.cost_change` (patient charge, lab cost, lab reassignment), `lab_payment.record`, `lab_refund.record` |
| Platform | `platform.login`, `platform.login_failed`, `organization.status_change`, `organization.plan_assign`, `organization.trial_extend`, `organization.region_change`, `organization.delete` |
| Subscription (clinic side, `audit_logs`) | `subscription.checkout`, `subscription.change`, `subscription.cancel`, `addon.checkout`, `addon.quantity_change`, `addon.cancel` |
| Subscription (system, `platform_audit_logs`) | `billing.subscription.*` / `billing.order.paid` (Razorpay webhooks), `subscription.trial_expired`, `subscription.locked` |

**Deliberately not audited:**
- Reads, dashboards and analytics.
- Appointment booking, status and cancel — `AppointmentStatusHistory` already covers these.
- Lab status moves — `LabCaseStatusHistory` already covers these.
- Ordinary dental-chart entries — the chart is itself append-only.
- Token refresh and logout.
- Profile, photo and doctor-profile edits.
- Catalog entries.
- Findings and diagnoses.
- Image uploads.
- Encounter edits — completed or cancelled encounters can't be edited at all (`assertCanWrite`), so edits only happen while in progress.

Adding a new audited event means calling `auditService.record` inside the write's transaction and adding a row to this table. There is no read API yet; query the tables directly.

---

## Subscriptions, plans and access

`src/modules/subscription/`. Everything lives in the control DB.

### Plans and prices

| | Free | Pro | Pro+ |
|---|---|---|---|
| Price (India) | ₹0, 30-day trial | ₹2,999/mo | ₹4,999/mo |
| Storage | 1 GB | 10 GB | 50 GB |
| WhatsApp / SMS per month (placeholder) | 100 / 100 | 500 / 500 | 2,000 / 2,000 |
| Add-ons | — | storage, message packs | storage, message packs |

- Doctors, patients and core modules are not capped on any plan.

### Feature flags per tier

Flags live in `plans.features` (seeded by the `add_subscriptions` migration), which is what the server enforces. `PLAN_FEATURE_FLAGS` in `subscription.constants.ts` mirrors that seed for reference, and the frontend mirrors it again in `features/subscription/lib/plans.ts`.

| Flag | Free | Pro | Pro+ | Enforced by |
|---|---|---|---|---|
| Core modules (patients, appointments, clinical, dental chart, treatment, billing, lab, `/dashboard/*`) | ✓ | ✓ | ✓ | not a flag: every plan |
| `analytics` (`/analytics/*`) | — | — | ✓ | `requireFeature(FEATURES.analytics)` on `analyticsRouter` |
| `advanced_billing` (invoices, GST) | — | — | ✓ | reserved: the feature isn't built yet |
| `dedicated_db` | — | — | ✓ | `scripts/separate-tenant-database.ts` refuses without it (`--force` overrides) |
| `priority_support` | — | — | ✓ | informational, for the support team and UI |

To gate a new feature:
1. Add the key to `FEATURES`.
2. Add it to the right plans' `features` in a migration.
3. Put `requireFeature(...)` on its router.
4. Add the key to the frontend's `FEATURES` / `FEATURE_TIER`, and wrap the page in `<FeatureGate>`.
- What a plan *allows* lives on `plans`. What it *costs* lives in `plan_prices`, keyed by **pricing region**.
- Regions are price books set by hand for local purchasing power: IN/INR, US/USD, EU/EUR, GB/GBP, AU, CA, AE, SG, plus three USD income tiers. They are never FX conversions.
- An org's region is resolved from `countryCode` at registration and only a super-admin can change it (`PATCH /admin/organizations/:id/region`). A running subscription keeps the price it was bought at.
- Add-ons:
  - `storage_10gb` is recurring: its own Razorpay subscription with a `quantity`.
  - Message packs are one-time Razorpay orders that become `message_credits`. They are seeded inactive until priced.
- Every number is a DB row. `npm run sync-razorpay-plans` creates the Razorpay Plan for any price row without one.

### Access state (`entitlement.service.ts`)

`computeEntitlements` is a pure function of DB facts and the clock. It is cached in Redis for 60 s, but only the facts are cached; the state is recomputed on every call, so it can't go stale past a deadline.

| State | When | Effect |
|---|---|---|
| `full` | trial running, or `now < paidThrough`, or a manual plan with no `paidThrough` | everything in the plan |
| `grace` | 0–7 days past `paidThrough` | full access, `X-Subscription-State: grace` |
| `read_only` | 7–30 days past `paidThrough` | non-GET → 402 `SUBSCRIPTION_READ_ONLY` |
| `locked` | trial ended, or 30+ days past `paidThrough` | everything → 402 `SUBSCRIPTION_LOCKED`, except `/subscription/*`, `GET /auth/me`, `GET /organization` |
| `suspended` | org `suspended`/`cancelled`/deleted | 403 everywhere; login and refresh refused |

- `purgeAfter` is set `PURGE_BUFFER_DAYS` (7) after the lock. All durations live in `subscription.constants.ts`.
- **No worker deletes data.** The data-retention worker was removed. `purgeAfter` only marks when an org became eligible for a wipe; deleting it is a manual step (`purgeTenantData` plus object storage cleanup).
- Access is driven by **`paidThrough` alone**. Only a captured payment (webhook) moves it forward, and it only moves forward. Cancelling, a pending checkout or a failed renewal never touches it.
- **Enforcement is inside `authenticate`**, so every tenant router gets it without opting in. It also sets `req.entitlements`.
- `requireFeature(FEATURES.analytics)` gates `/analytics/*`. `/dashboard/*` is in every plan.
- An unpaid add-on only stops counting toward limits (after a 7-day grace); it never locks the account.
- When storage is over the limit, `checkStorageQuota` refuses new uploads (402 `STORAGE_LIMIT_EXCEEDED`). Nothing already stored is deleted.
- `consumeMessageQuota` (`src/lib/message-quota.ts`) spends the monthly allowance, then the soonest-expiring credits. It is for the future communication/outbox worker, not request handlers.

### Payments (Razorpay)

- `POST /subscription/checkout`, `/change-plan` and `/addons` only *ask* Razorpay. They return ids for Razorpay Checkout on the frontend.
- **Nothing is granted until `POST /webhooks/razorpay`.** That route is mounted in `app.ts` *before* `express.json()`, so the HMAC can be checked on the raw body.
- The handler records the event id in `payment_webhook_events` and applies the change in the same transaction, so a redelivered event is a no-op.
- The plan is taken from the Razorpay subscription's `plan_id` on each event. Upgrades (immediate) and downgrades (at cycle end) land locally the same way.
- `PATCH /admin/organizations/:id/plan` (optional `paidThrough`) grants a **manual** subscription for comps or bank transfers. It refuses while a Razorpay subscription is running.
- `POST /admin/organizations/:id/extend-trial` extends a trial.

### Routes

| Method | Path | Auth |
|---|---|---|
| GET | `/pricing?country=XX` | public |
| POST | `/webhooks/razorpay` | Razorpay signature |
| GET | `/subscription/entitlements` | any role (plan, feature flags, access state; no prices) |
| GET | `/subscription`, `/subscription/plans`, `/subscription/invoices` | Org Admin |
| POST | `/subscription/checkout`, `/change-plan`, `/cancel`, `/addons` | Org Admin |
| DELETE | `/subscription/addons/:id` | Org Admin |
| POST | `/admin/organizations/:id/extend-trial` | super-admin |
| PATCH | `/admin/organizations/:id/region` | super-admin |

### Error contract (what the frontend switches on)

Every subscription block is an `AppError` with `details.code`:

| Status | `details.code` | When |
|---|---|---|
| 402 | `SUBSCRIPTION_READ_ONLY` | non-GET while read only |
| 402 | `SUBSCRIPTION_LOCKED` | anything outside the allow-list while locked |
| 403 | `ORGANIZATION_SUSPENDED` | any request, login or refresh for a suspended, cancelled or deleted org |
| 403 | `FEATURE_NOT_IN_PLAN` | a gated route; `details.feature` names the flag |
| 402 | `STORAGE_LIMIT_EXCEEDED` | an upload past the storage limit |
| 402 | `MESSAGE_QUOTA_EXCEEDED` | monthly allowance and credits used up |

Every authenticated response also carries `X-Subscription-State: full|grace|read_only|locked|suspended`.

### Frontend handling (`predent-frontend/src/features/subscription/`)

- **One toast per block.** `installSubscriptionGuard()` (called in `main.tsx`) adds an axios interceptor.
  - It turns each code above into a single sonner toast. The toast id is the code, so five blocked requests show one toast.
  - Org Admins get a **View plans** action that opens `/me/billing`; staff are told to ask the clinic owner.
  - Components already toast their own request errors. For 1.5 s after a block, an error toast with the same server message is suppressed, so the message never appears twice.
- **Fresh state.** The interceptor compares `X-Subscription-State` with the cached entitlements and refetches when they differ. A payment or a passed deadline then shows up without a reload.
- **Blocking in the UI.** The server is the enforcement; the UI only avoids walking into errors.
  - `DashboardLayout` shows `SubscriptionBanner` for a trial in its last 7 days, `grace` or `read_only`.
  - It shows the full-page `SubscriptionLock` instead of the page for `locked` or `suspended`. `/me/billing` stays reachable.
  - `/admin/analytics` is wrapped in `<FeatureGate feature="analytics">`.
  - Gated sidebar items carry a `Pro+` tag (`NavItem.feature`).
- **Billing page.** `/me/billing` (Org Admin) shows the plan, status, deletion date, usage meters, plan cards in the org's own currency, and the storage add-on.
  - Paying opens Razorpay Checkout.
  - The page then refetches until the webhook has applied the payment. It never assumes success from the checkout window.
- **Landing page.** The `#pricing` section reads `GET /pricing?country=…`.
  - The country is guessed from the browser's timezone (India) or language region.
  - It shows skeleton cards while loading and falls back to built-in INR prices if the API is unreachable.

---

## Background workers / queues

Everything here runs on **BullMQ + Redis**, in a separate process from the HTTP server (`src/queues/workers/index.ts` — not started by `server.ts`).

| Queue | Worker | What it does |
|---|---|---|
| `email` | `email.worker.ts` | Sends transactional email via `src/lib/email.ts`. 3 retry attempts, exponential backoff. |
| `image-compress` | `image-compress.worker.ts` | Pulls a just-uploaded R2 object, resizes (max 1600px) + re-encodes as JPEG via `sharp`, re-uploads at the same key, adjusts the org's `storageUsedBytes` for the size delta. |
| `subscription-lifecycle` | `subscription-lifecycle.worker.ts` | Daily cron (02:00 UTC). Sends trial-ending / payment-overdue emails to Org Admins. When an org locks, it sets `purgeAfter`, cancels any Razorpay subscriptions still retrying, and emails the wipe date. If the org has since paid, it clears `purgeAfter`. |

> **The outbox pattern described in CLAUDE.md/the architecture proposal is not implemented.** There is no `outbox_events` table, no transactional write-then-relay step — jobs are enqueued directly into BullMQ from application code at the point of the action. This is a documented target pattern, not current behavior; a search for "outbox" across `src/` returns zero hits. Any new patient-facing notification work should either implement the outbox pattern properly or explicitly flag that it's deviating from it.

---

## Data model

### Control DB
`Organization`, `SuperAdmin`, `SuperAdminSession`, `Plan`, `PlatformAuditLog` (append-only).

### Tenant DB
**Identity**: `Role`, `Permission`, `RolePermission`, `User`, `UserRole`, `Invite`, `UserSession`.
**Patients & scheduling**: `Patient`, `Appointment`, `AppointmentStatusHistory`.
**Clinical catalogs**: `FindingCategory`, `Finding`, `DiagnosisCategory`, `Diagnosis`, `ProcedureCategory`, `Procedure`.
**Clinical records**: `ClinicalEncounter`, `ToothFinding`, `ToothDiagnosis`, `DentalChartEntry` (append-only).
**Treatment & billing**: `TreatmentPlan`, `TreatmentPlanItem` (`completedAt` is stamped when an item moves to `completed`; rows completed before that column existed were backfilled from `updatedAt`), `Payment` (append-only ledger; balance always derived).
**Lab**: `LabItem`, `Lab`, `LabCaseCounter`, `LabCase`, `LabCaseStatusHistory` (append-only), `LabPayment` (append-only).
**Audit**: `AuditLog` (append-only, trigger-enforced — see [Audit logging](#audit-logging)).

Full field-level detail lives in `prisma/tenant/schema.prisma` and `prisma/control/schema.prisma` — treat those as the source of truth, this is a map, not a copy.

---

## Full route table

All routes are prefixed with `/api/v1`. "Auth" = which middleware gate applies at the router level; per-route `requireRole`/`validate` are noted inline.

### `/auth` (tenant auth)
| Method | Path | Notes |
|---|---|---|
| POST | `/register` | public |
| POST | `/verify-otp` | public |
| POST | `/login` | public |
| POST | `/refresh` | public |
| POST | `/logout` | public |
| GET | `/me` | authenticated |

### `/admin/auth` (platform auth)
| Method | Path | Notes |
|---|---|---|
| POST | `/login`, `/refresh`, `/logout` | public |
| GET | `/me` | platform-authenticated |

### `/admin` (platform-authenticated, super-admin only)
| Method | Path |
|---|---|
| GET | `/organizations` |
| GET | `/organizations/:id` |
| PATCH | `/organizations/:id/status` |
| DELETE | `/organizations/:id` |
| GET | `/organizations/:id/users` |
| GET | `/plans` |
| PATCH | `/organizations/:id/plan` |

### `/invites` (tenant-authenticated except `/accept`)
| Method | Path | Role gate |
|---|---|---|
| POST | `/accept` | public |
| POST | `/` | Org Admin |
| GET | `/` | Org Admin |
| DELETE | `/:id` | Org Admin |

### `/users` (tenant-authenticated)
| Method | Path | Role gate |
|---|---|---|
| GET | `/` | — |
| GET | `/doctors` | — |
| PATCH | `/me` | — (photo upload) |
| GET | `/:id` | Org Admin |
| POST | `/:id/roles` | Org Admin |
| PATCH | `/:id/role` | Org Admin |
| PATCH | `/:id/doctor-profile` | self-or-admin, checked in controller |
| DELETE | `/:id` | Org Admin |

### `/patients` (tenant-authenticated)
| Method | Path | Role gate |
|---|---|---|
| POST | `/` | — |
| GET | `/` | — (narrowed for Doctor-only callers) |
| GET | `/by-doctor/:doctorId` | Org Admin |
| GET | `/:id` | — |
| PATCH | `/:id` | — |

### `/appointments` (tenant-authenticated)
| Method | Path |
|---|---|
| POST | `/` |
| GET | `/` |
| GET | `/today` |
| GET | `/:id` |
| PATCH | `/:id/status` |
| PATCH | `/:id` (reschedule) |
| DELETE | `/:id` (cancel) |

### `/organization` (tenant-authenticated)
| Method | Path | Role gate |
|---|---|---|
| GET | `/` | — |
| PATCH | `/` | Org Admin |

### `/findings`, `/diagnoses` (tenant-authenticated)
| Method | Path |
|---|---|
| GET / POST | `/catalog` |

### `/encounters` (tenant-authenticated)
| Method | Path |
|---|---|
| POST | `/` |
| GET | `/` |
| GET | `/:id` |
| PATCH | `/:id` |
| PATCH | `/:id/complete` |
| PATCH | `/:id/cancel` |
| POST / GET | `/:id/findings` |
| POST / GET | `/:id/diagnoses` |

### `/procedures` (tenant-authenticated)
| Method | Path |
|---|---|
| GET / POST | `/catalog` |

### `/treatment-plans` (tenant-authenticated)
| Method | Path |
|---|---|
| POST | `/` |
| GET | `/` |
| GET | `/:id` |
| PATCH | `/:id` |
| POST | `/:id/items` |
| POST | `/:id/phases/:phase/appointment` |

### `/treatment-plan-items` (tenant-authenticated)
| Method | Path |
|---|---|
| PATCH | `/:itemId` |

### `/patients/:patientId/dental-chart` (tenant-authenticated)
| Method | Path |
|---|---|
| GET | `/` |
| POST | `/` |
| GET | `/history/:tooth` |

### `/patients/:patientId` (billing, tenant-authenticated)
| Method | Path |
|---|---|
| POST | `/payments` |
| GET | `/payments` |
| GET | `/balance` |

### `/teeth`
| Method | Path | Notes |
|---|---|---|
| GET | `/reference` | static FDI tooth-code table, no DB, no org scoping |

### `/dashboard` (tenant-authenticated)
| Method | Path | Role gate |
|---|---|---|
| GET | `/overview` | Org Admin, Clinic Admin |
| GET | `/my-overview` | Doctor (own day only; no clinic money, no lab cost/vendor/margin) |

### `/analytics` (tenant-authenticated; query `from`, `to`, `granularity`, `doctorId`)
| Method | Path | Role gate |
|---|---|---|
| GET | `/summary` | Admins full; Doctor own, no money; others 403 |
| GET | `/revenue` | Org Admin, Clinic Admin |
| GET | `/receivables` | Org Admin, Clinic Admin (point-in-time, ignores range) |
| GET | `/appointments` | Admins full; Doctor own; others 403 |
| GET | `/patients` | Admins full; Doctor own; others 403 |
| GET | `/treatments` | Admins full; Doctor own; others 403 |
| GET | `/doctors` | Admins all rows; Doctor own row, no money; others 403 |
| GET | `/lab` | Admins full; Doctor own, no money; others 403 |

---

## End-to-end lifecycle: org registration → multi-phase treatment completion

A concrete walkthrough tying every module above together, from a brand-new clinic signing up to one of its patients finishing two separate treatment plans, each with multiple phases. Endpoints are shown as `METHOD path`.

### 1. Organization registration (`auth.service.ts`)

`POST /auth/register` (public):
1. Checks `Organization.slug` and `clinicRegistrationNumber` for conflicts in the **control DB**. A conflict only blocks registration if that existing org's `ownerVerified` is `true`; an abandoned (never-verified) signup with the same slug/registration number is silently purged (`purgeUnverifiedOrganization` — deletes its invites/users/roles from the tenant DB and its row from the control DB) so the slug can be reused.
2. Creates the `Organization` row in the **control DB**, on the **shared** tenant database (`env.defaultTenantDatabaseUrl`) and the **Trial** plan by default — no dedicated DB yet, no plan chosen manually.
3. `seedOrganizationRoles()` creates the five system roles in the **tenant DB** for this org: `Org Admin`, `Clinic Admin`, `Doctor`, `Receptionist`, `Staff`.
4. Creates the registering user with `status: "invited"` (not yet usable to log in), holding `Org Admin` — and also `Doctor` if they registered as an owner-doctor (a user can hold multiple roles from day one).
5. Emails a random 6-digit code (`src/lib/otp.ts`: kept hashed in Redis, expires, limited attempts) and returns a message telling them to verify with it.

`POST /auth/verify-otp` (public): looks up the org by slug + user by email, checks the emailed OTP, flips the user to `status: "active"`, sets `Organization.ownerVerified = true` in the control DB, and issues tokens (`issueTokens` — signs a tenant JWT `{sub, orgId, roles}` and creates a `UserSession` row with a hashed opaque refresh token embedding `organizationId` and the session id, so a later refresh/logout can find the right tenant DB before decoding anything else).

At this point the org exists, is verified, and has exactly one active user (the owner, holding Org Admin ± Doctor).

### 2. Staffing the clinic

The Org Admin logs in (`POST /auth/login`) and builds out the team:
- `POST /invites` (Org Admin only) — invite a doctor/receptionist/staff member by email with a target role. `POST /invites/accept` is public (the invitee has no account yet) and creates their `User` + `UserRole`.
- Alternatively `POST /users/:id/roles` / `PATCH /users/:id/role` to adjust roles directly (Org Admin only).
- Doctors get their doctor-specific fields (`department`, `registrationNumber`, `colorCode`) via `PATCH /users/:id/doctor-profile`.

The org can also fill in its own scheduling defaults (`timezone`, `openingTime`/`closingTime`, in the control DB) via `PATCH /organization` — these are what `appointmentService` falls back to when a booking omits an explicit time.

### 3. Catalog setup (optional, can also happen lazily)

Before or during clinical work, an Org/Clinic Admin can seed org-specific catalog entries — `POST /procedures/catalog`, `POST /findings/catalog`, `POST /diagnoses/catalog` — or just rely on the global (`organizationId: null`) catalog rows plus free-text/custom entries recorded on the fly.

### 4. Patient intake

`POST /patients` — any authenticated staff member registers a walk-in/referred/campaign-sourced patient (`source` free text, deliberately not an enum). `registeredById` is auto-filled from the caller, never accepted from the request body. This is a standalone step — a patient can exist for a long time with zero appointments or plans.

### 5. First visit: booking → encounter → diagnosis

1. **Booking**: `POST /appointments` (staff) — or the same path via `booking_link`/`whatsapp_bot` channels once built, or `bookPhaseAppointment` later — resolves through the one shared `appointmentService.book()`. If no `startTime` is given, it's queued right after the doctor's last appointment that day (or the clinic's opening time). `source` is derived server-side from who/what is actually booking, never trusted from the client.
2. **Check-in / consultation**: `PATCH /appointments/:id/status` (or implicitly via encounter start below) moves the appointment through its lifecycle (`requested → confirmed → checked_in → in_consultation → completed`), each transition appended to `AppointmentStatusHistory`.
3. **Encounter**: `POST /encounters` with `appointmentId` set — `startEncounter` verifies the appointment belongs to that patient/doctor, then calls the *same* `appointmentService.updateStatus(..., "in_consultation")` used everywhere else, before creating the `ClinicalEncounter` row. This is why an encounter-start conflict is really an appointment-queue conflict (see edge case #4 below).
4. **Findings & diagnoses**: `POST /encounters/:id/findings` and `POST /encounters/:id/diagnoses` record what was found/diagnosed on specific teeth/surfaces during this encounter — each optionally linked to a catalog entry, always with a free-text fallback.
5. **Dental chart**: `POST /patients/:patientId/dental-chart` appends the resulting chart entries (condition per tooth/surface). Never updated/deleted — a correction later is a new row linking back via `supersededBy`.
6. **Encounter close**: `PATCH /encounters/:id/complete` (or `/cancel`).

### 6. First treatment plan, multiple phases

Say the diagnosis calls for two fillings now and a crown later:

1. `POST /treatment-plans` — `{ patientId, estimatedVisits: 2, notes }`. Status starts `proposed`.
2. `POST /treatment-plans/:id/items` twice for the fillings (`phase: 1`) and once for the crown prep (`phase: 2`) — each references a `Procedure` catalog entry (pulling its `defaultPrice`) or a custom label, with `agreedPrice` + a required `priceOverrideReason` if it differs from the catalog default.
3. Plan and items move to `accepted` once the patient agrees (`PATCH /treatment-plans/:id`, `PATCH /treatment-plan-items/:itemId`) — only `accepted`/`in_progress`/`completed` items count toward the billable total; `proposed` doesn't.
4. **Phase 1 visit**: `POST /treatment-plans/:id/phases/1/appointment` books the visit through the shared booking path and stamps `appointmentId` on both phase-1 items in one `updateMany`. The doctor performs the fillings during that visit's encounter (steps from §5 repeat, this time with `treatmentPlanId`-linked plan items moving to `in_progress` → `completed`).
5. **Phase 2 visit**: same call with `phase: 2` books a second appointment (independently double-booking-checked against that doctor's schedule) and links the crown-prep item(s). Once done, that item moves to `completed` too.
6. Once every item in the plan is `completed` (or intentionally `cancelled`), the plan itself is updated to `TreatmentPlanStatus: completed` via `PATCH /treatment-plans/:id`. **Nothing does this automatically** — item completion and plan completion are two separate, manually-driven updates; there's no trigger that flips the plan's status when its last item finishes.

### 7. Billing alongside (or after) the plan

At any point: `GET /patients/:patientId/balance` computes `totalCharged` (sum of billable items' `agreedPrice` across *all* the patient's plans, or scoped to one `treatmentPlanId` via the query param) minus payments plus refunds, fresh on every call — nothing is stored. `POST /patients/:patientId/payments` records each payment/refund as its own append-only ledger row as the patient pays over time (deposit at plan acceptance, balance at each visit, etc.).

### 8. A second, unrelated treatment plan

Weeks later, the same patient comes in for something unrelated — say a routine cleaning that turns into an extraction. Nothing about the first (now-`completed`) plan blocks this:

1. `POST /treatment-plans` again for the same `patientId` — a brand-new plan, `estimatedVisits: 1`, completely independent status lifecycle from the first. There is no uniqueness constraint or check preventing this (see edge case #7) — by design, not a bug.
2. `POST /treatment-plans/:id/items` with `phase: 1` for the extraction.
3. `POST /treatment-plans/:id/phases/1/appointment` books that single visit.
4. Encounter, findings/diagnoses, dental chart entry, and item status all follow the same pattern as §5–6, scoped to this new plan.
5. `PATCH /treatment-plans/:id` → `completed` once the extraction item is done.

At this point: the patient has two `completed` `TreatmentPlan` rows (each with its own items/phases/appointments), a full `AppointmentStatusHistory` and `DentalChartEntry` audit trail across both, and a `GET /patients/:patientId/balance` call reflects the combined charges/payments/refunds across every plan unless a specific `treatmentPlanId` is passed to scope it to just one. "Patient completed" isn't a field anywhere on `Patient` itself — completion is always at the plan (or item) level; a patient's own record has no aggregate "done" state, since new plans can always be opened again later.

## Edge cases, gotchas, and known gaps

These are documented from actual incidents hit while operating this codebase, not hypothetical review comments.

1. **No UUID format validation on path params → 500 instead of 400.** e.g. `GET /treatment-plans/:id` with a malformed id (wrong segment length) is passed straight to Prisma/Postgres, which throws `invalid input syntax for type uuid` — not a Prisma "not found," so it isn't caught and falls through as a raw 500. None of the `:id`-style routes validate the param shape before querying.

2. **Migration drift between schema and the live database is silent until a query touches the new column.** A migration file can exist in `prisma/tenant/migrations/` and be committed to git without ever being `prisma migrate deploy`'d against the actual database that org's `databaseUrl` points to. The Prisma client (generated from the schema) will reference a column that doesn't exist yet, and *any* query touching that model throws a raw Postgres error → 500. Always run `prisma migrate status --schema=prisma/tenant/schema.prisma` after pulling schema changes, against whichever DB you're about to hit — the shared `tenant_shared` DB and any dedicated per-org DB are tracked independently.

3. **Foreign-key violations were an unhandled 500 until `rethrowAsAppError` was extended for `P2003`.** Any write whose FK'd id doesn't exist (e.g. `recordedById` on `Payment` pointing at a since-deleted `User`, or a stale JWT for a user no longer present) throws Prisma's `P2003`, which `rethrowAsAppError` didn't previously translate — it now maps to a clean 400 `"Invalid reference: ..."`. Before relying on this, double check every write path actually goes through `.catch(rethrowAsAppError)`; a few don't.

4. **Starting a clinical encounter can 409, and the message needs unwrapping to make sense.** `POST /encounters` with an `appointmentId` calls `appointmentService.updateStatus(..., "in_consultation", ...)` internally. If that appointment is starting late, the queue-reflow logic can collide with the *next* queued appointment for the same doctor, or (if on time) can collide with a genuinely overlapping appointment — both throw a 409 whose message is written from the appointment module's point of view (`"This doctor already has an appointment overlapping..."`). `startEncounter` re-wraps this as `"Cannot start encounter: <reason>"` so the 409 makes sense in the context it was actually triggered from, while preserving the original status code.

5. **`separate-tenant-database.ts` only copies identity tables.** Running it against an org that already has clinical/billing history in the shared DB will silently leave `Patient`/`Appointment`/etc. behind. Treat it as safe only for orgs still in onboarding, not for splitting an active tenant with real data — see the [tenant DB](#tenant-db-prismatenantschemaprisma--srcgeneratedtenant-client-srclibtenant-dbts) section above.

6. **The double-booking constraint lives in hand-written SQL, not `schema.prisma`.** A GIST exclusion constraint isn't expressible in Prisma's schema language, so it was added directly in a migration file. This means the constraint is invisible to anyone reading `schema.prisma` alone, and `isExclusionViolation()` has to string-match the constraint name out of a raw, untyped Postgres error message rather than checking a Prisma error code — if the constraint is ever renamed in a future migration, that detection silently breaks and double-booking attempts will surface as a generic 500 again instead of a 409.

7. **A patient can have multiple simultaneous, unrelated treatment plans — by design.** There's no uniqueness constraint or service check preventing a second `proposed`/`active` plan while another is in progress. Don't "fix" this as if it were a bug without confirming with the product/clinical side first.

8. **`phase` on a `TreatmentPlanItem` is a soft label, not an enforced grouping.** Items can be individually reassigned to a different phase after an appointment has already been booked for their original phase, which can leave a phase with no items, or an `appointmentId` that no longer matches every item claiming that phase. There's no schema-level or service-level reconciliation for this.

9. **The tenant Prisma client cache in `getTenantDb` is never invalidated automatically.** Repointing `Organization.databaseUrl` (e.g. after tenant separation) requires an explicit `invalidateTenantDb()` call or a full process restart — every already-running server instance will otherwise keep querying the old database for that org indefinitely.

10. **Two independent auth/JWT systems exist side by side** (tenant vs. platform) with no shared session/user table. A super-admin token will never work against tenant routes and vice versa (`type` claim is checked explicitly) — but if you're debugging a 401, check you're using the token from the right login endpoint first.

11. **`requireRole` doesn't consult the `Permission`/`RolePermission` tables.** Those tables exist in the schema and look designed for fine-grained authorization, but only role-name membership on the JWT is actually checked anywhere in this codebase today. Don't assume permission-level authorization exists just because the tables do.

12. **Analytics reads are computed live, not cached.** Every request runs the underlying aggregates. Indexes on `(organization_id, <date column>)` for appointments, payments, patients, treatment plans, plan items, lab cases and lab payments keep that cheap at single-clinic scale. Receivables and the overview, however, load every billable charge in the org on each call. If a tenant grows large, add caching (Redis) or a nightly snapshot before reaching for stored balances, which rule #7 forbids.

13. **`treatment_plan_items.completed_at` was backfilled from `updated_at`** for items already completed when the column was added. Production figures for periods before the 2026-10-02 migration are therefore approximate: any later edit to such an item would have moved its `updated_at`.
