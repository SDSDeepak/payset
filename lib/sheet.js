// Reads the largest sheet of an .xlsx/.xls (or HTML-disguised .xls) file into rows of cells.
// Shared by the server and the browser worker (src/lib/sheetWorker.js).
import * as XLSX from 'xlsx';

export function readSheetRows(bytes) {
  const wb = XLSX.read(bytes, { type: 'array', cellDates: true });
  let best = [];
  for (const name of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '', blankrows: false });
    if (rows.length > best.length) best = rows;
  }
  return best;
}
