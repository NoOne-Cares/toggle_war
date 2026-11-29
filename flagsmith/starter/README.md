# Starter: multi-tenant flags in one command

Needs Docker.

```bash
cd starter
docker compose up --build
```

This starts open-source Flagsmith, ChartSafe and "Acme Clinic", a small Express
app. On first start the app creates the admin account, project, flags and plan
segment, then prints the dashboard login in its log.

| Open | |
|---|---|
| http://localhost:3000 | Acme Clinic: two clinics on different plans |
| http://localhost:8000 | Flagsmith dashboard |
| http://localhost:8788 | ChartSafe: what passed and what was removed |

## Try it

1. The Pro clinic has reports on, the Free clinic off.
2. In Flagsmith, switch **kill_reports** on. Both go off within seconds.
3. Switch it off, then edit the **advanced_reports** segment override for
   `plan-pro`.

## Ports already in use

```bash
FLAGSMITH_PORT=8100 GATEWAY_PORT=8187 REPORT_PORT=8188 APP_PORT=3100 docker compose up --build
```

Stop and delete everything with `docker compose down -v`.

**For local trials only.** The compose file contains demo secrets, and every
port is bound to `127.0.0.1`.
