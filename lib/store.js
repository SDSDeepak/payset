// Tiny persistent JSON store (data/store.json) with atomic writes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.PAYSETU_DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'store.json');

export const DEFAULT_BUDGETS = {
  'Food & Dining': 12000,
  'Travel & Commute': 5000,
  'Shopping': 8000,
  'Bills & Utilities': 6000,
  'Entertainment': 2000,
  'Health & Wellness': 3000,
  'Rent & Housing': 25000,
  'Others': 3000,
};

function emptyState() {
  return { accounts: [], transactions: [], budgets: { ...DEFAULT_BUDGETS }, consents: {}, meta: { createdAt: new Date().toISOString() } };
}

let state = null;
export let isFresh = false;

export function load() {
  if (state) return state;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(FILE)) {
      state = { ...emptyState(), ...JSON.parse(fs.readFileSync(FILE, 'utf8')) };
    }
  } catch (err) {
    console.error('[store] could not read store.json, starting fresh:', err.message);
  }
  if (!state) { state = emptyState(); isFresh = true; save(); }
  return state;
}

export function save() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, FILE);
}

export function replace(next) {
  state = { ...emptyState(), ...next };
  save();
  return state;
}

export function reset() {
  state = emptyState();
  save();
  return state;
}
