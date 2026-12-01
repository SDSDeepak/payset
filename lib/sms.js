// Extracts a transaction from a raw Indian bank / card / UPI SMS.
import { parseDate, parseAmount, detectUpiApp, cleanMerchant, categorize, extractVpa, BANK_CATALOG, round2 } from './parser.js';

const BANK_HINTS = [
  ['hdfc', /hdfc|hdfcbk/i], ['sbi', /\bsbi\b|state bank|sbiinb|sbmsms|atmsbi/i], ['icici', /icici/i], ['axis', /axis/i],
  ['kotak', /kotak|kotakb/i], ['pnb', /\bpnb\b|punjab national/i], ['bob', /bank of baroda|\bbob\b|barodm/i], ['yes', /yes ?bank|yesbnk/i],
  ['idfc', /idfc/i], ['indusind', /indusind|indusb/i], ['canara', /canara|canbnk/i], ['union', /union bank|unionb/i],
];

export const SAMPLE_SMS = [
  'Rs.349.00 debited from HDFC Bank A/c **4521 on 28-11-26 to VPA swiggy.stores@okhdfcbank (UPI Ref No 433218765432). Not you? Call 18002586161',
  'Dear Customer, your A/c XX7788 is credited with INR 85,000.00 on 30Nov26 by NEFT from ACME TECHNOLOGIES PVT LTD SALARY NOV. Avl Bal INR 1,12,450.20 -SBI',
  'ICICI Bank Acct XX903 debited for Rs 1,299.00 on 27-Nov-26; AMAZON PAY credited. UPI:433190087766. Call 18002662 for dispute. SMS BLOCK 903 to 9215676766',
  'Sent Rs.250.00 from Kotak Bank AC X1234 to rahul.sharma@ybl on 26-11-26.UPI Ref 433011223344. Not you, https://kotak.com/KBANKT/Fraud',
  'INR 2,150.00 spent on Axis Bank Card no. XX6655 at UBER INDIA on 25-11-2026 18:42:11 IST. Avl Lmt: INR 1,45,320.00. Not you? SMS BLOCK 6655 to 919951860002',
  'Your a/c no. XXXXXXXX4521 is credited by Rs.420.00 on 24-11-2026 as Refund from ZOMATO via UPI (Ref no 432987654321) -HDFC Bank',
];

function findAmount(text) {
  const m = text.match(/(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i) || text.match(/([\d,]+\.\d{2})\s*(?:rs|inr)?/i);
  if (!m) return null;
  const a = parseAmount(m[1]);
  return a ? a.value : null;
}

function findType(text) {
  const debit = text.search(/\b(debited|debit|spent|withdrawn|paid|sent|deducted|purchase|transferred to|dr\b)/i);
  const credit = text.search(/\b(credited|credit(?!\s*card)|received|deposited|refund(ed)?|cashback|cr\b)/i);
  if (debit === -1 && credit === -1) return null;
  if (debit === -1) return 'credit';
  if (credit === -1) return 'debit';
  // "debited ... and credited to X" → the earlier keyword wins
  return debit < credit ? 'debit' : 'credit';
}

function findDate(text) {
  const pats = [
    /\b(\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})\b/,
    /\b(\d{1,2}[- ]?[A-Za-z]{3}[- ]?\d{2,4})\b/,
    /\b(\d{4}-\d{2}-\d{2})\b/,
  ];
  for (const p of pats) {
    const m = text.match(p);
    if (m) {
      let s = m[1];
      // "30Nov26" → "30 Nov 26"
      s = s.replace(/^(\d{1,2})([A-Za-z]{3})(\d{2,4})$/, '$1 $2 $3');
      const d = parseDate(s);
      if (d) return d;
    }
  }
  return null;
}

function findLast4(text) {
  const m = text.match(/(?:a\/c|acct?|account|card(?: no\.?)?|ac)\s*(?:no\.?)?\s*[:\-]?\s*(?:[xX*]+|ending\s*(?:with)?\s*)?\s*(\d{3,4})\b/i)
    || text.match(/[xX*]{2,}(\d{3,4})\b/);
  return m ? m[1] : null;
}

function findBank(text) {
  for (const [id, re] of BANK_HINTS) if (re.test(text)) return BANK_CATALOG.find((b) => b.id === id);
  return null;
}

function findMerchant(text, type) {
  const vpa = extractVpa(text);
  const stopAt = '(?=\\s+(?:on|via|ref|upi|avl|avbl|using|from|for|dated|is|was|in|bal|salary)\\b|[;,(]|\\.(?:\\s|$)|$)';
  const patterns = type === 'credit'
    ? [new RegExp(`(?:from|by)\\s+(?:neft|imps|upi|rtgs)?\\s*(?:from)?\\s*([A-Za-z][A-Za-z0-9 .&'_-]{1,50}?)${stopAt}`, 'i'),
       new RegExp(`refund\\s+from\\s+([A-Za-z][A-Za-z0-9 .&'_-]{1,40}?)${stopAt}`, 'i')]
    : [new RegExp(`;\\s*([A-Za-z][A-Za-z0-9 .&'_-]{1,40}?)\\s+credited`, 'i'),
       new RegExp(`\\b(?:at|to|towards|for)\\s+(?:vpa\\s+)?([A-Za-z][A-Za-z0-9 .&'@_-]{1,50}?)${stopAt}`, 'i')];
  for (const p of patterns) {
    const m = text.match(p);
    if (m) {
      let v = m[1].trim();
      if (/^(your|a\/c|ac|account|card|the|you|rs|inr)\b/i.test(v)) continue;
      return cleanMerchant(v);
    }
  }
  if (vpa) return cleanMerchant(vpa.vpa);
  return 'Unknown';
}

export function parseSms(raw) {
  const text = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!text) return { ok: false, error: 'Empty SMS' };
  const amount = findAmount(text);
  const type = findType(text);
  if (!amount || !type) return { ok: false, error: 'Could not find an amount and a debit/credit keyword in this SMS.' };

  const date = findDate(text) || new Date().toISOString().slice(0, 10);
  const bank = findBank(text);
  const merchant = findMerchant(text, type);
  const { upiApp, mode, vpa } = detectUpiApp(text);
  // Card SMS mentioning "Avl Lmt" are card spends even without POS keywords
  const finalApp = upiApp === 'Other' && /card|avl lmt/i.test(text) ? 'Card/POS' : upiApp;
  const category = categorize({ narration: text, merchant, type, mode });
  const ref = (text.match(/(?:ref(?:erence)?\.?\s*(?:no\.?)?|utr|upi[:\s])\s*[:#]?\s*(\d{9,16})/i) || [])[1] || '';
  const bal = text.match(/(?:avl\.? ?bal|available balance|bal)[^\d]{0,12}([\d,]+\.?\d{0,2})/i);

  return {
    ok: true,
    parsed: {
      amount: round2(amount),
      type,
      date,
      last4: findLast4(text),
      bank: bank ? bank.name : null,
      bankId: bank ? bank.id : null,
      merchant,
      upiApp: finalApp,
      mode: finalApp === 'Card/POS' ? 'Card' : mode,
      vpa: vpa || null,
      category,
      reference: ref,
      balance: bal ? parseAmount(bal[1])?.value ?? null : null,
      narration: text,
    },
  };
}
