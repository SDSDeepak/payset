# PaySetu — Indian Personal Finance & UPI Expense Tracker

Node.js + Express backend and React + Vite + Tailwind + Recharts + Lucide frontend. One Express server on `0.0.0.0:3000` serves the built app, the API and the landing page. Data is stored in `data/store.json`.

## Run

```bash
npm install
npm run build      # builds the React app into dist/
npm start          # http://localhost:3000  (landing page: /landing)
```

On the very first run (no `data/store.json` yet) a demo dataset is loaded. Use **Clear Data** in the header to start empty, or start with `PAYSETU_EMPTY=1 npm start`.

Development with hot reload: run `npm run dev:server` in one terminal and `npm run dev` in another. Vite runs on :5173 and proxies `/api` to :3000.

Environment variables: `PORT` (default 3000), `HOST` (default 0.0.0.0), `PAYSETU_DATA_DIR` (default ./data).

## GitHub Pages (no server)

`npm run build:pages` builds a server-less version into `pages-dist/` (relative paths, landing page included). In this version the API runs inside the browser (`src/lib/localApi.js`): statements (CSV/XLSX/PDF/TXT), SMS parsing, the simulated AA flow and budgets all work, and data is saved in that browser's localStorage only. The `gh-pages` branch holds this build, and GitHub Pages serves it.

To update the live site: run `npm run build:pages`, then replace the contents of the `gh-pages` branch with `pages-dist/` and push.

## Security

- **GitHub Pages version:** asks for a PIN (6+ characters) on first open. All data is encrypted in the browser (AES-GCM, key from the PIN via PBKDF2-SHA256, 310,000 rounds) and never leaves the device. A forgotten PIN cannot be recovered; the lock screen can only erase the data.
- **Server version:** listens on 127.0.0.1 only (this computer). Set `HOST=0.0.0.0` only on a trusted network; it has no login.
- Spreadsheets are read in an isolated Web Worker with a 20-second limit (the npm `xlsx` 0.18.5 build has known issues with hostile files).
- CSV export prefixes cells that start with `= + - @` so Excel does not run them as formulas.

## Your own categories

Settings tab: add, rename or remove categories, set each one's type (Essential / Non-essential / Income / Investment), colour, monthly budget and keywords (e.g. `swiggy, zomato`). Payment modes are editable too. Every dropdown uses these lists. Renaming moves transactions and budgets; removing moves transactions to Others.

## Structure

```
server.js            Express server, all API routes, static dist/ + SPA fallback
landing.html         Self-contained marketing page (GET /landing)
lib/parser.js        Statement parser (CSV/XLSX/XLS/PDF/TXT), header detection, UPI app detection,
                     merchant cleaning, auto-categorizer, dedupe, bank catalog
lib/sms.js           Bank SMS parser + sample SMS
lib/demo.js          Realistic transaction generator: demo data, sample statements, simulated AA feeds
lib/store.js         JSON store with atomic writes
lib/settings.js      User categories, payment modes, keyword rules
lib/sheet.js         Spreadsheet reader (server; browser runs it in src/lib/sheetWorker.js)
src/                 React app (App.jsx + components/ for the 5 tabs)
```

## API

| Method | Path | Purpose |
|---|---|---|
| GET | /api/dashboard | Accounts, sorted transactions, budgets, bank catalog, AA providers, categories |
| POST | /api/upload-statement | multipart `file` (+ optional `bankId`) → parse, dedupe, save; returns stats + preview |
| GET | /api/sample-statement?bank=hdfc\|sbi\|icici | Download a sample CSV statement |
| POST | /api/aa/initiate | `{ mobile, provider: finvu\|setu\|onemoney\|cams, bankIds: [] }` → consent request |
| POST | /api/aa/verify | `{ consentId, otp }` (OTP is `123456`) → links accounts, fetches 60 days |
| POST | /api/aa/sync/:accountId | Fetch new transactions, update balance |
| DELETE | /api/accounts/:accountId | Disconnect (add `?keepTransactions=true` to keep its transactions) |
| POST | /api/parse-sms | `{ sms }` → amount, type, date, last4, bank, merchant, UPI app, category |
| POST | /api/transactions | Add (manual/SMS). Returns 409 for a likely duplicate unless `force: true` |
| PATCH | /api/transactions/:id | category, split, note, merchant, amount, type, date, upiApp |
| DELETE | /api/transactions/:id | Delete |
| PUT | /api/budgets | `{ budgets: { "Food & Dining": 12000, ... } }` |
| POST | /api/reset | `{ mode: "clear" }` or `{ mode: "demo" }` |

## Parser notes

- Finds the header row within the first 60 rows. It skips account summary rows and footers, and prefers Transaction Date over Value Date.
- Supports separate Withdrawal/Deposit columns, or a single Amount column with a Dr/Cr column or a Cr/Dr suffix.
- PDFs and free text are parsed line by line. Debit or credit is worked out from the change in running balance.
- HTML-disguised `.xls` exports (common with Indian banks) are handled. Password-protected PDFs must be unlocked first.
- Dedupe key: date + amount + type + normalized narration, plus a reference/UTR key when one is present.
- Merchant and category rules are in the `KNOWN` list in `lib/parser.js`. Add a merchant there to teach it new names.

## Important

The Account Aggregator flow is a **simulation** for testing: no real AA or bank is contacted, and the linked accounts and their transactions are generated. Going live needs an FIU registration with an AA (e.g. Setu/Finvu sandbox) and their real APIs. The landing page prices (₹0/₹99/₹199) are placeholders.
