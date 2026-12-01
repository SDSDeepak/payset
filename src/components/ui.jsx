import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';
import { APP_COLORS, CATEGORY_COLORS } from '../lib/format.js';

export function useToasts() {
  const [toasts, setToasts] = useState([]);
  const id = useRef(0);
  const dismiss = useCallback((tid) => setToasts((t) => t.filter((x) => x.id !== tid)), []);
  const toast = useCallback((message, kind = 'info') => {
    const tid = ++id.current;
    setToasts((t) => [...t.slice(-3), { id: tid, message, kind }]);
    setTimeout(() => dismiss(tid), kind === 'error' ? 7000 : 4500);
  }, [dismiss]);
  return { toasts, toast, dismiss };
}

export function Toasts({ toasts, dismiss }) {
  const icons = { success: CheckCircle2, error: AlertTriangle, info: Info };
  const tone = { success: 'border-emerald-200 bg-emerald-50 text-emerald-900', error: 'border-rose-200 bg-rose-50 text-rose-900', info: 'border-slate-200 bg-white text-slate-800' };
  return (
    <div className="fixed bottom-4 right-4 left-4 sm:left-auto z-50 flex flex-col gap-2 sm:w-96" aria-live="polite">
      {toasts.map((t) => {
        const Icon = icons[t.kind] || Info;
        return (
          <div key={t.id} className={`flex items-start gap-2 rounded-xl border px-4 py-3 shadow-card text-sm ${tone[t.kind]}`}>
            <Icon size={18} className="shrink-0 mt-0.5" />
            <p className="flex-1">{t.message}</p>
            <button onClick={() => dismiss(t.id)} aria-label="Dismiss"><X size={16} /></button>
          </div>
        );
      })}
    </div>
  );
}

/** Two-click confirm without browser dialogs. */
export function ConfirmButton({ children, onConfirm, className, confirmClassName, confirmLabel = 'Confirm?', disabled }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return undefined;
    const t = setTimeout(() => setArmed(false), 3500);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button type="button" disabled={disabled} className={armed ? confirmClassName || className : className}
      onClick={() => { if (armed) { setArmed(false); onConfirm(); } else setArmed(true); }}>
      {armed ? confirmLabel : children}
    </button>
  );
}

export function CategoryBadge({ category }) {
  const c = CATEGORY_COLORS[category] || '#94a3b8';
  return <span className="chip" style={{ background: c + '1a', color: c }}><span className="w-1.5 h-1.5 rounded-full" style={{ background: c }} />{category}</span>;
}

export function AppBadge({ app }) {
  const c = APP_COLORS[app] || '#94a3b8';
  return <span className="chip border" style={{ borderColor: c + '40', color: c }}>{app}</span>;
}

export function Empty({ icon: Icon, title, children, action }) {
  return (
    <div className="card p-10 text-center">
      {Icon && <div className="mx-auto w-12 h-12 rounded-2xl bg-brand-50 text-brand-600 grid place-items-center mb-3"><Icon size={22} /></div>}
      <h3 className="font-bold text-lg">{title}</h3>
      <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">{children}</p>
      {action && <div className="mt-4 flex gap-2 justify-center flex-wrap">{action}</div>}
    </div>
  );
}

export function SectionTitle({ title, sub, right }) {
  return (
    <div className="flex items-end justify-between gap-3 mb-3 flex-wrap">
      <div>
        <h2 className="font-bold text-base">{title}</h2>
        {sub && <p className="text-xs text-slate-500">{sub}</p>}
      </div>
      {right}
    </div>
  );
}
