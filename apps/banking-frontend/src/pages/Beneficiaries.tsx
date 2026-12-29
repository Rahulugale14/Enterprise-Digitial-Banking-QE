import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ApiException, api } from '../api';
import { Badge, ErrorAlert, Field, Loader, useToast } from '../components';

export interface Beneficiary { id: string; name: string; account_number: string; ifsc: string; status: string; cooling_until: string | null }

export function BeneficiariesPage() {
  const [items, setItems] = useState<Beneficiary[] | null>(null);
  const [form, setForm] = useState({ name: '', account_number: '', ifsc: '', bank_name: '' });
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const load = useCallback(async () => setItems((await api<{ items: Beneficiary[] }>('/beneficiaries')).items), []);
  useEffect(() => { void load(); }, [load]);

  const add = async (e: FormEvent) => {
    e.preventDefault(); setError(null);
    try { await api('/beneficiaries', { method: 'POST', body: JSON.stringify({ ...form, bank_name: form.bank_name || undefined }) }); toast('success', 'Beneficiary added'); setForm({ name: '', account_number: '', ifsc: '', bank_name: '' }); await load(); }
    catch (err) { setError(err instanceof ApiException ? err.message : 'Failed'); }
  };
  const verify = async (id: string) => { setError(null); try { await api(`/beneficiaries/${id}/verify`, { method: 'POST' }); toast('success', 'Beneficiary verified'); await load(); } catch (err) { setError(err instanceof ApiException ? err.message : 'Failed'); } };
  const remove = async (b: Beneficiary) => {
    if (!window.confirm(`Delete beneficiary ${b.name}?`)) return; // native browser dialog on purpose (dialog handling coverage)
    await api(`/beneficiaries/${b.id}`, { method: 'DELETE' }); toast('success', 'Beneficiary deleted'); await load();
  };
  if (!items) return <Loader />;
  return (
    <>
      <h1>Beneficiaries</h1>
      <form className="card" onSubmit={add} data-testid="beneficiary-form" noValidate>
        <h2>Add beneficiary</h2>
        <div className="row">
          <Field id="b_name" label="Beneficiary name"><input id="b_name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} data-testid="ben-name" /></Field>
          <Field id="b_acc" label="Account number"><input id="b_acc" value={form.account_number} onChange={(e) => setForm({ ...form, account_number: e.target.value.toUpperCase() })} data-testid="ben-account" /></Field>
          <Field id="b_ifsc" label="IFSC"><input id="b_ifsc" value={form.ifsc} onChange={(e) => setForm({ ...form, ifsc: e.target.value.toUpperCase() })} data-testid="ben-ifsc" /></Field>
          <Field id="b_bank" label="Bank name (optional)"><input id="b_bank" value={form.bank_name} onChange={(e) => setForm({ ...form, bank_name: e.target.value })} data-testid="ben-bank" /></Field>
        </div>
        <ErrorAlert message={error} testId="beneficiary-error" />
        <p><button type="submit" data-testid="ben-add">Add beneficiary</button></p>
      </form>
      <table aria-label="Beneficiaries" data-testid="beneficiary-table">
        <thead><tr><th>Name</th><th>Account</th><th>IFSC</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>
          {items.length === 0 && <tr><td colSpan={5} data-testid="no-beneficiaries">No beneficiaries yet</td></tr>}
          {items.map((b) => (
            <tr key={b.id} data-testid="beneficiary-row">
              <td data-testid="ben-row-name">{b.name}</td><td>{b.account_number}</td><td>{b.ifsc}</td><td data-testid="ben-row-status"><Badge value={b.status} /></td>
              <td>
                {b.status === 'ADDED' && <button type="button" onClick={() => void verify(b.id)} data-testid="ben-verify">Verify</button>}{' '}
                <button type="button" className="danger" onClick={() => void remove(b)} data-testid="ben-delete">Delete</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
