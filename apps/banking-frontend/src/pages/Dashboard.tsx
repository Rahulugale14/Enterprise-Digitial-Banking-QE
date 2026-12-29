import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiException, api, formatMoney } from '../api';
import { Badge, ErrorAlert, Loader, useToast } from '../components';

interface Customer { id: string; first_name: string; status: string; kyc_status: string; rejection_reason: string | null }
export interface Account { id: string; account_number: string; account_type: string; status: string; balance: number; available_balance: number }

export function DashboardPage() {
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [docType, setDocType] = useState('PAN');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    setCustomer(await api<Customer>('/customers/me'));
    setAccounts((await api<{ items: Account[] }>('/accounts')).items);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const upload = async (e: FormEvent) => {
    e.preventDefault(); setError(null);
    if (!file || !customer) { setError('Choose a file to upload'); return; }
    const fd = new FormData(); fd.append('document_type', docType); fd.append('file', file);
    try { await api(`/customers/${customer.id}/kyc-documents`, { method: 'POST', body: fd }); toast('success', 'KYC document uploaded'); await load(); }
    catch (err) { setError(err instanceof ApiException ? err.message : 'Upload failed'); }
  };

  if (!customer || !accounts) return <Loader />;
  return (
    <>
      <h1 data-testid="dashboard-heading">Welcome, {customer.first_name}</h1>
      <section className="card" aria-labelledby="kyc-h" data-testid="kyc-card">
        <h2 id="kyc-h">KYC status</h2>
        <p>Status: <span data-testid="customer-status"><Badge value={customer.status} /></span> KYC: <span data-testid="kyc-status"><Badge value={customer.kyc_status} /></span></p>
        {customer.rejection_reason && <p role="alert" data-testid="rejection-reason">Rejected: {customer.rejection_reason}</p>}
        {customer.status === 'PENDING_KYC' && (
          <form onSubmit={upload} data-testid="kyc-form">
            <div className="row">
              <div><label htmlFor="doc_type">Document type</label>
                <select id="doc_type" value={docType} onChange={(e) => setDocType(e.target.value)} data-testid="kyc-doc-type">
                  {['PAN', 'AADHAAR', 'PASSPORT', 'DRIVING_LICENCE', 'UTILITY_BILL'].map((d) => <option key={d}>{d}</option>)}
                </select></div>
              <div><label htmlFor="kyc_file">Document file</label>
                <input id="kyc_file" type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} data-testid="kyc-file" /></div>
              <div><button type="submit" data-testid="kyc-upload">Upload document</button></div>
            </div>
            <ErrorAlert message={error} testId="kyc-error" />
          </form>
        )}
      </section>
      <section aria-labelledby="acc-h">
        <h2 id="acc-h">Your accounts</h2>
        {accounts.length === 0 && <p data-testid="no-accounts">No accounts yet. Accounts are opened after KYC approval.</p>}
        <div className="grid">
          {accounts.map((a) => (
            <article className="card" key={a.id} data-testid="account-card">
              <h3><Link to="/accounts">{a.account_type}</Link></h3>
              <p data-testid="account-number">{a.account_number}</p>
              <p>Balance: <strong data-testid="account-balance">{formatMoney(a.balance)}</strong></p>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
