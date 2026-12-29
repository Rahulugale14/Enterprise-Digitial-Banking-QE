BEGIN;

-- 1. Audit log is append-only.
CREATE OR REPLACE FUNCTION forbid_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only';
END;
$$;
CREATE TRIGGER trg_audit_no_update BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION forbid_audit_mutation();

-- 2. Ledger rows are immutable.
CREATE TRIGGER trg_ledger_no_update BEFORE UPDATE OR DELETE ON transaction_ledger
  FOR EACH ROW EXECUTE FUNCTION forbid_audit_mutation();

-- 3. Every transaction's ledger must balance (checked at COMMIT, deferred).
CREATE OR REPLACE FUNCTION assert_ledger_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d BIGINT; c BIGINT;
BEGIN
  SELECT COALESCE(SUM(amount) FILTER (WHERE direction='DEBIT'),0),
         COALESCE(SUM(amount) FILTER (WHERE direction='CREDIT'),0)
    INTO d, c FROM transaction_ledger WHERE transaction_id = NEW.transaction_id;
  IF d <> c THEN
    RAISE EXCEPTION 'Ledger for transaction % is unbalanced (debits %, credits %)', NEW.transaction_id, d, c;
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER trg_ledger_balanced AFTER INSERT ON transaction_ledger
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION assert_ledger_balanced();

-- 4. Reporting view: ledger-derived balance vs stored balance (should always be zero rows).
CREATE VIEW v_balance_drift AS
SELECT a.id AS account_id, a.account_number, a.balance AS stored_balance,
       COALESCE(SUM(CASE l.direction WHEN 'CREDIT' THEN l.amount ELSE -l.amount END),0) AS ledger_balance
  FROM accounts a LEFT JOIN transaction_ledger l ON l.account_id = a.id
 GROUP BY a.id, a.account_number, a.balance
HAVING a.balance <> COALESCE(SUM(CASE l.direction WHEN 'CREDIT' THEN l.amount ELSE -l.amount END),0);

COMMIT;
