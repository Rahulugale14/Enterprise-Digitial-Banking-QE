import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ApiException, api, formatMoney, parseRupees } from '../api';
import { Badge, ErrorAlert, Field, Loader, useToast } from '../components';
import type { Account } from './Dashboard';

interface Card { id: string; card_type: string; masked_number: string; status: string; daily_limit: number; expiry_month: number; expiry_year: number }
interface CardTxn { id: string; merchant: string; amount: number; status: string; decline_reason: string | null }

export function CardsPage() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [cards, setCards] = useState<Card[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [txns, setTxns] = useState<CardTxn[]>([]);
  const [form, setForm] = useState({ account_id: '', card_type: 'DEBIT', credit_limit: '' });
  const [limit, setLimit] = useState('');
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    const a = (await api<{ items: Account[] }>('/accounts')).items; setAccounts(a); setForm((x) => ({ ...x, account_id: x.account_id || a[0]?.id || '' }));
    setCards((await api<{ items: Card[] }>('/cards')).items);
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (selected) void api<{ items: CardTxn[] }>(`/cards/${selected}/transactions`).then((r) => setTxns(r.items)); }, [selected, cards]);

  const guard = async (fn: () => Promise<unknown>, ok: string) => { setError(null); try { await fn(); toast('success', ok); await load(); } catch (e) { setError(e instanceof ApiException ? e.message : 'Failed'); } };
  const issue = (e: FormEvent) => { e.preventDefault(); const cl = parseRupees(form.credit_limit || '0') ?? 0; void guard(() => api('/cards', { method: 'POST', body: JSON.stringify({ account_id: form.account_id, card_type: form.card_type, credit_limit: cl }) }), 'Card issued'); };
  if (!cards) return <Loader />;
  return (
    <>
      <h1>Cards</h1>
      <form className="card" onSubmit={issue} data-testid="card-form" noValidate>
        <div className="row">
          <Field id="c_acc" label="Linked account"><select id="c_acc" value={form.account_id} onChange={(e) => setForm({ ...form, account_id: e.target.value })} data-testid="card-account">{accounts.map((a) => <option key={a.id} value={a.id}>{a.account_number}</option>)}</select></Field>
          <Field id="c_type" label="Card type"><select id="c_type" value={form.card_type} onChange={(e) => setForm({ ...form, card_type: e.target.value })} data-testid="card-type"><option>DEBIT</option><option>CREDIT</option></select></Field>
          {form.card_type === 'CREDIT' && <Field id="c_cl" label="Credit limit (INR)"><input id="c_cl" value={form.credit_limit} onChange={(e) => setForm({ ...form, credit_limit: e.target.value })} data-testid="card-credit-limit" /></Field>}
        </div>
        <ErrorAlert message={error} testId="card-error" />
        <p><button type="submit" data-testid="card-issue">Issue card</button></p>
      </form>
      <div className="grid">
        {cards.map((c) => (
          <article className="card" key={c.id} data-testid="card-item">
            <h3>{c.card_type} card</h3>
            <p data-testid="card-number">{c.masked_number}</p>
            <p>Expires {String(c.expiry_month).padStart(2, '0')}/{c.expiry_year} · <span data-testid="card-status"><Badge value={c.status} /></span></p>
            <p>Daily limit: <span data-testid="card-limit">{formatMoney(c.daily_limit)}</span></p>
            {c.status === 'ACTIVE' ? <button type="button" className="danger" onClick={() => void guard(() => api(`/cards/${c.id}/block`, { method: 'POST' }), 'Card blocked')} data-testid="card-block">Block card</button>
              : <button type="button" onClick={() => void guard(() => api(`/cards/${c.id}/unblock`, { method: 'POST' }), 'Card unblocked')} data-testid="card-unblock">Unblock card</button>}{' '}
            <button type="button" className="secondary" onClick={() => setSelected(c.id)} data-testid="card-history">History</button>
            <div className="row" style={{ marginTop: 8 }}>
              <div><label htmlFor={`lim-${c.id}`}>New daily limit (INR)</label><input id={`lim-${c.id}`} value={limit} onChange={(e) => setLimit(e.target.value)} data-testid="card-limit-input" /></div>
              <div><button type="button" className="secondary" data-testid="card-limit-save" onClick={() => { const m = parseRupees(limit); if (m === null) { setError('Enter a valid limit'); return; } void guard(() => api(`/cards/${c.id}/limits`, { method: 'PATCH', body: JSON.stringify({ daily_limit: m }) }), 'Limit updated'); }}>Update limit</button></div>
            </div>
          </article>
        ))}
      </div>
      {selected && (
        <table aria-label="Card transactions" data-testid="card-txn-table">
          <thead><tr><th>Merchant</th><th>Amount</th><th>Status</th><th>Reason</th></tr></thead>
          <tbody>{txns.length === 0 && <tr><td colSpan={4} data-testid="card-txn-empty">No card transactions</td></tr>}
            {txns.map((t) => <tr key={t.id} data-testid="card-txn-row"><td>{t.merchant}</td><td>{formatMoney(t.amount)}</td><td>{t.status}</td><td>{t.decline_reason ?? '-'}</td></tr>)}</tbody>
        </table>
      )}
    </>
  );
}
