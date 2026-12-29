import { FormEvent, useEffect, useRef, useState } from 'react';
import { ApiException, api, formatMoney, parseRupees } from '../api';
import { ErrorAlert, Field, Loader } from '../components';
import type { Account } from './Dashboard';
import type { Beneficiary } from './Beneficiaries';

interface Result { reference: string; status: string; amount: number; mode: string }
type Mode = 'INTERNAL' | 'IMPS' | 'NEFT' | 'RTGS';

const createIdempotencyKey = () => {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

export function TransferPage() {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [bens, setBens] = useState<Beneficiary[]>([]);
  const [src, setSrc] = useState('');
  const [ben, setBen] = useState('');
  const [mode, setMode] = useState<Mode>('IMPS');
  const [amount, setAmount] = useState('');
  const [remarks, setRemarks] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const idemKey = useRef<string>('');

  useEffect(() => { void (async () => {
    const a = (await api<{ items: Account[] }>('/accounts')).items;
    const b = (await api<{ items: Beneficiary[] }>('/beneficiaries')).items.filter((x) => x.status === 'ACTIVE');
    setAccounts(a); setBens(b); setSrc(a[0]?.id ?? ''); setBen(b[0]?.id ?? '');
  })(); }, []);

  const minor = parseRupees(amount);
  const toReview = (e: FormEvent) => {
    e.preventDefault(); setError(null);
    if (!src || !ben) { setError('Select a source account and an active beneficiary'); return; }
    if (minor === null || minor <= 0) { setError('Enter a valid amount, for example 1500.50'); return; }
    idemKey.current = createIdempotencyKey(); // one key per review => double-click on Confirm cannot double-debit
    setReview(true);
  };
  const confirm = async () => {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      const r = await api<Result>('/transfers', { method: 'POST', headers: { 'Idempotency-Key': idemKey.current }, body: JSON.stringify({ source_account_id: src, beneficiary_id: ben, amount: minor, mode, remarks: remarks || undefined }) });
      setResult(r); setReview(false);
    } catch (err) {
      setReview(false);
      if (err instanceof ApiException) {
        const ref = (err.details as { reference?: string } | undefined)?.reference;
        setError(ref ? `${err.message} (reference ${ref})` : err.message);
      }
    } finally { setBusy(false); }
  };
  if (!accounts) return <Loader />;

  if (result) return (
    <section className="card" data-testid="transfer-result" aria-live="polite">
      <h1>Transfer {result.status === 'SUCCESS' ? 'successful' : 'submitted'}</h1>
      <p>Reference: <strong data-testid="transfer-reference">{result.reference}</strong></p>
      <p>Status: <span data-testid="transfer-status">{result.status}</span> · Amount: <span data-testid="transfer-amount">{formatMoney(result.amount)}</span> · Mode: {result.mode}</p>
      <button type="button" onClick={() => { setResult(null); setAmount(''); setRemarks(''); }} data-testid="transfer-another">Make another transfer</button>
    </section>
  );

  if (review) return (
    <section className="card" data-testid="transfer-confirmation" aria-labelledby="rev-h">
      <h1 id="rev-h">Confirm transfer</h1>
      <dl>
        <dt>From</dt><dd data-testid="confirm-source">{accounts.find((a) => a.id === src)?.account_number}</dd>
        <dt>To</dt><dd data-testid="confirm-beneficiary">{bens.find((b) => b.id === ben)?.name}</dd>
        <dt>Mode</dt><dd data-testid="confirm-mode">{mode}</dd>
        <dt>Amount</dt><dd data-testid="confirm-amount">{formatMoney(minor ?? 0)}</dd>
      </dl>
      <button type="button" onClick={() => void confirm()} disabled={busy} data-testid="transfer-confirm">Confirm transfer</button>{' '}
      <button type="button" className="secondary" onClick={() => setReview(false)} data-testid="transfer-cancel">Back</button>
    </section>
  );

  return (
    <>
      <h1>Fund transfer</h1>
      <form className="card" onSubmit={toReview} data-testid="transfer-form" noValidate>
        <div className="row">
          <Field id="t_src" label="From account"><select id="t_src" value={src} onChange={(e) => setSrc(e.target.value)} data-testid="transfer-source">
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.account_number} ({formatMoney(a.available_balance)})</option>)}</select></Field>
          <Field id="t_ben" label="Beneficiary"><select id="t_ben" value={ben} onChange={(e) => setBen(e.target.value)} data-testid="transfer-beneficiary">
            {bens.length === 0 && <option value="">No active beneficiaries</option>}
            {bens.map((b) => <option key={b.id} value={b.id}>{b.name} - {b.account_number}</option>)}</select></Field>
        </div>
        <div className="row">
          <Field id="t_mode" label="Transfer mode"><select id="t_mode" value={mode} onChange={(e) => setMode(e.target.value as Mode)} data-testid="transfer-mode">
            <option value="IMPS">IMPS</option><option value="NEFT">NEFT</option><option value="RTGS">RTGS</option><option value="INTERNAL">Internal</option></select></Field>
          <Field id="t_amount" label="Amount (INR)"><input id="t_amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="transfer-amount-input" /></Field>
        </div>
        <Field id="t_remarks" label="Remarks"><input id="t_remarks" maxLength={140} value={remarks} onChange={(e) => setRemarks(e.target.value)} data-testid="transfer-remarks" /></Field>
        <ErrorAlert message={error} testId="transfer-error" />
        <p><button type="submit" data-testid="transfer-review">Review transfer</button></p>
      </form>
    </>
  );
}
