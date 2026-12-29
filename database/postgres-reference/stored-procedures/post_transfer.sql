-- Atomic debit+credit with row locks in a stable order (prevents deadlocks) and a balanced ledger pair.
CREATE OR REPLACE FUNCTION post_transfer(p_tx_id UUID, p_from UUID, p_to UUID, p_amount BIGINT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
  v_from_balance BIGINT;
  v_to_balance   BIGINT;
BEGIN
  IF p_amount <= 0 THEN RAISE EXCEPTION 'amount must be positive'; END IF;
  -- lock both rows, lowest id first
  PERFORM 1 FROM accounts WHERE id IN (p_from, p_to) ORDER BY id FOR UPDATE;

  UPDATE accounts SET balance = balance - p_amount
   WHERE id = p_from AND status = 'ACTIVE' AND (is_system OR balance >= p_amount)
   RETURNING balance INTO v_from_balance;
  IF NOT FOUND THEN RAISE EXCEPTION 'INSUFFICIENT_FUNDS_OR_INACTIVE' USING ERRCODE = 'P0001'; END IF;

  UPDATE accounts SET balance = balance + p_amount WHERE id = p_to RETURNING balance INTO v_to_balance;
  IF NOT FOUND THEN RAISE EXCEPTION 'DESTINATION_NOT_FOUND'; END IF;

  INSERT INTO transaction_ledger (transaction_id, account_id, direction, amount, balance_after)
  VALUES (p_tx_id, p_from, 'DEBIT',  p_amount, v_from_balance),
         (p_tx_id, p_to,   'CREDIT', p_amount, v_to_balance);
END;
$$;

CREATE OR REPLACE FUNCTION fd_maturity(p_principal BIGINT, p_rate_bps INTEGER, p_months INTEGER)
RETURNS BIGINT LANGUAGE sql IMMUTABLE AS $$
  -- quarterly compounding using NUMERIC (exact decimal), rounded half-up to a paisa
  SELECT ROUND(p_principal::NUMERIC * POWER(1 + (p_rate_bps::NUMERIC / 10000) / 4, 4 * (p_months::NUMERIC / 12)))::BIGINT;
$$;
