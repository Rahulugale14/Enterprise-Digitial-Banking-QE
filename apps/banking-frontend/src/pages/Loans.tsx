import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ApiException, api, formatMoney, parseRupees } from '../api';
import { Badge, ErrorAlert, Field, Loader, useToast } from '../components';
import type { Account } from './Dashboard';

interface Loan { id: string; loan_type: string; principal: number; tenure_months: number; emi: number; status: string; outstanding_principal: number; rejection_reasons: string[]; interest_rate_bps: number }

export function LoansPage() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loans, setLoans] = useState<Loan[] | null>(null);
  const [f, setF] = useState({ account_id: '', loan_type: 'PERSONAL', amount: '', tenure_months: '24', income: '' });
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const load = useCallback(async () => {
    const a = (await api<{ items: Account[] }>('/accounts')).items; setAccounts(a); setF((x) => ({ ...x, account_id: x.account_id || a[0]?.id || '' }));
    setLoans((await api<{ items: Loan[] }>('/loans')).items);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  const apply = async (e: FormEvent) => {
    e.preventDefault(); setError(null);
    const amount = parseRupees(f.amount), income = parseRupees(f.income);
    if (amount === null || income === null) { setError('Enter valid amount and income'); return; }
    try { const l = await api<Loan>('/loans', { method: 'POST', body: JSON.stringify({ account_id: f.account_id, loan_type: f.loan_type, amount, tenure_months: Number(f.tenure_months), monthly_income: income }) });
      toast(l.status === 'REJECTED' ? 'error' : 'success', l.status === 'REJECTED' ? 'Loan application rejected' : 'Loan application submitted'); await load(); }
    catch (err) { setError(err instanceof ApiException ? err.message : 'Failed'); }
  };
  const repay = async (id: string) => { setError(null); try { await api(`/loans/${id}/repayments`, { method: 'POST', body: JSON.stringify({}) }); toast('success', 'EMI paid'); await load(); } catch (e) { setError(e instanceof ApiException ? e.message : 'Failed'); } };
  if (!loans) return <Loader />;
  return (
    <>
      <h1>Loans</h1>
      <form className="card" onSubmit={apply} data-testid="loan-form" noValidate>
        <div className="row">
          <Field id="l_acc" label="Disbursement account"><select id="l_acc" value={f.account_id} onChange={set('account_id')} data-testid="loan-account">{accounts.map((a) => <option key={a.id} value={a.id}>{a.account_number}</option>)}</select></Field>
          <Field id="l_type" label="Loan type"><select id="l_type" value={f.loan_type} onChange={set('loan_type')} data-testid="loan-type"><option>PERSONAL</option><option>AUTO</option><option>HOME</option></select></Field>
        </div>
        <div className="row">
          <Field id="l_amt" label="Loan amount (INR)"><input id="l_amt" inputMode="decimal" value={f.amount} onChange={set('amount')} data-testid="loan-amount" /></Field>
          <Field id="l_ten" label="Tenure (months)"><input id="l_ten" inputMode="numeric" value={f.tenure_months} onChange={set('tenure_months')} data-testid="loan-tenure" /></Field>
          <Field id="l_inc" label="Monthly income (INR)"><input id="l_inc" inputMode="decimal" value={f.income} onChange={set('income')} data-testid="loan-income" /></Field>
        </div>
        <ErrorAlert message={error} testId="loan-error" />
        <p><button type="submit" data-testid="loan-apply">Apply for loan</button></p>
      </form>
      <table aria-label="Loans" data-testid="loan-table">
        <thead><tr><th>Type</th><th>Principal</th><th>EMI</th><th>Outstanding</th><th>Status</th><th>Action</th></tr></thead>
        <tbody>{loans.map((l) => (
          <tr key={l.id} data-testid="loan-row"><td>{l.loan_type}</td><td>{formatMoney(l.principal)}</td><td data-testid="loan-emi">{formatMoney(l.emi)}</td><td data-testid="loan-outstanding">{formatMoney(l.outstanding_principal)}</td>
            <td><Badge value={l.status} />{l.rejection_reasons.length > 0 && <small data-testid="loan-reasons"> {l.rejection_reasons.join(', ')}</small>}</td>
            <td>{l.status === 'ACTIVE' && <button type="button" onClick={() => void repay(l.id)} data-testid="loan-repay">Pay EMI</button>}</td></tr>))}</tbody>
      </table>
    </>
  );
}
