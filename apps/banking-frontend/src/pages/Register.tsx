import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiException, post } from '../api';
import { ErrorAlert, Field } from '../components';

const empty = { first_name: '', last_name: '', email: '', phone: '', date_of_birth: '', national_id: '', monthly_income: '', line1: '', city: '', state: '', postal_code: '', password: '' };

export function RegisterPage() {
  const [f, setF] = useState(empty);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState(false);
  const set = (k: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError(null); setFieldErrors({});
    const income = Math.round(Number(f.monthly_income || '0') * 100);
    try {
      await post('/customers', {
        first_name: f.first_name, last_name: f.last_name, email: f.email, phone: f.phone, date_of_birth: f.date_of_birth,
        national_id: f.national_id.toUpperCase(), monthly_income: income, password: f.password,
        address: { line1: f.line1, city: f.city, state: f.state, postal_code: f.postal_code, country: 'IN' },
      }, undefined, false);
      setDone(true);
    } catch (err) {
      if (err instanceof ApiException) {
        setError(err.message);
        if (Array.isArray(err.details)) setFieldErrors(Object.fromEntries((err.details as { field: string; message: string }[]).map((d) => [d.field, d.message])));
      }
    }
  };

  if (done) return (
    <main id="main-content" className="content" style={{ maxWidth: 520, margin: '40px auto' }}>
      <div role="status" className="alert success" data-testid="register-success">Registration received. Sign in to upload your KYC documents.</div>
      <Link to="/login" data-testid="register-login-link">Go to sign in</Link>
    </main>
  );

  const fe = (k: string) => fieldErrors[k] ? <span role="alert" data-testid={`error-${k}`} style={{ color: 'var(--danger)' }}>{fieldErrors[k]}</span> : null;
  return (
    <main id="main-content" className="content" style={{ maxWidth: 720, margin: '24px auto' }}>
      <h1>Open an account</h1>
      <form className="card" onSubmit={submit} data-testid="register-form" noValidate>
        <fieldset><legend>Personal information</legend>
          <div className="row">
            <Field id="first_name" label="First name"><input id="first_name" value={f.first_name} onChange={set('first_name')} data-testid="reg-first-name" />{fe('first_name')}</Field>
            <Field id="last_name" label="Last name"><input id="last_name" value={f.last_name} onChange={set('last_name')} data-testid="reg-last-name" />{fe('last_name')}</Field>
          </div>
          <div className="row">
            <Field id="reg_email" label="Email"><input id="reg_email" type="email" value={f.email} onChange={set('email')} data-testid="reg-email" />{fe('email')}</Field>
            <Field id="phone" label="Mobile number"><input id="phone" value={f.phone} onChange={set('phone')} data-testid="reg-phone" />{fe('phone')}</Field>
          </div>
          <div className="row">
            <Field id="dob" label="Date of birth"><input id="dob" type="date" value={f.date_of_birth} onChange={set('date_of_birth')} data-testid="reg-dob" /></Field>
            <Field id="national_id" label="PAN"><input id="national_id" value={f.national_id} onChange={set('national_id')} data-testid="reg-national-id" />{fe('national_id')}</Field>
            <Field id="income" label="Monthly income (INR)"><input id="income" inputMode="decimal" value={f.monthly_income} onChange={set('monthly_income')} data-testid="reg-income" /></Field>
          </div>
        </fieldset>
        <fieldset><legend>Address</legend>
          <Field id="line1" label="Address line 1"><input id="line1" value={f.line1} onChange={set('line1')} data-testid="reg-line1" />{fe('address.line1')}</Field>
          <div className="row">
            <Field id="city" label="City"><input id="city" value={f.city} onChange={set('city')} data-testid="reg-city" /></Field>
            <Field id="state" label="State"><input id="state" value={f.state} onChange={set('state')} data-testid="reg-state" /></Field>
            <Field id="postal" label="PIN code"><input id="postal" value={f.postal_code} onChange={set('postal_code')} data-testid="reg-postal" />{fe('address.postal_code')}</Field>
          </div>
        </fieldset>
        <Field id="reg_password" label="Password"><input id="reg_password" type="password" autoComplete="new-password" value={f.password} onChange={set('password')} data-testid="reg-password" /></Field>
        <ErrorAlert message={error} testId="register-error" />
        <p><button type="submit" data-testid="register-submit">Register</button> <Link to="/login">Already registered?</Link></p>
      </form>
    </main>
  );
}
