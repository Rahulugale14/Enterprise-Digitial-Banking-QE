import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ApiException, api, formatMoney, parseRupees } from '../api';
import { Badge, ErrorAlert, Field, Loader, useToast } from '../components';
import type { Account } from './Dashboard';

interface Fd { id: string; principal: number; tenure_months: number; interest_rate_bps: number; maturity_amount: number; status: string; maturity_date: string }
interface Calc { maturity_amount: number; interest_rate_bps: number; interest_earned: number }

export function DepositsPage() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [fds, setFds] = useState<Fd[] | null>(null);
  const [acct, setAcct] = useState('');
  const [principal, setPrincipal] = useState('');
  const [tenure, setTenure] = useState('12');
  const [calc, setCalc] = useState<Calc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const load = useCallback(async () => {
    const a = (await api<{ items: Account[] }>('/accounts')).items; setAccounts(a); setAcct((c) => c || a[0]?.id || '');
    setFds((await api<{ items: Fd[] }>('/fixed-deposits')).items);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const doCalc = async () => {
    setError(null); setCalc(null);
    const p = parseRupees(principal);
    if (p === null) { setError('Enter a valid principal'); return; }
    try { setCalc(await api<Calc>(`/fixed-deposits/calculator?principal=${p}&tenure_months=${tenure}`)); } catch (e) { setError(e instanceof ApiException ? e.message : 'Failed'); }
  };
  const create = async (e: FormEvent) => {
    e.preventDefault(); setError(null);
    const p = parseRupees(principal);
    if (p === null) { setError('Enter a valid principal'); return; }
    try { await api('/fixed-deposits', { method: 'POST', body: JSON.stringify({ account_id: acct, principal: p, tenure_months: Number(tenure) }) }); toast('success', 'Fixed deposit created'); await load(); }
    catch (err) { setError(err instanceof ApiException ? err.message : 'Failed'); }
  };
  const withdraw = async (id: string) => { setError(null); try { await api(`/fixed-deposits/${id}/withdraw`, { method: 'POST' }); toast('success', 'Deposit withdrawn'); await load(); } catch (e) { setError(e instanceof ApiException ? e.message : 'Failed'); } };
  if (!fds) return <Loader />;
  return (
    <>
      <h1>Fixed deposits</h1>
      <section className="card"><h2>Current rates</h2><edb-rate-card data-testid="rate-card" /></section>
      <form className="card" onSubmit={create} data-testid="fd-form" noValidate>
        <div className="row">
          <Field id="fd_acc" label="Debit account"><select id="fd_acc" value={acct} onChange={(e) => setAcct(e.target.value)} data-testid="fd-account">{accounts.map((a) => <option key={a.id} value={a.id}>{a.account_number}</option>)}</select></Field>
          <Field id="fd_p" label="Principal (INR)"><input id="fd_p" inputMode="decimal" value={principal} onChange={(e) => setPrincipal(e.target.value)} data-testid="fd-principal" /></Field>
          <Field id="fd_t" label="Tenure (months)"><input id="fd_t" inputMode="numeric" value={tenure} onChange={(e) => setTenure(e.target.value)} data-testid="fd-tenure" /></Field>
        </div>
        <ErrorAlert message={error} testId="fd-error" />
        {calc && <p role="status" data-testid="fd-calc">Maturity amount <strong data-testid="fd-calc-maturity">{formatMoney(calc.maturity_amount)}</strong> at {(calc.interest_rate_bps / 100).toFixed(2)}% p.a.</p>}
        <p><button type="button" className="secondary" onClick={() => void doCalc()} data-testid="fd-calculate">Calculate maturity</button>{' '}<button type="submit" data-testid="fd-create">Create deposit</button></p>
      </form>
      <table aria-label="Fixed deposits" data-testid="fd-table">
        <thead><tr><th>Principal</th><th>Tenure</th><th>Rate</th><th>Maturity amount</th><th>Matures on</th><th>Status</th><th>Action</th></tr></thead>
        <tbody>{fds.map((f) => (
          <tr key={f.id} data-testid="fd-row"><td>{formatMoney(f.principal)}</td><td>{f.tenure_months}m</td><td>{(f.interest_rate_bps / 100).toFixed(2)}%</td><td data-testid="fd-row-maturity">{formatMoney(f.maturity_amount)}</td>
            <td>{f.maturity_date.slice(0, 10)}</td><td><Badge value={f.status} /></td>
            <td>{f.status === 'ACTIVE' && <button type="button" className="danger" onClick={() => void withdraw(f.id)} data-testid="fd-withdraw">Withdraw early</button>}</td></tr>))}</tbody>
      </table>
    </>
  );
}
