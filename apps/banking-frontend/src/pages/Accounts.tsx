import { useCallback, useEffect, useState } from 'react';
import { ApiException, api, downloadFile, formatMoney } from '../api';
import { Badge, ErrorAlert, Loader, useToast } from '../components';
import type { Account } from './Dashboard';

export function AccountsPage() {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [type, setType] = useState('SAVINGS');
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const load = useCallback(async () => setAccounts((await api<{ items: Account[] }>('/accounts')).items), []);
  useEffect(() => { void load(); }, [load]);

  const open = async () => {
    setError(null);
    try { await api('/accounts', { method: 'POST', body: JSON.stringify({ account_type: type }) }); toast('success', 'Account opened'); await load(); }
    catch (e) { setError(e instanceof ApiException ? e.message : 'Failed'); }
  };
  if (!accounts) return <Loader />;
  return (
    <>
      <h1>Accounts</h1>
      <div className="card row" data-testid="open-account">
        <div><label htmlFor="acct_type">Account type</label>
          <select id="acct_type" value={type} onChange={(e) => setType(e.target.value)} data-testid="open-account-type"><option>SAVINGS</option><option>CURRENT</option></select></div>
        <div><button type="button" onClick={() => void open()} data-testid="open-account-submit">Open new account</button></div>
      </div>
      <ErrorAlert message={error} testId="accounts-error" />
      <table aria-label="Accounts" data-testid="accounts-table">
        <thead><tr><th>Account number</th><th>Type</th><th>Status</th><th>Balance</th><th>Available</th><th>Statement</th></tr></thead>
        <tbody>
          {accounts.map((a) => (
            <tr key={a.id} data-testid="account-row">
              <td data-testid="row-account-number">{a.account_number}</td><td>{a.account_type}</td><td><Badge value={a.status} /></td>
              <td data-testid="row-balance">{formatMoney(a.balance)}</td><td data-testid="row-available">{formatMoney(a.available_balance)}</td>
              <td><button type="button" className="secondary" onClick={() => void downloadFile(`/accounts/${a.id}/statement?format=csv`, `statement-${a.account_number}.csv`)} data-testid="download-statement">Download CSV</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
