import { useState } from 'react';
import { Lock, ShieldCheck, Loader2, Eye, EyeOff } from 'lucide-react';
import { api } from '../lib/api.js';
import { ConfirmButton } from './ui.jsx';

/** PIN setup / unlock for the browser-only (GitHub Pages) version. */
export default function LockScreen({ mode, onUnlocked }) {
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const setup = mode === 'setup';

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (setup && pin !== pin2) { setError('Both PINs must match.'); return; }
    setBusy(true);
    try {
      if (setup) await api.setupPin(pin); else await api.unlock(pin);
      setPin(''); setPin2('');
      onUnlocked();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  const wipe = async () => {
    await api.wipeAll();
    window.location.reload();
  };

  return (
    <div className="min-h-screen grid place-items-center px-4 bg-gradient-to-br from-brand-900 to-brand-700">
      <form onSubmit={submit} className="card w-full max-w-sm p-6 sm:p-8">
        <div className="w-12 h-12 rounded-2xl bg-brand-50 text-brand-600 grid place-items-center mb-4">{setup ? <ShieldCheck /> : <Lock />}</div>
        <h1 className="text-xl font-extrabold">{setup ? 'Set a PIN for PaySetu' : 'Unlock PaySetu'}</h1>
        <p className="text-sm text-slate-500 mt-1">
          {setup
            ? 'Your money data stays only in this browser and is encrypted with this PIN. Use at least 6 digits or letters.'
            : 'Enter your PIN to open your data on this device.'}
        </p>
        <label className="label mt-5" htmlFor="pin">PIN</label>
        <div className="relative">
          <input id="pin" className="input pr-10 text-lg tracking-widest" type={show ? 'text' : 'password'} autoComplete={setup ? 'new-password' : 'current-password'}
            autoFocus value={pin} onChange={(e) => setPin(e.target.value)} minLength={6} maxLength={64} required />
          <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 p-1" onClick={() => setShow(!show)} aria-label={show ? 'Hide PIN' : 'Show PIN'}>
            {show ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
        {setup && (
          <>
            <label className="label mt-3" htmlFor="pin2">Repeat PIN</label>
            <input id="pin2" className="input text-lg tracking-widest" type={show ? 'text' : 'password'} autoComplete="new-password" value={pin2} onChange={(e) => setPin2(e.target.value)} minLength={6} maxLength={64} required />
          </>
        )}
        {error && <p className="text-sm text-rose-600 mt-3">{error}</p>}
        <button className="btn-primary w-full mt-5 h-11" disabled={busy || pin.length < 6}>
          {busy && <Loader2 size={16} className="animate-spin" />}{setup ? 'Set PIN & open' : 'Unlock'}
        </button>
        {setup ? (
          <p className="text-xs text-slate-500 mt-4">There is no way to recover a forgotten PIN: the data can only be decrypted with it.</p>
        ) : (
          <div className="mt-5 text-center">
            <ConfirmButton className="text-xs text-slate-500 underline" confirmClassName="btn-danger h-9 text-xs" confirmLabel="Erase all data on this device?" onConfirm={wipe}>
              Forgot PIN? Erase data and start again
            </ConfirmButton>
          </div>
        )}
      </form>
    </div>
  );
}
