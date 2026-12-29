import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

// ---------- Toasts ----------
interface Toast { id: number; kind: 'success' | 'error'; text: string }
const ToastCtx = createContext<(kind: Toast['kind'], text: string) => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((kind: Toast['kind'], text: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toast-region" role="status" aria-live="polite" data-testid="toast-region">
        {toasts.map((t) => (
          <div key={t.id} className={`alert ${t.kind}`} data-testid={`toast-${t.kind}`}>{t.text}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export const Loader = ({ label = 'Loading' }: { label?: string }) => (
  <span role="status" aria-label={label} data-testid="loader"><span className="loader" aria-hidden="true" /></span>
);

export const ErrorAlert = ({ message, testId = 'error-alert' }: { message: string | null; testId?: string }) =>
  message ? <div role="alert" className="alert error" data-testid={testId}>{message}</div> : null;

// ---------- Modal (focus trap + Escape) ----------
export function Modal({ title, onClose, children, testId = 'modal' }: { title: string; onClose: () => void; children: React.ReactNode; testId?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('button, input, select')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab' && ref.current) {
        const f = ref.current.querySelectorAll<HTMLElement>('button, input, select, a[href]');
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); prev?.focus(); };
  }, [onClose]);
  return (
    <div className="modal-backdrop">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" ref={ref} data-testid={testId}>
        <h2 id="modal-title">{title}</h2>
        {children}
        <div style={{ marginTop: 12 }}><button type="button" className="secondary" onClick={onClose} data-testid={`${testId}-close`}>Close</button></div>
      </div>
    </div>
  );
}

// ---------- Pagination ----------
export function Pagination({ page, totalPages, onPage }: { page: number; totalPages: number; onPage: (p: number) => void }) {
  return (
    <nav aria-label="Pagination" className="row" data-testid="pagination" style={{ alignItems: 'center', marginTop: 8 }}>
      <button type="button" className="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)} data-testid="page-prev">Previous</button>
      <span data-testid="page-indicator" aria-live="polite">Page {page} of {totalPages}</span>
      <button type="button" className="secondary" disabled={page >= totalPages} onClick={() => onPage(page + 1)} data-testid="page-next">Next</button>
    </nav>
  );
}

// ---------- Field helper ----------
export function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (<div><label htmlFor={id}>{label}</label>{children}</div>);
}

export const Badge = ({ value }: { value: string }) => <span className="badge" data-testid="status-badge">{value}</span>;

// ---------- Shadow DOM web component (rate card) ----------
class RateCard extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) return;
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>table{border-collapse:collapse}td,th{padding:4px 10px;border:1px solid #c3ccd8}</style>
      <table aria-label="Fixed deposit interest rates"><thead><tr><th>Tenure</th><th>Rate p.a.</th></tr></thead>
      <tbody><tr><td>3 - 5 months</td><td class="rate">5.50%</td></tr><tr><td>6 - 11 months</td><td class="rate">6.25%</td></tr>
      <tr><td>12 - 35 months</td><td class="rate">7.00%</td></tr><tr><td>36+ months</td><td class="rate">7.25%</td></tr></tbody></table>`;
  }
}
if (!customElements.get('edb-rate-card')) customElements.define('edb-rate-card', RateCard);
