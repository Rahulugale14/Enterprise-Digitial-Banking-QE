-- Enterprise Digital Bank: PostgreSQL reference schema (mirrors the live MongoDB model).
-- Money: BIGINT minor units (paise). No floating point anywhere.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE roles (
  id          SMALLSERIAL PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE CHECK (name IN ('CUSTOMER','ADMIN','AUDITOR','RELATIONSHIP_MANAGER'))
);

CREATE TABLE customers (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  first_name      TEXT NOT NULL,
  last_name       TEXT NOT NULL,
  email           TEXT NOT NULL UNIQUE,
  phone           TEXT NOT NULL,
  date_of_birth   DATE NOT NULL,
  national_id     TEXT NOT NULL,
  monthly_income  BIGINT NOT NULL DEFAULT 0 CHECK (monthly_income >= 0),
  status          TEXT NOT NULL DEFAULT 'PENDING_KYC' CHECK (status IN ('PENDING_KYC','ACTIVE','REJECTED')),
  kyc_status      TEXT NOT NULL DEFAULT 'NOT_SUBMITTED' CHECK (kyc_status IN ('NOT_SUBMITTED','KYC_SUBMITTED','VERIFIED','REJECTED')),
  rejection_reason TEXT,
  approved_by     UUID,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_customer_identity UNIQUE (national_id, date_of_birth),
  CONSTRAINT chk_adult CHECK (date_of_birth <= (CURRENT_DATE - INTERVAL '18 years'))
);

CREATE TABLE customer_addresses (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id  UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  line1        TEXT NOT NULL,
  line2        TEXT,
  city         TEXT NOT NULL,
  state        TEXT NOT NULL,
  postal_code  CHAR(6) NOT NULL CHECK (postal_code ~ '^[0-9]{6}$'),
  country      CHAR(2) NOT NULL DEFAULT 'IN'
);

CREATE TABLE kyc_documents (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id    UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  document_type  TEXT NOT NULL CHECK (document_type IN ('PASSPORT','AADHAAR','PAN','DRIVING_LICENCE','UTILITY_BILL')),
  filename       TEXT NOT NULL,
  content_type   TEXT NOT NULL CHECK (content_type IN ('application/pdf','image/png','image/jpeg')),
  size_bytes     INTEGER NOT NULL CHECK (size_bytes BETWEEN 1 AND 2097152),
  sha256         CHAR(64) NOT NULL,
  status         TEXT NOT NULL DEFAULT 'SUBMITTED' CHECK (status IN ('SUBMITTED','VERIFIED','REJECTED')),
  uploaded_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username        TEXT NOT NULL UNIQUE,
  password_hash   TEXT NOT NULL,
  customer_id     UUID UNIQUE REFERENCES customers(id) ON DELETE SET NULL,
  status          TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','LOCKED','DISABLED')),
  failed_attempts SMALLINT NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE user_roles (
  user_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id  SMALLINT NOT NULL REFERENCES roles(id),
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE accounts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_number  TEXT NOT NULL UNIQUE,
  customer_id     UUID REFERENCES customers(id),               -- NULL only for system accounts
  account_type    TEXT NOT NULL CHECK (account_type IN ('SAVINGS','CURRENT','SYSTEM')),
  status          TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','FROZEN','CLOSED')),
  balance         BIGINT NOT NULL DEFAULT 0,
  hold_amount     BIGINT NOT NULL DEFAULT 0 CHECK (hold_amount >= 0),
  currency        CHAR(3) NOT NULL DEFAULT 'INR',
  ifsc            TEXT NOT NULL DEFAULT 'EDBL0000001',
  is_system       BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- customer accounts may never go negative; system accounts may (they are the other side of the books)
  CONSTRAINT chk_non_negative CHECK (is_system OR balance >= 0),
  CONSTRAINT chk_owner CHECK (is_system OR customer_id IS NOT NULL)
);

CREATE TABLE beneficiaries (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id    UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  account_number TEXT NOT NULL,
  ifsc           TEXT NOT NULL CHECK (ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  bank_name      TEXT,
  nickname       TEXT,
  status         TEXT NOT NULL DEFAULT 'ADDED' CHECK (status IN ('ADDED','VERIFIED','ACTIVE')),
  verified_at    TIMESTAMPTZ,
  cooling_until  TIMESTAMPTZ,
  approved_by    UUID REFERENCES users(id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_beneficiary UNIQUE (customer_id, account_number, ifsc)
);

CREATE TABLE transactions (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference               TEXT NOT NULL UNIQUE,
  type                    TEXT NOT NULL CHECK (type IN ('TRANSFER','DEPOSIT','FD_CREATE','FD_MATURITY','FD_WITHDRAWAL','LOAN_DISBURSEMENT','LOAN_REPAYMENT','REVERSAL','CARD_PURCHASE')),
  mode                    TEXT CHECK (mode IN ('INTERNAL','NEFT','RTGS','IMPS')),
  status                  TEXT NOT NULL CHECK (status IN ('INITIATED','PENDING','SUCCESS','FAILED','REVERSED')),
  source_account_id       UUID REFERENCES accounts(id),
  destination_account_id  UUID REFERENCES accounts(id),
  beneficiary_id          UUID REFERENCES beneficiaries(id) ON DELETE SET NULL,
  customer_id             UUID REFERENCES customers(id),
  amount                  BIGINT NOT NULL CHECK (amount > 0),
  currency                CHAR(3) NOT NULL DEFAULT 'INR',
  remarks                 VARCHAR(140),
  idempotency_key         TEXT,
  failure_reason          TEXT,
  related_reference       TEXT,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at            TIMESTAMPTZ
);

CREATE TABLE transaction_ledger (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id  UUID NOT NULL REFERENCES transactions(id),
  account_id      UUID NOT NULL REFERENCES accounts(id),
  direction       TEXT NOT NULL CHECK (direction IN ('DEBIT','CREDIT')),
  amount          BIGINT NOT NULL CHECK (amount > 0),
  balance_after   BIGINT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE idempotency_keys (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id  UUID NOT NULL,
  key          TEXT NOT NULL,
  fingerprint  CHAR(64) NOT NULL,
  state        TEXT NOT NULL CHECK (state IN ('IN_PROGRESS','DONE')),
  response     JSONB,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_idempotency UNIQUE (customer_id, key)
);

CREATE TABLE fixed_deposits (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id       UUID NOT NULL REFERENCES customers(id),
  account_id        UUID NOT NULL REFERENCES accounts(id),
  principal         BIGINT NOT NULL CHECK (principal >= 1000000),
  tenure_months     SMALLINT NOT NULL CHECK (tenure_months BETWEEN 3 AND 120),
  interest_rate_bps INTEGER NOT NULL CHECK (interest_rate_bps > 0),
  maturity_amount   BIGINT NOT NULL CHECK (maturity_amount > principal),
  status            TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','MATURED','WITHDRAWN_EARLY')),
  start_date        TIMESTAMPTZ NOT NULL DEFAULT now(),
  maturity_date     TIMESTAMPTZ NOT NULL,
  payout_amount     BIGINT,
  closed_at         TIMESTAMPTZ,
  booking_reference TEXT REFERENCES transactions(reference)
);

CREATE TABLE loans (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id           UUID NOT NULL REFERENCES customers(id),
  account_id            UUID NOT NULL REFERENCES accounts(id),
  loan_type             TEXT NOT NULL CHECK (loan_type IN ('PERSONAL','AUTO','HOME')),
  principal             BIGINT NOT NULL CHECK (principal > 0),
  tenure_months         SMALLINT NOT NULL CHECK (tenure_months BETWEEN 6 AND 360),
  interest_rate_bps     INTEGER NOT NULL,
  emi                   BIGINT NOT NULL CHECK (emi > 0),
  monthly_income        BIGINT NOT NULL,
  status                TEXT NOT NULL CHECK (status IN ('PENDING_APPROVAL','REJECTED','ACTIVE','CLOSED')),
  outstanding_principal BIGINT NOT NULL DEFAULT 0 CHECK (outstanding_principal >= 0),
  rejection_reasons     TEXT[] NOT NULL DEFAULT '{}',
  decided_by            UUID REFERENCES users(id),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE loan_repayments (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  loan_id               UUID NOT NULL REFERENCES loans(id),
  amount                BIGINT NOT NULL CHECK (amount > 0),
  interest_component    BIGINT NOT NULL CHECK (interest_component >= 0),
  principal_component   BIGINT NOT NULL CHECK (principal_component > 0),
  outstanding_after     BIGINT NOT NULL CHECK (outstanding_after >= 0),
  transaction_reference TEXT NOT NULL REFERENCES transactions(reference),
  paid_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_split CHECK (interest_component + principal_component = amount)
);

CREATE TABLE cards (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id   UUID NOT NULL REFERENCES customers(id),
  account_id    UUID NOT NULL REFERENCES accounts(id),
  card_type     TEXT NOT NULL CHECK (card_type IN ('DEBIT','CREDIT')),
  last4         CHAR(4) NOT NULL,                  -- full PAN is never stored
  status        TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','BLOCKED')),
  daily_limit   BIGINT NOT NULL CHECK (daily_limit > 0 AND daily_limit <= 50000000),
  credit_limit  BIGINT NOT NULL DEFAULT 0,
  credit_used   BIGINT NOT NULL DEFAULT 0 CHECK (credit_used >= 0),
  expiry_month  SMALLINT NOT NULL CHECK (expiry_month BETWEEN 1 AND 12),
  expiry_year   SMALLINT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_credit_cap CHECK (credit_used <= credit_limit OR card_type = 'DEBIT')
);

CREATE TABLE card_transactions (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id               UUID NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  merchant              TEXT NOT NULL,
  amount                BIGINT NOT NULL CHECK (amount > 0),
  status                TEXT NOT NULL CHECK (status IN ('APPROVED','DECLINED')),
  decline_reason        TEXT,
  transaction_reference TEXT REFERENCES transactions(reference),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE notifications (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel     TEXT NOT NULL CHECK (channel IN ('SMS','EMAIL','PUSH')),
  subject     TEXT NOT NULL,
  body        TEXT NOT NULL,
  read_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE audit_logs (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  action          TEXT NOT NULL,
  actor_id        UUID,
  actor_username  TEXT,
  entity_type     TEXT,
  entity_id       TEXT,
  outcome         TEXT NOT NULL CHECK (outcome IN ('SUCCESS','FAILURE')),
  details         JSONB NOT NULL DEFAULT '{}',
  correlation_id  TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMIT;
