import { useState } from 'react';
import { Landmark, RefreshCw, Unplug, Plus, ShieldCheck, Loader2, Check, ChevronLeft, KeyRound, CalendarClock } from 'lucide-react';
import { api } from '../lib/api.js';
import { inr, dateLabel } from '../lib/format.js';
import { ConfirmButton, Empty, SectionTitle } from './ui.jsx';

const ago = (iso) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} days ago`;
};

function AccountCard({ acc, color, short, refresh, toast }) {
  const [busy, setBusy] = useState('');
  const sync = async () => {
    setBusy('sync');
    try { const r = await api.aaSync(acc.id); await refresh(); toast(`${acc.bankName}: ${r.imported} new transaction${r.imported === 1 ? '' : 's'} synced.`, 'success'); }
    catch (e) { toast(e.message, 'error'); } finally { setBusy(''); }
  };
  const disconnect = async () => {
    setBusy('del');
    try { const r = await api.disconnect(acc.id); await refresh(); toast(`${acc.bankName} disconnected · ${r.removedTransactions} transactions removed.`, 'info'); }
    catch (e) { toast(e.message, 'error'); setBusy(''); }
  };
  const daysLeft = Math.max(0, Math.round((new Date(acc.consentExpiry) - Date.now()) / 86400000));
  return (
    <div className="card overflow-hidden">
      <div className="h-1.5" style={{ background: color }} />
      <div className="p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <span className="w-11 h-11 rounded-xl grid place-items-center text-white font-bold text-[11px] leading-none shrink-0 overflow-hidden" style={{ background: color }}>{short.slice(0, 5)}</span>
          <div className="flex-1 min-w-0">
            <div className="font-bold truncate">{acc.bankName}</div>
            <div className="text-xs text-slate-500">{acc.accountType} · {acc.maskedNumber}</div>
          </div>
          <span className="chip bg-emerald-50 text-emerald-700"><ShieldCheck size={12} />Active</span>
        </div>
        <div className="mt-4 text-xs text-slate-500">Available balance</div>
        <div className="text-2xl font-extrabold tracking-tight">{inr(acc.balance, { decimals: 2 })}</div>
        <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
          <div><dt className="text-slate-500">Linked via</dt><dd className="font-semibold">{acc.aaProvider}</dd></div>
          <div><dt className="text-slate-500">Last synced</dt><dd className="font-semibold">{ago(acc.lastSynced)}</dd></div>
          <div className="col-span-2"><dt className="text-slate-500">Consent valid till</dt><dd className="font-semibold flex items-center gap-1"><CalendarClock size={13} />{dateLabel(acc.consentExpiry.slice(0, 10), true)} · {daysLeft} days left</dd></div>
        </dl>
        <div className="flex gap-2 mt-4">
          <button className="btn-primary flex-1" onClick={sync} disabled={!!busy}>{busy === 'sync' ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}Sync Now</button>
          <ConfirmButton className="btn-ghost text-rose-600" confirmClassName="btn-danger" confirmLabel="Disconnect?" onConfirm={disconnect} disabled={!!busy}>
            {busy === 'del' ? <Loader2 size={15} className="animate-spin" /> : <Unplug size={15} />}Disconnect
          </ConfirmButton>
        </div>
      </div>
    </div>
  );
}

function Stepper({ step }) {
  const steps = ['Choose banks', 'Approve consent', 'Linked'];
  return (
    <ol className="flex items-center gap-2 text-xs font-semibold mb-5">
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-2 flex-1">
          <span className={`w-6 h-6 rounded-full grid place-items-center shrink-0 ${i + 1 < step ? 'bg-emerald-500 text-white' : i + 1 === step ? 'bg-brand-600 text-white' : 'bg-slate-200 text-slate-500'}`}>{i + 1 < step ? <Check size={13} /> : i + 1}</span>
          <span className={`hidden sm:inline ${i + 1 === step ? 'text-slate-900' : 'text-slate-500'}`}>{s}</span>
          {i < steps.length - 1 && <span className="flex-1 h-px bg-slate-200" />}
        </li>
      ))}
    </ol>
  );
}

function Wizard({ data, refresh, toast, onClose }) {
  const [step, setStep] = useState(1);
  const [mobile, setMobile] = useState('');
  const [provider, setProvider] = useState(data.aaProviders[0].id);
  const [banks, setBanks] = useState([]);
  const [consent, setConsent] = useState(null);
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [linked, setLinked] = useState(null);

  const toggle = (id) => setBanks((b) => (b.includes(id) ? b.filter((x) => x !== id) : [...b, id]));

  const initiate = async (e) => {
    e.preventDefault(); setError(''); setBusy(true);
    try { const r = await api.aaInitiate({ mobile, provider, bankIds: banks }); setConsent(r); setStep(2); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const verify = async (e) => {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      const r = await api.aaVerify({ consentId: consent.consentId, otp });
      setLinked(r); setStep(3); await refresh();
      toast(`${r.accounts.length} bank account${r.accounts.length > 1 ? 's' : ''} linked · ${r.imported} transactions fetched.`, 'success');
    } catch (err) {
      setError(err.message);
      if (err.status === 404 || err.status === 410 || /start again/i.test(err.message)) { setStep(1); setConsent(null); setOtp(''); }
    } finally { setBusy(false); }
  };

  return (
    <div className="card p-4 sm:p-6">
      <Stepper step={step} />
      {step === 1 && (
        <form onSubmit={initiate} className="space-y-5">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="label" htmlFor="mob">Mobile number registered with your banks</label>
              <div className="flex">
                <span className="h-10 px-3 grid place-items-center rounded-l-xl border border-r-0 border-slate-200 bg-slate-50 text-sm text-slate-600">+91</span>
                <input id="mob" className="input rounded-l-none" inputMode="numeric" maxLength={10} placeholder="98XXXXXX10" value={mobile} onChange={(e) => setMobile(e.target.value.replace(/\D/g, ''))} required />
              </div>
            </div>
            <div>
              <span className="label">Account Aggregator (RBI-licensed NBFC-AA)</span>
              <div className="grid grid-cols-2 gap-2">
                {data.aaProviders.map((p) => (
                  <button type="button" key={p.id} onClick={() => setProvider(p.id)} className={`h-10 rounded-xl border text-sm font-semibold ${provider === p.id ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-slate-200 hover:bg-slate-50'}`}>{p.name}</button>
                ))}
              </div>
            </div>
          </div>
          <div>
            <span className="label">Select banks to link ({banks.length} selected)</span>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
              {data.banks.map((b) => {
                const on = banks.includes(b.id);
                return (
                  <button type="button" key={b.id} onClick={() => toggle(b.id)} aria-pressed={on}
                    className={`flex items-center gap-2 h-12 px-3 rounded-xl border text-sm font-semibold text-left transition ${on ? 'border-brand-600 bg-brand-50' : 'border-slate-200 hover:bg-slate-50'}`}>
                    <span className="w-7 h-7 rounded-lg grid place-items-center text-[10px] text-white font-bold shrink-0" style={{ background: b.color }}>{b.short.slice(0, 3)}</span>
                    <span className="flex-1 truncate">{b.name}</span>
                    {on && <Check size={16} className="text-brand-600 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
          {error && <p className="text-sm text-rose-600">{error}</p>}
          <div className="flex gap-2 justify-end">
            <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
            <button className="btn-primary" disabled={busy || mobile.length !== 10 || !banks.length}>{busy && <Loader2 size={15} className="animate-spin" />}Discover accounts & continue</button>
          </div>
        </form>
      )}

      {step === 2 && consent && (
        <form onSubmit={verify} className="grid lg:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-slate-200 p-4 bg-slate-50">
            <div className="flex items-center gap-2 font-bold"><ShieldCheck className="text-brand-600" size={18} />Consent request · {consent.provider}</div>
            <p className="text-xs text-slate-500 mt-1">AA handle {consent.aaHandle}</p>
            <dl className="mt-3 space-y-1.5 text-sm">
              {[
                ['Requested by', 'PaySetu'], ['Purpose', consent.consent.purpose], ['Data', consent.consent.fiTypes.join(', ') + ' (savings / current accounts)'],
                ['Date range', consent.consent.dataRange], ['Frequency', consent.consent.frequency], ['Consent valid for', consent.consent.consentValidity], ['Data life', consent.consent.dataLife],
              ].map(([k, v]) => <div key={k} className="flex gap-3"><dt className="w-32 shrink-0 text-slate-500">{k}</dt><dd className="font-semibold">{v}</dd></div>)}
            </dl>
            <div className="flex flex-wrap gap-1.5 mt-3">{consent.banks.map((b) => <span key={b.id} className="chip text-white" style={{ background: b.color }}>{b.name}</span>)}</div>
          </div>
          <div>
            <h3 className="font-bold flex items-center gap-2"><KeyRound size={18} className="text-brand-600" />Enter the OTP</h3>
            <p className="text-sm text-slate-500 mt-1">Sent by {consent.provider} to {consent.maskedMobile}.</p>
            <input className="input mt-4 text-center text-2xl tracking-[0.5em] h-14 font-bold" inputMode="numeric" maxLength={6} autoFocus value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} aria-label="One-time password" />
            <p className="text-xs text-amber-700 bg-amber-50 rounded-lg px-3 py-2 mt-2">{consent.otpHint}</p>
            {error && <p className="text-sm text-rose-600 mt-2">{error}</p>}
            <div className="flex gap-2 mt-4">
              <button type="button" className="btn-ghost" onClick={() => { setStep(1); setError(''); }}><ChevronLeft size={15} />Back</button>
              <button className="btn-primary flex-1" disabled={busy || otp.length !== 6}>{busy && <Loader2 size={15} className="animate-spin" />}Approve & link</button>
            </div>
          </div>
        </form>
      )}

      {step === 3 && linked && (
        <div className="text-center py-6">
          <div className="mx-auto w-14 h-14 rounded-full bg-emerald-100 text-emerald-600 grid place-items-center"><Check size={28} /></div>
          <h3 className="font-bold text-lg mt-3">{linked.accounts.length} account{linked.accounts.length > 1 ? 's' : ''} linked</h3>
          <p className="text-sm text-slate-500">{linked.imported} transactions fetched from the last 60 days.</p>
          <button className="btn-primary mt-4" onClick={onClose}>Done</button>
        </div>
      )}
    </div>
  );
}

export default function ConnectBank({ data, refresh, toast }) {
  const [wizard, setWizard] = useState(false);
  const color = (bankId) => data.banks.find((b) => b.id === bankId)?.color || '#4f46e5';
  const total = data.accounts.reduce((s, a) => s + (a.balance || 0), 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Connect banks via Account Aggregator</h1>
          <p className="text-sm text-slate-500">RBI's consent-based framework: one approval, many banks, no passwords shared. This build simulates Finvu, Setu, OneMoney and CAMS.</p>
        </div>
        {!wizard && <button className="btn-primary" onClick={() => setWizard(true)}><Plus size={16} />Link bank accounts</button>}
      </div>

      {wizard && <Wizard data={data} refresh={refresh} toast={toast} onClose={() => setWizard(false)} />}

      {data.accounts.length ? (
        <>
          <SectionTitle title={`Linked accounts (${data.accounts.length})`} sub={`Total balance ${inr(total, { decimals: 2 })}`} />
          <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {data.accounts.map((a) => <AccountCard key={a.id} acc={a} color={color(a.bankId)} short={data.banks.find((b) => b.id === a.bankId)?.short || 'Bank'} refresh={refresh} toast={toast} />)}
          </div>
        </>
      ) : !wizard && (
        <Empty icon={Landmark} title="No banks linked yet" action={<button className="btn-primary" onClick={() => setWizard(true)}><Plus size={16} />Link bank accounts</button>}>
          Link several banks in one go. You'll approve a consent request with an OTP, then balances and the last 60 days of transactions are fetched automatically.
        </Empty>
      )}
    </div>
  );
}
