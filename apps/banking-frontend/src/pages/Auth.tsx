import { FormEvent, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ApiException, AuthState, post } from '../api';
import { ErrorAlert, Field } from '../components';
import { useAuth } from '../App';

export function LoginPage() {
  const { setAuth } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submitCreds = async (e: FormEvent) => {
    e.preventDefault(); setError(null); setBusy(true);
    try {
      const r = await post<{ mfa_token: string }>('/auth/login', { username, password }, undefined, false);
      setMfaToken(r.mfa_token);
    } catch (err) { setError(err instanceof ApiException ? `${err.message}` : 'Unexpected error'); }
    finally { setBusy(false); }
  };
  const submitOtp = async (e: FormEvent) => {
    e.preventDefault(); setError(null); setBusy(true);
    try {
      const r = await post<AuthState>('/auth/mfa/verify', { mfa_token: mfaToken, otp }, undefined, false);
      setAuth(r);
      navigate(r.user.roles.some((x) => x !== 'CUSTOMER') ? '/admin' : '/');
    } catch (err) {
      if (err instanceof ApiException && err.code === 'OTP_ATTEMPTS_EXCEEDED') { setMfaToken(null); setOtp(''); }
      setError(err instanceof ApiException ? err.message : 'Unexpected error');
    } finally { setBusy(false); }
  };
  const resend = async () => {
    try { await post('/auth/mfa/resend', { mfa_token: mfaToken }, undefined, false); setInfo('A new OTP has been sent'); setError(null); }
    catch (err) { setError(err instanceof ApiException ? err.message : 'Unexpected error'); }
  };

  return (
    <main id="main-content" className="content" style={{ maxWidth: 440, margin: '40px auto' }}>
      <h1>Sign in to Enterprise Digital Bank</h1>
      {params.get('reason') === 'session-expired' && <div role="alert" className="alert error" data-testid="session-expired">Your session has expired. Please sign in again.</div>}
      <div className="card">
        {!mfaToken ? (
          <form onSubmit={submitCreds} data-testid="login-form" noValidate>
            <Field id="username" label="Username"><input id="username" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} data-testid="login-username" /></Field>
            <Field id="password" label="Password"><input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} data-testid="login-password" /></Field>
            <ErrorAlert message={error} testId="login-error" />
            <p><button type="submit" disabled={busy} data-testid="login-submit">Sign in</button></p>
            <p><Link to="/forgot-password" data-testid="forgot-link">Forgot password?</Link> · <Link to="/register" data-testid="register-link">Open an account</Link></p>
          </form>
        ) : (
          <form onSubmit={submitOtp} data-testid="mfa-form" noValidate>
            <p>Enter the 6-digit one-time password sent to your registered mobile number.</p>
            <Field id="otp" label="One-time password"><input id="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} onChange={(e) => setOtp(e.target.value)} data-testid="mfa-otp" /></Field>
            <ErrorAlert message={error} testId="mfa-error" />
            {info && <div role="status" className="alert success" data-testid="mfa-info">{info}</div>}
            <p><button type="submit" disabled={busy} data-testid="mfa-submit">Verify</button>{' '}
              <button type="button" className="secondary" onClick={() => void resend()} data-testid="mfa-resend">Resend OTP</button></p>
          </form>
        )}
      </div>
    </main>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [done, setDone] = useState(false);
  const submit = async (e: FormEvent) => { e.preventDefault(); await post('/auth/password-reset/request', { email }, undefined, false); setDone(true); };
  return (
    <main id="main-content" className="content" style={{ maxWidth: 440, margin: '40px auto' }}>
      <h1>Reset your password</h1>
      <form className="card" onSubmit={submit} data-testid="forgot-form">
        <Field id="email" label="Email"><input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} data-testid="forgot-email" /></Field>
        <p><button type="submit" data-testid="forgot-submit">Send reset link</button></p>
        {done && <div role="status" className="alert success" data-testid="forgot-confirmation">If the account exists, reset instructions were sent.</div>}
      </form>
      <Link to="/login">Back to sign in</Link>
    </main>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const [token, setToken] = useState(params.get('token') ?? '');
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try { await post('/auth/password-reset/confirm', { token, new_password: pw }, undefined, false); setMsg({ ok: true, text: 'Password updated. You can sign in now.' }); }
    catch (err) { setMsg({ ok: false, text: err instanceof ApiException ? err.message : 'Unexpected error' }); }
  };
  return (
    <main id="main-content" className="content" style={{ maxWidth: 440, margin: '40px auto' }}>
      <h1>Choose a new password</h1>
      <form className="card" onSubmit={submit} data-testid="reset-form">
        <Field id="token" label="Reset token"><input id="token" value={token} onChange={(e) => setToken(e.target.value)} data-testid="reset-token" /></Field>
        <Field id="newpw" label="New password"><input id="newpw" type="password" value={pw} onChange={(e) => setPw(e.target.value)} data-testid="reset-password" /></Field>
        {msg && <div role={msg.ok ? 'status' : 'alert'} className={`alert ${msg.ok ? 'success' : 'error'}`} data-testid="reset-message">{msg.text}</div>}
        <p><button type="submit" data-testid="reset-submit">Update password</button></p>
      </form>
      <Link to="/login">Back to sign in</Link>
    </main>
  );
}
