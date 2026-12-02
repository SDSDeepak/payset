import { useCallback, useEffect, useState } from 'react';
import { LayoutDashboard, Upload as UploadIcon, Landmark, MessageSquareText, List, Trash2, Sparkles, Loader2, ExternalLink, Settings as SettingsIcon, Lock, BarChart3 } from 'lucide-react';
import { api, IS_STATIC } from './lib/api.js';
import Dashboard from './components/Dashboard.jsx';
import Upload from './components/Upload.jsx';
import ConnectBank from './components/ConnectBank.jsx';
import SmsQuickAdd from './components/SmsQuickAdd.jsx';
import Transactions from './components/Transactions.jsx';
import Settings from './components/Settings.jsx';
import Analysis from './components/Analysis.jsx';
import LockScreen from './components/LockScreen.jsx';
import { applyCategoryColors } from './lib/format.js';
import { Toasts, useToasts, ConfirmButton } from './components/ui.jsx';

const TABS = [
  { id: 'dashboard', label: 'Dashboard & Analytics', short: 'Dashboard', icon: LayoutDashboard },
  { id: 'analysis', label: 'Expense Analysis', short: 'Analysis', icon: BarChart3 },
  { id: 'upload', label: 'Upload Statement', short: 'Upload', icon: UploadIcon },
  { id: 'connect', label: 'Connect Bank (AA)', short: 'Banks', icon: Landmark },
  { id: 'sms', label: 'SMS & Quick Add', short: 'SMS', icon: MessageSquareText },
  { id: 'transactions', label: 'All Transactions', short: 'Txns', icon: List },
  { id: 'settings', label: 'Settings', short: 'Settings', icon: SettingsIcon },
];

const tabFromHash = () => {
  const h = window.location.hash.replace('#', '');
  return TABS.some((t) => t.id === h) ? h : 'dashboard';
};

export default function App() {
  const [tab, setTab] = useState(tabFromHash);
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState('');
  const [lockMode, setLockMode] = useState(null); // 'setup' | 'locked' | 'unlocked'
  const { toasts, toast, dismiss } = useToasts();

  const refresh = useCallback(async () => {
    try {
      const d = await api.dashboard();
      applyCategoryColors(d.settings);
      setData(d);
      setLoadError('');
    } catch (e) {
      setLoadError(e.message);
    }
  }, []);

  useEffect(() => {
    api.lockStatus().then((st) => {
      setLockMode(st.mode);
      if (st.mode === 'unlocked') refresh();
    }).catch((e) => setLoadError(e.message));
  }, [refresh]);

  const lockNow = async () => { await api.lock(); setData(null); setLockMode('locked'); };
  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const go = (id) => { window.location.hash = id; setTab(id); window.scrollTo({ top: 0, behavior: 'smooth' }); };

  const reset = async (mode) => {
    setBusy(mode);
    try {
      const r = await api.reset(mode);
      await refresh();
      toast(mode === 'demo' ? `Demo loaded: ${r.transactions} transactions across ${r.accounts} linked banks.` : 'All data cleared. Upload a statement to start fresh.', 'success');
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(''); }
  };

  const shared = { data, refresh, toast, go };

  if (lockMode === 'setup' || lockMode === 'locked') {
    return <LockScreen mode={lockMode} onUnlocked={() => { setLockMode('unlocked'); refresh(); }} />;
  }

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center gap-3">
          <button onClick={() => go('dashboard')} className="flex items-center gap-2.5 shrink-0" aria-label="PaySetu home">
            <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-brand-600 to-saffron-500 grid place-items-center text-white font-extrabold text-lg">₹</span>
            <span className="text-lg font-extrabold tracking-tight hidden sm:block">PaySetu</span>
          </button>
          <div className="flex-1" />
          <a href="landing.html" className="btn-ghost hidden md:inline-flex" title="Marketing landing page"><ExternalLink size={16} />Landing</a>
          <button className="btn-ghost" onClick={() => reset('demo')} disabled={!!busy}>
            {busy === 'demo' ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}<span className="hidden sm:inline">Load Demo</span>
          </button>
          {IS_STATIC && <button className="btn-ghost" onClick={lockNow} title="Lock PaySetu"><Lock size={16} /><span className="hidden sm:inline">Lock</span></button>}
          <ConfirmButton className="btn-ghost text-rose-600" confirmClassName="btn-danger" onConfirm={() => reset('clear')} disabled={!!busy} confirmLabel="Yes, clear all">
            {busy === 'clear' ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}<span className="hidden sm:inline">Clear Data</span>
          </ConfirmButton>
        </div>
        <nav className="max-w-7xl mx-auto px-2 sm:px-6 flex gap-1 overflow-x-auto" aria-label="Sections">
          {TABS.map((t) => {
            const Icon = t.icon;
            const on = tab === t.id;
            return (
              <button key={t.id} onClick={() => go(t.id)} aria-current={on ? 'page' : undefined}
                className={`flex items-center gap-2 px-3 sm:px-4 h-11 text-sm font-semibold whitespace-nowrap border-b-2 transition ${on ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
                <Icon size={16} /><span className="hidden lg:inline">{t.label}</span><span className="lg:hidden">{t.short}</span>
              </button>
            );
          })}
        </nav>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
        {loadError && (
          <div className="card p-6 text-center">
            <p className="font-semibold text-rose-600">Could not reach the PaySetu server.</p>
            <p className="text-sm text-slate-500 mt-1">{loadError}</p>
            <button className="btn-primary mt-4" onClick={refresh}>Retry</button>
          </div>
        )}
        {!data && !loadError && <div className="flex items-center justify-center py-32 text-slate-400"><Loader2 className="animate-spin mr-2" />Loading your money…</div>}
        {data && (
          <>
            {tab === 'dashboard' && <Dashboard {...shared} />}
            {tab === 'analysis' && <Analysis {...shared} />}
            {tab === 'upload' && <Upload {...shared} />}
            {tab === 'connect' && <ConnectBank {...shared} />}
            {tab === 'sms' && <SmsQuickAdd {...shared} />}
            {tab === 'transactions' && <Transactions {...shared} />}
            {tab === 'settings' && <Settings key={JSON.stringify(data.settings) + JSON.stringify(data.budgets)} {...shared} />}
          </>
        )}
      </main>
      <footer className="max-w-7xl mx-auto px-4 sm:px-6 pb-10 text-xs text-slate-400">
        PaySetu · Account Aggregator connections in this build are simulated (OTP 123456). {IS_STATIC ? 'Data is encrypted with your PIN and saved only in this browser on this device.' : 'Data is stored locally in data/store.json.'}
      </footer>
      <Toasts toasts={toasts} dismiss={dismiss} />
    </div>
  );
}
