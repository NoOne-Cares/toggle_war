# Predent (frontend)

React 19 + TypeScript + Vite front end for the Predent dental clinic API
(`predent-backend`). The API contract is `openapi/openapi.yaml`; how the backend
works is described in `ARCHITECTURE.md`.

## Setup

```sh
npm install
cp .env.example .env   # VITE_API_BASE_URL points at the API, e.g. http://localhost:4000/api/v1
npm run dev
```

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Dev server (`dev:network` exposes it on the LAN) |
| `npm run build` | Type-checks (`tsc -b`) and builds to `dist/` |
| `npm run typecheck` | Type-checks the app, the Vite config and the E2E tests |
| `npm run lint` | ESLint |
| `npm run test:e2e` | Playwright end-to-end tests |

## End-to-end tests

The tests in `e2e/` drive the real app against the real API — nothing is mocked.

1. Start the backend (`npm run dev` in `predent-backend`). The tests expect it at
   `http://localhost:4000/api/v1`; set `E2E_API_URL` to use another address.
2. `npx playwright install chromium` once.
3. `npm run test:e2e`.

Playwright starts its own dev server on port 5199 (`E2E_PORT`), pointed at that
API, so a dev server you already have running is left alone.

Every test registers its own clinic through the API (slug `e2e-…`, owner email
`…@e2e.predent.test`) and verifies it with the code in `E2E_OTP`, so
tests are independent and run in parallel. These clinics stay in the backend's
database.

`responsive.spec.ts` runs on a phone-sized viewport (the `mobile` project); the
rest run on desktop Chrome. Any console error or uncaught exception during a
test fails it.
