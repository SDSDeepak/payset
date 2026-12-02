// Runs SheetJS in its own worker: a malformed or hostile spreadsheet cannot touch the app page,
// and the caller kills the worker if it takes too long.
import { readSheetRows } from '../../lib/sheet.js';

self.onmessage = (e) => {
  try {
    self.postMessage({ ok: true, rows: readSheetRows(new Uint8Array(e.data)) });
  } catch (err) {
    self.postMessage({ ok: false, error: err.message || 'Could not read this spreadsheet.' });
  }
};
