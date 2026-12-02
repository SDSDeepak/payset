// In-browser implementation of the PaySetu API, used by the static (GitHub Pages) build.
// Same behaviour as server.js, but data lives in this browser's localStorage.
import { parseStatement, dedupe, enrich, BANK_CATALOG, CATEGORIES, UPI_APPS, round2 } from '../../lib/parser.js';
import { parseSms, SAMPLE_SMS } from '../../lib/sms.js';
import { sampleStatement, generateTxns, demoState } from '../../lib/demo.js';

const KEY = 'paysetu_store_v1';
const DEMO_OTP = '123456';
const DEFAULT_BUDGETS = {
  'Food & Dining': 12000, 'Travel & Commute': 5000, 'Shopping': 8000, 'Bills & Utilities': 6000,
  'Entertainment': 2000, 'Health & Wellness': 3000, 'Rent & Housing': 25000, 'Others': 3000,
};
const AA_PROVIDERS = [
  { id: 'finvu', name: 'Finvu', handle: 'finvu' },
  { id: 'setu', name: 'Setu', handle: 'setu' },
  { id: 'onemoney', name: 'OneMoney', handle: 'onemoney' },
  { id: 'cams', name: 'CAMS Finserv', handle: 'camsfinserv' },
];

const randInt = (n) => Math.floor(Math.random() * n);
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2));
const fail = (message, status = 400, data) => { const e = new Error(message); e.status = status; e.data = data; throw e; };
const empty = () => ({ accounts: [], transactions: [], budgets: { ...DEFAULT_BUDGETS }, consents: {}, meta: { createdAt: new Date().toISOString() } });

let state = null;
let memoryOnly = false;
function load() {
  if (state) return state;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) state = { ...empty(), ...JSON.parse(raw) };
  } catch { memoryOnly = true; }
  if (!state) { state = demoState({ ...DEFAULT_BUDGETS }); save(); }
  return state;
}
function save() {
  if (memoryOnly) return;
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { memoryOnly = true; }
}
const sortTxns = (a, b) => (b.date === a.date ? String(b.createdAt).localeCompare(String(a.createdAt)) : b.date.localeCompare(a.date));
const todayIso = () => new Date().toISOString().slice(0, 10);
const totals = (txns) => ({
  debit: round2(txns.filter((t) => t.type === 'debit').reduce((s, t) => s + t.amount, 0)),
  credit: round2(txns.filter((t) => t.type === 'credit').reduce((s, t) => s + t.amount, 0)),
});
const clone = (v) => JSON.parse(JSON.stringify(v));

/* PDF text via pdf.js, rebuilt line by line from text positions */
async function extractPdfText(bytes) {
  const pdfjs = await import('pdfjs-dist/build/pdf.min.mjs');
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const doc = await pdfjs.getDocument({ data: bytes }).promise;
  const lines = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const rows = new Map();
    for (const it of content.items) {
      if (!it.str || !it.str.trim()) continue;
      const y = Math.round(it.transform[5]);
      const key = [...rows.keys()].find((k) => Math.abs(k - y) <= 2) ?? y;
      if (!rows.has(key)) rows.set(key, []);
      rows.get(key).push({ x: it.transform[4], s: it.str });
    }
    [...rows.entries()].sort((a, b) => b[0] - a[0]).forEach(([, items]) => lines.push(items.sort((a, b) => a.x - b.x).map((i) => i.s).join(' ')));
  }
  return lines.join('\n');
}

export const localApi = {
  async dashboard() {
    const s = load();
    return clone({ ok: true, accounts: s.accounts, transactions: [...s.transactions].sort(sortTxns), budgets: s.budgets, banks: BANK_CATALOG, aaProviders: AA_PROVIDERS, categories: CATEGORIES, upiApps: UPI_APPS, sampleSms: SAMPLE_SMS, meta: s.meta });
  },

  async upload(file, bankId) {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (!['csv', 'xlsx', 'xls', 'pdf', 'txt'].includes(ext)) fail(`Unsupported file type .${ext}. Upload CSV, XLSX, XLS, PDF or TXT.`);
    if (file.size > 15 * 1024 * 1024) fail('File is larger than 15 MB.', 413);
    const s = load();
    const bytes = new Uint8Array(await file.arrayBuffer());
    const result = await parseStatement(bytes, file.name, { bankId: bankId || undefined, extractPdfText });
    if (!result.transactions.length) fail('No transactions found. Check that the file is a bank statement with date, narration and amount columns.', 422);
    const { fresh, duplicates } = dedupe(result.transactions, s.transactions);
    s.transactions.push(...fresh);
    save();
    const freshIds = new Set(fresh.map((t) => t.id));
    return clone({
      ok: true, fileName: file.name, bank: result.bank, format: result.format,
      stats: { parsed: result.transactions.length, imported: fresh.length, duplicates: duplicates.length, skippedRows: result.skipped, ...totals(fresh) },
      preview: result.transactions.slice(0, 100).map((t) => ({ ...t, duplicate: !freshIds.has(t.id) })),
    });
  },

  async sampleBlob(bank) {
    const { filename, csv } = sampleStatement(bank);
    return new File([csv], filename, { type: 'text/csv' });
  },

  async aaInitiate({ mobile, provider = 'finvu', bankIds = [] }) {
    const m = String(mobile || '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
    if (!/^[6-9]\d{9}$/.test(m)) fail('Enter a valid 10-digit Indian mobile number.');
    const aa = AA_PROVIDERS.find((p) => p.id === provider);
    if (!aa) fail('Unknown Account Aggregator.');
    const banks = BANK_CATALOG.filter((b) => bankIds.includes(b.id));
    if (!banks.length) fail('Select at least one bank to link.');
    const s = load();
    const consentId = uuid();
    const now = Date.now();
    for (const [id, c] of Object.entries(s.consents)) if (c.otpExpiresAt < now) delete s.consents[id];
    s.consents[consentId] = { consentId, mobile: m, provider: aa.id, bankIds: banks.map((b) => b.id), attempts: 0, createdAt: now, otpExpiresAt: now + 10 * 60 * 1000 };
    save();
    return {
      ok: true, consentId, aaHandle: `${m}@${aa.handle}`, provider: aa.name, maskedMobile: `+91 ${m.slice(0, 2)}XXXXXX${m.slice(-2)}`, banks,
      consent: { purpose: 'Personal finance management & expense tracking', fiTypes: ['DEPOSIT'], dataRange: 'Last 12 months', frequency: 'Up to 4 times a day', consentValidity: '12 months', dataLife: 'Stored until you disconnect', consentMode: 'STORE' },
      otpHint: `Simulation: use OTP ${DEMO_OTP}`,
    };
  },

  async aaVerify({ consentId, otp }) {
    const s = load();
    const c = s.consents[consentId];
    if (!c) fail('Consent request not found or already used. Start again.', 404);
    if (c.otpExpiresAt < Date.now()) { delete s.consents[consentId]; save(); fail('OTP expired. Start again.', 410); }
    if (String(otp).trim() !== DEMO_OTP) {
      c.attempts += 1;
      const left = 3 - c.attempts;
      if (left <= 0) delete s.consents[consentId];
      save();
      fail(left > 0 ? `Incorrect OTP. ${left} attempt${left === 1 ? '' : 's'} left.` : 'Too many wrong attempts. Start again.', 401);
    }
    const aa = AA_PROVIDERS.find((p) => p.id === c.provider);
    const now = new Date();
    const from = new Date(now.getTime() - 59 * 86400000);
    const created = [];
    let imported = 0;
    for (const bankId of c.bankIds) {
      const bank = BANK_CATALOG.find((b) => b.id === bankId);
      const mask = String(1000 + randInt(8999));
      const acc = {
        id: `aa-${bankId}-${mask}`, bankId, bankName: bank.name, label: `${bank.short} ••${mask}`, maskedNumber: `XXXX XXXX ${mask}`, accountType: 'Savings',
        aaProvider: aa.name, aaHandle: `${c.mobile}@${aa.handle}`, consentId, consentExpiry: new Date(now.getTime() + 365 * 86400000).toISOString(),
        linkedAt: now.toISOString(), lastSynced: now.toISOString(), source: 'aa',
      };
      const opening = 15000 + randInt(150000);
      const txns = generateTxns({ bankId, from, to: now, seed: randInt(1e9), opening, salary: created.length === 0 && !s.accounts.length, density: 0.9 }, acc);
      acc.balance = txns.length ? txns[txns.length - 1].balance : opening;
      const { fresh } = dedupe(txns, s.transactions);
      s.transactions.push(...fresh);
      s.accounts.push(acc);
      created.push(acc);
      imported += fresh.length;
    }
    delete s.consents[consentId];
    save();
    return clone({ ok: true, accounts: created, imported });
  },

  async aaSync(accountId) {
    const s = load();
    const acc = s.accounts.find((a) => a.id === accountId);
    if (!acc) fail('Account not found.', 404);
    const now = new Date();
    const last = new Date(acc.lastSynced || now);
    const from = new Date(Math.max(last.getTime(), now.getTime() - 30 * 86400000));
    let txns = generateTxns({ bankId: acc.bankId, from, to: now, seed: randInt(1e9), opening: acc.balance || 0, salary: false, density: 0.7 }, acc)
      .filter((t) => t.date >= from.toISOString().slice(0, 10));
    let { fresh } = dedupe(txns, s.transactions);
    for (let i = 0; !fresh.length && i < 20; i++) {
      txns = generateTxns({ bankId: acc.bankId, from: now, to: now, seed: randInt(1e9), opening: acc.balance || 0, salary: false, density: 2 }, acc).slice(0, 3);
      ({ fresh } = dedupe(txns, s.transactions));
    }
    s.transactions.push(...fresh);
    if (fresh.length) acc.balance = fresh[fresh.length - 1].balance ?? acc.balance;
    acc.lastSynced = now.toISOString();
    save();
    return clone({ ok: true, account: acc, imported: fresh.length, transactions: fresh });
  },

  async disconnect(accountId) {
    const s = load();
    const acc = s.accounts.find((a) => a.id === accountId);
    if (!acc) fail('Account not found.', 404);
    s.accounts = s.accounts.filter((a) => a.id !== acc.id);
    const before = s.transactions.length;
    s.transactions = s.transactions.filter((t) => t.accountId !== acc.id);
    save();
    return { ok: true, removedAccount: acc.id, removedTransactions: before - s.transactions.length };
  },

  async parseSms(sms) {
    const r = parseSms(sms);
    if (!r.ok) fail(r.error, 422);
    return r;
  },

  async addTxn(b = {}) {
    const amount = Number(b.amount);
    if (!(amount > 0)) fail('Amount must be greater than 0.');
    if (!['debit', 'credit'].includes(b.type)) fail('Type must be debit or credit.');
    const date = /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : todayIso();
    const narration = String(b.narration || b.merchant || '').trim();
    if (!narration) fail('Add a merchant or description.');
    const source = ['sms', 'manual'].includes(b.source) ? b.source : 'manual';
    const t = enrich({ date, narration, amount, type: b.type, reference: b.reference || '', source, accountId: b.accountId || source, accountLabel: b.accountLabel || (source === 'sms' ? 'SMS' : 'Manual entry') });
    if (b.merchant) t.merchant = String(b.merchant).trim().slice(0, 60);
    if (CATEGORIES.includes(b.category)) t.category = b.category;
    if (UPI_APPS.includes(b.upiApp)) t.upiApp = b.upiApp;
    if (b.note) t.note = String(b.note).slice(0, 200);
    const s = load();
    const { fresh } = dedupe([t], s.transactions);
    if (!fresh.length && !b.force) fail('This looks like a transaction you already have. Send force=true to add anyway.', 409, { duplicate: true });
    s.transactions.push(t);
    save();
    return clone({ ok: true, transaction: t });
  },

  async updateTxn(id, b = {}) {
    const s = load();
    const t = s.transactions.find((x) => x.id === id);
    if (!t) fail('Transaction not found.', 404);
    if (b.category !== undefined) { if (!CATEGORIES.includes(b.category)) fail('Unknown category.'); t.category = b.category; }
    if (b.upiApp !== undefined) { if (!UPI_APPS.includes(b.upiApp)) fail('Unknown UPI app.'); t.upiApp = b.upiApp; }
    if (b.split !== undefined) t.split = Boolean(b.split);
    if (b.note !== undefined) t.note = String(b.note).slice(0, 200);
    if (b.merchant !== undefined && String(b.merchant).trim()) t.merchant = String(b.merchant).trim().slice(0, 60);
    if (b.amount !== undefined) { const a = Number(b.amount); if (!(a > 0)) fail('Amount must be greater than 0.'); t.amount = round2(a); }
    if (b.type !== undefined) { if (!['debit', 'credit'].includes(b.type)) fail('Bad type.'); t.type = b.type; }
    if (b.date !== undefined) { if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date)) fail('Date must be YYYY-MM-DD.'); t.date = b.date; }
    t.updatedAt = new Date().toISOString();
    save();
    return clone({ ok: true, transaction: t });
  },

  async deleteTxn(id) {
    const s = load();
    const before = s.transactions.length;
    s.transactions = s.transactions.filter((t) => t.id !== id);
    if (s.transactions.length === before) fail('Transaction not found.', 404);
    save();
    return { ok: true };
  },

  async saveBudgets(input = {}) {
    const s = load();
    const next = {};
    for (const [cat, val] of Object.entries(input)) {
      if (!CATEGORIES.includes(cat)) continue;
      const n = Number(val);
      if (n > 0) next[cat] = Math.round(n);
    }
    s.budgets = next;
    save();
    return { ok: true, budgets: { ...next } };
  },

  async reset(mode) {
    state = mode === 'demo' ? demoState({ ...DEFAULT_BUDGETS }) : empty();
    save();
    return { ok: true, mode: mode === 'demo' ? 'demo' : 'clear', accounts: state.accounts.length, transactions: state.transactions.length };
  },
};
