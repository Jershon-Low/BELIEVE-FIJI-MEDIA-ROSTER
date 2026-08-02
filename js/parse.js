/**
 * RFC-4180 CSV parser.
 *
 * Written by hand rather than approximated with split(',') because the
 * roster's briefs contain both newlines and commas inside quoted cells.
 */

/** Split CSV text into an array of raw string cells per record. */
function toRecords(text) {
  const records = [];
  let record = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else quoted = false;
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') quoted = true;
    else if (char === ',') { record.push(field); field = ''; }
    else if (char === '\r') { /* handled by the \n that follows */ }
    else if (char === '\n') { record.push(field); field = ''; records.push(record); record = []; }
    else field += char;
  }

  if (field !== '' || record.length > 0) { record.push(field); records.push(record); }
  return records;
}

/**
 * Parse CSV text into trimmed headers and row objects.
 *
 * Cell values are trimmed at the ends only — internal newlines carry
 * meaning in the brief and shot-list columns.
 */
export function parseCSV(text) {
  const records = toRecords(text);
  if (records.length === 0) return { headers: [], rows: [] };

  const headers = records[0].map(h => h.trim());
  const rows = [];

  for (const record of records.slice(1)) {
    if (record.every(cell => cell.trim() === '')) continue;
    const row = {};
    headers.forEach((header, i) => { row[header] = (record[i] ?? '').trim(); });
    rows.push(row);
  }

  return { headers, rows };
}
