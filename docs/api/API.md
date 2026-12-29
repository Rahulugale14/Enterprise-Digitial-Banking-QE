# API reference

Generated from the running FastAPI app (`docs/api/openapi.json` is the machine-readable contract; interactive docs at `/docs` when served).

**Conventions**: base path `/api/v1`; money = integer minor units (paise), JSON integers only; every response carries `X-Correlation-Id`;
errors use one envelope `{"error": {"code", "message", "details"}, "correlation_id"}`. Ownership failures return 404, role failures 403.
Transfers require an `Idempotency-Key` header (8-64 chars). `/_test/*` exists only when `ENABLE_TEST_SUPPORT=true`.

| Method | Path | Summary | Tag |
|---|---|---|---|
| GET | `/api/v1/_test/accounts/{account_id}/consistency` | Consistency | test-support |
| POST | `/api/v1/_test/cleanup` | Cleanup | test-support |
| POST | `/api/v1/_test/clock/advance` | Advance | test-support |
| POST | `/api/v1/_test/clock/reset` | Reset Clock | test-support |
| POST | `/api/v1/_test/db/query` | Db Query | test-support |
| GET | `/api/v1/_test/ledger/{reference}` | Ledger View | test-support |
| GET | `/api/v1/_test/otp` | Peek Otp | test-support |
| GET | `/api/v1/_test/password-reset-token` | Peek Reset | test-support |
| POST | `/api/v1/_test/rate-limit/reset` | Reset Limits | test-support |
| GET | `/api/v1/accounts` | List Accounts | accounts |
| POST | `/api/v1/accounts` | Create Account | accounts |
| GET | `/api/v1/accounts/{account_id}` | Get Account | accounts |
| GET | `/api/v1/accounts/{account_id}/statement` | Statement | accounts |
| PATCH | `/api/v1/accounts/{account_id}/status` | Set Status | accounts |
| GET | `/api/v1/admin/accounts` | Accounts | admin |
| POST | `/api/v1/admin/accounts/{account_id}/deposit` | Cash Deposit | admin |
| GET | `/api/v1/admin/approvals` | Approvals | admin |
| GET | `/api/v1/admin/audit-logs` | Audit Logs | admin |
| GET | `/api/v1/admin/customers` | Customers | admin |
| GET | `/api/v1/admin/dashboard` | Dashboard | admin |
| GET | `/api/v1/admin/transactions` | Transactions | admin |
| POST | `/api/v1/admin/transactions/{reference}/fail` | Fail | admin |
| POST | `/api/v1/admin/transactions/{reference}/settle` | Settle | admin |
| GET | `/api/v1/admin/users` | Users | admin |
| POST | `/api/v1/admin/users` | Create Staff | admin |
| PATCH | `/api/v1/admin/users/{user_id}/roles` | Set Roles | admin |
| POST | `/api/v1/admin/users/{user_id}/unlock` | Unlock | admin |
| POST | `/api/v1/auth/login` | Login | auth |
| POST | `/api/v1/auth/logout` | Logout | auth |
| GET | `/api/v1/auth/me` | Me | auth |
| POST | `/api/v1/auth/mfa/resend` | Mfa Resend | auth |
| POST | `/api/v1/auth/mfa/verify` | Mfa Verify | auth |
| POST | `/api/v1/auth/password-reset/confirm` | Reset Confirm | auth |
| POST | `/api/v1/auth/password-reset/request` | Reset Request | auth |
| POST | `/api/v1/auth/refresh` | Refresh | auth |
| POST | `/api/v1/beneficiaries` | Add | beneficiaries |
| GET | `/api/v1/beneficiaries` | List  | beneficiaries |
| GET | `/api/v1/beneficiaries/{bid}` | Get | beneficiaries |
| DELETE | `/api/v1/beneficiaries/{bid}` | Delete | beneficiaries |
| POST | `/api/v1/beneficiaries/{bid}/approve` | Approve | beneficiaries |
| POST | `/api/v1/beneficiaries/{bid}/verify` | Verify | beneficiaries |
| POST | `/api/v1/cards` | Issue | cards |
| GET | `/api/v1/cards` | List  | cards |
| GET | `/api/v1/cards/{card_id}` | Get | cards |
| POST | `/api/v1/cards/{card_id}/block` | Block | cards |
| PATCH | `/api/v1/cards/{card_id}/limits` | Limits | cards |
| POST | `/api/v1/cards/{card_id}/transactions` | Purchase | cards |
| GET | `/api/v1/cards/{card_id}/transactions` | History | cards |
| POST | `/api/v1/cards/{card_id}/unblock` | Unblock | cards |
| POST | `/api/v1/customers` | Register | customers |
| GET | `/api/v1/customers/me` | My Profile | customers |
| GET | `/api/v1/customers/{customer_id}` | Get Customer | customers |
| POST | `/api/v1/customers/{customer_id}/approve` | Approve | customers |
| POST | `/api/v1/customers/{customer_id}/kyc-documents` | Upload Kyc | customers |
| GET | `/api/v1/customers/{customer_id}/kyc-documents` | List Kyc | customers |
| POST | `/api/v1/customers/{customer_id}/reject` | Reject | customers |
| POST | `/api/v1/fixed-deposits` | Create | fixed-deposits |
| GET | `/api/v1/fixed-deposits` | List  | fixed-deposits |
| GET | `/api/v1/fixed-deposits/calculator` | Calculator | fixed-deposits |
| GET | `/api/v1/fixed-deposits/{fd_id}` | Get | fixed-deposits |
| POST | `/api/v1/fixed-deposits/{fd_id}/mature` | Mature | fixed-deposits |
| POST | `/api/v1/fixed-deposits/{fd_id}/withdraw` | Premature Withdraw | fixed-deposits |
| GET | `/api/v1/health` | Health |  |
| POST | `/api/v1/loans` | Apply | loans |
| GET | `/api/v1/loans` | List  | loans |
| GET | `/api/v1/loans/{loan_id}` | Get | loans |
| POST | `/api/v1/loans/{loan_id}/decision` | Decide | loans |
| POST | `/api/v1/loans/{loan_id}/repayments` | Repay | loans |
| GET | `/api/v1/loans/{loan_id}/repayments` | Repayments | loans |
| GET | `/api/v1/transactions` | List Transactions | transactions |
| GET | `/api/v1/transactions/{tx_id}` | Get Transaction | transactions |
| POST | `/api/v1/transfers` | Create Transfer | transfers |
| GET | `/api/v1/transfers/{reference}` | Get Transfer | transfers |
| POST | `/api/v1/transfers/{reference}/reverse` | Reverse | transfers |
