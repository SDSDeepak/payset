import { useMemo, useState } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, ReferenceLine, PieChart, Pie, Cell, LabelList } from 'recharts';
import { inr, inrShort, dateLabel, isoToday, CATEGORY_COLORS, APP_COLORS } from '../lib/format.js';
import { Empty } from './ui.jsx';
import { BarChart3 } from 'lucide-react';

const FY_MONTHS = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'];
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const NAVY = '#0f2742';
const BLUE = '#1f6feb';
const CYAN = '#22d3ee';

const fyOf = (iso) => { const [y, m] = iso.split('-').map(Number); return m >= 4 ? y : y - 1; };
const fyLabel = (y) => `FY ${y}-${String((y + 1) % 100).padStart(2, '0')}`;
const toDate = (iso) => new Date(iso + 'T00:00:00');
const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / 86400000) + 1;
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function Kpi({ dark, label, value, sub, tone }) {
  return (
    <div className={`rounded-xl p-4 border ${dark ? 'text-white border-transparent' : 'bg-white border-slate-200'}`} style={dark ? { background: NAVY } : undefined}>
      <div className={`text-[11px] font-bold uppercase tracking-wide ${dark ? 'text-sky-200' : 'text-slate-500'}`}>{label}</div>
      <div className={`text-2xl font-extrabold mt-1 whitespace-nowrap ${tone || ''}`}>{value}</div>
      <div className={`text-xs mt-1 ${dark ? 'text-sky-100/80' : 'text-slate-500'}`}>{sub}</div>
    </div>
  );
}

function Panel({ title, dark, children, className = '' }) {
  return (
    <div className={`rounded-2xl p-4 sm:p-5 ${dark ? 'text-white' : 'bg-white border border-slate-200 shadow-card'} ${className}`} style={dark ? { background: NAVY } : undefined}>
      <h3 className={`font-bold text-center mb-3 ${dark ? 'text-white' : ''}`}>{title}</h3>
      {children}
    </div>
  );
}

const Tip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-card text-slate-800">
      <div className="font-semibold mb-1">{label}</div>
      {payload.filter((p) => p.value).map((p) => <div key={p.dataKey} style={{ color: p.color || p.fill }}>{p.name}: {inr(p.value)}</div>)}
    </div>
  );
};

export default function Analysis({ data, go }) {
  const today = isoToday();
  const types = useMemo(() => Object.fromEntries(data.settings.categories.map((c) => [c.name, c.type])), [data.settings]);
  // Expenses = debits in essential / non-essential categories (investments and income are not spending)
  const expenses = useMemo(() => data.transactions.filter((t) => t.type === 'debit' && (types[t.category] === 'essential' || types[t.category] === 'non-essential')), [data.transactions, types]);

  const fys = useMemo(() => {
    const set = new Set(expenses.map((t) => fyOf(t.date)));
    set.add(fyOf(today));
    return [...set].sort((a, b) => b - a);
  }, [expenses, today]);
  const [fy, setFy] = useState(fyOf(today));

  const a = useMemo(() => {
    const start = `${fy}-04-01`;
    const end = `${fy + 1}-03-31`;
    const upto = today < start ? start : today > end ? end : today;
    const list = expenses.filter((t) => t.date >= start && t.date <= end);
    const total = list.reduce((s, t) => s + t.amount, 0);
    const daysInFy = daysBetween(start, end);
    // Count days from when tracking began this FY, so a mid-year start doesn't dilute the average
    const firstDate = list.length ? list.reduce((m, t) => (t.date < m ? t.date : m), list[0].date) : start;
    const trackStart = firstDate > start ? firstDate : start;
    const elapsed = today < trackStart ? 0 : daysBetween(trackStart, upto);
    const left = today < trackStart ? daysBetween(trackStart, end) : today >= end ? 0 : daysBetween(today, end) - 1;
    // Projection and budget cover the same window: first entry (or 1 April) to 31 March
    const windowDays = daysBetween(trackStart, end);

    const monthlyBudget = Object.entries(data.budgets).filter(([c]) => types[c] === 'essential' || types[c] === 'non-essential').reduce((s, [, v]) => s + Number(v || 0), 0);
    const fyBudget = monthlyBudget * 12;
    const budgetTD = fyBudget * (elapsed / daysInFy); // budget for the tracked days

    const perDay = elapsed ? total / elapsed : 0;
    const projected = perDay * windowDays;
    const budgetWindow = fyBudget * (windowDays / daysInFy);
    const dailyTarget = left ? Math.max(budgetWindow - total, 0) / left : 0;

    // months
    const months = FY_MONTHS.map((m) => ({ m, actual: 0, essential: 0, nonEssential: 0 }));
    const idx = (d) => { const mo = Number(d.slice(5, 7)); return mo >= 4 ? mo - 4 : mo + 8; };
    list.forEach((t) => {
      const r = months[idx(t.date)];
      r.actual += t.amount;
      if (types[t.category] === 'essential') r.essential += t.amount; else r.nonEssential += t.amount;
    });
    const essential = months.reduce((s, r) => s + r.essential, 0);

    // this month
    const ym = today.slice(0, 7);
    const now = toDate(today);
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevYm = iso(prev).slice(0, 7);
    const mtd = expenses.filter((t) => t.date.startsWith(ym)).reduce((s, t) => s + t.amount, 0);
    const lastMonth = expenses.filter((t) => t.date.startsWith(prevYm)).reduce((s, t) => s + t.amount, 0);
    const dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const pace = (mtd / now.getDate()) * dim;
    const todaySpend = expenses.filter((t) => t.date === today).reduce((s, t) => s + t.amount, 0);

    // categories
    const cat = {};
    list.forEach((t) => { cat[t.category] = (cat[t.category] || 0) + t.amount; });
    const top = Object.entries(cat).map(([name, value]) => ({ name, value })).sort((x, y) => y.value - x.value);

    // payment modes
    const modes = {};
    list.forEach((t) => { modes[t.upiApp] = (modes[t.upiApp] || 0) + t.amount; });
    const modeRows = Object.entries(modes).map(([name, value]) => ({ name, value })).sort((x, y) => y.value - x.value);

    // weekday
    const dow = DOW.map((d) => ({ d, value: 0 }));
    list.forEach((t) => { const w = toDate(t.date).getDay(); dow[(w + 6) % 7].value += t.amount; });

    // budget tracker (FY to date)
    const tracker = Object.keys(types).filter((c) => types[c] === 'essential' || types[c] === 'non-essential')
      .map((c) => ({ c, cls: types[c], spend: cat[c] || 0, budget: (Number(data.budgets[c]) || 0) * 12 * (elapsed / daysInFy) }))
      .filter((r) => r.spend || r.budget)
      .sort((x, y) => y.spend - x.spend);

    const largest = [...list].sort((x, y) => y.amount - x.amount).slice(0, 10);
    const monthsWithData = months.filter((r) => r.actual > 0).length || 1;

    return { start, end, trackStart, windowDays, budgetWindow, list, total, elapsed, left, daysInFy, monthlyBudget, fyBudget, budgetTD, perDay, projected, dailyTarget, months, essential, mtd, lastMonth, pace, todaySpend, top, modeRows, dow, tracker, largest, monthsWithData };
  }, [expenses, fy, today, data.budgets, types]);

  if (!expenses.length) {
    return <Empty icon={BarChart3} title="No expenses to analyse yet" action={<button className="btn-primary" onClick={() => go('upload')}>Upload a statement</button>}>Upload a statement or add expenses, and this page will show your year at a glance.</Empty>;
  }

  const usedPct = a.budgetTD ? a.total / a.budgetTD : 0;
  const essPct = a.total ? a.essential / a.total : 0;
  const isCurrent = fy === fyOf(today);
  const overProjected = a.fyBudget && a.projected > a.budgetWindow;
  const modeTotal = a.modeRows.reduce((s, r) => s + r.value, 0) || 1;
  const dowMax = Math.max(...a.dow.map((d) => d.value));

  return (
    <div className="space-y-4">
      <div className="rounded-2xl px-4 sm:px-6 py-4 flex flex-wrap items-center gap-3 text-white" style={{ background: NAVY }}>
        <h1 className="text-xl font-extrabold flex-1 min-w-[180px]">◆ Expense Analysis</h1>
        <label className="sr-only" htmlFor="fy">Financial year</label>
        <select id="fy" value={fy} onChange={(e) => setFy(Number(e.target.value))} className="h-10 rounded-lg bg-transparent border-2 border-cyan-300 px-3 font-bold text-white">
          {fys.map((y) => <option key={y} value={y} className="text-slate-900">{fyLabel(y)}</option>)}
        </select>
        <span className="text-xs text-sky-200 italic">April to March · spending = Essential + Non-essential categories</span>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <Kpi label="FY expense" value={inr(a.total)} sub={`Avg ${inr(a.total / a.monthsWithData)} / month`} />
        <Kpi dark label="Budget used (to date)" value={a.budgetTD ? `${Math.round(usedPct * 100)}%` : '—'} sub={a.budgetTD ? (a.budgetTD >= a.total ? `${inr(a.budgetTD - a.total)} left` : `${inr(a.total - a.budgetTD)} over`) : 'Set budgets in Settings'} tone={usedPct > 1 ? 'text-rose-300' : ''} />
        <Kpi label="This month (to date)" value={inr(a.mtd)} sub={`On pace for ${inr(a.pace)} · last month ${inr(a.lastMonth)}`} />
        <Kpi label="Essential share" value={`${Math.round(essPct * 100)}%`} sub={`Non-essential ${100 - Math.round(essPct * 100)}%`} />
        <Kpi dark label="Projected FY" value={inr(a.projected)} sub={a.fyBudget ? `vs budget ${inr(a.budgetWindow)}${a.trackStart > a.start ? ' (from first entry)' : ''}` : 'At current daily average'} tone={overProjected ? 'text-rose-300' : ''} />
        <Kpi label="Transactions" value={a.list.length.toLocaleString('en-IN')} sub={`Avg ${inr(a.list.length ? a.total / a.list.length : 0)} each`} />
      </div>

      {isCurrent && (
        <div className="rounded-2xl border border-slate-200 bg-white grid grid-cols-2 lg:grid-cols-4 divide-x divide-y lg:divide-y-0 divide-slate-100">
          {[
            ['Spent today', inr(a.todaySpend), dateLabel(today, true)],
            ['Daily average', `${inr(a.perDay)} / day`, a.trackStart > a.start ? `${a.elapsed} days since ${dateLabel(a.trackStart)} (first entry)` : `${a.elapsed} days of ${a.daysInFy} in this FY`],
            ['Daily target', a.fyBudget ? `${inr(a.dailyTarget)} / day` : '—', a.fyBudget ? `To stay within ${inr(a.budgetWindow)} · ${a.left} days left` : 'Set budgets in Settings'],
            ['Month-end estimate', inr(a.pace), `Last month ${inr(a.lastMonth)}`],
          ].map(([l, v, s]) => (
            <div key={l} className="p-4">
              <div className="text-xs font-semibold text-slate-500">{l}</div>
              <div className={`text-lg font-extrabold whitespace-nowrap ${l === 'Daily target' && a.perDay > a.dailyTarget && a.fyBudget ? 'text-rose-600' : ''}`}>{v}</div>
              <div className="text-xs text-slate-500">{s}</div>
            </div>
          ))}
        </div>
      )}
      {isCurrent && overProjected && (
        <p className="text-sm rounded-xl bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2.5">
          At {inr(a.perDay)} a day this year ends near <b>{inr(a.projected)}</b>, {inr(a.projected - a.budgetWindow)} over budget. Keeping to about <b>{inr(a.dailyTarget)} a day</b> until 31 March brings it back within budget.
        </p>
      )}

      <div className="grid lg:grid-cols-2 gap-4">
        <Panel title="Monthly Spend vs Budget">
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={a.months} margin={{ top: 18, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="#eef2f7" vertical={false} />
                <XAxis dataKey="m" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} />
                <YAxis tickFormatter={inrShort} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} width={56} />
                <Tooltip content={<Tip />} cursor={{ fill: '#f1f5f9' }} />
                {a.monthlyBudget > 0 && <ReferenceLine y={a.monthlyBudget} stroke="#b45309" strokeDasharray="6 5" label={{ value: `Budget ${inrShort(a.monthlyBudget)}`, position: 'insideTopRight', fontSize: 11, fill: '#b45309' }} />}
                <Bar dataKey="actual" name="Actual" fill={BLUE} radius={[4, 4, 0, 0]}>
                  <LabelList dataKey="actual" position="top" formatter={(v) => (v ? inrShort(v) : '')} style={{ fontSize: 10, fill: '#334155' }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="Top 10 Categories (FY)">
          <ul className="space-y-2">
            {a.top.slice(0, 10).map((c) => (
              <li key={c.name} className="grid grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)_auto] items-center gap-2 text-sm">
                <span className="truncate text-right text-slate-600">{c.name}</span>
                <span className="h-4 rounded-sm" style={{ width: `${(c.value / a.top[0].value) * 100}%`, background: NAVY, minWidth: 4 }} />
                <span className="text-xs font-semibold whitespace-nowrap">{inr(c.value)}</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <Panel dark title="Essential vs Non-Essential">
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={a.months} margin={{ top: 5, right: 4, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="#1e3a5f" vertical={false} />
                <XAxis dataKey="m" tick={{ fontSize: 10, fill: '#bae6fd' }} tickLine={false} axisLine={false} />
                <YAxis tickFormatter={inrShort} tick={{ fontSize: 10, fill: '#bae6fd' }} tickLine={false} axisLine={false} width={58} />
                <Tooltip content={<Tip />} cursor={{ fill: '#1e3a5f' }} />
                <Bar dataKey="essential" name="Essential" stackId="a" fill={CYAN} />
                <Bar dataKey="nonEssential" name="Non-essential" stackId="a" fill={BLUE} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="flex justify-center gap-4 text-xs text-sky-100 mt-1"><span><i className="inline-block w-2.5 h-2.5 rounded-sm mr-1" style={{ background: CYAN }} />Essential</span><span><i className="inline-block w-2.5 h-2.5 rounded-sm mr-1" style={{ background: BLUE }} />Non-essential</span></div>
        </Panel>

        <Panel title="Payment Mode">
          <div className="h-48 relative">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={a.modeRows} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="92%" paddingAngle={1} stroke="none">
                  {a.modeRows.map((r, i) => <Cell key={r.name} fill={APP_COLORS[r.name] || ['#0f2742', '#1f6feb', '#22d3ee', '#7dd3fc', '#94a3b8'][i % 5]} />)}
                </Pie>
                <Tooltip formatter={(v, n) => [inr(v), n]} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="text-xs space-y-1 mt-2">
            {a.modeRows.slice(0, 6).map((r, i) => (
              <li key={r.name} className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-sm" style={{ background: APP_COLORS[r.name] || ['#0f2742', '#1f6feb', '#22d3ee', '#7dd3fc', '#94a3b8'][i % 5] }} />
                <span className="flex-1 truncate">{r.name}</span><span className="text-slate-500">{Math.round((r.value / modeTotal) * 100)}%</span>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel dark title="Spend by Day of Week">
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={a.dow} margin={{ top: 18, right: 4, left: 0, bottom: 0 }}>
                <XAxis dataKey="d" tick={{ fontSize: 11, fill: '#bae6fd' }} tickLine={false} axisLine={false} />
                <YAxis hide />
                <Tooltip content={<Tip />} cursor={{ fill: '#1e3a5f' }} />
                <Bar dataKey="value" name="Spent" radius={[4, 4, 0, 0]}>
                  {a.dow.map((d) => <Cell key={d.d} fill={d.value === dowMax ? '#67e8f9' : CYAN} />)}
                  <LabelList dataKey="value" position="top" formatter={(v) => (v ? inrShort(v) : '')} style={{ fontSize: 10, fill: '#e0f2fe' }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <div className="card overflow-hidden">
          <div className="px-4 py-3 font-bold text-white text-sm" style={{ background: NAVY }}>Category Budget Tracker · {fyLabel(fy)} to date</div>
          <div className="overflow-x-auto max-h-[420px]">
            <table className="w-full text-sm">
              <thead className="sticky top-0"><tr><th className="th">Category</th><th className="th">Class</th><th className="th text-right">FY spend</th><th className="th text-right">Budget TD</th><th className="th">Used</th></tr></thead>
              <tbody>
                {a.tracker.map((r) => {
                  const p = r.budget ? r.spend / r.budget : null;
                  const color = p === null ? '#94a3b8' : p > 1 ? '#e11d48' : p > 0.8 ? '#f59e0b' : '#10b981';
                  return (
                    <tr key={r.c}>
                      <td className="td font-semibold"><span className="inline-block w-2 h-2 rounded-full mr-2" style={{ background: CATEGORY_COLORS[r.c] }} />{r.c}</td>
                      <td className="td text-xs text-slate-500 capitalize">{r.cls}</td>
                      <td className="td text-right whitespace-nowrap">{inr(r.spend)}</td>
                      <td className="td text-right whitespace-nowrap text-slate-500">{r.budget ? inr(r.budget) : '—'}</td>
                      <td className="td min-w-[120px]">
                        {p === null ? <span className="text-xs text-slate-400">No budget</span> : (
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${Math.min(p, 1) * 100}%`, background: color }} /></div>
                            <span className="text-xs font-semibold w-10 text-right" style={{ color }}>{Math.round(p * 100)}%</span>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card overflow-hidden">
          <div className="px-4 py-3 font-bold text-white text-sm" style={{ background: NAVY }}>Top 10 Largest Expenses</div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr><th className="th">Date</th><th className="th">Category</th><th className="th">Merchant</th><th className="th">Mode</th><th className="th text-right">Amount</th></tr></thead>
              <tbody>
                {a.largest.map((t) => (
                  <tr key={t.id}>
                    <td className="td whitespace-nowrap text-slate-600">{dateLabel(t.date)}</td>
                    <td className="td whitespace-nowrap">{t.category}</td>
                    <td className="td"><div className="truncate max-w-[180px]" title={t.note || t.merchant}>{t.merchant}</div></td>
                    <td className="td text-xs text-slate-500 whitespace-nowrap">{t.upiApp}</td>
                    <td className="td text-right font-bold whitespace-nowrap">{inr(t.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
