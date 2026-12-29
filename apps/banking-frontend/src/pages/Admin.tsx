import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ApiException, api, formatMoney } from '../api';
import { Badge, ErrorAlert, Loader, Pagination, useToast } from '../components';
import { useAuth } from '../App';

type Tab = 'dashboard' | 'customers' | 'approvals' | 'transactions' | 'audit' | 'users';
interface Paged<T> { items: T[]; total: number; page: number; total_pages: number }
interface Cust { id: string; first_name: string; last_name: string; email: string; status: string; kyc_status: string }
interface Ben { id: string; name: string; account_number: string }
interface Loan { id: string; loan_type: string; principal: number }
interface Tx { id: string; reference: string; status: string; amount: number; type: string }
interface Approvals { customers: Cust[]; beneficiaries: Ben[]; loans: Loan[]; transactions: Tx[] }
interface Audit { id: string; action: string; actor_username: string | null; outcome: string; created_at: string }
interface User { id: string; username: string; roles: string[]; status: string }

export function AdminPage() {
  const { auth } = useAuth();
  const [tab, setTab] = useState<Tab>('dashboard');
  const isAdmin = auth?.user.roles.includes('ADMIN') ?? false;
  const canAudit = isAdmin || (auth?.user.roles.includes('AUDITOR') ?? false);
  const tabs: [Tab, string][] = [['dashboard', 'Dashboard'], ['customers', 'Customers'], ['approvals', 'Approvals'], ['transactions', 'Transactions'], ...(canAudit ? [['audit', 'Audit logs'] as [Tab, string]] : []), ...(isAdmin ? [['users', 'Users'] as [Tab, string]] : [])];
  return (
    <>
      <h1>Administration</h1>
      <div role="tablist" aria-label="Admin sections" className="row" style={{ marginBottom: 12 }}>
        {tabs.map(([k, label]) => (
          <button key={k} role="tab" type="button" id={`tab-${k}`} aria-selected={tab === k} aria-controls={`panel-${k}`} className={tab === k ? '' : 'secondary'} onClick={() => setTab(k)} data-testid={`admin-tab-${k}`}>{label}</button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'dashboard' && <DashboardTab />}
        {tab === 'customers' && <CustomersTab />}
        {tab === 'approvals' && <ApprovalsTab />}
        {tab === 'transactions' && <TransactionsTab />}
        {tab === 'audit' && <AuditTab />}
        {tab === 'users' && <UsersTab />}
      </div>
    </>
  );
}

function DashboardTab() {
  const [d, setD] = useState<Record<string, number> | null>(null);
  useEffect(() => { void api<Record<string, number>>('/admin/dashboard').then(setD); }, []);
  if (!d) return <Loader />;
  return <div className="grid" data-testid="admin-stats">{Object.entries(d).map(([k, v]) => (
    <div className="card" key={k}><div>{k.replace(/_/g, ' ')}</div><strong data-testid={`stat-${k}`}>{v}</strong></div>))}</div>;
}

function CustomersTab() {
  const [q, setQ] = useState(''); const [applied, setApplied] = useState(''); const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<Cust> | null>(null);
  useEffect(() => { void api<Paged<Cust>>(`/admin/customers?q=${encodeURIComponent(applied)}&page=${page}&page_size=10`).then(setData); }, [applied, page]);
  const submit = (e: FormEvent) => { e.preventDefault(); setPage(1); setApplied(q); };
  return (
    <>
      <form className="row" onSubmit={submit} role="search" data-testid="customer-search-form">
        <div><label htmlFor="cs">Search customers</label><input id="cs" value={q} onChange={(e) => setQ(e.target.value)} data-testid="customer-search" /></div>
        <div><button type="submit" data-testid="customer-search-submit">Search</button></div>
      </form>
      {!data ? <Loader /> : (
        <>
          <table aria-label="Customers" data-testid="customer-table"><thead><tr><th>Name</th><th>Email</th><th>Status</th><th>KYC</th></tr></thead>
            <tbody>{data.items.length === 0 && <tr><td colSpan={4} data-testid="customer-empty">No customers found</td></tr>}
              {data.items.map((c) => <tr key={c.id} data-testid="customer-row"><td>{c.first_name} {c.last_name}</td><td data-testid="customer-email">{c.email}</td><td><Badge value={c.status} /></td><td>{c.kyc_status}</td></tr>)}</tbody></table>
          <Pagination page={data.page} totalPages={data.total_pages} onPage={setPage} />
        </>
      )}
    </>
  );
}

function ApprovalsTab() {
  const [a, setA] = useState<Approvals | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const load = useCallback(async () => setA(await api<Approvals>('/admin/approvals')), []);
  useEffect(() => { void load(); }, [load]);
  const act = async (fn: () => Promise<unknown>, ok: string) => { setError(null); try { await fn(); toast('success', ok); await load(); } catch (e) { setError(e instanceof ApiException ? e.message : 'Failed'); } };
  if (!a) return <Loader />;
  return (
    <>
      <ErrorAlert message={error} testId="approval-error" />
      <section className="card"><h2>Customer KYC approvals</h2>
        <ul data-testid="kyc-queue">{a.customers.length === 0 && <li data-testid="kyc-queue-empty">No pending KYC</li>}
          {a.customers.map((c) => <li key={c.id} data-testid="kyc-item">{c.email}{' '}
            <button type="button" onClick={() => void act(() => api(`/customers/${c.id}/approve`, { method: 'POST' }), 'Customer approved')} data-testid="kyc-approve">Approve</button>{' '}
            <button type="button" className="danger" onClick={() => void act(() => api(`/customers/${c.id}/reject`, { method: 'POST', body: JSON.stringify({ reason: 'Documents unclear' }) }), 'Customer rejected')} data-testid="kyc-reject">Reject</button></li>)}</ul></section>
      <section className="card"><h2>Beneficiary approvals</h2>
        <ul data-testid="ben-queue">{a.beneficiaries.length === 0 && <li>No pending beneficiaries</li>}
          {a.beneficiaries.map((b) => <li key={b.id} data-testid="ben-queue-item">{b.name} ({b.account_number}){' '}
            <button type="button" onClick={() => void act(() => api(`/beneficiaries/${b.id}/approve`, { method: 'POST' }), 'Beneficiary approved')} data-testid="ben-approve">Approve</button></li>)}</ul></section>
      <section className="card"><h2>Loan approvals</h2>
        <ul data-testid="loan-queue">{a.loans.length === 0 && <li>No pending loans</li>}
          {a.loans.map((l) => <li key={l.id} data-testid="loan-queue-item">{l.loan_type} {formatMoney(l.principal)}{' '}
            <button type="button" onClick={() => void act(() => api(`/loans/${l.id}/decision`, { method: 'POST', body: JSON.stringify({ decision: 'APPROVE' }) }), 'Loan approved')} data-testid="loan-approve">Approve</button>{' '}
            <button type="button" className="danger" onClick={() => void act(() => api(`/loans/${l.id}/decision`, { method: 'POST', body: JSON.stringify({ decision: 'REJECT', reason: 'Policy' }) }), 'Loan rejected')} data-testid="loan-reject">Reject</button></li>)}</ul></section>
      <section className="card"><h2>Pending settlements</h2>
        <ul data-testid="settlement-queue">{a.transactions.length === 0 && <li>No pending settlements</li>}
          {a.transactions.map((t) => <li key={t.id} data-testid="settlement-item">{t.reference} {formatMoney(t.amount)}{' '}
            <button type="button" onClick={() => void act(() => api(`/admin/transactions/${t.reference}/settle`, { method: 'POST' }), 'Settled')} data-testid="settle">Settle</button></li>)}</ul></section>
    </>
  );
}

function TransactionsTab() {
  const [q, setQ] = useState(''); const [applied, setApplied] = useState(''); const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<Tx> | null>(null);
  useEffect(() => { void api<Paged<Tx>>(`/admin/transactions?q=${encodeURIComponent(applied)}&page=${page}&page_size=10`).then(setData); }, [applied, page]);
  return (
    <>
      <form className="row" onSubmit={(e) => { e.preventDefault(); setPage(1); setApplied(q); }} role="search">
        <div><label htmlFor="ts">Transaction reference</label><input id="ts" value={q} onChange={(e) => setQ(e.target.value)} data-testid="admin-txn-search" /></div>
        <div><button type="submit" data-testid="admin-txn-search-submit">Search</button></div>
      </form>
      {!data ? <Loader /> : (<>
        <table aria-label="All transactions" data-testid="admin-txn-table"><thead><tr><th>Reference</th><th>Type</th><th>Amount</th><th>Status</th></tr></thead>
          <tbody>{data.items.map((t) => <tr key={t.id} data-testid="admin-txn-row"><td>{t.reference}</td><td>{t.type}</td><td>{formatMoney(t.amount)}</td><td>{t.status}</td></tr>)}</tbody></table>
        <Pagination page={data.page} totalPages={data.total_pages} onPage={setPage} /></>)}
    </>
  );
}

function AuditTab() {
  const [action, setAction] = useState(''); const [applied, setApplied] = useState(''); const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<Audit> | null>(null);
  useEffect(() => { void api<Paged<Audit>>(`/admin/audit-logs?action=${encodeURIComponent(applied)}&page=${page}&page_size=10`).then(setData); }, [applied, page]);
  return (
    <>
      <form className="row" onSubmit={(e) => { e.preventDefault(); setPage(1); setApplied(action); }} role="search">
        <div><label htmlFor="aa">Action</label><input id="aa" value={action} onChange={(e) => setAction(e.target.value)} data-testid="audit-action" /></div>
        <div><button type="submit" data-testid="audit-search">Filter</button></div>
      </form>
      {!data ? <Loader /> : (<>
        <table aria-label="Audit logs" data-testid="audit-table"><thead><tr><th>Time</th><th>Action</th><th>Actor</th><th>Outcome</th></tr></thead>
          <tbody>{data.items.map((l) => <tr key={l.id} data-testid="audit-row"><td>{l.created_at}</td><td data-testid="audit-action-cell">{l.action}</td><td>{l.actor_username ?? '-'}</td><td>{l.outcome}</td></tr>)}</tbody></table>
        <Pagination page={data.page} totalPages={data.total_pages} onPage={setPage} /></>)}
    </>
  );
}

function UsersTab() {
  const [data, setData] = useState<Paged<User> | null>(null);
  const toast = useToast();
  const load = useCallback(async () => setData(await api<Paged<User>>('/admin/users?page_size=100')), []);
  useEffect(() => { void load(); }, [load]);
  if (!data) return <Loader />;
  return (
    <table aria-label="Users" data-testid="user-table"><thead><tr><th>Username</th><th>Roles</th><th>Status</th><th>Action</th></tr></thead>
      <tbody>{data.items.map((u) => (
        <tr key={u.id} data-testid="user-row"><td data-testid="user-username">{u.username}</td><td>{u.roles.join(', ')}</td><td><Badge value={u.status} /></td>
          <td>{u.status === 'LOCKED' && <button type="button" onClick={() => void api(`/admin/users/${u.id}/unlock`, { method: 'POST' }).then(() => { toast('success', 'User unlocked'); return load(); })} data-testid="user-unlock">Unlock</button>}</td></tr>))}</tbody></table>
  );
}
