import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { AuthState, api, loadAuth, post, saveAuth, setSessionExpiredHandler } from './api';
import { ToastProvider } from './components';
import { LoginPage, ForgotPasswordPage, ResetPasswordPage } from './pages/Auth';
import { RegisterPage } from './pages/Register';
import { DashboardPage } from './pages/Dashboard';
import { AccountsPage } from './pages/Accounts';
import { BeneficiariesPage } from './pages/Beneficiaries';
import { TransferPage } from './pages/Transfer';
import { TransactionsPage } from './pages/Transactions';
import { DepositsPage } from './pages/Deposits';
import { LoansPage } from './pages/Loans';
import { CardsPage } from './pages/Cards';
import { AdminPage } from './pages/Admin';
import { HelpPage } from './pages/Help';

interface AuthCtx { auth: AuthState | null; setAuth: (a: AuthState | null) => void; logout: () => Promise<void>; expired: boolean }
const Ctx = createContext<AuthCtx>({ auth: null, setAuth: () => undefined, logout: async () => undefined, expired: false });
export const useAuth = () => useContext(Ctx);

const isStaff = (roles: string[]) => roles.some((r) => ['ADMIN', 'AUDITOR', 'RELATIONSHIP_MANAGER'].includes(r));

function Shell({ children }: { children: React.ReactNode }) {
  const { auth, logout } = useAuth();
  const staff = auth ? isStaff(auth.user.roles) : false;
  return (
    <>
      <header className="app-header" data-testid="app-header">
        <strong>Enterprise Digital Bank</strong>
        <div>
          <span data-testid="user-name">{auth?.user.username}</span>{' '}
          <span className="badge" data-testid="user-role">{auth?.user.roles.join(', ')}</span>{' '}
          <button type="button" className="secondary" onClick={() => void logout()} data-testid="logout-button">Log out</button>
        </div>
      </header>
      <div className="layout">
        <nav className="sidebar" aria-label="Main" data-testid="sidebar">
          {!staff && (
            <>
              <NavLink to="/" end data-testid="nav-dashboard">Dashboard</NavLink>
              <NavLink to="/accounts" data-testid="nav-accounts">Accounts</NavLink>
              <NavLink to="/beneficiaries" data-testid="nav-beneficiaries">Beneficiaries</NavLink>
              <NavLink to="/transfer" data-testid="nav-transfer">Transfer</NavLink>
              <NavLink to="/transactions" data-testid="nav-transactions">Transactions</NavLink>
              <NavLink to="/deposits" data-testid="nav-deposits">Fixed deposits</NavLink>
              <NavLink to="/loans" data-testid="nav-loans">Loans</NavLink>
              <NavLink to="/cards" data-testid="nav-cards">Cards</NavLink>
            </>
          )}
          {staff && <NavLink to="/admin" data-testid="nav-admin">Administration</NavLink>}
          <NavLink to="/help" data-testid="nav-help">Help</NavLink>
        </nav>
        <main className="content" id="main-content">{children}</main>
      </div>
    </>
  );
}

function Protected({ children, staffOnly = false, customerOnly = false }: { children: React.ReactNode; staffOnly?: boolean; customerOnly?: boolean }) {
  const { auth, expired } = useAuth();
  if (!auth) return <Navigate to={expired ? '/login?reason=session-expired' : '/login'} replace />;
  const staff = isStaff(auth.user.roles);
  if (staffOnly && !staff) return <Navigate to="/" replace />;
  if (customerOnly && staff) return <Navigate to="/admin" replace />;
  return <Shell>{children}</Shell>;
}

export function App() {
  const [auth, setAuthState] = useState<AuthState | null>(loadAuth());
  const navigate = useNavigate();
  const [expired, setExpired] = useState(false);
  const setAuth = useCallback((a: AuthState | null) => { saveAuth(a); setAuthState(a); if (a) setExpired(false); }, []);
  const logout = useCallback(async () => {
    try { await post('/auth/logout'); } catch { /* session may already be gone */ }
    setAuth(null);
    navigate('/login');
  }, [navigate, setAuth]);
  useEffect(() => {
    // Do NOT navigate here: <Protected> redirects once auth is null and must carry the reason itself, otherwise it wins the race and drops it.
    setSessionExpiredHandler(() => { setExpired(true); setAuthState(null); });
  }, []);
  useEffect(() => { if (auth) void api('/auth/me').catch(() => undefined); }, [auth]);

  return (
    <Ctx.Provider value={{ auth, setAuth, logout, expired }}>
      <ToastProvider>
        <a href="#main-content" className="sr-only">Skip to main content</a>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/" element={<Protected customerOnly><DashboardPage /></Protected>} />
          <Route path="/accounts" element={<Protected customerOnly><AccountsPage /></Protected>} />
          <Route path="/beneficiaries" element={<Protected customerOnly><BeneficiariesPage /></Protected>} />
          <Route path="/transfer" element={<Protected customerOnly><TransferPage /></Protected>} />
          <Route path="/transactions" element={<Protected customerOnly><TransactionsPage /></Protected>} />
          <Route path="/deposits" element={<Protected customerOnly><DepositsPage /></Protected>} />
          <Route path="/loans" element={<Protected customerOnly><LoansPage /></Protected>} />
          <Route path="/cards" element={<Protected customerOnly><CardsPage /></Protected>} />
          <Route path="/admin" element={<Protected staffOnly><AdminPage /></Protected>} />
          <Route path="/help" element={<Protected><HelpPage /></Protected>} />
          <Route path="*" element={<div style={{ padding: 20 }}><h1 data-testid="not-found">Page not found</h1><Link to="/">Home</Link></div>} />
        </Routes>
      </ToastProvider>
    </Ctx.Provider>
  );
}
