/** Row-to-Job normalisation: dates, list cells, and URL extraction. */

const MONTHS = {
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
};

/** Columns given bespoke treatment on the job card. Everything else is an extra. */
export const KNOWN_COLUMNS = [
  'TITLE', 'DATE TO FILM', 'LOCATION', 'PAGE', 'SM',
  'IDEA/BRIEF', 'SHOT LIST', 'FOOTAGE FOLDER', 'MEDIA REP', 'STARS REP',
];

/** "Monday, 3 August 2026" -> "2026-08-03". Null when unrecognised. */
export function parseSheetDate(label) {
  const match = String(label ?? '').trim().match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
  if (!match) return null;
  const [, day, monthName, year] = match;
  const month = MONTHS[monthName.toLowerCase()];
  if (!month) return null;
  return `${year}-${month}-${day.padStart(2, '0')}`;
}

/** Split a comma-separated cell, trimming and dropping blanks. */
export function splitList(cell) {
  return String(cell ?? '')
    .split(',')
    .map(part => part.trim())
    .filter(Boolean);
}

/**
 * Shared definition of "a URL" for every module that needs to recognise one
 * in sheet-authored text — `extractUrls` below, `linkify` in views.js, and
 * the footage-folder http(s) scheme gate also in views.js. One definition
 * means a fix like the "==" truncation below only ever needs to be made
 * once instead of drifting between three near-identical patterns.
 *
 * The body matches any non-whitespace, non-"=" character, or a lone "="
 * not followed by another "=" (an ordinary key=value separator). A run of
 * two or more "=" stops the body match and is instead captured by the
 * optional trailing group. This matters because sheet briefs sometimes run
 * prose directly into a share-link's base64 query value with no space
 * (e.g. an Instagram "igsh=...==" tail glued straight into "HOURLY UPDATE
 * ...") — real URLs never legitimately continue past that padding, so this
 * stops the match there instead of swallowing the following words.
 *
 * Case-insensitive so a "HTTPS://" pasted from a phone keyboard is still
 * recognised the same way everywhere.
 */
export const URL_RE = /https?:\/\/(?:[^\s=]|=(?!=))*(?:==?)?/gi;

/**
 * True for any http(s) URL (case-insensitive). This is the one gate that
 * decides whether sheet content becomes a clickable href — anything else,
 * notably a `javascript:` URI typed into the sheet by mistake or
 * maliciously, must never pass it.
 */
export function isHttpUrl(value) {
  return /^https?:\/\//i.test(String(value ?? '').trim());
}

/** Trailing punctuation a URL picked up from sitting inside a sentence. */
export function stripTrailingPunctuation(url) {
  return url.replace(/[),.]+$/, '');
}

/** Pull http(s) URLs out of free text, stripping trailing punctuation. */
export function extractUrls(text) {
  const found = String(text ?? '').match(URL_RE) ?? [];
  return found.map(stripTrailingPunctuation);
}

/** Convert parsed CSV into Job objects. */
export function toJobs({ headers, rows }) {
  return rows.map((row, index) => {
    const extras = {};
    for (const header of headers) {
      if (KNOWN_COLUMNS.includes(header)) continue;
      const value = (row[header] ?? '').trim();
      if (value) extras[header] = value;   // per-cell progressive disclosure
    }

    const brief = row['IDEA/BRIEF'] ?? '';

    return {
      id: `job-${index}`,
      title: (row['TITLE'] ?? '').trim() || 'Untitled',
      dateLabel: (row['DATE TO FILM'] ?? '').trim(),
      date: parseSheetDate(row['DATE TO FILM']),
      locations: splitList(row['LOCATION']),
      page: (row['PAGE'] ?? '').trim(),
      platforms: splitList(row['SM']),
      brief,
      briefUrls: extractUrls(brief),
      shotList: (row['SHOT LIST'] ?? '').trim(),
      folder: (row['FOOTAGE FOLDER'] ?? '').trim(),
      people: splitList(row['MEDIA REP']),
      stars: splitList(row['STARS REP']),
      extras,
    };
  });
}
