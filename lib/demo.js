// Realistic Indian bank transaction generator: demo dataset, sample statements, simulated AA feeds.
import { enrich, BANK_CATALOG, round2 } from './parser.js';

/* deterministic RNG so samples are reproducible */
export function rng(seed = 42) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
const between = (r, a, b) => Math.round((a + r() * (b - a)) / 1) ;
const pad = (n) => String(n).padStart(2, '0');
const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

const HANDLES = ['okicici', 'okaxis', 'oksbi', 'okhdfcbank', 'ybl', 'ibl', 'axl', 'paytm', 'ptsbi', 'axisb', 'apl'];
const IFSC = { hdfc: 'HDFC0000123', sbi: 'SBIN0001234', icici: 'ICIC0000456', axis: 'UTIB0000789', kotak: 'KKBK0000321', yes: 'YESB0000011' };

// [display name in narration, vpa user, min, max, weight, mode]
const POOL = [
  ['SWIGGY', 'swiggy.stores', 180, 720, 9, 'upi'], ['ZOMATO', 'zomato.order', 160, 680, 8, 'upi'],
  ['BLINKIT', 'blinkit.payu', 120, 950, 6, 'upi'], ['ZEPTO', 'zeptomarketplace', 110, 820, 5, 'upi'],
  ['BIGBASKET', 'bigbasket.rzp', 450, 2400, 3, 'upi'], ['UBER INDIA', 'uber.india', 140, 520, 6, 'upi'],
  ['OLACABS', 'olacabs.rzp', 120, 480, 3, 'upi'], ['RAPIDO', 'rapido.bike', 45, 160, 4, 'upi'],
  ['AMAZON PAY IN', null, 299, 3499, 4, 'card'], ['FLIPKART INTERNET', 'flipkart.payu', 349, 4999, 3, 'upi'],
  ['MYNTRA DESIGNS', 'myntra.payu', 599, 2899, 2, 'upi'], ['AVENUE SUPERMARTS DMART', null, 650, 3200, 3, 'card'],
  ['STARBUCKS COFFEE', null, 290, 760, 2, 'card'], ['APOLLO PHARMACY', 'apollopharmacy', 180, 1450, 2, 'upi'],
  ['PHARMEASY', 'pharmeasy.rzp', 260, 1100, 1, 'upi'], ['BOOKMYSHOW', 'bookmyshow.payu', 280, 1200, 1, 'upi'],
  ['PVR INOX', null, 450, 1100, 1, 'card'], ['INDIAN OIL PETROL', null, 500, 2500, 3, 'card'],
  ['IRCTC', 'irctc.payu', 450, 2600, 1, 'upi'], ['CHAAYOS', 'chaayos.rzp', 140, 420, 2, 'upi'],
  ['SHARMA GENERAL STORE', 'q781245603', 60, 640, 6, 'upi'], ['GUPTA SWEETS', 'paytmqr2810050501', 80, 420, 3, 'upi'],
  ['RAHUL SHARMA', 'rahul.sharma', 200, 2500, 3, 'upi'], ['PRIYA VERMA', 'priya.verma92', 150, 1800, 2, 'upi'],
  ['DMRC METRO', 'dmrc.recharge', 200, 500, 2, 'upi'], ['MAKEMYTRIP', 'makemytrip.rzp', 2200, 8900, 0.4, 'upi'],
];

function upiNarr(bankId, name, vpa, ref, dir = 'DR', note = 'Payment from Phone') {
  switch (bankId) {
    case 'sbi': return `${dir === 'DR' ? 'TO TRANSFER' : 'BY TRANSFER'}-UPI/${dir}/${ref}/${name}/${vpa.split('@')[1].toUpperCase().slice(0, 4)}/${vpa}/UPI--`;
    case 'icici': return `UPI/${name}/${vpa}/${note}/${dir === 'DR' ? 'YES BANK LIMITED' : 'HDFC BANK'}/${ref}/`;
    case 'axis': return `UPI/${dir === 'DR' ? 'P2M' : 'P2A'}/${ref}/${name}/${note}/${vpa}`;
    case 'kotak': return `UPI/${name}/${ref}/${note}`;
    default: return `UPI-${name}-${vpa}-${IFSC.hdfc}-${ref}-${note}`;
  }
}
function cardNarr(bankId, name, last4) {
  if (bankId === 'sbi') return `by debit card-SBIPOS${last4}${name}`;
  if (bankId === 'icici') return `VPS/${name}/${last4}/NEW DELHI`;
  return `POS 4${last4}XXXXXX${last4} ${name}`;
}

/**
 * Generate ascending raw rows {date, narration, amount, type, reference, balance}.
 * opts: bankId, from (Date), to (Date), seed, opening, salary (bool), density
 */
export function generateRaw({ bankId = 'hdfc', from, to = new Date(), seed = 7, opening = 60000, salary = true, density = 1.4 }) {
  const r = rng(seed);
  const rows = [];
  const last4 = String(1000 + Math.floor(r() * 8999));
  let ref = 433000000000 + Math.floor(r() * 900000000);
  const nextRef = () => String((ref += 1 + Math.floor(r() * 97)));
  const weights = POOL.reduce((s, p) => s + p[4], 0);
  const pickPool = () => { let x = r() * weights; for (const p of POOL) { x -= p[4]; if (x <= 0) return p; } return POOL[0]; };

  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const end = new Date(to.getFullYear(), to.getMonth(), to.getDate());
  while (d <= end) {
    const date = isoOf(d);
    const day = d.getDate();
    const mon = MON[d.getMonth()];
    const add = (narration, amount, type, reference = nextRef()) => rows.push({ date, narration, amount: round2(amount), type, reference });

    if (salary && day === 1) add(`NEFT CR-ICIC0000104-ACME TECHNOLOGIES PVT LTD-SALARY ${mon} ${d.getFullYear()}-N${nextRef()}`, 85000, 'credit');
    if (salary && day === 5) add(`IMPS-${nextRef()}-RAMESH KUMAR-RENT ${mon}`, 22000, 'debit');
    if (salary && day === 7) add(`ACH D- BSE LTD-SIP ZERODHA COIN-${nextRef()}`, 5000, 'debit');
    if (day === 12) add(upiNarr(bankId, 'NETFLIX', `netflix@${pick(r, HANDLES)}`, nextRef(), 'DR', 'Subscription'), 649, 'debit');
    if (day === 16) add(upiNarr(bankId, 'AIRTEL', `airtelpostpaid@${pick(r, HANDLES)}`, nextRef(), 'DR', 'Bill'), 999, 'debit');
    if (salary && day === 19) add(`BIL/ONL/${nextRef()}/BSES RAJDHANI POWER/ELECTRICITY`, between(r, 1400, 2600), 'debit');
    if (day === 24 && r() < 0.6) add(upiNarr(bankId, 'SPOTIFY', `spotify@${pick(r, HANDLES)}`, nextRef(), 'DR', 'Subscription'), 119, 'debit');
    if (day === 28 && r() < 0.5) add(`ATW-512345XXXXXX${last4}-S1ANDL01-NEW DELHI`, pick(r, [2000, 3000, 5000]), 'debit');

    const n = Math.floor(r() * (density * 2 + 0.6));
    for (let i = 0; i < n; i++) {
      const p = pickPool();
      const amt = between(r, p[2], p[3]);
      if (p[5] === 'card') add(cardNarr(bankId, p[0], last4), amt, 'debit');
      else add(upiNarr(bankId, p[0], `${p[1]}@${pick(r, HANDLES)}`, nextRef(), 'DR', pick(r, ['Payment from Phone', 'Paid via app', 'UPI'])), amt, 'debit');
    }
    if (r() < 0.07) add(upiNarr(bankId, 'AMAZON REFUND', `amazonrefunds@apl`, nextRef(), 'CR', 'Refund'), between(r, 199, 1499), 'credit');
    if (r() < 0.05) add(upiNarr(bankId, 'CRED CASHBACK', `cred.club@axisb`, nextRef(), 'CR', 'Cashback'), between(r, 25, 250), 'credit');
    if (r() < 0.06) add(upiNarr(bankId, pick(r, ['ANKIT JAIN', 'NEHA GUPTA', 'VIKAS SINGH']), `${pick(r, ['ankit.jain', 'neha.g', 'vikas.s91'])}@${pick(r, HANDLES)}`, nextRef(), 'CR', 'Split share'), between(r, 150, 1500), 'credit');
    d.setDate(d.getDate() + 1);
  }

  // Running balance; top up with a self transfer whenever it would dip too low (keeps demo believable)
  const out = [];
  let bal = opening;
  for (const row of rows) {
    if (row.type === 'debit' && bal - row.amount < 2000) {
      bal = round2(bal + 25000);
      out.push({ date: row.date, narration: `IMPS-${nextRef()}-SELF TRANSFER FROM SAVINGS`, amount: 25000, type: 'credit', reference: nextRef(), balance: bal });
    }
    bal = round2(bal + (row.type === 'credit' ? row.amount : -row.amount));
    out.push({ ...row, balance: bal });
  }
  return out;
}

export function generateTxns(opts, account) {
  return generateRaw(opts).map((r) => enrich({ ...r, source: account.source || 'aa', accountId: account.id, accountLabel: account.label }));
}

/* ---------------- Sample statements (CSV text) ---------------- */
const fmt = (n) => (n ? n.toFixed(2) : '');
const fmtIN = (n) => (n ? n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '');
const ddmmyy = (iso) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y.slice(2)}`; };
const ddmmyyyy = (iso) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
const dMonY = (iso) => { const [y, m, d] = iso.split('-'); return `${+d} ${MON[+m - 1][0]}${MON[+m - 1].slice(1).toLowerCase()} ${y}`; };
const q = (s) => `"${String(s).replace(/"/g, '""')}"`;

export function sampleStatement(bankId = 'hdfc') {
  const to = new Date();
  const from = new Date(to.getTime() - 44 * 86400000);
  const seeds = { hdfc: 11, sbi: 23, icici: 37 };
  const rows = generateRaw({ bankId, from, to, seed: seeds[bankId] || 5, opening: 48250.75, salary: bankId === 'hdfc', density: 1.2 });
  const L = [];
  if (bankId === 'sbi') {
    L.push('Account Name       :,Mr. DEEPAK SHARMA', 'Address            :,"H NO 12, SECTOR 9, ROHINI, DELHI"', 'Date               :,' + dMonY(isoOf(to)),
      'Account Number     :,_00000032145678901', 'Account Description:,SAVINGS ACCOUNT', 'Branch             :,ROHINI SECTOR 9', 'IFS Code           :,SBIN0001234',
      `Balance as on ${dMonY(isoOf(from))} :,"48,250.75"`, '', `Start Date         :,${dMonY(isoOf(from))}`, `End Date           :,${dMonY(isoOf(to))}`, '');
    L.push('Txn Date,Value Date,Description,Ref No./Cheque No.,Debit,Credit,Balance');
    for (const r of rows) L.push([dMonY(r.date), dMonY(r.date), q(r.narration), q(r.reference), q(r.type === 'debit' ? fmtIN(r.amount) : ' '), q(r.type === 'credit' ? fmtIN(r.amount) : ' '), q(fmtIN(r.balance))].join(','));
    L.push('', '**This is a computer generated statement and does not require a signature');
  } else if (bankId === 'icici') {
    L.push('DETAILED STATEMENT', '', 'Transactions List - DEEPAK SHARMA (INR) - 0034XXXX5678', 'Transaction Date from,' + ddmmyyyy(isoOf(from)) + ',to,' + ddmmyyyy(isoOf(to)), 'ICICI Bank Ltd', '');
    L.push('S No.,Value Date,Transaction Date,Cheque Number,Transaction Remarks,Withdrawal Amount (INR ),Deposit Amount (INR ),Balance (INR )');
    rows.forEach((r, i) => L.push([i + 1, ddmmyyyy(r.date), ddmmyyyy(r.date), '-', q(r.narration), fmt(r.type === 'debit' ? r.amount : 0) || '0.00', fmt(r.type === 'credit' ? r.amount : 0) || '0.00', fmt(r.balance)].join(',')));
    L.push('', 'Legends Used in Account Statement', 'UPI - Unified Payments Interface');
  } else {
    L.push('HDFC BANK Ltd.,,,,,,Page No .: 1', 'MR DEEPAK SHARMA,,,,,,Account Branch : ROHINI', 'H NO 12 SECTOR 9,,,,,,Account No : 50100123456789', `ROHINI DELHI 110085,,,,,,A/C Open Date : 12/04/2019`,
      `Statement From : ${ddmmyyyy(isoOf(from))} To : ${ddmmyyyy(isoOf(to))},,,,,,RTGS/NEFT IFSC : HDFC0000123`, '');
    L.push('Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance');
    for (const r of rows) L.push([ddmmyy(r.date), q(r.narration), q('0000' + r.reference.slice(-12)), ddmmyy(r.date), r.type === 'debit' ? fmt(r.amount) : '', r.type === 'credit' ? fmt(r.amount) : '', fmt(r.balance)].join(','));
    L.push('', 'STATEMENT SUMMARY  :-', 'Opening Balance,Dr Count,Cr Count,Debits,Credits,Closing Bal', '48250.75,,,,,');
  }
  return { filename: `${bankId.toUpperCase()}_Sample_Statement_${isoOf(to)}.csv`, csv: L.join('\r\n') + '\r\n', count: rows.length };
}

/* ---------------- Demo dataset ---------------- */
export function demoState(budgets) {
  const now = new Date();
  const from = new Date(now.getTime() - 89 * 86400000);
  const linkedAt = new Date(now.getTime() - 20 * 86400000).toISOString();
  const expiry = new Date(now.getTime() + 345 * 86400000).toISOString();
  const mk = (bankId, aa, mask, seed, opening, salary, density) => {
    const bank = BANK_CATALOG.find((b) => b.id === bankId);
    const acc = { id: `aa-${bankId}-${mask}`, bankId, bankName: bank.name, label: `${bank.short} ••${mask}`, maskedNumber: `XXXX XXXX ${mask}`, accountType: 'Savings', aaProvider: aa, consentId: `demo-consent-${bankId}`, consentExpiry: expiry, linkedAt, lastSynced: now.toISOString(), source: 'aa' };
    const txns = generateTxns({ bankId, from, to: now, seed, opening, salary, density }, acc);
    acc.balance = txns.length ? txns[txns.length - 1].balance : opening;
    return { acc, txns };
  };
  const a = mk('hdfc', 'Finvu', '4521', 101, 52000, true, 1.3);
  const b = mk('sbi', 'Setu', '7788', 202, 31000, false, 0.6);
  const stmt = generateRaw({ bankId: 'icici', from: new Date(now.getTime() - 59 * 86400000), to: now, seed: 303, opening: 18000, salary: false, density: 0.5 })
    .map((r) => enrich({ ...r, source: 'upload', accountId: 'stmt-icici', accountLabel: 'ICICI Bank (Statement)' }));
  const sms = [
    enrich({ date: isoOf(now), narration: 'UPI-CHAI POINT-chaipoint@ybl-sms', amount: 60, type: 'debit', source: 'sms', accountId: 'sms', accountLabel: 'SMS / Manual' }),
  ];
  const txns = [...a.txns, ...b.txns, ...stmt, ...sms];
  // Flag a couple of shared expenses so the Split toggle shows up in the demo
  txns.filter((t) => /Zomato|Swiggy/.test(t.merchant) && t.amount > 550).slice(0, 3).forEach((t) => { t.split = true; t.note = 'Split with flatmates'; });
  return { accounts: [a.acc, b.acc], transactions: txns, budgets, consents: {}, meta: { demo: true, loadedAt: now.toISOString() } };
}
