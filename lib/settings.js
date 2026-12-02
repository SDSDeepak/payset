// User-defined categories and payment modes. Shared by server.js and the in-browser API.
import { CATEGORIES, UPI_APPS } from './parser.js';

export const CATEGORY_TYPES = ['essential', 'non-essential', 'income', 'investment'];

const DEFAULT_META = {
  'Food & Dining': ['essential', '#f97316'],
  'Travel & Commute': ['essential', '#0ea5e9'],
  'Shopping': ['non-essential', '#ec4899'],
  'Bills & Utilities': ['essential', '#eab308'],
  'Entertainment': ['non-essential', '#8b5cf6'],
  'Health & Wellness': ['essential', '#10b981'],
  'Investments': ['investment', '#4f46e5'],
  'Rent & Housing': ['essential', '#64748b'],
  'Peer & UPI Transfers': ['non-essential', '#14b8a6'],
  'Salary & Income': ['income', '#16a34a'],
  'Refunds & Cashback': ['income', '#84cc16'],
  'Others': ['non-essential', '#94a3b8'],
};

export const FALLBACK = 'Others';

export function defaultSettings() {
  return {
    categories: CATEGORIES.map((name) => ({ name, type: DEFAULT_META[name]?.[0] || 'non-essential', color: DEFAULT_META[name]?.[1] || '#94a3b8', keywords: [] })),
    paymentModes: [...UPI_APPS],
  };
}

export function getSettings(state) {
  if (!state.settings || !Array.isArray(state.settings.categories) || !state.settings.categories.length) state.settings = defaultSettings();
  if (!Array.isArray(state.settings.paymentModes) || !state.settings.paymentModes.length) state.settings.paymentModes = [...UPI_APPS];
  return state.settings;
}

export const categoryNames = (settings) => settings.categories.map((c) => c.name);

const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Re-file an auto-categorized transaction using the user's keywords and category list. */
export function applyUserRules(txn, settings) {
  const text = `${txn.merchant} ${txn.narration} ${txn.vpa || ''}`.toLowerCase();
  for (const c of settings.categories) {
    if (c.keywords?.some((k) => k && text.includes(k))) { txn.category = c.name; return txn; }
  }
  if (!settings.categories.some((c) => c.name === txn.category)) txn.category = FALLBACK;
  return txn;
}

/**
 * Validate and apply a settings update to the whole state.
 * input: { categories: [{ name, originalName?, type, color, keywords, budget }], paymentModes: [string], reapplyKeywords?: bool }
 * Renamed categories carry their transactions and budget along; deleted ones move to "Others".
 */
export function updateSettings(state, input = {}) {
  const current = getSettings(state);
  const rows = Array.isArray(input.categories) ? input.categories : [];
  if (!rows.length) throw new Error('Keep at least one category.');
  if (rows.length > 60) throw new Error('At most 60 categories.');

  const seen = new Set();
  const categories = [];
  const renames = {};
  const budgets = {};
  for (const r of rows) {
    const name = clean(r.name, 40);
    if (!name) throw new Error('Every category needs a name.');
    const key = name.toLowerCase();
    if (seen.has(key)) throw new Error(`"${name}" is listed twice.`);
    seen.add(key);
    const type = CATEGORY_TYPES.includes(r.type) ? r.type : 'non-essential';
    const color = /^#[0-9a-f]{6}$/i.test(r.color || '') ? r.color.toLowerCase() : '#94a3b8';
    const keywords = [...new Set(String(Array.isArray(r.keywords) ? r.keywords.join(',') : r.keywords || '')
      .split(',').map((k) => clean(k, 40).toLowerCase()).filter((k) => k.length >= 2))].slice(0, 40);
    categories.push({ name, type, color, keywords });
    const orig = clean(r.originalName, 40);
    if (orig && orig !== name) renames[orig] = name;
    const b = Number(r.budget);
    if (b > 0 && type !== 'income') budgets[name] = Math.round(b);
  }
  if (!seen.has(FALLBACK.toLowerCase())) categories.push({ name: FALLBACK, type: 'non-essential', color: '#94a3b8', keywords: [] });

  const modes = [...new Set((Array.isArray(input.paymentModes) ? input.paymentModes : current.paymentModes).map((m) => clean(m, 30)).filter(Boolean))].slice(0, 30);
  if (!modes.length) throw new Error('Keep at least one payment mode.');

  const names = new Set(categories.map((c) => c.name));
  const settings = { categories, paymentModes: modes };
  let moved = 0;
  let recategorized = 0;
  for (const t of state.transactions) {
    if (renames[t.category]) t.category = renames[t.category];
    if (!names.has(t.category)) { t.category = FALLBACK; moved++; }
    if (input.reapplyKeywords) {
      const before = t.category;
      applyUserRules(t, settings);
      if (t.category !== before) recategorized++;
    }
  }
  state.settings = settings;
  state.budgets = budgets;
  return { settings, budgets, moved, recategorized };
}
