import { useState } from 'react';
import { MessageSquareText, Wand2, Save, Loader2, PlusCircle, ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { api } from '../lib/api.js';
import { inr, dateLabel, isoToday } from '../lib/format.js';
import { CategoryBadge, AppBadge, SectionTitle } from './ui.jsx';

const chipLabel = (s) => {
  if (/swiggy/i.test(s)) return 'HDFC · Swiggy UPI';
  if (/salary/i.test(s)) return 'SBI · Salary NEFT';
  if (/amazon/i.test(s)) return 'ICICI · Amazon Pay';
  if (/kotak/i.test(s)) return 'Kotak · PhonePe P2P';
  if (/uber/i.test(s)) return 'Axis · Card spend';
  if (/refund/i.test(s)) return 'HDFC · Zomato refund';
  return s.slice(0, 22) + '…';
};

function TypeToggle({ value, onChange }) {
  return (
    <div className="grid grid-cols-2 rounded-xl border border-slate-200 p-1 bg-white" role="group" aria-label="Type">
      <button type="button" onClick={() => onChange('debit')} className={`h-8 rounded-lg text-sm font-semibold flex items-center justify-center gap-1 ${value === 'debit' ? 'bg-rose-600 text-white' : 'text-slate-600'}`}><ArrowUpRight size={14} />Debit</button>
      <button type="button" onClick={() => onChange('credit')} className={`h-8 rounded-lg text-sm font-semibold flex items-center justify-center gap-1 ${value === 'credit' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}><ArrowDownLeft size={14} />Credit</button>
    </div>
  );
}

const pickCat = (data, type) => {
  const want = type === 'credit' ? ['income'] : ['essential', 'non-essential'];
  return data.settings.categories.find((c) => want.includes(c.type))?.name || data.categories[0];
};
const blank = (data) => ({ date: isoToday(), amount: '', type: 'debit', merchant: '', category: pickCat(data, 'debit'), upiApp: data.upiApps[0], note: '' });

export default function SmsQuickAdd({ data, refresh, toast }) {
  const [sms, setSms] = useState('');
  const [parsed, setParsed] = useState(null);
  const [smsErr, setSmsErr] = useState('');
  const [busy, setBusy] = useState('');
  const [form, setForm] = useState(() => blank(data));
  const [dupe, setDupe] = useState(null);

  const parse = async (text = sms) => {
    setSmsErr(''); setParsed(null); setBusy('parse');
    try { const r = await api.parseSms(text); setParsed(r.parsed); } catch (e) { setSmsErr(e.message); } finally { setBusy(''); }
  };

  const save = async (body, which, force = false) => {
    setBusy(which); setDupe(null);
    try {
      await api.addTxn({ ...body, force });
      await refresh();
      toast(`${body.type === 'credit' ? 'Credit' : 'Debit'} of ${inr(body.amount)} saved.`, 'success');
      return true;
    } catch (e) {
      if (e.status === 409) { setDupe({ body, which }); return false; }
      toast(e.message, 'error'); return false;
    } finally { setBusy(''); }
  };

  const saveSms = async () => {
    const p = parsed;
    const ok = await save({
      date: p.date, amount: p.amount, type: p.type, merchant: p.merchant, narration: p.narration, category: p.category, upiApp: p.upiApp,
      reference: p.reference, source: 'sms', accountId: p.bankId ? `sms-${p.bankId}-${p.last4 || 'x'}` : 'sms', accountLabel: p.bank ? `${p.bank}${p.last4 ? ' ••' + p.last4 : ''} (SMS)` : 'SMS',
    }, 'sms');
    if (ok) { setParsed(null); setSms(''); }
  };

  const saveManual = async (e) => {
    e.preventDefault();
    const ok = await save({ ...form, amount: Number(form.amount), narration: form.merchant, source: 'manual', accountId: 'manual', accountLabel: 'Manual entry' }, 'manual');
    if (ok) setForm(blank(data));
  };

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">SMS parser & quick add</h1>
        <p className="text-sm text-slate-500">Paste any bank debit/credit SMS, or add a cash or missing payment by hand.</p>
      </div>

      {dupe && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm flex flex-wrap items-center gap-3">
          <span className="flex-1">This looks like a transaction you already have ({inr(dupe.body.amount)} on {dateLabel(dupe.body.date, true)}).</span>
          <button className="btn-ghost h-8" onClick={() => setDupe(null)}>Skip</button>
          <button className="btn-primary h-8" onClick={async () => { const ok = await save(dupe.body, dupe.which, true); if (ok) { if (dupe.which === 'sms') { setParsed(null); setSms(''); } else setForm(blank(data)); } }}>Add anyway</button>
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-4">
        <div className="card p-4 sm:p-5">
          <SectionTitle title="Bank SMS parser" sub="Amount, type, date, account, bank, merchant, UPI app and category" />
          <label htmlFor="sms" className="sr-only">SMS text</label>
          <textarea id="sms" rows={5} className="input h-auto py-2 resize-y" placeholder="e.g. Rs.349.00 debited from HDFC Bank A/c **4521 on 28-11-26 to VPA swiggy.stores@okhdfcbank…" value={sms} onChange={(e) => setSms(e.target.value)} />
          <div className="flex flex-wrap gap-1.5 mt-2">
            {data.sampleSms.map((s) => (
              <button key={s} type="button" className="chip bg-slate-100 text-slate-700 hover:bg-brand-50 hover:text-brand-700 py-1" onClick={() => { setSms(s); parse(s); }}>{chipLabel(s)}</button>
            ))}
          </div>
          <button className="btn-primary mt-3 w-full" onClick={() => parse()} disabled={!sms.trim() || busy === 'parse'}>
            {busy === 'parse' ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />}Parse SMS
          </button>
          {smsErr && <p className="text-sm text-rose-600 mt-2">{smsErr}</p>}
          {parsed && (
            <div className="mt-4 rounded-2xl border border-slate-200 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs text-slate-500">{parsed.type === 'credit' ? 'Credited' : 'Debited'} · {dateLabel(parsed.date, true)}</div>
                  <div className={`text-3xl font-extrabold ${parsed.type === 'credit' ? 'text-emerald-600' : 'text-rose-600'}`}>{parsed.type === 'credit' ? '+' : '−'}{inr(parsed.amount, { decimals: 2 })}</div>
                  <div className="font-bold mt-1">{parsed.merchant}</div>
                </div>
                <MessageSquareText className="text-slate-300" size={28} />
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm mt-3">
                <div><dt className="text-xs text-slate-500">Bank</dt><dd className="font-semibold">{parsed.bank || '—'}</dd></div>
                <div><dt className="text-xs text-slate-500">Account</dt><dd className="font-semibold">{parsed.last4 ? `••${parsed.last4}` : '—'}</dd></div>
                <div><dt className="text-xs text-slate-500">Paid via</dt><dd><AppBadge app={parsed.upiApp} /></dd></div>
                <div><dt className="text-xs text-slate-500">Category</dt><dd><CategoryBadge category={parsed.category} /></dd></div>
                {parsed.vpa && <div className="col-span-2"><dt className="text-xs text-slate-500">VPA</dt><dd className="font-mono text-xs">{parsed.vpa}</dd></div>}
                {parsed.reference && <div><dt className="text-xs text-slate-500">Reference</dt><dd className="font-mono text-xs">{parsed.reference}</dd></div>}
                {parsed.balance !== null && <div><dt className="text-xs text-slate-500">Balance after</dt><dd className="font-semibold">{inr(parsed.balance, { decimals: 2 })}</dd></div>}
              </dl>
              <div className="flex gap-2 mt-4 items-end">
                <div className="flex-1">
                  <label className="label" htmlFor="pcat">Category</label>
                  <select id="pcat" className="input" value={parsed.category} onChange={(e) => setParsed({ ...parsed, category: e.target.value })}>
                    {data.categories.map((c) => <option key={c}>{c}</option>)}
                  </select>
                </div>
                <button className="btn-primary" onClick={saveSms} disabled={busy === 'sms'}>{busy === 'sms' ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}Save transaction</button>
              </div>
            </div>
          )}
        </div>

        <form className="card p-4 sm:p-5 space-y-3" onSubmit={saveManual}>
          <SectionTitle title="Quick add transaction" sub="Cash spends, missed payments or anything not in a statement" />
          <TypeToggle value={form.type} onChange={(type) => setForm({ ...form, type, category: pickCat(data, type) })} />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="amt">Amount (₹)</label>
              <input id="amt" className="input" type="number" min="1" step="0.01" required value={form.amount} onChange={set('amount')} placeholder="0.00" />
            </div>
            <div>
              <label className="label" htmlFor="dt">Date</label>
              <input id="dt" className="input" type="date" required max={isoToday()} value={form.date} onChange={set('date')} />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="mer">{form.type === 'credit' ? 'Received from' : 'Paid to'}</label>
            <input id="mer" className="input" required value={form.merchant} onChange={set('merchant')} placeholder="e.g. Local kirana, Auto fare, Ramesh (rent)" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="cat">Category</label>
              <select id="cat" className="input" value={form.category} onChange={set('category')}>{data.categories.map((c) => <option key={c}>{c}</option>)}</select>
            </div>
            <div>
              <label className="label" htmlFor="app">Paid via</label>
              <select id="app" className="input" value={form.upiApp} onChange={set('upiApp')}>{data.upiApps.map((a) => <option key={a}>{a}</option>)}</select>
            </div>
          </div>
          <div>
            <label className="label" htmlFor="note">Note (optional)</label>
            <input id="note" className="input" value={form.note} onChange={set('note')} placeholder="e.g. Split with Rahul" maxLength={200} />
          </div>
          <button className="btn-primary w-full" disabled={busy === 'manual'}>{busy === 'manual' ? <Loader2 size={16} className="animate-spin" /> : <PlusCircle size={16} />}Add transaction</button>
        </form>
      </div>
    </div>
  );
}
