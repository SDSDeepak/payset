import { useMemo, useState } from 'react';
import { Search, Download, Trash2, Users, FilterX, ListX } from 'lucide-react';
import { api } from '../lib/api.js';
import { inr, dateLabel, SOURCE_LABELS, CATEGORY_COLORS } from '../lib/format.js';
import { AppBadge, ConfirmButton, Empty } from './ui.jsx';

const PAGE = 60;

function toCsv(rows) {
  const head = ['Date', 'Merchant', 'Narration', 'Type', 'Amount', 'Category', 'Paid Via', 'Mode', 'VPA', 'Account', 'Source', 'Reference', 'Balance', 'Split/Reimbursable', 'Note'];
  const esc = (v) => {
    let s = v === null || v === undefined ? '' : String(v);
    // Stop Excel/Sheets from running text that starts like a formula (CSV injection).
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = rows.map((t) => [t.date, t.merchant, t.narration, t.type, t.amount.toFixed(2), t.category, t.upiApp, t.mode, t.vpa, t.accountLabel, SOURCE_LABELS[t.source] || t.source, t.reference, t.balance ?? '', t.split ? 'Yes' : 'No', t.note].map(esc).join(','));
  return '﻿' + [head.join(','), ...lines].join('\r\n');
}

export default function Transactions({ data, refresh, toast, go }) {
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [cat, setCat] = useState('');
  const [app, setApp] = useState('');
  const [source, setSource] = useState('');
  const [splitOnly, setSplitOnly] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [rows, setRows] = useState(null); // optimistic overrides { id: partial }

  const all = useMemo(() => data.transactions.map((t) => (rows?.[t.id] ? { ...t, ...rows[t.id] } : t)).filter((t) => !rows?.[t.id]?.deleted), [data.transactions, rows]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return all.filter((t) => (!type || t.type === type) && (!cat || t.category === cat) && (!app || t.upiApp === app) && (!source || t.source === source) && (!splitOnly || t.split)
      && (!needle || `${t.merchant} ${t.narration} ${t.vpa || ''} ${t.reference} ${t.note || ''} ${t.amount}`.toLowerCase().includes(needle)));
  }, [all, q, type, cat, app, source, splitOnly]);

  const totals = useMemo(() => filtered.reduce((s, t) => { s[t.type] += t.amount; return s; }, { debit: 0, credit: 0 }), [filtered]);
  const active = q || type || cat || app || source || splitOnly;

  const patch = async (t, body, msg) => {
    setRows((r) => ({ ...r, [t.id]: { ...(r?.[t.id] || {}), ...body } }));
    try { await api.updateTxn(t.id, body); await refresh(); setRows((r) => { const n = { ...r }; delete n[t.id]; return n; }); if (msg) toast(msg, 'success'); }
    catch (e) { setRows((r) => { const n = { ...r }; delete n[t.id]; return n; }); toast(e.message, 'error'); }
  };
  const remove = async (t) => {
    setRows((r) => ({ ...r, [t.id]: { deleted: true } }));
    try { await api.deleteTxn(t.id); await refresh(); toast(`Deleted ${t.merchant} · ${inr(t.amount)}.`, 'info'); }
    catch (e) { setRows((r) => { const n = { ...r }; delete n[t.id]; return n; }); toast(e.message, 'error'); }
  };

  const exportCsv = () => {
    const blob = new Blob([toCsv(filtered)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `PaySetu_Transactions_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast(`Exported ${filtered.length} transactions.`, 'success');
  };

  const clear = () => { setQ(''); setType(''); setCat(''); setApp(''); setSource(''); setSplitOnly(false); setLimit(PAGE); };

  if (!data.transactions.length) {
    return <Empty icon={ListX} title="No transactions yet" action={<button className="btn-primary" onClick={() => go('upload')}>Upload a statement</button>}>Imported, synced, SMS-parsed and manual transactions all show up here.</Empty>;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">All transactions</h1>
          <p className="text-sm text-slate-500">{filtered.length} of {all.length} · outflow <b className="text-rose-600">{inr(totals.debit)}</b> · inflow <b className="text-emerald-600">{inr(totals.credit)}</b></p>
        </div>
        <button className="btn-primary" onClick={exportCsv} disabled={!filtered.length}><Download size={16} />Export CSV</button>
      </div>

      <div className="card p-3 sm:p-4 space-y-3">
        <div className="relative">
          <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Search merchant, narration, VPA, reference or amount" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} aria-label="Search transactions" />
        </div>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
          <select className="input" value={type} onChange={(e) => setType(e.target.value)} aria-label="Type"><option value="">All types</option><option value="debit">Debits</option><option value="credit">Credits</option></select>
          <select className="input" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category"><option value="">All categories</option>{data.categories.map((c) => <option key={c}>{c}</option>)}</select>
          <select className="input" value={app} onChange={(e) => setApp(e.target.value)} aria-label="UPI app"><option value="">All UPI apps / modes</option>{data.upiApps.map((a) => <option key={a}>{a}</option>)}</select>
          <select className="input" value={source} onChange={(e) => setSource(e.target.value)} aria-label="Source"><option value="">All sources</option>{Object.entries(SOURCE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <div className="flex gap-2 col-span-2 md:col-span-1">
            <button type="button" onClick={() => setSplitOnly(!splitOnly)} aria-pressed={splitOnly} className={`btn flex-1 border ${splitOnly ? 'bg-brand-600 text-white border-brand-600' : 'bg-white border-slate-200 text-slate-700'}`}><Users size={15} />Split</button>
            {active && <button className="btn-ghost px-3" onClick={clear} aria-label="Clear filters" title="Clear filters"><FilterX size={15} /></button>}
          </div>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr><th className="th">Date</th><th className="th">Merchant</th><th className="th">Category</th><th className="th">Paid via</th><th className="th">Account · Source</th><th className="th text-right">Amount</th><th className="th text-center">Split / Reimb.</th><th className="th" /></tr>
            </thead>
            <tbody>
              {filtered.slice(0, limit).map((t) => (
                <tr key={t.id} className="hover:bg-slate-50/60">
                  <td className="td whitespace-nowrap text-slate-600">{dateLabel(t.date, true)}</td>
                  <td className="td min-w-[200px]">
                    <div className="font-semibold">{t.merchant}</div>
                    <div className="text-xs text-slate-400 truncate max-w-[300px]" title={t.narration}>{t.vpa || t.narration}</div>
                    {t.note && <div className="text-xs text-brand-600">{t.note}</div>}
                  </td>
                  <td className="td">
                    <select value={t.category} onChange={(e) => patch(t, { category: e.target.value }, `${t.merchant} → ${e.target.value}`)} aria-label={`Category for ${t.merchant}`}
                      className="h-8 rounded-lg border-0 text-xs font-semibold pl-2 pr-7 cursor-pointer focus:ring-2 focus:ring-brand-200" style={{ background: (CATEGORY_COLORS[t.category] || '#94a3b8') + '1a', color: CATEGORY_COLORS[t.category] }}>
                      {data.categories.map((c) => <option key={c} value={c} style={{ color: '#0f172a' }}>{c}</option>)}
                    </select>
                  </td>
                  <td className="td"><AppBadge app={t.upiApp} /></td>
                  <td className="td whitespace-nowrap text-xs"><div className="font-semibold text-slate-700">{t.accountLabel}</div><div className="text-slate-400">{SOURCE_LABELS[t.source] || t.source}</div></td>
                  <td className={`td text-right font-bold whitespace-nowrap ${t.type === 'credit' ? 'text-emerald-600' : 'text-slate-900'}`}>{t.type === 'credit' ? '+' : '−'}{inr(t.amount, { decimals: 2 })}</td>
                  <td className="td text-center">
                    <button role="switch" aria-checked={!!t.split} aria-label={`Mark ${t.merchant} as split or reimbursable`} onClick={() => patch(t, { split: !t.split })}
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition ${t.split ? 'bg-brand-600' : 'bg-slate-200'}`}>
                      <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition ${t.split ? 'translate-x-5' : 'translate-x-0.5'}`} />
                    </button>
                  </td>
                  <td className="td text-right">
                    <ConfirmButton className="btn h-8 px-2 text-slate-400 hover:text-rose-600" confirmClassName="btn-danger h-8 px-2 text-xs" confirmLabel="Delete?" onConfirm={() => remove(t)}>
                      <Trash2 size={15} /><span className="sr-only">Delete</span>
                    </ConfirmButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!filtered.length && <div className="p-10 text-center text-sm text-slate-500">No transactions match these filters. <button className="text-brand-600 font-semibold" onClick={clear}>Clear filters</button></div>}
        {filtered.length > limit && (
          <div className="p-3 text-center border-t border-slate-100">
            <button className="btn-ghost" onClick={() => setLimit(limit + PAGE)}>Show {Math.min(PAGE, filtered.length - limit)} more ({filtered.length - limit} left)</button>
          </div>
        )}
      </div>
    </div>
  );
}
