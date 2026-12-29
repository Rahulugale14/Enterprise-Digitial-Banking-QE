# Architecture

```mermaid
flowchart LR
  subgraph Automation["automation/ (Playwright + TypeScript)"]
    T[tests] --> FX[fixtures]
    FX --> WF[workflows]
    WF --> PG[pages + components]
    WF --> SV[api services]
    FX --> DB[db repositories]
    SV --> BC[BaseApiClient + Zod schemas]
    DB --> DR[drivers: inspection | mongo | postgres]
  end
  PG -->|browser| FE[React SPA]
  BC -->|REST| BE[FastAPI]
  FE --> BE
  BE --> M[(MongoDB)]
  DR -->|read-only| M
  DR -. reference .-> P[(PostgreSQL schema)]
  K6[k6] --> BE
```

## Backend (`apps/banking-backend`)
`routers → services/ledger → Mongo`, with cross-cutting `core/` (config, clock, errors, security, middleware, audit, money).
* **Ledger**: every movement is a debit+credit pair posted by `services/ledger.move`; the account balance is a cache that the
  `invariants` project proves equals the ledger. Debits use an atomic conditional update (`balance >= amount`), so concurrent
  requests can never overdraw.
* **Idempotency**: unique `(customer_id, key)` insert is the concurrency guard; identical replays return the stored response with
  `Idempotent-Replay: true`; a different payload under the same key is rejected.
* **Money**: integer minor units everywhere. `Decimal` only for rate maths, rounded half-up once. Pydantic `StrictInt` on the wire.
* **Testability by design**: controllable clock, plaintext OTP/reset token only when `ENABLE_TEST_SUPPORT=true`, read-only DB inspection,
  run-scoped cascade cleanup. A security test boots a second server with the flag off and proves none of it exists.
* **Authorization**: role checks via dependency; ownership failures return 404 (not 403) to avoid revealing resource existence.

## Automation dependency rule (enforced by ESLint `no-restricted-imports`)
`tests → fixtures → workflows → (pages/components | api/services | database/repositories) → utils/config/types`.
Tests never import page internals, raw API clients or DB drivers. Pages never import API or DB. The data layer never imports UI.

## Parallelism model
* Every test provisions its **own** customers (unique run-scoped email/PAN) and cleans up by exact email.
* Worker-scoped: one admin session. Test-scoped: everything else.
* The server clock is global state, so tests that move it live only in `tests/clock/` (serial, own project, runs after all others);
  whole-system ledger invariants live in `tests/invariants/` (runs last, alone).
