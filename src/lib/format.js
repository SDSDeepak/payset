export const inr = (v, opts = {}) => {
  const n = Number(v) || 0;
  return (n < 0 ? '−' : '') + '₹' + Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: opts.decimals ?? 0, minimumFractionDigits: opts.decimals ?? 0 });
};

export const inrShort = (v) => {
  const n = Math.abs(Number(v) || 0);
  const s = n >= 1e7 ? (n / 1e7).toFixed(2) + ' Cr' : n >= 1e5 ? (n / 1e5).toFixed(2) + ' L' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(Math.round(n));
  return (v < 0 ? '−' : '') + '₹' + s;
};

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dateLabel = (iso, withYear = false) => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${+d} ${MON[+m - 1]}${withYear ? ' ' + y : ''}`;
};
export const isoToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const isoDaysAgo = (n) => {
  const d = new Date(Date.now() - n * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const CATEGORY_COLORS = {
  'Food & Dining': '#f97316',
  'Travel & Commute': '#0ea5e9',
  'Shopping': '#ec4899',
  'Bills & Utilities': '#eab308',
  'Entertainment': '#8b5cf6',
  'Health & Wellness': '#10b981',
  'Investments': '#4f46e5',
  'Rent & Housing': '#64748b',
  'Peer & UPI Transfers': '#14b8a6',
  'Salary & Income': '#16a34a',
  'Refunds & Cashback': '#84cc16',
  'Others': '#94a3b8',
};

export const APP_COLORS = {
  'Google Pay': '#1a73e8',
  'PhonePe': '#5f259f',
  'Paytm': '#00baf2',
  'CRED': '#111827',
  'Amazon Pay': '#ff9900',
  'BHIM / Other UPI': '#f97316',
  'Card/POS': '#0f766e',
  'Bank Transfer': '#475569',
  'ATM Cash': '#b45309',
  'Other': '#94a3b8',
};

/** Apply the user's own category colours (Settings) on top of the defaults. */
export function applyCategoryColors(settings) {
  for (const c of settings?.categories || []) CATEGORY_COLORS[c.name] = c.color;
}

export const TYPE_LABELS = { essential: 'Essential', 'non-essential': 'Non-essential', income: 'Income', investment: 'Investment' };

export const SOURCE_LABELS = { upload: 'Statement', aa: 'Account Aggregator', sms: 'SMS', manual: 'Manual' };
