# Learning roadmap through this codebase

1. **Read the domain** (`docs/banking-domain/DOMAIN.md`) and the ledger (`apps/banking-backend/app/services/ledger.py`). Predict, before running, what each transfer does to the ledger.
2. **API tests first**: `tests/api/transfers.api.spec.ts` - boundaries, idempotency, concurrency. Note how each expected value is computed independently of the system.
3. **Data and fixtures**: `data/factories`, `workflows/SetupWorkflow.ts`, `fixtures/*` - how parallel safety and cleanup work.
4. **DB layer**: driver port -> repositories -> `tests/database`. Why `invariants` runs last and alone.
5. **Security**: `tests/security/api-security.spec.ts` - each test names the OWASP-style risk it pins down.
6. **UI layer**: `pages/`, `components/`, `workflows/UiWorkflows.ts`, then `tests/ui`. Run `verify:locators`. Then run the browser tests locally.
7. **Time and non-determinism**: `tests/clock`, the controllable clock, why it needs its own project.
8. **Performance**: `performance/k6`, especially `concurrency-integrity.js` (correctness under load, not just speed).
9. **Pipelines**: `.github/workflows/ci.yml`, `jenkins/`, `docker-compose.yml`.
10. **Exercises**: add a standing-instruction (scheduled transfer) feature end to end; add a failing-then-fixed bug to `DEFECTS_FOUND.md`; calibrate k6 thresholds on a real stack.
