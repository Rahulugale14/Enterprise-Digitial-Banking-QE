# Enterprise Digital Banking: QE Automation Platform

A complete, runnable banking application (FastAPI + MongoDB + React) and an enterprise-style quality-engineering framework around it
(Playwright + TypeScript, k6, Docker, Jenkins, GitHub Actions). Everything is synthetic; no real money, data or credentials.

> **Read `docs/framework/KNOWN_LIMITATIONS.md` first.** It states exactly what was executed during the build and what was only written
> and statically validated (browser tests, Docker/CI files, real MongoDB/PostgreSQL).

## What is in the box
| Path | What |
|---|---|
| `apps/banking-backend` | FastAPI: auth+MFA, onboarding/KYC, accounts, beneficiaries, transfers (idempotent, double-entry ledger), history, FDs, loans, cards, admin, audit, controllable clock + test-support |
| `apps/banking-frontend` | React + Vite + TypeScript SPA with stable `data-testid`s, a Shadow-DOM web component, an iframe, a new-tab link, native dialogs; Vitest component tests |
| `automation` | Layered Playwright framework: config, API services + Zod contracts, DB driver port + repositories, factories, fixtures, page/component objects, workflows, assertions, custom reporter |
| `automation/tests` | `api`, `database`, `security`, `integration`, `clock`, `invariants`, `ui`, `e2e`, `accessibility`, `visual` |
| `performance/k6` | smoke, load, stress, spike, soak, concurrency-integrity |
| `database` | MongoDB schema doc, PostgreSQL reference DDL/triggers/procedures/seeds |
| `docker`, `docker-compose.yml`, `jenkins`, `.github/workflows` | Delivery pipeline |
| `docs` | Architecture, domain rules, API (OpenAPI), framework guide, defects found, traceability, troubleshooting, roadmap |

## Quick start

### Windows PowerShell
From the repository root, install the project dependencies once:
```powershell
npm run setup
```

Then run the backend tests with `npm test`, the API automation tests with `npm run test:api`,
or the frontend component tests with `npm run test:frontend`. These root-level commands work
even if PowerShell is currently in a subdirectory of the repository.

Playwright browser tests need a browser installed once:
```powershell
Set-Location automation
npx playwright install chromium
npx playwright test --project=chromium
```

### macOS/Linux
```bash
# backend + automation (no Docker, no MongoDB needed: in-memory DB)
pip install -r apps/banking-backend/requirements.txt
cd apps/banking-frontend && npm ci && npm run build && cd ../../automation && npm ci
BACKEND_PYTHON=python3 npx playwright test --project=invariants     # 143 tests, ~25 s
# browser layers
npx playwright install --with-deps && npx playwright test --project=chromium --project=e2e
# real stack
docker compose up -d --build --wait    # http://localhost:8080 (UI), :8000 (API)
```
Local credentials (synthetic): staff `admin@edb.test`, `auditor@edb.test`, `rm@edb.test` with the password in `.env.example`.
Customers register through the UI or the factories.

## Design highlights worth reading
* Money is integer paise end to end; FD/EMI maths are checked against an independent decimal oracle.
* The ledger is double-entry; a dedicated last-running project proves **every balance equals its ledger and the whole system nets to zero**.
* Idempotency + atomic conditional debits are proven under concurrency (API tests, k6: exactly 10 of 200 concurrent transfers succeed).
* Testability is designed in (clock, OTP/reset peek, DB inspection, cascade cleanup) and a test proves it is absent when the flag is off.
* Layering is enforced by lint; locators are contract-checked against the frontend without a browser.
* 13 real defects found while building are logged in `docs/framework/DEFECTS_FOUND.md`.
