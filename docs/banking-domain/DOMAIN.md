# Banking domain rules implemented

| Area | Rules |
|---|---|
| Auth | Password policy 10+ chars (upper, lower, digit, special); simulated SMS OTP (6 digits, 5 min, 3 attempts); lockout after 5 failures (30 min or admin unlock); refresh-token rotation with reuse detection; login rate limit |
| Onboarding | Age >= 18; duplicate by email or PAN+DOB; KYC upload pdf/png/jpeg <= 2 MB; PENDING_KYC -> ACTIVE/REJECTED; approval creates the default savings account |
| Accounts | SAVINGS/CURRENT; ACTIVE/FROZEN/CLOSED; close only at zero balance; available = balance - holds |
| Beneficiaries | ADDED -> (verify) VERIFIED -> ACTIVE after 30 min cooling or staff approval; no self-payee; unique per (customer, account, IFSC) |
| Transfers | IMPS/INTERNAL instant; NEFT/RTGS go PENDING via clearing, settled/failed (refunded) by staff; limits per mode; 10,00,000 INR daily; idempotency required; staff reversal of SUCCESS transfers |
| Limits (INR) | INTERNAL 1-10,00,000; IMPS 1-5,00,000; NEFT 1-25,00,000; RTGS 2,00,000-1,00,00,000 |
| Fixed deposits | Min 10,000; tenure 3-120 months; rate by slab 5.50/6.25/7.00/7.25 %; quarterly compounding `A = P(1+r/4)^(4t)`; early withdrawal at rate-1% for elapsed months; staff maturity payout after maturity date |
| Loans | PERSONAL 12%, AUTO 9.5%, HOME 8.5%; 50,000-50,00,000; age 21-65; EMI <= 50% income; `EMI = P r (1+r)^n / ((1+r)^n - 1)`; staff approval disburses; repayment splits interest/principal; closes at zero |
| Cards | DEBIT/CREDIT; full PAN never stored/returned; daily limit cap 5,00,000; declines recorded (blocked, expired, limits, funds) |
| Audit | Append-only, masked (no password/OTP/token/PAN); filterable by action/actor/entity/outcome |
| Roles | CUSTOMER, ADMIN, AUDITOR (read-only audit), RELATIONSHIP_MANAGER (approvals) |
