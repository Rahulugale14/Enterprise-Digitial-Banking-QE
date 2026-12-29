# Enterprise Digital Banking QE Platform: Phase 1

Architecture, domain model, plan, dependencies and risks.

## 0. Environment findings (they change the plan)

I probed the sandbox before designing anything.

| Capability | Result | Consequence |
|---|---|---|
| Node 22 / npm 10 | Available | Playwright, TypeScript, Zod, Faker, Allure install normally |
| Python 3.12 + pip | Available, PyPI reachable | FastAPI, Pydantic, Motor install normally |
| MongoDB server (`mongod`) | **Not installed, no download path** | Backend runs on `mongomock-motor` here; real MongoDB runs via your Docker Compose |
| PostgreSQL / Docker | Not available | PostgreSQL DDL, migrations, seeds, Compose, Dockerfiles are reference files, **not executed here** |
| Playwright browsers | **Download blocked** (CDN unreachable) | UI, visual, accessibility and cross-browser tests are written and type-checked here but **cannot be executed here** |
| Playwright API tests | Need no browser | API, DB-assertion and security (API-level) tests **can be executed here** |
| Resources | 1 CPU, 4 GB RAM | Low worker count; no sharding exercise here |

Honest verification matrix (what "tested" will mean in this pod):

| Layer | Written | Type-checked | Executed here |
|---|---|---|---|
| Backend (FastAPI) | Yes | n/a | Yes (mongomock) |
| API tests | Yes | Yes | **Yes** |
| DB-level assertions (via backend ledger/audit endpoints and Mongo collections) | Yes | Yes | **Yes** |
| UI / visual / a11y tests | Yes | Yes | **No (no browser)** |
| k6, Jenkins, GitHub Actions, Docker, Allure, PostgreSQL | Yes | Linted/validated statically where possible | **No** |

I will label each of these explicitly in every phase report. Nothing will be reported as passing unless it was run.

## 1. Requirements analysis

Twenty capabilities across ten banking modules (auth, onboarding, accounts, beneficiaries, transfers, history, FDs, loans, cards, admin), a layered automation framework, security/a11y/visual/performance suites, reporting, Docker and two CI systems.

Key decisions taken from your answers:

1. Live app: **FastAPI + MongoDB + React**, money as **integer minor units** (paise) end to end.
2. Spec section 11 PostgreSQL work: delivered as **reference** DDL, migrations, seeds, repositories and Compose, mirroring the same domain.
3. Auth: **app-internal** with simulated MFA, OTP, lockout, refresh tokens.
4. CI/CD, k6, Allure: **complete files**, not executable here.
5. Execution: **all phases continuously**, with a verification gate after each.

## 2. High-level architecture

```mermaid
flowchart LR
  subgraph Runner[Automation Runner]
    T[Tests] --> W[Workflows]
    W --> P[Pages / Components]
    W --> S[API Services]
    W --> R[DB Repositories]
    T --> F[Fixtures / DI]
    F --> D[Data Factories]
    T --> A[Assertions]
    T --> O[Reporting / Observability]
  end
  P -->|Browser| FE[React Frontend]
  S -->|HTTPS REST| BE[FastAPI Backend]
  FE --> BE
  BE --> M[(MongoDB)]
  R -->|read-only verification| M
  R -. reference .-> PG[(PostgreSQL DDL set)]
  O --> AR[Allure / HTML / JUnit / Blob]
  K6[k6 scenarios] --> BE
  CI[Jenkins / GitHub Actions] --> Runner
```

Backend internal layering: `routers → services (business rules) → repositories → Mongo`, plus cross-cutting `security`, `audit`, `idempotency`, `limits`.

## 3. Banking domain model

Entities and relationships:

```mermaid
erDiagram
  USER ||--o{ USER_ROLE : has
  ROLE ||--o{ USER_ROLE : grants
  USER ||--o| CUSTOMER : "is"
  CUSTOMER ||--o{ ADDRESS : has
  CUSTOMER ||--o{ KYC_DOCUMENT : submits
  CUSTOMER ||--o{ ACCOUNT : owns
  CUSTOMER ||--o{ BENEFICIARY : registers
  ACCOUNT ||--o{ TRANSACTION : "source of"
  TRANSACTION ||--|{ LEDGER_ENTRY : "posts (debit+credit)"
  ACCOUNT ||--o{ FIXED_DEPOSIT : funds
  ACCOUNT ||--o{ LOAN : "disburses to"
  LOAN ||--o{ LOAN_REPAYMENT : receives
  ACCOUNT ||--o{ CARD : linked
  CARD ||--o{ CARD_TRANSACTION : records
  USER ||--o{ AUDIT_LOG : generates
  USER ||--o{ NOTIFICATION : receives
```

Invariants the tests will assert:

- Every posted transaction has ledger entries whose debits equal credits (per transaction).
- Account balance equals the sum of its ledger entries (opening balance included).
- Available balance never goes below zero without an overdraft flag.
- An idempotency key plus customer yields at most one transaction and one ledger pair.
- Failed transactions create no ledger entries and do not change balances.
- Every state-changing action writes an audit record; audit logs are append-only.
- Money is an integer in minor units; display formatting happens only at the UI edge.

## 4. Application modules and state machines

| Module | Key rules |
|---|---|
| Auth | Password + OTP MFA; 5 failed attempts lock the account; refresh token rotation; 15 min session timeout (configurable for tests) |
| Onboarding | PENDING → KYC_SUBMITTED → APPROVED / REJECTED; duplicate detection on PAN-like ID + DOB |
| Accounts | SAVINGS / CURRENT; ACTIVE / FROZEN / CLOSED; multiple per customer |
| Beneficiaries | ADDED → VERIFIED → ACTIVE after cooling period (simulated, configurable) or admin approval; duplicates rejected |
| Transfers | INTERNAL / NEFT / RTGS / IMPS with per-mode min/max; daily limit; states INITIATED → PENDING → SUCCESS / FAILED → REVERSED |
| History | Search by ref, date range, amount range, status; pagination; CSV statement |
| Fixed deposits | Maturity = P × (1 + r/n)^(nt) using decimal arithmetic; premature withdrawal with penalty |
| Loans | Eligibility by income/age/credit band; EMI by standard amortisation formula; repayment reduces outstanding principal |
| Cards | DEBIT / CREDIT; ACTIVE / BLOCKED; limits; expiry |
| Admin | Dashboard, search, approval queues, audit log viewer, user/role management |

Roles: `CUSTOMER`, `ADMIN`, `AUDITOR` (read-only audit), `RELATIONSHIP_MANAGER` (limited approvals).

## 5. API surface (v1)

Base path `/api/v1`. All responses carry `X-Correlation-Id`. Money fields are integers in minor units plus `currency`.

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/login`, `/auth/mfa/verify`, `/auth/refresh`, `/auth/logout`, `/auth/password-reset/request`, `/auth/password-reset/confirm`; `GET /auth/me` |
| Customers | `POST /customers`, `GET /customers/{id}`, `POST /customers/{id}/kyc-documents`, `POST /customers/{id}/approve`, `POST /customers/{id}/reject` |
| Accounts | `GET /accounts`, `POST /accounts`, `GET /accounts/{id}`, `GET /accounts/{id}/statement`, `PATCH /accounts/{id}/status` |
| Beneficiaries | `POST /beneficiaries`, `GET /beneficiaries`, `POST /beneficiaries/{id}/verify`, `POST /beneficiaries/{id}/approve`, `DELETE /beneficiaries/{id}` |
| Transfers | `POST /transfers` (requires `Idempotency-Key`), `GET /transfers/{ref}`, `POST /transfers/{ref}/reverse` |
| Transactions | `GET /transactions` (filters + pagination), `GET /transactions/{id}` |
| Fixed deposits | `POST /fixed-deposits`, `GET /fixed-deposits`, `POST /fixed-deposits/{id}/withdraw`, `POST /fixed-deposits/{id}/mature` (admin/simulation) |
| Loans | `POST /loans`, `GET /loans/{id}`, `POST /loans/{id}/decision`, `POST /loans/{id}/repayments` |
| Cards | `GET /cards`, `POST /cards`, `POST /cards/{id}/block`, `POST /cards/{id}/unblock`, `PATCH /cards/{id}/limits`, `GET /cards/{id}/transactions` |
| Admin | `GET /admin/dashboard`, `/admin/customers`, `/admin/accounts`, `/admin/transactions`, `/admin/approvals`, `/admin/audit-logs`, `/admin/users` |
| Test support (disabled in prod flag) | `POST /_test/reset`, `POST /_test/otp/peek`, `POST /_test/clock/advance`, `GET /_test/ledger/{ref}` |

The `_test` namespace exists so automation can read simulated OTPs, advance the clock (cooling period, FD maturity) and run DB-style assertions without scraping logs. It is gated by `ENABLE_TEST_SUPPORT=true` and is documented as a deliberate testability design decision.

## 6. Automation architecture

Dependency direction (strictly downward):

```
tests → fixtures → workflows → (pages+components | api services | db repositories)
                              ↘ data factories, assertions, utils, config, types
```

Rules enforced by ESLint `no-restricted-imports`:

- `tests/**` may not import `pages/**`, `api/clients/**` or `database/**` directly; they go through fixtures and workflows.
- `pages/**` may not import `database/**` or `api/**`.
- `database/**` is read/verify oriented plus test data cleanup; no business logic.

When to use which abstraction:

- **Page Object**: a screen with its own URL and stable locators.
- **Component Object**: reusable widget appearing on many pages (table, modal, paginator, toast).
- **Workflow**: a business operation spanning pages and/or APIs (transfer money, onboard customer). Tests read as business intent.
- **Service (API)**: one class per backend module; wraps a single `BaseApiClient` with Zod validation.
- **Repository (DB)**: typed read access and parameterised queries; cleanup helpers scoped by test-run tag.

Parallel safety:

- Each test creates its own customer and accounts through factories (unique data tagged with a run ID). No shared mutable data.
- Worker-scoped fixtures only for expensive read-only things (admin token, config).
- Auth state per role via setup project; storage state written to a gitignored folder.

## 7. Folder structure: deviations and additions to your spec

I keep your structure. Additions, with reasons:

| Addition | Reason |
|---|---|
| `apps/banking-backend/` is Python (FastAPI) | Your stack choice; layout `app/{routers,services,repositories,models,core}` |
| `database/postgres-reference/` | Holds the PostgreSQL DDL, migrations, seeds, stored procedures as reference, clearly separated from the live Mongo setup |
| `automation/database/` supports two drivers | `MongoRepository*` (live) and `PostgresRepository*` (reference, unexecuted here) behind one repository interface |
| `automation/reporting/` | Custom reporter (failure categorisation, module/browser breakdown); spec section 20 |
| `tests/helpers/` | Tag constants and shared test metadata |
| `docs/` subfolders per your list | Mermaid diagrams live here |

## 8. Dependencies and versions

Resolved from the registry today (to be re-pinned exactly in `package.json` at install time):

| Package | Version |
|---|---|
| @playwright/test | 1.65.2 |
| zod | 4.6.7 |
| decimal.js | 10.6.0 |
| @axe-core/playwright | 4.14.1 |
| allure-playwright | 3.16.0 |
| @faker-js/faker | 10.6.0 |
| pg | 8.23.1 |
| mongodb (driver) | 7.10.0 |
| vite | 8.4.2 |
| react | 19.3.1 |

Python side will be pinned in `requirements.txt` after install (FastAPI 0.166.0 and mongomock-motor 0.0.36 resolve today; Uvicorn, Pydantic v2, Motor, PyJWT, argon2 to follow).

Planned stack: React + Vite + TypeScript; FastAPI + Pydantic v2; Motor (async Mongo); `mongomock-motor` for the sandbox; `pg` and `node-postgres` for the reference Postgres repositories; `@axe-core/playwright`; `allure-playwright`; `@faker-js/faker`; `decimal.js`; k6 (external binary).

## 9. Phased implementation plan

| Phase | Deliverable | Executed here? |
|---|---|---|
| 1 | This document | n/a |
| 2 | FastAPI backend + React frontend, test-support endpoints | Backend yes; frontend build yes; browser no |
| 3 | PostgreSQL DDL/migrations/seeds (reference) + Mongo indexes/seeds (live) | Mongo seed yes; PG no |
| 4 | Playwright config, TS strict, config layer, utils, logger | tsc yes |
| 5 | Pages, components, workflows, fixtures | tsc yes; run no |
| 6 | API clients, services, Zod schemas, API tests | **Yes** |
| 7 | DB repositories/assertions and DB tests | Mongo-backed yes |
| 8 | UI tests, all modules | Written + tsc only |
| 9 | Cross-layer integration tests | API+DB parts yes; UI parts no |
| 10 | Security (API-level yes), accessibility/visual (no) | Partial |
| 11 | k6 scripts and thresholds | No |
| 12 | Reporting layer, Allure/JUnit/HTML config | HTML/JUnit yes; Allure generate depends on Java |
| 13 | Docker, Compose, Jenkinsfile, GitHub Actions | Static validation only |
| 14 | Advanced Playwright + agents (flagged experimental) | Mostly no |
| 15 | Hardening, review, final docs | tsc/lint/API tests yes |

Each phase ends with: files created/modified, decisions, commands run, results, regression check of earlier phases, pending work.

## 10. Technical risks and trade-offs

1. **No browser in this pod.** UI tests will be unverified at runtime. Mitigation: strict typing, locator contract tests against the React build's `data-testid` inventory (a script that checks every locator the Page Objects use exists in the frontend source), and a README section with the exact commands to run them locally.
2. **mongomock is not MongoDB.** Differences: transactions, some operators, index enforcement. Mitigation: the backend avoids multi-document transactions by using ordered writes plus an idempotency collection with a unique index, and I will list known mongomock gaps. Real behaviour is confirmed only on your machine via Compose.
3. **Money correctness.** Integer minor units in backend, `decimal.js` for any test-side calculation (FD maturity, EMI) with rounding mode documented (half-up).
4. **Race conditions in duplicate-transfer tests.** Concurrency tests need real Mongo for confidence; I will include them but mark the mongomock result as indicative only.
5. **Scope.** This is several weeks of work for a team. Delivering all 15 phases in this session means breadth over depth in places. I will keep critical paths (transfer, ledger, idempotency, auth, lockout) deep and keep lower-risk modules (cards, loans) lean but complete.
6. **Experimental Playwright agents/MCP** are isolated in `automation/ai/` and excluded from the regression project.
7. **Allure** needs Java for report generation; `allure-playwright` results output works without it.

## 11. Open decision before Phase 2

Because UI tests cannot run here, I propose:

- Keep the plan as is, and label UI results "written, type-checked, not executed" throughout, **or**
- Add a lightweight `scripts/verify-locators.ts` gate (listed under risk 1) as the pod-side verification for UI code.

I recommend both. Say if you want a different approach; otherwise Phase 2 starts with these defaults.
