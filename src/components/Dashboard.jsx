import { useMemo, useState } from 'react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid, PieChart, Pie, Cell } from 'recharts';
import { ArrowDownRight, ArrowUpRight, Scale, Wallet, Pencil, Save, X, Upload as UploadIcon, Sparkles, Store } from 'lucide-react';
import { api } from '../lib/api.js';
import { inr, inrShort, dateLabel, isoToday, isoDaysAgo, CATEGORY_COLORS, APP_COLORS } from '../lib/format.js';
import { Empty, SectionTitle } from './ui.jsx';

const PERIODS = [
  { id: '30', label: 'Last 30 days' },
  { id: 'month', label: 'This month' },
  { id: '90', label: 'Last 90 days' },
  { id: 'all', label: 'All time' },
];

function periodStart(id) {
  if (id === 'all') return '0000-00-00';
  if (id === 'month') return isoToday().slice(0, 8) + '01';
  return isoDaysAgo(Number(id) - 1);
}

function Kpi({ icon: Icon, label, value, sub, tone }) {
  const tones = { out: 'bg-rose-50 text-rose-600', in: 'bg-emerald-50 text-emerald-600', net: 'bg-brand-50 text-brand-600', bal: 'bg-amber-50 text-amber-600' };
  return (
    <div className="card p-4 sm:p-5">
      <div className="flex items-center gap-2 text-sm font-semibold text-slate-500">
        <span className={`w-8 h-8 rounded-lg grid place-items-center ${tones[tone]}`}><Icon size={17} /></span>{label}
      </div>
      <div className="mt-3 text-2xl sm:text-[28px] font-extrabold tracking-tight whitespace-nowrap">{value}</div>
      <div className="text-xs text-slate-500 mt-1">{sub}</div>
    </div>
  );
}

const ChartTip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-card">
      <div className="font-semibold mb-1">{dateLabel(label, true)}</div>
      {payload.map((p) => <div key={p.dataKey} style={{ color: p.color }}>{p.name}: {inr(p.value)}</div>)}
    </div>
  );
};

export default function Dashboard({ data, refresh, toast, go }) {
  const [account, setAccount] = useState('all');
  const [period, setPeriod] = useState('30');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({});

  const accountOptions = useMemo(() => {
    const map = new Map();
    data.accounts.forEach((a) => map.set(a.id, `${a.bankName} ••${a.maskedNumber.slice(-4)} (AA)`));
    data.transactions.forEach((t) => { if (t.accountId && !map.has(t.accountId)) map.set(t.accountId, t.accountLabel || t.accountId); });
    return [...map.entries()];
  }, [data]);

  const byAccount = useMemo(() => (account === 'all' ? data.transactions : data.transactions.filter((t) => t.accountId === account)), [data, account]);
  const from = periodStart(period);
  const txns = useMemo(() => byAccount.filter((t) => t.date >= from), [byAccount, from]);

  const stats = useMemo(() => {
    const debits = txns.filter((t) => t.type === 'debit');
    const credits = txns.filter((t) => t.type === 'credit');
    const out = debits.reduce((s, t) => s + t.amount, 0);
    const inn = credits.reduce((s, t) => s + t.amount, 0);

    // daily series (fill gaps)
    const days = new Map();
    const first = txns.length ? txns[txns.length - 1].date : isoToday();
    const start = period === 'all' ? first : from;
    for (let d = new Date(start + 'T00:00:00'); d <= new Date(); d.setDate(d.getDate() + 1)) {
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      days.set(k, { date: k, spend: 0, income: 0 });
    }
    txns.forEach((t) => { const r = days.get(t.date); if (r) r[t.type === 'debit' ? 'spend' : 'income'] += t.amount; });

    const cat = {};
    debits.forEach((t) => { cat[t.category] = (cat[t.category] || 0) + t.amount; });
    const categories = Object.entries(cat).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);

    const apps = {};
    const modes = {};
    debits.forEach((t) => {
      apps[t.upiApp] = (apps[t.upiApp] || 0) + t.amount;
      modes[t.mode] = (modes[t.mode] || 0) + t.amount;
    });
    const appRows = Object.entries(apps).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
    const modeRows = Object.entries(modes).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);

    const merch = {};
    debits.forEach((t) => {
      const m = merch[t.merchant] || (merch[t.merchant] = { name: t.merchant, value: 0, count: 0, category: t.category });
      m.value += t.amount; m.count += 1;
    });
    const merchants = Object.values(merch).sort((a, b) => b.value - a.value).slice(0, 8);
    const types = Object.fromEntries(data.settings.categories.map((c) => [c.name, c.type]));
    const essential = debits.filter((t) => types[t.category] === 'essential').reduce((s, t) => s + t.amount, 0);
    const nonEssential = debits.filter((t) => types[t.category] === 'non-essential').reduce((s, t) => s + t.amount, 0);
    return { out, inn, net: inn - out, debitCount: debits.length, creditCount: credits.length, daily: [...days.values()], categories, appRows, modeRows, merchants, essential, nonEssential };
  }, [txns, from, period, data.settings]);

  // Budgets always use the current calendar month
  const monthKey = isoToday().slice(0, 7);
  const monthSpend = useMemo(() => {
    const m = {};
    byAccount.filter((t) => t.type === 'debit' && t.date.startsWith(monthKey)).forEach((t) => { m[t.category] = (m[t.category] || 0) + t.amount; });
    return m;
  }, [byAccount, monthKey]);

  const balance = useMemo(() => {
    const aa = data.accounts.filter((a) => account === 'all' || a.id === account);
    if (aa.length) return { value: aa.reduce((s, a) => s + (a.balance || 0), 0), sub: `${aa.length} linked account${aa.length > 1 ? 's' : ''} via AA` };
    const withBal = byAccount.find((t) => t.balance !== null && t.balance !== undefined);
    if (account !== 'all' && withBal) return { value: withBal.balance, sub: `Last statement balance · ${dateLabel(withBal.date, true)}` };
    return { value: 0, sub: 'No bank linked yet' };
  }, [data.accounts, account, byAccount]);

  const saveBudgets = async () => {
    try {
      const clean = Object.fromEntries(Object.entries(draft).filter(([, v]) => Number(v) > 0).map(([k, v]) => [k, Number(v)]));
      await api.saveBudgets(clean);
      await refresh();
      setEditing(false);
      toast('Budgets saved.', 'success');
    } catch (e) { toast(e.message, 'error'); }
  };

  if (!data.transactions.length) {
    return (
      <Empty icon={Wallet} title="No transactions yet"
        action={<><button className="btn-primary" onClick={() => go('upload')}><UploadIcon size={16} />Upload a statement</button><button className="btn-ghost" onClick={() => go('connect')}>Connect a bank</button></>}>
        Upload a bank statement, link a bank through Account Aggregator, or paste a bank SMS to see your analytics here. You can also load the demo data from the top bar.
      </Empty>
    );
  }

  const typeOf = Object.fromEntries(data.settings.categories.map((c) => [c.name, c.type]));
  const budgetCats = data.categories.filter((c) => typeOf[c] !== 'income');
  const budgetRows = budgetCats.filter((c) => data.budgets[c] || monthSpend[c]).map((c) => ({ c, spent: monthSpend[c] || 0, limit: data.budgets[c] || 0 }))
    .sort((a, b) => (b.limit ? b.spent / b.limit : 2) - (a.limit ? a.spent / a.limit : 2));
  const appMax = Math.max(...stats.appRows.map((a) => a.value), 1);
  const modeTotal = stats.modeRows.reduce((s, m) => s + m.value, 0) || 1;
  const monthName = new Date().toLocaleString('en-IN', { month: 'long', year: 'numeric' });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3 justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Money overview</h1>
          <p className="text-sm text-slate-500">{txns.length} transactions · {PERIODS.find((p) => p.id === period).label.toLowerCase()}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="sr-only" htmlFor="acct">Account</label>
          <select id="acct" className="input w-auto min-w-[200px]" value={account} onChange={(e) => setAccount(e.target.value)}>
            <option value="all">All accounts</option>
            {accountOptions.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <div className="flex rounded-xl border border-slate-200 bg-white p-1" role="group" aria-label="Period">
            {PERIODS.map((p) => (
              <button key={p.id} onClick={() => setPeriod(p.id)} className={`px-3 h-8 rounded-lg text-xs font-semibold whitespace-nowrap ${period === p.id ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>{p.label}</button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Kpi icon={ArrowUpRight} tone="out" label="Total Outflow" value={inr(stats.out)} sub={`${stats.debitCount} debits`} />
        <Kpi icon={ArrowDownRight} tone="in" label="Total Inflow" value={inr(stats.inn)} sub={`${stats.creditCount} credits`} />
        <Kpi icon={Scale} tone="net" label="Net Cashflow" value={<span className={stats.net >= 0 ? 'text-emerald-600' : 'text-rose-600'}>{stats.net >= 0 ? '+' : ''}{inr(stats.net)}</span>} sub={stats.inn ? `Saved ${Math.max(0, Math.round((stats.net / stats.inn) * 100))}% of inflow` : 'No inflow in period'} />
        <Kpi icon={Wallet} tone="bal" label="Connected Balance" value={inr(balance.value)} sub={balance.sub} />
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <div className="card p-4 sm:p-5 lg:col-span-2">
          <SectionTitle title="Daily spend vs income" sub="Debits and credits per day" />
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={stats.daily} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="gSpend" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#f43f5e" stopOpacity={0.3} /><stop offset="100%" stopColor="#f43f5e" stopOpacity={0} /></linearGradient>
                  <linearGradient id="gInc" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#10b981" stopOpacity={0.25} /><stop offset="100%" stopColor="#10b981" stopOpacity={0} /></linearGradient>
                </defs>
                <CartesianGrid stroke="#eef2f7" vertical={false} />
                <XAxis dataKey="date" tickFormatter={(d) => dateLabel(d)} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} minTickGap={24} />
                <YAxis tickFormatter={inrShort} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} width={58} />
                <Tooltip content={<ChartTip />} />
                <Area type="monotone" dataKey="income" name="Income" stroke="#10b981" strokeWidth={2} fill="url(#gInc)" />
                <Area type="monotone" dataKey="spend" name="Spend" stroke="#f43f5e" strokeWidth={2} fill="url(#gSpend)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card p-4 sm:p-5">
          <SectionTitle title="Category breakdown" sub="Share of outflow" />
          {stats.categories.length ? (
            <>
              <div className="h-48 relative">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={stats.categories} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="95%" paddingAngle={2} stroke="none">
                      {stats.categories.map((c) => <Cell key={c.name} fill={CATEGORY_COLORS[c.name] || '#94a3b8'} />)}
                    </Pie>
                    <Tooltip formatter={(v, n) => [inr(v), n]} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 grid place-items-center pointer-events-none text-center">
                  <div><div className="text-xs text-slate-500">Spent</div><div className="font-extrabold">{inrShort(stats.out)}</div></div>
                </div>
              </div>
              {(stats.essential + stats.nonEssential) > 0 && (
                <div className="mt-3">
                  <div className="flex h-2.5 rounded-full overflow-hidden bg-slate-100">
                    <div className="bg-emerald-500" style={{ width: `${(stats.essential / (stats.essential + stats.nonEssential)) * 100}%` }} />
                    <div className="bg-rose-400 flex-1" />
                  </div>
                  <div className="flex justify-between text-xs mt-1 text-slate-600">
                    <span><b className="text-emerald-600">Essential</b> {inr(stats.essential)} · {Math.round((stats.essential / (stats.essential + stats.nonEssential)) * 100)}%</span>
                    <span><b className="text-rose-500">Non-essential</b> {inr(stats.nonEssential)}</span>
                  </div>
                </div>
              )}
              <ul className="mt-3 space-y-1.5 text-sm">
                {stats.categories.slice(0, 7).map((c) => (
                  <li key={c.name} className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: CATEGORY_COLORS[c.name] }} />
                    <span className="flex-1 truncate">{c.name}</span>
                    <span className="text-slate-500 text-xs">{Math.round((c.value / stats.out) * 100)}%</span>
                    <span className="font-semibold w-20 text-right whitespace-nowrap">{inr(c.value)}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : <p className="text-sm text-slate-500">No spending in this period.</p>}
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <div className="card p-4 sm:p-5">
          <SectionTitle title="UPI app & mode split" sub="Where your outflow was paid from" />
          <div className="flex h-3 rounded-full overflow-hidden mb-2">
            {stats.modeRows.map((m) => <div key={m.name} style={{ width: `${(m.value / modeTotal) * 100}%`, background: { UPI: '#4f46e5', Card: '#0f766e', Transfer: '#475569', ATM: '#b45309', Other: '#94a3b8' }[m.name] }} title={m.name} />)}
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600 mb-4">
            {stats.modeRows.map((m) => <span key={m.name}><b>{m.name}</b> {Math.round((m.value / modeTotal) * 100)}%</span>)}
          </div>
          <ul className="space-y-3">
            {stats.appRows.map((a) => (
              <li key={a.name}>
                <div className="flex justify-between text-sm gap-2"><span className="font-semibold truncate">{a.name}</span><span className="whitespace-nowrap">{inr(a.value)}</span></div>
                <div className="h-2 rounded-full bg-slate-100 mt-1 overflow-hidden"><div className="h-full rounded-full transition-all" style={{ width: `${(a.value / appMax) * 100}%`, background: APP_COLORS[a.name] }} /></div>
              </li>
            ))}
          </ul>
        </div>

        <div className="card p-4 sm:p-5">
          <SectionTitle title="Monthly category budgets" sub={`${monthName} · actual vs limit`}
            right={editing
              ? <div className="flex gap-1"><button className="btn-ghost h-8 px-2" onClick={() => setEditing(false)} aria-label="Cancel"><X size={15} /></button><button className="btn-primary h-8 px-3" onClick={saveBudgets}><Save size={15} />Save</button></div>
              : <button className="btn-ghost h-8 px-3" onClick={() => { setDraft({ ...data.budgets }); setEditing(true); }}><Pencil size={14} />Edit</button>} />
          {editing ? (
            <div className="space-y-2">
              {budgetCats.map((c) => (
                <label key={c} className="flex items-center gap-2 text-sm">
                  <span className="flex-1">{c}</span>
                  <span className="relative w-32">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">₹</span>
                    <input type="number" min="0" step="500" className="input h-9 pl-7" value={draft[c] ?? ''} placeholder="No limit" onChange={(e) => setDraft({ ...draft, [c]: e.target.value })} />
                  </span>
                </label>
              ))}
            </div>
          ) : (
            <ul className="space-y-3.5">
              {budgetRows.length ? budgetRows.map(({ c, spent, limit }) => {
                const pct = limit ? spent / limit : 0;
                const color = !limit ? '#94a3b8' : pct > 1 ? '#e11d48' : pct > 0.8 ? '#f59e0b' : '#10b981';
                return (
                  <li key={c}>
                    <div className="flex justify-between text-sm gap-2">
                      <span className="font-semibold truncate">{c}</span>
                      <span className="whitespace-nowrap text-slate-600"><b style={{ color: pct > 1 ? '#e11d48' : undefined }}>{inr(spent)}</b>{limit ? ` / ${inr(limit)}` : ' · no limit'}</span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 mt-1 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${Math.min(pct, 1) * 100}%`, background: color }} /></div>
                    {limit > 0 && pct > 1 && <div className="text-xs text-rose-600 mt-0.5">Over by {inr(spent - limit)}</div>}
                  </li>
                );
              }) : <p className="text-sm text-slate-500">No spending this month yet.</p>}
            </ul>
          )}
        </div>

        <div className="card p-4 sm:p-5">
          <SectionTitle title="Top merchants" sub="By outflow in period" />
          {stats.merchants.length ? (
            <ol className="space-y-2.5">
              {stats.merchants.map((m, i) => (
                <li key={m.name} className="flex items-center gap-3">
                  <span className="w-8 h-8 rounded-xl grid place-items-center text-xs font-bold text-white shrink-0" style={{ background: CATEGORY_COLORS[m.category] || '#94a3b8' }}>{m.name.slice(0, 2).toUpperCase()}</span>
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-sm truncate">{i + 1}. {m.name}</div>
                    <div className="text-xs text-slate-500">{m.count} payment{m.count > 1 ? 's' : ''} · {m.category}</div>
                  </div>
                  <span className="font-bold text-sm whitespace-nowrap">{inr(m.value)}</span>
                </li>
              ))}
            </ol>
          ) : <Empty icon={Store} title="No merchants">No spending in this period.</Empty>}
          <button className="btn-ghost w-full mt-4" onClick={() => go('transactions')}><Sparkles size={15} />See all transactions</button>
        </div>
      </div>
    </div>
  );
}
