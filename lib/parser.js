// PaySetu statement parser + UPI app detector + merchant cleaner + auto-categorizer.
// Handles CSV / XLSX / XLS / PDF / TXT statements from Indian banks (HDFC, SBI, ICICI, Axis, Kotak and similar).
// Runs both in Node (server.js) and in the browser (static GitHub Pages build).
import { parse as parseCsv } from 'csv-parse/sync';
import * as XLSX from 'xlsx';

const uuid = () => (globalThis.crypto && globalThis.crypto.randomUUID
  ? globalThis.crypto.randomUUID()
  : 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10));

export const CATEGORIES = [
  'Food & Dining', 'Travel & Commute', 'Shopping', 'Bills & Utilities', 'Entertainment',
  'Health & Wellness', 'Investments', 'Rent & Housing', 'Peer & UPI Transfers',
  'Salary & Income', 'Refunds & Cashback', 'Others',
];

export const UPI_APPS = ['Google Pay', 'PhonePe', 'Paytm', 'CRED', 'Amazon Pay', 'BHIM / Other UPI', 'Card/POS', 'Bank Transfer', 'ATM Cash', 'Other'];

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };

const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;

function validDate(y, m, d) {
  if (y < 1990 || y > 2100 || m < 0 || m > 11 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m, d));
  return dt.getUTCMonth() === m ? iso(y, m, d) : null;
}

const fullYear = (y) => (y < 100 ? 2000 + y : y);

/** Parse Indian bank dates (day first) into YYYY-MM-DD. Returns null when the cell is not a date. */
export function parseDate(v) {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date && !isNaN(v)) {
    // xlsx gives local-midnight dates; add 12h to dodge timezone rollbacks
    const t = new Date(v.getTime() + 12 * 3600 * 1000);
    return iso(t.getFullYear(), t.getMonth(), t.getDate());
  }
  if (typeof v === 'number') {
    if (v > 20000 && v < 80000) { // Excel serial date
      const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
      return iso(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    }
    return null;
  }
  const s = String(v).trim().replace(/\s+/g, ' ');
  let m;
  // 2026-11-05 or 2026/11/05 (optionally with time)
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/))) return validDate(+m[1], +m[2] - 1, +m[3]);
  // 05/11/2026, 05-11-26, 05.11.2026 (day first) with optional time
  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?:[ ,T].*)?$/))) return validDate(fullYear(+m[3]), +m[2] - 1, +m[1]);
  // 05-Nov-2026, 5 Nov 2026, 05 Nov 26, 05-NOV-26
  if ((m = s.match(/^(\d{1,2})[-/ ]([A-Za-z]{3,9})[-/ ,]+(\d{2}|\d{4})(?:[ ,T].*)?$/))) {
    const mo = MONTHS[m[2].toLowerCase().slice(0, 4)] ?? MONTHS[m[2].toLowerCase().slice(0, 3)];
    return mo === undefined ? null : validDate(fullYear(+m[3]), mo, +m[1]);
  }
  // Nov 05, 2026
  if ((m = s.match(/^([A-Za-z]{3,9}) (\d{1,2}),? (\d{4})$/))) {
    const mo = MONTHS[m[1].toLowerCase().slice(0, 3)];
    return mo === undefined ? null : validDate(+m[3], mo, +m[2]);
  }
  return null;
}

/** Parse "1,23,456.78", "₹ 500", "500.00 Cr", "(250.00)" → { value, sign } where sign is 'cr' | 'dr' | null. */
export function parseAmount(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return isFinite(v) ? { value: Math.abs(v), sign: v < 0 ? 'dr' : null, raw: v } : null;
  let s = String(v).trim();
  if (!s || /^[-–—]+$/.test(s)) return null;
  let sign = null;
  if (/\bcr\.?$/i.test(s) || /^cr\b/i.test(s)) sign = 'cr';
  if (/\bdr\.?$/i.test(s) || /^dr\b/i.test(s)) sign = 'dr';
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s.replace(/^(₹|rs\.?|inr)\s*/i, ''));
  s = s.replace(/₹|rs\.?|inr|cr\.?|dr\.?|[(),\s]/gi, '');
  if (!/^-?\d*\.?\d+$/.test(s)) return null;
  const value = Math.abs(parseFloat(s));
  if (!isFinite(value)) return null;
  if (neg && !sign) sign = 'dr';
  return { value, sign, raw: neg ? -value : value };
}

export const round2 = (n) => Math.round(n * 100) / 100;

/* ------------------------------------------------------------------ */
/* UPI app / payment mode detection                                    */
/* ------------------------------------------------------------------ */
const HANDLE_APPS = [
  [/^ok(icici|axis|sbi|hdfcbank)$/, 'Google Pay'],
  [/^(ybl|ibl|axl)$/, 'PhonePe'],
  [/^(paytm|ptsbi|pthdfc|ptaxis|ptyes)$/, 'Paytm'],
  [/^axisb$/, 'CRED'],
  [/^(apl|yapl|rapl)$/, 'Amazon Pay'],
];

export function extractVpa(text) {
  const m = String(text || '').match(/([a-z0-9][a-z0-9._]{1,60})@([a-z]{2,20})/i);
  return m ? { vpa: m[0].toLowerCase(), user: m[1].toLowerCase(), handle: m[2].toLowerCase() } : null;
}

/** Returns { upiApp, mode } where mode is UPI | Card | ATM | Transfer | Other. */
export function detectUpiApp(narration) {
  const n = String(narration || '');
  const u = n.toUpperCase();
  const vpa = extractVpa(n);
  if (vpa) {
    for (const [re, app] of HANDLE_APPS) if (re.test(vpa.handle)) return { upiApp: app, mode: 'UPI', vpa: vpa.vpa };
  }
  if (/GOOGLE ?PAY|\bGPAY\b/.test(u)) return { upiApp: 'Google Pay', mode: 'UPI', vpa: vpa?.vpa };
  if (/PHONE ?PE/.test(u)) return { upiApp: 'PhonePe', mode: 'UPI', vpa: vpa?.vpa };
  if (/PAYTM/.test(u)) return { upiApp: 'Paytm', mode: 'UPI', vpa: vpa?.vpa };
  if (/\bCRED\b/.test(u)) return { upiApp: 'CRED', mode: 'UPI', vpa: vpa?.vpa };
  if (/AMAZON ?PAY/.test(u) && /UPI/.test(u)) return { upiApp: 'Amazon Pay', mode: 'UPI', vpa: vpa?.vpa };
  if (/\bATM\b|\bATW\b|\bNWD\b|\bAWD\b|CASH ?WDL|CASH WITHDRAWAL/.test(u)) return { upiApp: 'ATM Cash', mode: 'ATM' };
  if (/\bUPI\b|\bBHIM\b/.test(u) || vpa) return { upiApp: 'BHIM / Other UPI', mode: 'UPI', vpa: vpa?.vpa };
  if (/\bPOS\b|\bVPS\b|\bIPS\b|\bPCD\b|ECOM|DEBIT ?CARD|CREDIT ?CARD|\bME DC\b|\bCARD\b|\bVISA\b|MASTERCARD|RUPAY/.test(u)) return { upiApp: 'Card/POS', mode: 'Card' };
  if (/\bNEFT\b|\bIMPS\b|\bRTGS\b|\bMMT\b|\bINB\b|\bTRF\b|TRANSFER|\bACH\b|\bNACH\b|\bECS\b|\bBIL\b|NET ?BANKING|\bSI\b/.test(u)) return { upiApp: 'Bank Transfer', mode: 'Transfer' };
  return { upiApp: 'Other', mode: 'Other' };
}

/* ------------------------------------------------------------------ */
/* Merchant knowledge base: keyword → pretty name + category           */
/* ------------------------------------------------------------------ */
const KNOWN = [
  // Food & Dining (incl. groceries / quick commerce)
  ['swiggy', 'Swiggy', 'Food & Dining'], ['zomato', 'Zomato', 'Food & Dining'], ['blinkit', 'Blinkit', 'Food & Dining'],
  ['zepto', 'Zepto', 'Food & Dining'], ['bigbasket', 'BigBasket', 'Food & Dining'], ['bbnow', 'BigBasket', 'Food & Dining'],
  ['instamart', 'Swiggy Instamart', 'Food & Dining'], ['dominos', "Domino's", 'Food & Dining'], ['jubilant', "Domino's", 'Food & Dining'],
  ['mcdonald', "McDonald's", 'Food & Dining'], ['kfc', 'KFC', 'Food & Dining'], ['starbucks', 'Starbucks', 'Food & Dining'],
  ['haldiram', 'Haldiram\'s', 'Food & Dining'], ['chaayos', 'Chaayos', 'Food & Dining'], ['dmart', 'DMart', 'Food & Dining'],
  ['avenue supermarts', 'DMart', 'Food & Dining'], ['burger king', 'Burger King', 'Food & Dining'], ['pizza hut', 'Pizza Hut', 'Food & Dining'],
  ['eatsure', 'EatSure', 'Food & Dining'], ['country delight', 'Country Delight', 'Food & Dining'], ['milkbasket', 'Milkbasket', 'Food & Dining'],
  // Travel
  ['uber', 'Uber', 'Travel & Commute'], ['olacabs', 'Ola', 'Travel & Commute'], ['ani technologies', 'Ola', 'Travel & Commute'],
  ['rapido', 'Rapido', 'Travel & Commute'], ['irctc', 'IRCTC', 'Travel & Commute'], ['makemytrip', 'MakeMyTrip', 'Travel & Commute'],
  ['goibibo', 'Goibibo', 'Travel & Commute'], ['indigo', 'IndiGo', 'Travel & Commute'], ['interglobe', 'IndiGo', 'Travel & Commute'],
  ['air india', 'Air India', 'Travel & Commute'], ['spicejet', 'SpiceJet', 'Travel & Commute'], ['redbus', 'redBus', 'Travel & Commute'],
  ['dmrc', 'Delhi Metro', 'Travel & Commute'], ['metro', 'Metro', 'Travel & Commute'], ['fastag', 'FASTag', 'Travel & Commute'],
  ['indian oil', 'Indian Oil', 'Travel & Commute'], ['iocl', 'Indian Oil', 'Travel & Commute'], ['hpcl', 'HP Petrol', 'Travel & Commute'],
  ['bpcl', 'Bharat Petroleum', 'Travel & Commute'], ['petrol', 'Petrol Pump', 'Travel & Commute'], ['fuel', 'Fuel', 'Travel & Commute'],
  ['cleartrip', 'Cleartrip', 'Travel & Commute'], ['yatra', 'Yatra', 'Travel & Commute'], ['ixigo', 'ixigo', 'Travel & Commute'],
  // Shopping
  ['amazon', 'Amazon', 'Shopping'], ['amzn', 'Amazon', 'Shopping'], ['flipkart', 'Flipkart', 'Shopping'], ['myntra', 'Myntra', 'Shopping'],
  ['ajio', 'AJIO', 'Shopping'], ['nykaa', 'Nykaa', 'Shopping'], ['meesho', 'Meesho', 'Shopping'], ['tatacliq', 'Tata CLiQ', 'Shopping'],
  ['croma', 'Croma', 'Shopping'], ['reliance digital', 'Reliance Digital', 'Shopping'], ['reliance retail', 'Reliance Retail', 'Shopping'],
  ['decathlon', 'Decathlon', 'Shopping'], ['ikea', 'IKEA', 'Shopping'], ['lenskart', 'Lenskart', 'Shopping'], ['westside', 'Westside', 'Shopping'],
  ['trends', 'Reliance Trends', 'Shopping'], ['zara', 'Zara', 'Shopping'], ['h&m', 'H&M', 'Shopping'], ['firstcry', 'FirstCry', 'Shopping'],
  // Bills & Utilities
  ['airtel', 'Airtel', 'Bills & Utilities'], ['jio', 'Jio', 'Bills & Utilities'], ['vodafone', 'Vi', 'Bills & Utilities'],
  ['bsnl', 'BSNL', 'Bills & Utilities'], ['bses', 'BSES', 'Bills & Utilities'], ['tata power', 'Tata Power', 'Bills & Utilities'],
  ['tatapower', 'Tata Power', 'Bills & Utilities'], ['bescom', 'BESCOM', 'Bills & Utilities'], ['msedcl', 'MSEDCL', 'Bills & Utilities'],
  ['adani electricity', 'Adani Electricity', 'Bills & Utilities'], ['electricity', 'Electricity Bill', 'Bills & Utilities'],
  ['act fibernet', 'ACT Fibernet', 'Bills & Utilities'], ['hathway', 'Hathway', 'Bills & Utilities'], ['tata play', 'Tata Play', 'Bills & Utilities'],
  ['indane', 'Indane Gas', 'Bills & Utilities'], ['bharatgas', 'Bharat Gas', 'Bills & Utilities'], ['igl', 'IGL', 'Bills & Utilities'],
  ['mahanagar gas', 'Mahanagar Gas', 'Bills & Utilities'], ['broadband', 'Broadband', 'Bills & Utilities'], ['recharge', 'Mobile Recharge', 'Bills & Utilities'],
  ['bbps', 'Bill Payment', 'Bills & Utilities'], ['billdesk', 'BillDesk', 'Bills & Utilities'], ['insurance', 'Insurance', 'Bills & Utilities'],
  ['credit card', 'Credit Card Bill', 'Bills & Utilities'],
  // Entertainment
  ['netflix', 'Netflix', 'Entertainment'], ['hotstar', 'Disney+ Hotstar', 'Entertainment'], ['jiocinema', 'JioCinema', 'Entertainment'],
  ['spotify', 'Spotify', 'Entertainment'], ['bookmyshow', 'BookMyShow', 'Entertainment'], ['bigtree', 'BookMyShow', 'Entertainment'],
  ['pvr', 'PVR INOX', 'Entertainment'], ['inox', 'PVR INOX', 'Entertainment'], ['youtube', 'YouTube Premium', 'Entertainment'],
  ['sonyliv', 'SonyLIV', 'Entertainment'], ['zee5', 'ZEE5', 'Entertainment'], ['prime video', 'Prime Video', 'Entertainment'],
  ['steam', 'Steam', 'Entertainment'], ['dream11', 'Dream11', 'Entertainment'],
  // Health
  ['apollo', 'Apollo', 'Health & Wellness'], ['pharmeasy', 'PharmEasy', 'Health & Wellness'], ['1mg', 'Tata 1mg', 'Health & Wellness'],
  ['netmeds', 'Netmeds', 'Health & Wellness'], ['medplus', 'MedPlus', 'Health & Wellness'], ['practo', 'Practo', 'Health & Wellness'],
  ['cult', 'cult.fit', 'Health & Wellness'], ['curefit', 'cult.fit', 'Health & Wellness'], ['hospital', 'Hospital', 'Health & Wellness'],
  ['clinic', 'Clinic', 'Health & Wellness'], ['pharmacy', 'Pharmacy', 'Health & Wellness'], ['chemist', 'Chemist', 'Health & Wellness'],
  ['diagnostic', 'Diagnostics', 'Health & Wellness'], ['lal path', 'Dr Lal PathLabs', 'Health & Wellness'], ['healthkart', 'HealthKart', 'Health & Wellness'],
  ['gym', 'Gym', 'Health & Wellness'],
  // Investments
  ['zerodha', 'Zerodha', 'Investments'], ['groww', 'Groww', 'Investments'], ['upstox', 'Upstox', 'Investments'],
  ['kuvera', 'Kuvera', 'Investments'], ['indmoney', 'INDmoney', 'Investments'], ['angel one', 'Angel One', 'Investments'],
  ['mutual fund', 'Mutual Fund SIP', 'Investments'], ['sip', 'Mutual Fund SIP', 'Investments'], ['nps', 'NPS', 'Investments'],
  ['ppf', 'PPF', 'Investments'], ['lic', 'LIC', 'Investments'], ['iccl', 'Indian Clearing Corp', 'Investments'],
  ['nse clearing', 'NSE Clearing', 'Investments'], ['bse ltd', 'BSE', 'Investments'], ['cams', 'CAMS (Mutual Fund)', 'Investments'],
  ['kfintech', 'KFintech (Mutual Fund)', 'Investments'], ['smallcase', 'smallcase', 'Investments'], ['recurring deposit', 'Recurring Deposit', 'Investments'],
  ['fixed deposit', 'Fixed Deposit', 'Investments'],
  // Rent & Housing
  ['nobroker', 'NoBroker', 'Rent & Housing'], ['rent', 'House Rent', 'Rent & Housing'], ['maintenance', 'Society Maintenance', 'Rent & Housing'],
  ['society', 'Society Maintenance', 'Rent & Housing'], ['housing.com', 'Housing.com', 'Rent & Housing'], ['landlord', 'House Rent', 'Rent & Housing'],
  ['magicbricks', 'MagicBricks', 'Rent & Housing'],
];

const STOP = new Set([
  'UPI', 'DR', 'CR', 'P2M', 'P2A', 'P2P', 'PAYMENT', 'PAY', 'PAYMENT FROM PHONE', 'PAYMENT FROM PHONEPE', 'TO TRANSFER', 'BY TRANSFER',
  'TRANSFER', 'TRF', 'NA', 'NULL', 'SENT USING PAYTM UPI', 'SENT USING PAYTM', 'UPI INTENT', 'COLLECT', 'COLLECT REQUEST', 'PAID VIA', 'NEFT', 'IMPS',
  'RTGS', 'NEFT CR', 'NEFT DR', 'IMPS CR', 'IMPS DR', 'MMT', 'INB', 'POS', 'ECOM', 'ME DC', 'VPS', 'IPS', 'PCD', 'ACH', 'ACH D', 'ACH C', 'NACH',
  'ECS', 'BIL', 'ONL', 'REF', 'REMARKS', 'OK', 'YES', 'NO', 'PAYMENT ON CRED', 'PAY TO', 'ORDER', 'UPI PAYMENT', 'MOB', 'MOBILE', 'WWW',
  'YESB', 'ICIC', 'HDFC', 'SBIN', 'UTIB', 'KKBK', 'PUNB', 'BARB', 'IDFB', 'INDB', 'CNRB', 'UBIN', 'AIRP', 'PYTM', 'FDRL',
  'HDFC BANK', 'ICICI BANK', 'STATE BANK OF INDIA', 'AXIS BANK', 'KOTAK MAHINDRA BANK', 'YES BANK', 'PAYTM PAYMENTS BANK', 'AIRTEL PAYMENTS BANK',
  'IDFC FIRST BANK', 'INDUSIND BANK', 'PUNJAB NATIONAL BANK', 'BANK OF BARODA', 'FEDERAL BANK', 'CANARA BANK', 'UNION BANK OF INDIA',
  'SBI', 'ICICI', 'AXIS', 'KOTAK', 'PAYTM', 'PHONEPE', 'GPAY', 'GOOGLE PAY', 'BHIM', 'CRED', 'INR', 'RS',
]);

const titleCase = (s) => s.toLowerCase().replace(/(^|[\s&.(/-])([a-z])/g, (m, a, b) => a + b.toUpperCase());

function tidyName(s) {
  let t = String(s || '')
    .replace(/\b(pvt|private|ltd|limited|llp|inc)\b\.?/gi, ' ')
    .replace(/\s+(india|internet|online)\s*$/i, ' ')
    .replace(/[_*#]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!t) t = String(s || '').trim();
  if (t.length > 32) t = t.slice(0, 32).trim();
  return /[a-z]/.test(t) && /[A-Z]/.test(t) ? t : titleCase(t);
}

function knownMerchant(text) {
  const low = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9&.@ ]+/g, ' ') + ' ';
  for (const [kw, name, cat] of KNOWN) {
    const short = kw.length <= 4;
    if (short ? new RegExp(`[ .@]${kw.replace(/[.&]/g, '\\$&')}[ .@0-9]`).test(low) : low.includes(kw)) return { name, category: cat };
  }
  return null;
}

/** Turn a messy bank narration into a readable merchant / counterparty name. */
export function cleanMerchant(narration) {
  const raw = String(narration || '').trim();
  if (!raw) return 'Unknown';
  const u = raw.toUpperCase();

  const known = knownMerchant(raw);
  if (known) return known.name;

  if (/\bATM\b|\bATW\b|\bNWD\b|\bAWD\b|CASH ?WDL|CASH WITHDRAWAL/.test(u)) return 'ATM Cash Withdrawal';
  if (/SALARY|\bSAL\b|PAYROLL/.test(u)) {
    const emp = raw.match(/(?:NEFT|IMPS|RTGS)[^A-Za-z]*(?:CR)?[-/ ]+[A-Z]{4}0[A-Z0-9]{6}[-/ ]+([^-/]+)/i);
    if (emp) return `${tidyName(emp[1])} (Salary)`;
    const before = raw.split(/salary|\bsal\b|payroll/i)[0].replace(/\b(neft|imps|rtgs|cr|by|from|credited|with|inr|rs)\b|[^A-Za-z& ]/gi, ' ').trim();
    return before.length >= 3 ? `${tidyName(before)} (Salary)` : 'Salary Credit';
  }
  if (/\bINT\.?\s?(PD|CREDIT|CR)\b|INTEREST/.test(u)) return 'Interest Credit';
  if (/CASHBACK/.test(u)) return 'Cashback';
  if (/REFUND|REVERSAL|\bREV\b/.test(u)) {
    const k = knownMerchant(raw.replace(/refund|reversal/gi, ''));
    return k ? `${k.name} Refund` : 'Refund';
  }

  const tokens = raw
    .split(/[\/|\\]|\s-\s|-(?=[A-Za-z0-9])|:/)
    .map((t) => t.trim().replace(/^[-.\s]+|[-.\s]+$/g, ''))
    .filter(Boolean);

  for (const t of tokens) {
    const T = t.toUpperCase();
    if (STOP.has(T)) continue;
    if (t.includes('@')) continue; // VPA, handled below
    if (/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(t)) continue; // IFSC
    if (/^[\dX*\s]{4,}$/i.test(t)) continue; // refs, masked cards
    if (/^\d/.test(t) && /\d{5,}/.test(t)) continue;
    if (!/[A-Za-z]{3,}/.test(t)) continue;
    if (/^(UPI|NEFT|IMPS|RTGS|POS|ECOM)\b/i.test(t) && t.split(/\s+/).length <= 2) continue;
    const cleaned = t.replace(/^(UPI|NEFT|IMPS|RTGS|POS|ECOM|TO|BY|TRF TO|TRF FROM|PAID TO|RECEIVED FROM)\s+/i, '').replace(/\b\d{6,}\b/g, '').trim();
    if (cleaned.length >= 3 && !STOP.has(cleaned.toUpperCase())) return tidyName(cleaned);
  }

  const vpa = extractVpa(raw);
  if (vpa) {
    const user = vpa.user.replace(/[._-]+/g, ' ').replace(/\d{6,}/g, '').trim();
    if (/^\d+$/.test(vpa.user) || !user) return `UPI ${vpa.vpa}`;
    return tidyName(user);
  }
  return tidyName(raw.replace(/\b\d{6,}\b/g, '').slice(0, 32)) || 'Unknown';
}

/** Auto-categorize a transaction from its narration, cleaned merchant, direction and mode. */
export function categorize({ narration = '', merchant = '', type = 'debit', mode = 'Other' }) {
  const text = `${narration} ${merchant}`;
  const u = text.toUpperCase();
  if (type === 'credit') {
    if (/REFUND|REVERSAL|\bREV\b|CASHBACK|CASH BACK|REWARD/.test(u)) return 'Refunds & Cashback';
    if (/SALARY|\bSAL\b|PAYROLL|BONUS|STIPEND|INTEREST|\bINT\.?\s?(PD|CR)|DIVIDEND|\bDIV\b/.test(u)) return 'Salary & Income';
    const k = knownMerchant(text);
    if (k && k.category === 'Investments') return 'Investments'; // redemptions
    if (/\bNEFT\b|\bRTGS\b|\bACH\b|\bNACH\b/.test(u)) return 'Salary & Income';
    return 'Peer & UPI Transfers';
  }
  if (/REFUND|REVERSAL/.test(u)) return 'Refunds & Cashback';
  const k = knownMerchant(text);
  if (k) return k.category;
  if (/GENERAL STORE|KIRANA|PROVISION|RESTAURANT|CAFE|\bFOOD|DHABA|BAKERY|SWEETS|KITCHEN|BIRYANI|GROCER|KIRANA|SUPERMARKET|FRESH|DAIRY|MILK/.test(u)) return 'Food & Dining';
  if (/\bCAB\b|TAXI|TRAVEL|AIRLINE|RAILWAY|PARKING|TOLL/.test(u)) return 'Travel & Commute';
  if (/\bMART\b|FASHION|APPAREL|ELECTRONICS|FOOTWEAR|JEWEL|MALL|STORE/.test(u)) return 'Shopping';
  if (/\bBILL\b|EMI|LOAN|PREMIUM|\bDTH\b|WATER|GAS/.test(u)) return 'Bills & Utilities';
  if (/MEDIC|HEALTH|DOCTOR|\bDR\.? [A-Z]/.test(u)) return 'Health & Wellness';
  if (mode === 'ATM') return 'Others';
  if (mode === 'UPI' || mode === 'Transfer') return 'Peer & UPI Transfers';
  return 'Others';
}

/** Build a normalized transaction from raw fields. */
export function enrich({ date, narration, amount, type, reference = '', balance = null, source = 'upload', accountId = null, accountLabel = null }) {
  const { upiApp, mode, vpa } = detectUpiApp(narration);
  const merchant = cleanMerchant(narration);
  const category = categorize({ narration, merchant, type, mode });
  return {
    id: uuid(),
    date,
    merchant,
    narration: String(narration || '').trim(),
    amount: round2(amount),
    type,
    category,
    upiApp,
    mode,
    vpa: vpa || null,
    reference: String(reference || '').trim(),
    balance: balance === null || balance === undefined ? null : round2(balance),
    accountId,
    accountLabel,
    source,
    split: false,
    note: '',
    createdAt: new Date().toISOString(),
  };
}

/* ------------------------------------------------------------------ */
/* Deduplication                                                       */
/* ------------------------------------------------------------------ */
const normNarr = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 96);

export function dedupeKeys(t) {
  const base = `${t.date}|${round2(t.amount).toFixed(2)}|${t.type}`;
  const keys = [`${base}|n:${normNarr(t.narration)}`];
  const ref = String(t.reference || '').replace(/\D/g, '');
  if (ref.length >= 6 && !/^0+$/.test(ref)) keys.push(`${base}|r:${ref}`);
  return keys;
}

/** Split incoming into { fresh, duplicates } against existing records and within the batch itself. */
export function dedupe(incoming, existing) {
  const seen = new Set();
  for (const t of existing) for (const k of dedupeKeys(t)) seen.add(k);
  const fresh = [];
  const duplicates = [];
  for (const t of incoming) {
    const keys = dedupeKeys(t);
    if (keys.some((k) => seen.has(k))) duplicates.push(t);
    else { fresh.push(t); keys.forEach((k) => seen.add(k)); }
  }
  return { fresh, duplicates };
}

/* ------------------------------------------------------------------ */
/* File → rows                                                         */
/* ------------------------------------------------------------------ */
function csvRows(text) {
  const clean = text.replace(/^﻿/, '');
  let best = null;
  for (const delimiter of [',', ';', '\t', '|']) {
    try {
      const rows = parseCsv(clean, { delimiter, relax_column_count: true, relax_quotes: true, skip_empty_lines: true, trim: true, bom: true });
      const wide = rows.filter((r) => r.length >= 3).length;
      if (!best || wide > best.wide) best = { rows, wide };
    } catch { /* try next delimiter */ }
  }
  return best ? best.rows : [];
}

function sheetRows(buffer) {
  const wb = XLSX.read(buffer, { type: 'array', cellDates: true });
  let best = [];
  for (const name of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '', blankrows: false });
    if (rows.length > best.length) best = rows;
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Header detection for tabular statements                             */
/* ------------------------------------------------------------------ */
const COL_RULES = [
  ['type', /^(dr\s*\/\s*cr|cr\s*\/\s*dr|dr\s*cr|type|txn type|transaction type|debit\s*\/\s*credit)\.?$/],
  ['balance', /balance|bal\.?\s*\(|^bal$/],
  ['debit', /withdrawal|debit|^dr\.?$|dr amount|amount dr|paid out|money out/],
  ['credit', /deposit|credit|^cr\.?$|cr amount|amount cr|paid in|money in/],
  ['amount', /amount|^amt\.?$|txn amt|transaction amt/],
  ['reference', /ref|chq|cheque|utr|instrument/],
  ['narration', /narration|description|particulars|remarks|details|transaction details|^txn desc/],
  ['date', /date|^dt\.?$|value dt|txn dt|tran dt/],
];

function classifyHeader(cell) {
  const h = String(cell ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!h || h.length > 45) return null;
  for (const [role, re] of COL_RULES) if (re.test(h)) return role;
  return null;
}

function detectHeader(rows) {
  const limit = Math.min(rows.length, 60);
  for (let i = 0; i < limit; i++) {
    const row = rows[i] || [];
    const cols = {};
    const dateCols = [];
    row.forEach((cell, idx) => {
      const role = classifyHeader(cell);
      if (!role) return;
      if (role === 'date') dateCols.push({ idx, h: String(cell).toLowerCase() });
      else if (cols[role] === undefined) cols[role] = idx;
    });
    if (dateCols.length) {
      // Prefer transaction/posting date over value date
      const pref = dateCols.find((d) => /txn|tran|transaction|posting|^date$/.test(d.h.trim())) || dateCols.find((d) => !/value/.test(d.h)) || dateCols[0];
      cols.date = pref.idx;
    }
    const hasMoney = cols.debit !== undefined || cols.credit !== undefined || cols.amount !== undefined;
    if (cols.date !== undefined && cols.narration !== undefined && hasMoney) return { index: i, cols };
  }
  return null;
}

function rowsToTxns(rows, header) {
  const { cols } = header;
  const out = [];
  let skipped = 0;
  for (let i = header.index + 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const date = parseDate(r[cols.date]);
    if (!date) { if (r.some((c) => String(c).trim())) skipped++; continue; }
    const narration = String(r[cols.narration] ?? '').replace(/\s+/g, ' ').trim();
    let amount = null;
    let type = null;
    const dr = cols.debit !== undefined ? parseAmount(r[cols.debit]) : null;
    const cr = cols.credit !== undefined ? parseAmount(r[cols.credit]) : null;
    if (dr && dr.value > 0) { amount = dr.value; type = 'debit'; }
    else if (cr && cr.value > 0) { amount = cr.value; type = 'credit'; }
    else if (cols.amount !== undefined) {
      const a = parseAmount(r[cols.amount]);
      if (a && a.value > 0) {
        amount = a.value;
        const t = cols.type !== undefined ? String(r[cols.type] ?? '').trim().toUpperCase() : '';
        if (/^(CR|C|CREDIT|DEPOSIT)/.test(t)) type = 'credit';
        else if (/^(DR|D|DEBIT|WITHDRAWAL)/.test(t)) type = 'debit';
        else if (a.sign === 'cr') type = 'credit';
        else if (a.sign === 'dr' || a.raw < 0) type = 'debit';
        else type = /\b(CR|CREDIT|REFUND|SALARY|BY TRANSFER|RECEIVED)\b/i.test(narration) ? 'credit' : 'debit';
      }
    }
    if (!amount) { skipped++; continue; }
    const bal = cols.balance !== undefined ? parseAmount(r[cols.balance]) : null;
    out.push({
      date, narration, amount, type,
      reference: cols.reference !== undefined ? String(r[cols.reference] ?? '').trim() : '',
      balance: bal ? (bal.sign === 'dr' ? -bal.value : bal.value) : null,
    });
  }
  return { rows: out, skipped };
}

/* ------------------------------------------------------------------ */
/* Free-text statements (PDF / TXT)                                    */
/* ------------------------------------------------------------------ */
const LINE_DATE = /^\s*(?:\d+\s+)?(\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[-/ ][A-Za-z]{3,9}[-/ ,]+\d{2,4}|\d{4}-\d{2}-\d{2})/;
const MONEY = /(?<![\d/-])(\d{1,3}(?:,\d{2,3})+\.\d{2}|\d+\.\d{2})(?:\s?(Cr|Dr|CR|DR))?(?![\d])/g;

function textToTxns(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const entries = [];
  let cur = null;
  for (const line of lines) {
    const m = line.match(LINE_DATE);
    const date = m ? parseDate(m[1]) : null;
    if (date) {
      if (cur) entries.push(cur);
      cur = { date, text: line.slice(m[0].length).trim() };
    } else if (cur) {
      if (/^(page|statement|opening|closing|total|\*+|generated|this is)/i.test(line)) { entries.push(cur); cur = null; continue; }
      cur.text += ' ' + line;
    }
  }
  if (cur) entries.push(cur);

  const out = [];
  let prevBal = null;
  let skipped = 0;
  for (const e of entries) {
    const monies = [...e.text.matchAll(MONEY)];
    if (!monies.length) { skipped++; continue; }
    // drop a second leading date (value date) from narration
    let narration = e.text.replace(LINE_DATE, '').trim();
    const firstMoneyAt = monies[0].index;
    narration = e.text.slice(0, firstMoneyAt).replace(LINE_DATE, '').trim() || narration;
    const tail = e.text.slice(monies[monies.length - 1].index + monies[monies.length - 1][0].length).trim();
    if (tail && /[A-Za-z]{3,}/.test(tail)) narration += ' ' + tail;
    narration = narration.replace(/\s\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\s*$/, '').trim();

    const vals = monies.map((x) => ({ v: parseFloat(x[1].replace(/,/g, '')), s: x[2] ? x[2].toLowerCase() : null }));
    let amount;
    let balance = null;
    let type = null;
    if (vals.length >= 2) {
      balance = vals[vals.length - 1].v;
      amount = vals[vals.length - 2].v;
      if (vals[vals.length - 2].s) type = vals[vals.length - 2].s === 'cr' ? 'credit' : 'debit';
      else if (prevBal !== null) {
        if (Math.abs(prevBal - amount - balance) < 0.02) type = 'debit';
        else if (Math.abs(prevBal + amount - balance) < 0.02) type = 'credit';
      }
      prevBal = balance;
    } else {
      amount = vals[0].v;
      if (vals[0].s) type = vals[0].s === 'cr' ? 'credit' : 'debit';
    }
    if (!type) type = /\b(CR|CREDIT|REFUND|SALARY|BY TRANSFER|RECEIVED|DEPOSIT|NEFT CR|IMPS CR|INT\.? ?PD)\b|UPI\/CR\//i.test(narration) ? 'credit' : 'debit';
    if (!amount) { skipped++; continue; }
    out.push({ date: e.date, narration, amount, type, reference: (narration.match(/\b\d{10,16}\b/) || [''])[0], balance });
  }
  return { rows: out, skipped };
}

/* ------------------------------------------------------------------ */
/* Bank detection                                                      */
/* ------------------------------------------------------------------ */
export const BANK_CATALOG = [
  { id: 'hdfc', name: 'HDFC Bank', short: 'HDFC', color: '#004C8F', ifsc: 'HDFC' },
  { id: 'sbi', name: 'State Bank of India', short: 'SBI', color: '#22409A', ifsc: 'SBIN' },
  { id: 'icici', name: 'ICICI Bank', short: 'ICICI', color: '#AE282E', ifsc: 'ICIC' },
  { id: 'axis', name: 'Axis Bank', short: 'Axis', color: '#97144D', ifsc: 'UTIB' },
  { id: 'kotak', name: 'Kotak Mahindra Bank', short: 'Kotak', color: '#ED1C24', ifsc: 'KKBK' },
  { id: 'pnb', name: 'Punjab National Bank', short: 'PNB', color: '#A6192E', ifsc: 'PUNB' },
  { id: 'bob', name: 'Bank of Baroda', short: 'BoB', color: '#F26522', ifsc: 'BARB' },
  { id: 'yes', name: 'Yes Bank', short: 'Yes', color: '#0055A5', ifsc: 'YESB' },
  { id: 'idfc', name: 'IDFC FIRST Bank', short: 'IDFC', color: '#9C1D26', ifsc: 'IDFB' },
  { id: 'indusind', name: 'IndusInd Bank', short: 'IndusInd', color: '#8B1A1A', ifsc: 'INDB' },
  { id: 'canara', name: 'Canara Bank', short: 'Canara', color: '#0072BC', ifsc: 'CNRB' },
  { id: 'union', name: 'Union Bank of India', short: 'Union', color: '#E31E24', ifsc: 'UBIN' },
];

export function detectBank(text, filename = '') {
  const s = `${filename} ${String(text).slice(0, 4000)}`.toLowerCase();
  const rules = [
    ['hdfc', /hdfc/], ['sbi', /state bank of india|\bsbi\b|sbin0/], ['icici', /icici/], ['axis', /axis bank|\baxis\b|utib0/],
    ['kotak', /kotak/], ['pnb', /punjab national|\bpnb\b/], ['bob', /bank of baroda|\bbob\b/], ['yes', /yes bank/],
    ['idfc', /idfc/], ['indusind', /indusind/], ['canara', /canara/], ['union', /union bank/],
  ];
  for (const [id, re] of rules) if (re.test(s)) return BANK_CATALOG.find((b) => b.id === id);
  return null;
}

/* ------------------------------------------------------------------ */
/* Public entry point                                                  */
/* ------------------------------------------------------------------ */
/**
 * Parse an uploaded statement buffer.
 * @returns {{ transactions, bank, format, skipped, headerRow }}
 */
export async function parseStatement(buffer, filename = 'statement', opts = {}) {
  const ext = (filename.split('.').pop() || '').toLowerCase();
  let rows = null;
  let text = '';
  let format = ext;

  if (ext === 'xlsx' || ext === 'xls') {
    rows = sheetRows(buffer);
    text = rows.slice(0, 25).map((r) => r.join(' ')).join('\n');
  } else if (ext === 'pdf') {
    if (!opts.extractPdfText) throw new Error('PDF statements are not supported here.');
    text = (await opts.extractPdfText(buffer)) || '';
  } else {
    text = new TextDecoder('utf-8').decode(buffer);
    // HTML-disguised .xls exports (common with Indian banks) → let SheetJS read them
    if (/^\s*<(html|table|!doctype)/i.test(text)) { rows = sheetRows(buffer); format = 'html-xls'; }
    else rows = csvRows(text);
  }

  let parsed = null;
  let headerRow = null;
  if (rows && rows.length) {
    const header = detectHeader(rows);
    if (header) { headerRow = header.index; parsed = rowsToTxns(rows, header); }
  }
  if (!parsed || !parsed.rows.length) {
    if (!text && rows) text = rows.map((r) => r.join(' ')).join('\n');
    parsed = textToTxns(text);
    format = format + (ext === 'pdf' ? '' : ' (text mode)');
  }

  const meta = rows && headerRow !== null ? rows.slice(0, headerRow + 1).map((r) => r.join(' ')).join('\n') : String(text).slice(0, 1500);
  const bank = opts.bankId
    ? BANK_CATALOG.find((b) => b.id === opts.bankId)
    : detectBank('', filename) || detectBank(meta) || detectBank(text);
  const accountId = bank ? `stmt-${bank.id}` : 'stmt-other';
  const accountLabel = bank ? `${bank.name} (Statement)` : 'Uploaded Statement';
  const transactions = parsed.rows.map((r) => enrich({ ...r, source: 'upload', accountId, accountLabel }));
  return { transactions, bank, format, skipped: parsed.skipped, headerRow };
}
