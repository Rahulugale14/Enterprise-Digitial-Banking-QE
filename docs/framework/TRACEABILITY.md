# Requirement traceability (business capability -> test evidence)

| Capability | API / DB / Security (executed) | UI (written, needs browser) |
|---|---|---|
| Auth, MFA, lockout, reset, refresh | `tests/api/auth.api.spec.ts`, `tests/clock` | `tests/ui/auth.ui.spec.ts`, component tests |
| Onboarding, KYC, approval | `tests/api/onboarding.api.spec.ts`, `database/persistence` | `tests/ui/register.ui.spec.ts`, `tests/e2e/onboarding.e2e.spec.ts` |
| Accounts, statements | `tests/api/accounts-beneficiaries.api.spec.ts` | `tests/ui/beneficiaries-history.ui.spec.ts` |
| Beneficiaries & cooling | same + `tests/clock` | `tests/ui/beneficiaries-history.ui.spec.ts` |
| Transfers, limits, idempotency, reversal | `tests/api/transfers.api.spec.ts`, `integration`, k6 `concurrency-integrity` | `tests/ui/transfer.ui.spec.ts`, component tests |
| Transaction history | `tests/api/transactions.api.spec.ts` | `tests/ui/beneficiaries-history.ui.spec.ts` |
| Fixed deposits | `tests/api/products.api.spec.ts`, `tests/clock` | `tests/ui/products.ui.spec.ts` |
| Loans | `tests/api/products.api.spec.ts` | `tests/ui/products.ui.spec.ts` |
| Cards | `tests/api/products.api.spec.ts`, `database/persistence` | `tests/ui/products.ui.spec.ts` |
| Admin & RBAC, audit | `tests/api/admin.api.spec.ts`, `tests/security` | `tests/ui/admin-help.ui.spec.ts` |
| Accessibility | component-level axe | `tests/accessibility/a11y.spec.ts` |
| Visual | - | `tests/visual/visual.spec.ts` |
| Performance | `performance/k6/*` | - |
| Ledger/data integrity | `tests/invariants`, `tests/database` | - |
