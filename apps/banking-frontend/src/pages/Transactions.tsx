import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ApiException, api, downloadFile, formatMoney, parseRupees } from '../api';
import { Badge, ErrorAlert, Loader, Modal, Pagination } from '../components';
import type { Account } from './Dashboard';

interface Tx { id: string; reference: string; type: string; mode: string | null; status: string; amount: number; direction: 'DEBIT' | 'CREDIT'; created_at: string; remarks: string | null; failure_reason: string | null }
interface Page { items: Tx[]; total: number; page: number; total_pages: number }

export function TransactionsPage() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [filters, setFilters] = useState({ account_id: '', q: '', status: '', min: '', max: '', date_from: '', date_to: '' });
  const [applied, setApplied] = useState(filters);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<Tx | null>(null);

  useEffect(() => { void api<{ items: Account[] }>('/accounts').then((r) => setAccounts(r.items)); }, []);
  const load = useCallback(async () => {
    const p = new URLSearchParams({ page: String(page), page_size: '5' });
    if (applied.account_id) p.set('account_id', applied.account_id);
    if (applied.q) p.set('q', applied.q);
    if (applied.status) p.set('status', applied.status);
    const min = parseRupees(applied.min), max = parseRupees(applied.max);
    if (min !== null) p.set('min_amount', String(min));
    if (max !== null) p.set('max_amount', String(max));
    if (applied.date_from) p.set('date_from', applied.date_from);
    if (applied.date_to) p.set('date_to', applied.date_to);
    try { setData(await api<Page>(`/transactions?${p}`)); setError(null); }
    catch (e) { setError(e instanceof ApiException ? e.message : 'Failed to load'); }
  }, [applied, page]);
  useEffect(() => { void load(); }, [load]);

  const submit = (e: FormEvent) => { e.preventDefault(); setPage(1); setApplied(filters); };
  const set = (k: keyof typeof filters) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setFilters({ ...filters, [k]: e.target.value });

  return (
    <>
      <h1>Transaction history</h1>
      <form className="card" onSubmit={submit} data-testid="txn-filter-form">
        <div className="row">
          <div><label htmlFor="f_acc">Account</label><select id="f_acc" value={filters.account_id} onChange={set('account_id')} data-testid="filter-account"><option value="">All accounts</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.account_number}</option>)}</select></div>
          <div><label htmlFor="f_q">Transaction ID</label><input id="f_q" value={filters.q} onChange={set('q')} data-testid="filter-reference" /></div>
          <div><label htmlFor="f_status">Status</label><select id="f_status" value={filters.status} onChange={set('status')} data-testid="filter-status"><option value="">Any</option>{['SUCCESS', 'PENDING', 'FAILED', 'REVERSED'].map((s) => <option key={s}>{s}</option>)}</select></div>
        </div>
        <div className="row">
          <div><label htmlFor="f_min">Min amount</label><input id="f_min" value={filters.min} onChange={set('min')} data-testid="filter-min" /></div>
          <div><label htmlFor="f_max">Max amount</label><input id="f_max" value={filters.max} onChange={set('max')} data-testid="filter-max" /></div>
          <div><label htmlFor="f_from">From date</label><input id="f_from" type="date" value={filters.date_from} onChange={set('date_from')} data-testid="filter-date-from" /></div>
          <div><label htmlFor="f_to">To date</label><input id="f_to" type="date" value={filters.date_to} onChange={set('date_to')} data-testid="filter-date-to" /></div>
        </div>
        <p><button type="submit" data-testid="filter-apply">Apply filters</button>{' '}
          <button type="button" className="secondary" data-testid="statement-download" disabled={!filters.account_id}
            onClick={() => { const a = accounts.find((x) => x.id === filters.account_id); if (a) void downloadFile(`/accounts/${a.id}/statement?format=csv`, `statement-${a.account_number}.csv`); }}>Download statement</button></p>
      </form>
      <ErrorAlert message={error} testId="txn-error" />
      {!data ? <Loader /> : (
        <>
          <p data-testid="txn-total">{data.total} transactions</p>
          <table aria-label="Transactions" data-testid="txn-table">
            <thead><tr><th>Date</th><th>Reference</th><th>Type</th><th>Direction</th><th>Amount</th><th>Status</th><th><span className="sr-only">Details</span></th></tr></thead>
            <tbody>
              {data.items.length === 0 && <tr><td colSpan={7} data-testid="txn-empty">No transactions found</td></tr>}
              {data.items.map((t) => (
                <tr key={t.id} data-testid="txn-row">
                  <td>{t.created_at.slice(0, 10)}</td><td data-testid="txn-ref">{t.reference}</td><td>{t.type}{t.mode ? ` / ${t.mode}` : ''}</td><td>{t.direction}</td>
                  <td data-testid="txn-amount">{formatMoney(t.amount)}</td><td data-testid="txn-status"><Badge value={t.status} /></td>
                  <td><button type="button" className="secondary" onClick={() => setDetail(t)} data-testid="txn-details">Details</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination page={data.page} totalPages={data.total_pages} onPage={setPage} />
        </>
      )}
      {detail && (
        <Modal title={`Transaction ${detail.reference}`} onClose={() => setDetail(null)} testId="txn-modal">
          <dl><dt>Status</dt><dd data-testid="detail-status">{detail.status}</dd><dt>Amount</dt><dd data-testid="detail-amount">{formatMoney(detail.amount)}</dd>
            <dt>Remarks</dt><dd data-testid="detail-remarks">{detail.remarks ?? '-'}</dd>{detail.failure_reason && <><dt>Failure reason</dt><dd data-testid="detail-failure">{detail.failure_reason}</dd></>}</dl>
        </Modal>
      )}
    </>
  );
}
