// PaySetu — single Express server: REST API + built React app + landing page.
import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import * as store from './lib/store.js';
import { parseStatement, dedupe, enrich, BANK_CATALOG, CATEGORIES, UPI_APPS, round2 } from './lib/parser.js';
import { parseSms, SAMPLE_SMS } from './lib/sms.js';
import { readSheetRows } from './lib/sheet.js';
import { getSettings, categoryNames, applyUserRules, updateSettings, CATEGORY_TYPES } from './lib/settings.js';
import { sampleStatement, generateTxns, demoState } from './lib/demo.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
// Only this computer can open the app unless HOST is set (e.g. HOST=0.0.0.0 for a trusted LAN).
const HOST = process.env.HOST || '127.0.0.1';
const DIST = path.join(__dirname, 'dist');
const DEMO_OTP = '123456';
// Import the library file directly: pdf-parse's index.js runs a debug self-test when loaded via ESM.
const pdfParse = createRequire(import.meta.url)('pdf-parse/lib/pdf-parse.js');
const extractPdfText = async (buf) => (await pdfParse(buf)).text;

export const AA_PROVIDERS = [
  { id: 'finvu', name: 'Finvu', handle: 'finvu' },
  { id: 'setu', name: 'Setu', handle: 'setu' },
  { id: 'onemoney', name: 'OneMoney', handle: 'onemoney' },
  { id: 'cams', name: 'CAMS Finserv', handle: 'camsfinserv' },
];

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});
app.use(express.json({ limit: '2mb' }));

const ALLOWED = new Set(['csv', 'xlsx', 'xls', 'pdf', 'txt']);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = (file.originalname.split('.').pop() || '').toLowerCase();
    if (ALLOWED.has(ext)) cb(null, true);
    else cb(Object.assign(new Error(`Unsupported file type .${ext}. Upload CSV, XLSX, XLS, PDF or TXT.`), { status: 400 }));
  },
});

const sortTxns = (a, b) => (b.date === a.date ? String(b.createdAt).localeCompare(String(a.createdAt)) : b.date.localeCompare(a.date));
const todayIso = () => new Date().toISOString().slice(0, 10);
const bad = (res, msg, status = 400) => res.status(status).json({ ok: false, error: msg });
const totals = (txns) => ({
  debit: round2(txns.filter((t) => t.type === 'debit').reduce((s, t) => s + t.amount, 0)),
  credit: round2(txns.filter((t) => t.type === 'credit').reduce((s, t) => s + t.amount, 0)),
});

/* ---------------- Dashboard ---------------- */
app.get('/api/dashboard', (req, res) => {
  const s = store.load();
  const settings = getSettings(s);
  res.json({
    ok: true,
    settings,
    categoryTypes: CATEGORY_TYPES,
    accounts: s.accounts,
    transactions: [...s.transactions].sort(sortTxns),
    budgets: s.budgets,
    banks: BANK_CATALOG,
    aaProviders: AA_PROVIDERS,
    categories: categoryNames(settings),
    upiApps: settings.paymentModes,
    sampleSms: SAMPLE_SMS,
    meta: s.meta,
  });
});

/* ---------------- Statement upload ---------------- */
app.post('/api/upload-statement', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return bad(res, 'No file received. Send it as multipart field "file".');
    const s = store.load();
    const result = await parseStatement(req.file.buffer, req.file.originalname, { bankId: req.body.bankId || undefined, extractPdfText, readSheet: readSheetRows });
    if (!result.transactions.length) {
      return bad(res, 'No transactions found. Check that the file is a bank statement with date, narration and amount columns.', 422);
    }
    const settings = getSettings(s);
    result.transactions.forEach((t) => applyUserRules(t, settings));
    const { fresh, duplicates } = dedupe(result.transactions, s.transactions);
    s.transactions.push(...fresh);
    store.save();
    const freshIds = new Set(fresh.map((t) => t.id));
    res.json({
      ok: true,
      fileName: req.file.originalname,
      bank: result.bank,
      format: result.format,
      stats: { parsed: result.transactions.length, imported: fresh.length, duplicates: duplicates.length, skippedRows: result.skipped, ...totals(fresh) },
      preview: result.transactions.slice(0, 100).map((t) => ({ ...t, duplicate: !freshIds.has(t.id) })),
    });
  } catch (err) { next(err); }
});

app.get('/api/sample-statement', (req, res) => {
  const bank = String(req.query.bank || 'hdfc').toLowerCase();
  if (!['hdfc', 'sbi', 'icici'].includes(bank)) return bad(res, 'bank must be hdfc, sbi or icici');
  const { filename, csv } = sampleStatement(bank);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(csv);
});

/* ---------------- Simulated RBI Account Aggregator ---------------- */
app.post('/api/aa/initiate', (req, res) => {
  const { mobile, provider = 'finvu', bankIds = [] } = req.body || {};
  const m = String(mobile || '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
  if (!/^[6-9]\d{9}$/.test(m)) return bad(res, 'Enter a valid 10-digit Indian mobile number.');
  const aa = AA_PROVIDERS.find((p) => p.id === provider);
  if (!aa) return bad(res, 'Unknown Account Aggregator.');
  const banks = BANK_CATALOG.filter((b) => bankIds.includes(b.id));
  if (!banks.length) return bad(res, 'Select at least one bank to link.');

  const s = store.load();
  const consentId = crypto.randomUUID();
  const now = Date.now();
  // drop expired pending consents
  for (const [id, c] of Object.entries(s.consents)) if (c.otpExpiresAt < now) delete s.consents[id];
  s.consents[consentId] = {
    consentId, mobile: m, provider: aa.id, bankIds: banks.map((b) => b.id), attempts: 0,
    createdAt: now, otpExpiresAt: now + 10 * 60 * 1000,
  };
  store.save();
  res.json({
    ok: true,
    consentId,
    aaHandle: `${m}@${aa.handle}`,
    provider: aa.name,
    maskedMobile: `+91 ${m.slice(0, 2)}XXXXXX${m.slice(-2)}`,
    banks,
    consent: {
      purpose: 'Personal finance management & expense tracking',
      fiTypes: ['DEPOSIT'],
      dataRange: 'Last 12 months',
      frequency: 'Up to 4 times a day',
      consentValidity: '12 months',
      dataLife: 'Stored until you disconnect',
      consentMode: 'STORE',
    },
    otpHint: `Simulation: use OTP ${DEMO_OTP}`,
  });
});

app.post('/api/aa/verify', (req, res) => {
  const { consentId, otp } = req.body || {};
  const s = store.load();
  const c = s.consents[consentId];
  if (!c) return bad(res, 'Consent request not found or already used. Start again.', 404);
  if (c.otpExpiresAt < Date.now()) { delete s.consents[consentId]; store.save(); return bad(res, 'OTP expired. Start again.', 410); }
  if (String(otp).trim() !== DEMO_OTP) {
    c.attempts += 1;
    const left = 3 - c.attempts;
    if (left <= 0) delete s.consents[consentId];
    store.save();
    return bad(res, left > 0 ? `Incorrect OTP. ${left} attempt${left === 1 ? '' : 's'} left.` : 'Too many wrong attempts. Start again.', 401);
  }

  const aa = AA_PROVIDERS.find((p) => p.id === c.provider);
  const now = new Date();
  const from = new Date(now.getTime() - 59 * 86400000);
  const created = [];
  let imported = 0;
  for (const bankId of c.bankIds) {
    const bank = BANK_CATALOG.find((b) => b.id === bankId);
    const mask = String(1000 + crypto.randomInt(8999));
    const acc = {
      id: `aa-${bankId}-${mask}`, bankId, bankName: bank.name, label: `${bank.short} ••${mask}`,
      maskedNumber: `XXXX XXXX ${mask}`, accountType: 'Savings', aaProvider: aa.name, aaHandle: `${c.mobile}@${aa.handle}`,
      consentId, consentExpiry: new Date(now.getTime() + 365 * 86400000).toISOString(), linkedAt: now.toISOString(), lastSynced: now.toISOString(), source: 'aa',
    };
    const opening = 15000 + crypto.randomInt(150000);
    const txns = generateTxns({ bankId, from, to: now, seed: crypto.randomInt(1e9), opening, salary: created.length === 0 && !s.accounts.length, density: 0.9 }, acc);
    acc.balance = txns.length ? txns[txns.length - 1].balance : opening;
    txns.forEach((t) => applyUserRules(t, getSettings(s)));
    const { fresh } = dedupe(txns, s.transactions);
    s.transactions.push(...fresh);
    s.accounts.push(acc);
    created.push(acc);
    imported += fresh.length;
  }
  delete s.consents[consentId];
  store.save();
  res.json({ ok: true, accounts: created, imported });
});

app.post('/api/aa/sync/:accountId', (req, res) => {
  const s = store.load();
  const acc = s.accounts.find((a) => a.id === req.params.accountId);
  if (!acc) return bad(res, 'Account not found.', 404);
  const now = new Date();
  const last = new Date(acc.lastSynced || now);
  const from = new Date(Math.max(last.getTime(), now.getTime() - 30 * 86400000));
  let txns = generateTxns({ bankId: acc.bankId, from, to: now, seed: crypto.randomInt(1e9), opening: acc.balance || 0, salary: false, density: 0.7 }, acc)
    .filter((t) => t.date >= from.toISOString().slice(0, 10));
  let { fresh } = dedupe(txns, s.transactions);
  // A manual sync should always surface something new in this simulation
  for (let i = 0; !fresh.length && i < 20; i++) {
    txns = generateTxns({ bankId: acc.bankId, from: now, to: now, seed: crypto.randomInt(1e9), opening: acc.balance || 0, salary: false, density: 2 }, acc).slice(0, 3);
    ({ fresh } = dedupe(txns, s.transactions));
  }
  fresh.forEach((t) => applyUserRules(t, getSettings(s)));
  s.transactions.push(...fresh);
  if (fresh.length) acc.balance = fresh[fresh.length - 1].balance ?? acc.balance;
  acc.lastSynced = now.toISOString();
  store.save();
  res.json({ ok: true, account: acc, imported: fresh.length, transactions: fresh });
});

app.delete('/api/accounts/:accountId', (req, res) => {
  const s = store.load();
  const acc = s.accounts.find((a) => a.id === req.params.accountId);
  if (!acc) return bad(res, 'Account not found.', 404);
  s.accounts = s.accounts.filter((a) => a.id !== acc.id);
  let removed = 0;
  if (req.query.keepTransactions !== 'true') {
    const before = s.transactions.length;
    s.transactions = s.transactions.filter((t) => t.accountId !== acc.id);
    removed = before - s.transactions.length;
  }
  store.save();
  res.json({ ok: true, removedAccount: acc.id, removedTransactions: removed });
});

/* ---------------- SMS parser ---------------- */
app.post('/api/parse-sms', (req, res) => {
  const result = parseSms(req.body?.sms);
  if (!result.ok) return bad(res, result.error, 422);
  res.json(result);
});

/* ---------------- Transactions CRUD ---------------- */
app.post('/api/transactions', (req, res) => {
  const b = req.body || {};
  const amount = Number(b.amount);
  if (!(amount > 0)) return bad(res, 'Amount must be greater than 0.');
  if (!['debit', 'credit'].includes(b.type)) return bad(res, 'Type must be debit or credit.');
  const date = /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : todayIso();
  const narration = String(b.narration || b.merchant || '').trim();
  if (!narration) return bad(res, 'Add a merchant or description.');
  const source = ['sms', 'manual'].includes(b.source) ? b.source : 'manual';
  const t = enrich({ date, narration, amount, type: b.type, reference: b.reference || '', source, accountId: b.accountId || source, accountLabel: b.accountLabel || (source === 'sms' ? 'SMS' : 'Manual entry') });
  const s = store.load();
  const settings = getSettings(s);
  if (b.merchant) t.merchant = String(b.merchant).trim().slice(0, 60);
  applyUserRules(t, settings);
  if (categoryNames(settings).includes(b.category)) t.category = b.category;
  if (settings.paymentModes.includes(b.upiApp) || UPI_APPS.includes(b.upiApp)) t.upiApp = b.upiApp;
  if (b.note) t.note = String(b.note).slice(0, 200);
  const { fresh } = dedupe([t], s.transactions);
  if (!fresh.length && !b.force) return res.status(409).json({ ok: false, duplicate: true, error: 'This looks like a transaction you already have. Send force=true to add anyway.' });
  s.transactions.push(t);
  store.save();
  res.status(201).json({ ok: true, transaction: t });
});

app.patch('/api/transactions/:id', (req, res) => {
  const s = store.load();
  const t = s.transactions.find((x) => x.id === req.params.id);
  if (!t) return bad(res, 'Transaction not found.', 404);
  const b = req.body || {};
  const settings = getSettings(s);
  if (b.category !== undefined) { if (!categoryNames(settings).includes(b.category)) return bad(res, 'Unknown category.'); t.category = b.category; }
  if (b.upiApp !== undefined) { if (!settings.paymentModes.includes(b.upiApp) && !UPI_APPS.includes(b.upiApp)) return bad(res, 'Unknown payment mode.'); t.upiApp = b.upiApp; }
  if (b.split !== undefined) t.split = Boolean(b.split);
  if (b.note !== undefined) t.note = String(b.note).slice(0, 200);
  if (b.merchant !== undefined && String(b.merchant).trim()) t.merchant = String(b.merchant).trim().slice(0, 60);
  if (b.amount !== undefined) { const a = Number(b.amount); if (!(a > 0)) return bad(res, 'Amount must be greater than 0.'); t.amount = round2(a); }
  if (b.type !== undefined) { if (!['debit', 'credit'].includes(b.type)) return bad(res, 'Bad type.'); t.type = b.type; }
  if (b.date !== undefined) { if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date)) return bad(res, 'Date must be YYYY-MM-DD.'); t.date = b.date; }
  t.updatedAt = new Date().toISOString();
  store.save();
  res.json({ ok: true, transaction: t });
});

app.delete('/api/transactions/:id', (req, res) => {
  const s = store.load();
  const before = s.transactions.length;
  s.transactions = s.transactions.filter((t) => t.id !== req.params.id);
  if (s.transactions.length === before) return bad(res, 'Transaction not found.', 404);
  store.save();
  res.json({ ok: true });
});

app.put('/api/budgets', (req, res) => {
  const input = req.body?.budgets || req.body || {};
  const s = store.load();
  const next = {};
  const names = categoryNames(getSettings(s));
  for (const [cat, val] of Object.entries(input)) {
    if (!names.includes(cat)) continue;
    const n = Number(val);
    if (n > 0) next[cat] = Math.round(n);
  }
  s.budgets = next;
  store.save();
  res.json({ ok: true, budgets: s.budgets });
});

app.put('/api/settings', (req, res) => {
  const s = store.load();
  try {
    const r = updateSettings(s, req.body || {});
    store.save();
    res.json({ ok: true, ...r });
  } catch (err) { bad(res, err.message); }
});

app.post('/api/reset', (req, res) => {
  const mode = req.body?.mode === 'demo' ? 'demo' : 'clear';
  if (mode === 'demo') store.replace(demoState({ ...store.DEFAULT_BUDGETS }));
  else store.reset();
  const s = store.load();
  res.json({ ok: true, mode, accounts: s.accounts.length, transactions: s.transactions.length });
});

/* ---------------- Landing + SPA ---------------- */
app.get(['/landing', '/landing.html'], (req, res) => res.sendFile(path.join(__dirname, 'landing.html')));

app.use('/api', (req, res) => bad(res, `No API route for ${req.method} ${req.originalUrl}`, 404));

if (fs.existsSync(DIST)) {
  app.use(express.static(DIST, { index: false, maxAge: '1h' }));
  app.get('*', (req, res) => res.sendFile(path.join(DIST, 'index.html')));
} else {
  app.get('/', (req, res) => res.type('html').send('<h2 style="font-family:sans-serif">PaySetu API is running.</h2><p style="font-family:sans-serif">Run <code>npm run build</code> to build the dashboard, or <code>npm run dev</code> for the Vite dev server. Landing page: <a href="/landing">/landing</a></p>'));
}

// Error handler (multer + parser errors)
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 413 : err.name === 'MulterError' ? 400 : 500);
  if (status >= 500) console.error(err);
  res.status(status).json({ ok: false, error: err.code === 'LIMIT_FILE_SIZE' ? 'File is larger than 15 MB.' : err.message || 'Something went wrong.' });
});

store.load();
if (store.isFresh && process.env.PAYSETU_EMPTY !== '1') {
  store.replace(demoState({ ...store.DEFAULT_BUDGETS }));
  console.log('First run: loaded demo dataset (use "Clear Data" in the app to start fresh).');
}
app.listen(PORT, HOST, () => console.log(`PaySetu running on http://${HOST}:${PORT}  (landing: /landing)`));
