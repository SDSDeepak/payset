import { useRef, useState } from 'react';
import { UploadCloud, FileSpreadsheet, Download, Zap, Loader2, CheckCircle2, Copy, FileWarning } from 'lucide-react';
import { api, downloadSample } from '../lib/api.js';
import { inr, dateLabel } from '../lib/format.js';
import { CategoryBadge, AppBadge, SectionTitle } from './ui.jsx';

const ACCEPT = '.csv,.xlsx,.xls,.pdf,.txt';
const SAMPLES = [
  { id: 'hdfc', name: 'HDFC Bank', color: '#004C8F' },
  { id: 'sbi', name: 'SBI', color: '#22409A' },
  { id: 'icici', name: 'ICICI Bank', color: '#AE282E' },
];

export default function Upload({ data, refresh, toast, go }) {
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState('');
  const [bankId, setBankId] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const input = useRef(null);

  const send = async (file, label = file.name) => {
    const ext = file.name.split('.').pop().toLowerCase();
    if (!['csv', 'xlsx', 'xls', 'pdf', 'txt'].includes(ext)) { setError(`.${ext} files are not supported. Use CSV, XLSX, XLS, PDF or TXT.`); return; }
    setBusy(label); setError(''); setResult(null);
    try {
      const r = await api.upload(file, bankId);
      setResult(r);
      await refresh();
      toast(`${r.stats.imported} new transactions imported from ${r.fileName}${r.stats.duplicates ? ` · ${r.stats.duplicates} duplicates skipped` : ''}.`, 'success');
    } catch (e) {
      setError(e.message);
    } finally { setBusy(''); }
  };

  const onDrop = (e) => {
    e.preventDefault(); setDrag(false);
    const f = e.dataTransfer.files?.[0];
    if (f) send(f);
  };

  const testImport = async (bank) => {
    setBusy(bank); setError('');
    try { const f = await api.sampleBlob(bank); await send(f, bank); } catch (e) { setError(e.message); setBusy(''); }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Upload bank statement</h1>
        <p className="text-sm text-slate-500">HDFC, SBI, ICICI, Axis, Kotak and most Indian banks. Account summary rows are skipped and columns are detected automatically.</p>
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-3">
          <div
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
            onDragLeave={() => setDrag(false)}
            onDrop={onDrop}
            onClick={() => !busy && input.current?.click()}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
            role="button" tabIndex={0}
            className={`card border-2 border-dashed cursor-pointer p-10 text-center transition ${drag ? 'border-brand-500 bg-brand-50' : 'border-slate-300 hover:border-brand-400'}`}>
            <input ref={input} type="file" accept={ACCEPT} className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) send(f); e.target.value = ''; }} />
            {busy && !SAMPLES.some((s) => s.id === busy) ? (
              <div className="flex flex-col items-center gap-2 text-brand-600"><Loader2 size={36} className="animate-spin" /><p className="font-semibold">Reading {busy}…</p></div>
            ) : (
              <>
                <div className="mx-auto w-14 h-14 rounded-2xl bg-brand-50 text-brand-600 grid place-items-center mb-3"><UploadCloud size={28} /></div>
                <p className="font-bold text-lg">Drag & drop your statement here</p>
                <p className="text-sm text-slate-500 mt-1">or click to browse · CSV, XLSX, XLS, PDF, TXT · up to 15 MB</p>
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <label htmlFor="bankSel" className="text-slate-600 font-semibold">Bank</label>
            <select id="bankSel" className="input w-auto" value={bankId} onChange={(e) => setBankId(e.target.value)}>
              <option value="">Auto-detect from file</option>
              {data.banks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            <span className="text-xs text-slate-500">Password-protected PDFs need to be unlocked first.</span>
          </div>
          {error && <div className="rounded-xl border border-rose-200 bg-rose-50 text-rose-800 px-4 py-3 text-sm flex gap-2"><FileWarning size={18} className="shrink-0" />{error}</div>}
        </div>

        <div className="card p-4 sm:p-5">
          <SectionTitle title="Try with a sample statement" sub="Realistic CSVs with bank headers, UPI narrations and footers" />
          <ul className="space-y-3">
            {SAMPLES.map((s) => (
              <li key={s.id} className="flex items-center gap-3">
                <span className="w-10 h-10 rounded-xl grid place-items-center text-white shrink-0" style={{ background: s.color }}><FileSpreadsheet size={18} /></span>
                <span className="flex-1 font-semibold text-sm">{s.name}</span>
                <button className="btn-primary h-9 px-3" onClick={() => testImport(s.id)} disabled={!!busy} title={`Import a sample ${s.name} statement`}>
                  {busy === s.id ? <Loader2 size={15} className="animate-spin" /> : <Zap size={15} />}Import
                </button>
                <button className="btn-ghost h-9 px-3" onClick={() => downloadSample(s.id).catch((e) => setError(e.message))} title={`Download sample ${s.name} CSV`}><Download size={15} /><span className="sr-only">Download</span>CSV</button>
              </li>
            ))}
          </ul>
          <p className="text-xs text-slate-500 mt-4">Import the same sample twice to see duplicate detection in action.</p>
        </div>
      </div>

      {result && (
        <div className="card overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-100">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="text-emerald-600 shrink-0" />
              <div className="flex-1">
                <h2 className="font-bold">{result.fileName}</h2>
                <p className="text-xs text-slate-500">{result.bank ? result.bank.name : 'Bank not detected'} · {result.format.toUpperCase()}</p>
              </div>
              <button className="btn-ghost h-9" onClick={() => go('dashboard')}>View dashboard</button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mt-4">
              {[
                ['Rows parsed', result.stats.parsed],
                ['New imported', result.stats.imported, 'text-emerald-600'],
                ['Duplicates skipped', result.stats.duplicates, result.stats.duplicates ? 'text-amber-600' : ''],
                ['New outflow', inr(result.stats.debit)],
                ['New inflow', inr(result.stats.credit)],
              ].map(([l, v, c]) => (
                <div key={l} className="rounded-xl bg-slate-50 px-3 py-2"><div className="text-xs text-slate-500">{l}</div><div className={`font-extrabold text-lg ${c || ''}`}>{v}</div></div>
              ))}
            </div>
          </div>
          <div className="overflow-x-auto max-h-[480px]">
            <table className="w-full text-sm">
              <thead className="sticky top-0"><tr><th className="th">Date</th><th className="th">Merchant</th><th className="th">Category</th><th className="th">Paid via</th><th className="th text-right">Amount</th><th className="th">Status</th></tr></thead>
              <tbody>
                {result.preview.map((t) => (
                  <tr key={t.id} className={t.duplicate ? 'opacity-60' : ''}>
                    <td className="td whitespace-nowrap">{dateLabel(t.date, true)}</td>
                    <td className="td"><div className="font-semibold">{t.merchant}</div><div className="text-xs text-slate-400 truncate max-w-[280px]" title={t.narration}>{t.narration}</div></td>
                    <td className="td"><CategoryBadge category={t.category} /></td>
                    <td className="td"><AppBadge app={t.upiApp} /></td>
                    <td className={`td text-right font-bold whitespace-nowrap ${t.type === 'credit' ? 'text-emerald-600' : ''}`}>{t.type === 'credit' ? '+' : '−'}{inr(t.amount, { decimals: 2 })}</td>
                    <td className="td">{t.duplicate ? <span className="chip bg-amber-50 text-amber-700"><Copy size={12} />Duplicate</span> : <span className="chip bg-emerald-50 text-emerald-700">New</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {result.stats.parsed > result.preview.length && <p className="text-xs text-slate-500 px-5 py-3">Showing first {result.preview.length} of {result.stats.parsed} rows.</p>}
        </div>
      )}
    </div>
  );
}
