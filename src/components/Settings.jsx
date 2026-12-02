import { useMemo, useState } from 'react';
import { Plus, Trash2, Save, Loader2, Tags, CreditCard, X, RotateCcw, KeyRound } from 'lucide-react';
import { api, IS_STATIC } from '../lib/api.js';
import { TYPE_LABELS } from '../lib/format.js';
import { SectionTitle } from './ui.jsx';

const PALETTE = ['#f97316', '#0ea5e9', '#ec4899', '#eab308', '#8b5cf6', '#10b981', '#4f46e5', '#64748b', '#14b8a6', '#16a34a', '#e11d48', '#0891b2'];

const fromData = (data) => data.settings.categories.map((c, i) => ({
  key: `${c.name}-${i}`, originalName: c.name, name: c.name, type: c.type, color: c.color,
  keywords: (c.keywords || []).join(', '), budget: data.budgets[c.name] || '',
}));

function ChangePin({ toast }) {
  const [open, setOpen] = useState(false);
  const [oldPin, setOld] = useState('');
  const [newPin, setNew] = useState('');
  const [busy, setBusy] = useState(false);
  if (!open) return <button className="btn-ghost" onClick={() => setOpen(true)}><KeyRound size={15} />Change PIN</button>;
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try { await api.changePin(oldPin, newPin); toast('PIN changed.', 'success'); setOpen(false); setOld(''); setNew(''); }
    catch (err) { toast(err.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
      <div><label className="label" htmlFor="op">Current PIN</label><input id="op" type="password" className="input w-40" value={oldPin} onChange={(e) => setOld(e.target.value)} required /></div>
      <div><label className="label" htmlFor="np">New PIN (6+)</label><input id="np" type="password" className="input w-40" minLength={6} value={newPin} onChange={(e) => setNew(e.target.value)} required /></div>
      <button className="btn-primary" disabled={busy}>{busy && <Loader2 size={15} className="animate-spin" />}Save PIN</button>
      <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
    </form>
  );
}

export default function Settings({ data, refresh, toast }) {
  const [rows, setRows] = useState(() => fromData(data));
  const [modes, setModes] = useState(() => [...data.settings.paymentModes]);
  const [newMode, setNewMode] = useState('');
  const [reapply, setReapply] = useState(false);
  const [busy, setBusy] = useState(false);

  const counts = useMemo(() => {
    const m = {};
    data.transactions.forEach((t) => { m[t.category] = (m[t.category] || 0) + 1; });
    return m;
  }, [data.transactions]);

  const dirty = JSON.stringify(rows.map(({ key, ...r }) => r)) !== JSON.stringify(fromData(data).map(({ key, ...r }) => r))
    || JSON.stringify(modes) !== JSON.stringify(data.settings.paymentModes) || reapply;

  const set = (i, k, v) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const add = () => setRows([...rows, { key: `new-${Date.now()}`, originalName: '', name: '', type: 'essential', color: PALETTE[rows.length % PALETTE.length], keywords: '', budget: '' }]);
  const remove = (i) => setRows(rows.filter((_, j) => j !== i));
  const addMode = () => {
    const m = newMode.trim();
    if (!m) return;
    if (modes.some((x) => x.toLowerCase() === m.toLowerCase())) { toast(`"${m}" is already in the list.`, 'error'); return; }
    setModes([...modes, m]); setNewMode('');
  };

  const save = async () => {
    setBusy(true);
    try {
      const r = await api.saveSettings({
        categories: rows.map((r) => ({ name: r.name, originalName: r.originalName, type: r.type, color: r.color, keywords: r.keywords, budget: r.budget })),
        paymentModes: modes,
        reapplyKeywords: reapply,
      });
      await refresh();
      setReapply(false);
      const extra = [r.moved ? `${r.moved} transactions moved to Others` : '', r.recategorized ? `${r.recategorized} re-categorized by keywords` : ''].filter(Boolean).join(' · ');
      toast(`Settings saved.${extra ? ' ' + extra + '.' : ''}`, 'success');
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Settings</h1>
          <p className="text-sm text-slate-500">Your own expense categories and payment modes. Every dropdown in PaySetu uses these lists.</p>
        </div>
        <div className="flex gap-2">
          <button className="btn-ghost" onClick={() => { setRows(fromData(data)); setModes([...data.settings.paymentModes]); setReapply(false); }} disabled={!dirty || busy}><RotateCcw size={15} />Undo changes</button>
          <button className="btn-primary" onClick={save} disabled={!dirty || busy}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}Save settings</button>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100">
          <SectionTitle title="Expense categories" sub="Type decides the Essential vs Non-essential split. Keywords auto-file new transactions (e.g. swiggy, zomato). Budget is per month."
            right={<button className="btn-ghost h-9" onClick={add}><Plus size={15} />Add category</button>} />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr><th className="th w-12">Colour</th><th className="th">Name</th><th className="th">Type</th><th className="th">Keywords (comma separated)</th><th className="th text-right">Budget / month (₹)</th><th className="th text-right">Txns</th><th className="th" /></tr></thead>
            <tbody>
              {rows.map((r, i) => {
                const locked = r.originalName === 'Others';
                return (
                  <tr key={r.key}>
                    <td className="td"><input type="color" value={r.color} onChange={(e) => set(i, 'color', e.target.value)} className="w-9 h-9 rounded-lg border border-slate-200 cursor-pointer bg-white" aria-label={`Colour for ${r.name || 'new category'}`} /></td>
                    <td className="td min-w-[180px]"><input className="input" value={r.name} maxLength={40} placeholder="e.g. Milk" disabled={locked} onChange={(e) => set(i, 'name', e.target.value)} aria-label="Category name" /></td>
                    <td className="td min-w-[150px]">
                      <select className="input" value={r.type} onChange={(e) => set(i, 'type', e.target.value)} aria-label={`Type for ${r.name}`}>
                        {data.categoryTypes.map((t) => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
                      </select>
                    </td>
                    <td className="td min-w-[240px]"><input className="input" value={r.keywords} placeholder="add keywords" onChange={(e) => set(i, 'keywords', e.target.value)} aria-label={`Keywords for ${r.name}`} /></td>
                    <td className="td min-w-[130px]"><input className="input text-right" type="number" min="0" step="500" value={r.budget} disabled={r.type === 'income'} placeholder={r.type === 'income' ? '—' : 'No limit'} onChange={(e) => set(i, 'budget', e.target.value)} aria-label={`Budget for ${r.name}`} /></td>
                    <td className="td text-right text-slate-500">{counts[r.originalName] || 0}</td>
                    <td className="td text-right">
                      {!locked && <button className="btn h-9 px-2 text-slate-400 hover:text-rose-600" onClick={() => remove(i)} aria-label={`Remove ${r.name}`} title={counts[r.originalName] ? `Its ${counts[r.originalName]} transactions will move to Others` : 'Remove'}><Trash2 size={15} /></button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <label className="flex items-center gap-2 p-4 sm:px-5 text-sm border-t border-slate-100 cursor-pointer">
          <input type="checkbox" className="w-4 h-4 accent-brand-600" checked={reapply} onChange={(e) => setReapply(e.target.checked)} />
          Also apply keywords to existing transactions when saving
        </label>
      </div>

      <div className="card p-4 sm:p-5">
        <SectionTitle title="Payment modes" sub="Shown in Quick Add and the filters. Detected apps (Google Pay, PhonePe…) still appear on imported transactions." />
        <div className="flex flex-wrap gap-2">
          {modes.map((m) => (
            <span key={m} className="chip bg-slate-100 text-slate-700 py-1.5 pl-3 pr-1.5 text-sm">
              <CreditCard size={13} />{m}
              <button onClick={() => setModes(modes.filter((x) => x !== m))} className="ml-1 rounded-full hover:bg-slate-200 p-0.5" aria-label={`Remove ${m}`}><X size={13} /></button>
            </span>
          ))}
        </div>
        <form className="flex gap-2 mt-3 max-w-md" onSubmit={(e) => { e.preventDefault(); addMode(); }}>
          <input className="input" value={newMode} maxLength={30} placeholder="e.g. Meal Card" onChange={(e) => setNewMode(e.target.value)} aria-label="New payment mode" />
          <button className="btn-ghost"><Plus size={15} />Add</button>
        </form>
      </div>

      {IS_STATIC && (
        <div className="card p-4 sm:p-5">
          <SectionTitle title="Security" sub="Data is encrypted in this browser with your PIN. Nothing is sent to any server." />
          <ChangePin toast={toast} />
        </div>
      )}
      <p className="text-xs text-slate-500 flex items-center gap-1"><Tags size={13} />Renaming a category moves its transactions and budget with it. Removing one moves its transactions to Others.</p>
    </div>
  );
}
