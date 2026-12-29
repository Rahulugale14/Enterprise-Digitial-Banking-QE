# Live data store: MongoDB collections

| Collection | Purpose | Key indexes |
|---|---|---|
| users | Credentials, roles, lockout state | `username` unique |
| customers | Customer profile, KYC state | `email` unique; `(national_id, date_of_birth)` unique (duplicate detection) |
| kyc_documents | Upload metadata (never file bytes) | - |
| accounts | Balance cache + status; system accounts have `is_system=true` | `account_number` unique |
| beneficiaries | Payee lifecycle ADDED -> VERIFIED -> ACTIVE | `(customer_id, account_number, ifsc)` unique |
| transactions | Business transaction record | `reference` unique |
| ledger | Immutable debit/credit entries, balanced per transaction | `transaction_id`, `account_id` |
| idempotency | One document per (customer, key); unique index is the concurrency guard | `(customer_id, key)` unique |
| fixed_deposits, loans, loan_repayments, cards, card_transactions | Product data | - |
| sessions, refresh_tokens, otps, password_resets | Auth state (hashes only; plaintext OTP/token only when test support is on) | `refresh_tokens.token_hash` unique |
| audit_logs | Append-only audit trail with masked details | `created_at` |

Invariants asserted by `tests/database/**`: ledger balanced per transaction; stored balance == ledger-derived balance;
failed transactions have zero ledger entries; one idempotency key => one transaction.

The PostgreSQL equivalent lives in `database/postgres-reference/` and enforces the same invariants in the database itself
(CHECK constraints, deferred balance trigger, append-only triggers).
