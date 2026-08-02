# Believe Fiji Media Roster Website Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the content-first `CONTENT SCHEDULE` Google Sheet into a person-first phone website so each of 30 crew can see their own jobs for the day without scanning 32 rows.

**Architecture:** A static site of native ES modules — no framework, no bundler, no npm dependencies. The browser loads the modules via `<script type="module">`; Node loads the identical files via `node --test`. Data comes from a published Google Sheets CSV fetched client-side, with a three-layer fallback (live → `localStorage` → baked snapshot) so it survives Fijian mobile data.

**Tech Stack:** Vanilla JS (ES2022 modules), plain CSS, `node --test` + `node:assert/strict` for tests, GitHub Pages for hosting. Node v22.14.0. Zero runtime and zero dev dependencies.

## Global Constraints

Every task's requirements implicitly include this section.

- **No dependencies.** No `npm install`, no bundler, no transpiler. `package.json` exists only to set `{"type": "module"}`.
- **Published CSV URL** (verified live 2026-08-03, serves `Access-Control-Allow-Origin: *`):
  `https://docs.google.com/spreadsheets/d/e/2PACX-1vR7O1hwKp43vfSsP_xqcpfs1876MkWQhMbBbztzJl8yYTlqXHkI1o8ccwebcq5OeQ/pub?gid=440127887&single=true&output=csv`
- **Read-only.** The site never writes to the sheet. This is a deliberate safety property.
- **"Today" is `Pacific/Fiji`**, never the device clock.
- **Progressive disclosure is per-cell:** a field renders when *that job's* cell is non-empty, never based on whether a column is populated overall.
- **Never drop a job.** No filter, match or reconciliation may cause an assigned job to disappear from a person's list. Ambiguity is reported, not silently resolved.
- **Visual language matches the Z04 site.** Palette and fonts are copied verbatim in Task 6. Do not invent new colours.
- **Every module under `js/` is importable by Node with no DOM — except `js/app.js`.** `app.js` is the browser-only entry point and is the only file permitted to touch `document`, `localStorage` or `navigator`. It has no test file for that reason; everything it renders is tested through the pure functions in `js/views.js`. No other module may reference a browser global, at import time or otherwise.
- **Test command:** `node --test` from the repository root.
- **Commit after every task.**

## File Structure

| File | Responsibility |
| --- | --- |
| `package.json` | Sets `{"type":"module"}`. Nothing else. |
| `js/parse.js` | RFC-4180 CSV parser. No domain knowledge. |
| `js/normalise.js` | Raw rows → `Job` objects. Dates, name splitting, URL extraction. |
| `js/roster.js` | Derives the crew list from jobs; detects near-duplicate names. |
| `js/days.js` | Fiji-time "today", day grouping, past/today/future classification. |
| `js/store.js` | Three-layer load: live → cache → snapshot. Owns `lastSynced`. |
| `js/snapshot.js` | Generated. The baked CSV fallback as an exported string. |
| `js/views.js` | Renders the three tabs and the job card. |
| `js/app.js` | Wiring, tab routing, name persistence. Browser-only entry point. |
| `index.html` | Shell and all CSS. |
| `sw.js` | Service worker — caches the app shell. |
| `tools/build-snapshot.mjs` | Regenerates `js/snapshot.js` from the live CSV. |
| `tools/serve.mjs` | Dependency-free static server for local browser checks. |
| `tests/*.test.js` | One test file per module. |
| `tests/fixtures/content-schedule.csv` | Frozen copy of the real sheet export. |

Dependency direction is one-way: `parse → normalise → {roster, days} → store → views → app`. No module imports one further down.

---

### Task 1: Scaffold and the CSV parser

The highest-risk component. Briefs contain embedded newlines *and* commas inside quoted cells, so a naive `split(',')` shreds the file. The live header is `SM ` with a trailing space, which silently drops the platform column if headers are not trimmed.

**Files:**
- Create: `package.json`
- Create: `js/parse.js`
- Create: `tests/parse.test.js`
- Create: `tests/fixtures/content-schedule.csv`

**Interfaces:**
- Consumes: nothing
- Produces: `parseCSV(text: string) -> { headers: string[], rows: Record<string,string>[] }`
  Headers are trimmed. Row values are trimmed at the ends only — internal newlines are preserved. Rows where every cell is empty are dropped.

- [ ] **Step 1: Create `package.json`**

```json
{
  "name": "believe-fiji-media-roster",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "node --test",
    "snapshot": "node tools/build-snapshot.mjs"
  }
}
```

- [ ] **Step 2: Save the real sheet as a test fixture**

```bash
mkdir -p tests/fixtures js tools
curl -sL -o tests/fixtures/content-schedule.csv "https://docs.google.com/spreadsheets/d/e/2PACX-1vR7O1hwKp43vfSsP_xqcpfs1876MkWQhMbBbztzJl8yYTlqXHkI1o8ccwebcq5OeQ/pub?gid=440127887&single=true&output=csv"
```

Verify it downloaded real data before continuing:

```bash
head -c 200 tests/fixtures/content-schedule.csv
```

Expected: starts with `TITLE,DATE TO FILM,LOCATION,PAGE,SM ,IDEA/BRIEF`.

- [ ] **Step 3: Write the failing tests**

Create `tests/parse.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCSV } from '../js/parse.js';

const CSV = readFileSync(new URL('./fixtures/content-schedule.csv', import.meta.url), 'utf8');

test('parses every data row from the real sheet', () => {
  const { rows } = parseCSV(CSV);
  assert.equal(rows.length, 32);
});

test('trims the trailing space from the SM header', () => {
  const { headers } = parseCSV(CSV);
  assert.ok(headers.includes('SM'), 'expected a trimmed "SM" header');
  assert.ok(!headers.includes('SM '), 'untrimmed header leaked through');
});

test('exposes all fourteen columns', () => {
  const { headers } = parseCSV(CSV);
  assert.deepEqual(headers, [
    'TITLE', 'DATE TO FILM', 'LOCATION', 'PAGE', 'SM', 'IDEA/BRIEF',
    'SHOT LIST', 'FOOTAGE FOLDER', 'MEDIA REP', 'STARS REP',
    'DATE TO UPLOAD', 'FILMED', 'UPLOADED?', 'NOTES',
  ]);
});

test('keeps embedded newlines inside a quoted brief', () => {
  const { rows } = parseCSV(CSV);
  const noc = rows.find(r => r.TITLE === 'NOC countdown #1');
  assert.ok(noc, 'NOC countdown #1 row missing');
  assert.ok(noc['IDEA/BRIEF'].split('\n').length > 5, 'multi-line brief was flattened');
  assert.ok(noc['IDEA/BRIEF'].includes('Night of celebration'));
});

test('keeps commas inside a quoted cell together', () => {
  const { rows } = parseCSV(CSV);
  const photos = rows.find(r => r.TITLE === 'NOC photos');
  assert.equal(
    photos['MEDIA REP'],
    'Luca, Josh, Chris, Gabby, Eugene, Jamie, Danny, Nicole, Winne',
  );
});

test('unescapes doubled quotes', () => {
  const { rows } = parseCSV(CSV);
  assert.ok(rows.some(r => r.TITLE.includes('"im so ready for missions"')));
});

test('handles quoted fields, escaped quotes and CRLF', () => {
  const { rows } = parseCSV('A,B\r\n"x,1","he said ""hi"""\r\n');
  assert.deepEqual(rows, [{ A: 'x,1', B: 'he said "hi"' }]);
});

test('drops rows that are entirely empty', () => {
  const { rows } = parseCSV('A,B\n1,2\n,\n\n3,4\n');
  assert.equal(rows.length, 2);
});

test('pads rows that are short of columns', () => {
  const { rows } = parseCSV('A,B,C\n1\n');
  assert.deepEqual(rows, [{ A: '1', B: '', C: '' }]);
});
```

- [ ] **Step 4: Run the tests to confirm they fail**

Run: `node --test tests/parse.test.js`
Expected: FAIL — cannot find module `../js/parse.js`.

- [ ] **Step 5: Implement the parser**

Create `js/parse.js`:

```js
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
```

- [ ] **Step 6: Run the tests to confirm they pass**

Run: `node --test tests/parse.test.js`
Expected: PASS, 9/9.

- [ ] **Step 7: Commit**

```bash
git add package.json js/parse.js tests/
git commit -m "Add RFC-4180 CSV parser with tests against the real sheet"
```

---

### Task 2: Normalise rows into Job objects

**Files:**
- Create: `js/normalise.js`
- Create: `tests/normalise.test.js`

**Interfaces:**
- Consumes: `parseCSV` from `js/parse.js`
- Produces:
  - `parseSheetDate(label: string) -> string | null` — `"Monday, 3 August 2026"` → `"2026-08-03"`. Returns `null` if unparseable.
  - `extractUrls(text: string) -> string[]`
  - `splitList(cell: string) -> string[]`
  - `toJobs(parsed: {headers, rows}) -> Job[]`
  - `KNOWN_COLUMNS: string[]`

  `Job` is:
  ```js
  {
    id: string,          // "job-0"
    title: string,
    dateLabel: string,   // "Monday, 3 August 2026"
    date: string|null,   // "2026-08-03"
    locations: string[],
    page: string,
    platforms: string[],
    brief: string,
    briefUrls: string[],
    shotList: string,
    folder: string,
    people: string[],
    stars: string[],
    extras: Record<string,string>,  // non-empty unmapped columns only
  }
  ```

- [ ] **Step 1: Write the failing tests**

Create `tests/normalise.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCSV } from '../js/parse.js';
import { toJobs, parseSheetDate, extractUrls, splitList } from '../js/normalise.js';

const CSV = readFileSync(new URL('./fixtures/content-schedule.csv', import.meta.url), 'utf8');
const JOBS = toJobs(parseCSV(CSV));

test('parseSheetDate converts the sheet format to an ISO date', () => {
  assert.equal(parseSheetDate('Monday, 3 August 2026'), '2026-08-03');
  assert.equal(parseSheetDate('Sunday, 9 August 2026'), '2026-08-09');
});

test('parseSheetDate tolerates padding and returns null on junk', () => {
  assert.equal(parseSheetDate('  Tuesday, 4 August 2026  '), '2026-08-04');
  assert.equal(parseSheetDate('sometime next week'), null);
  assert.equal(parseSheetDate(''), null);
});

test('splitList splits and trims, dropping blanks', () => {
  assert.deepEqual(splitList('Phoebe, Zoelynn,  Soke Yee '), ['Phoebe', 'Zoelynn', 'Soke Yee']);
  assert.deepEqual(splitList(''), []);
  assert.deepEqual(splitList('Kim,,Emily'), ['Kim', 'Emily']);
});

test('extractUrls pulls links out of prose', () => {
  const urls = extractUrls('See https://example.com/a and\nhttps://example.com/b now');
  assert.deepEqual(urls, ['https://example.com/a', 'https://example.com/b']);
});

test('extractUrls strips trailing punctuation', () => {
  assert.deepEqual(extractUrls('(https://example.com/x)'), ['https://example.com/x']);
});

test('produces one job per sheet row', () => {
  assert.equal(JOBS.length, 32);
});

test('splits multiple assignees into people', () => {
  const jumping = JOBS.find(j => j.title === 'Jumping transition reel');
  assert.deepEqual(jumping.people, ['Phoebe', 'Zoelynn', 'Soke Yee', 'Steffanie']);
});

test('splits multi-value location and platform cells', () => {
  const photos = JOBS.find(j => j.title === 'NOC photos');
  assert.deepEqual(photos.locations, ['NADI', 'LAUTOKA']);
  assert.equal(photos.people.length, 9);

  const oneWord = JOBS.find(j => j.title.includes('describe trip in one word'));
  assert.deepEqual(oneWord.platforms, ['TikTok', 'Instagram Reel']);
});

test('assigns every job a resolvable date', () => {
  assert.equal(JOBS.filter(j => j.date === null).length, 0);
});

test('extras omit empty cells and include filled ones', () => {
  const withNote = JOBS.find(j => j.title.trim() === 'Day-in-the-life reel');
  assert.match(withNote.extras['NOTES'], /Flexible depending on testimonies/);

  // STARS REP, FILMED and UPLOADED? are empty across the whole sheet today,
  // so no job may carry them. This is the progressive-disclosure rule.
  for (const job of JOBS) {
    assert.ok(!('STARS REP' in job.extras), `${job.title} leaked an empty STARS REP`);
    assert.ok(!('FILMED' in job.extras), `${job.title} leaked an empty FILMED`);
    assert.ok(!('UPLOADED?' in job.extras), `${job.title} leaked an empty UPLOADED?`);
  }
});

test('never places a mapped column into extras', () => {
  for (const job of JOBS) {
    for (const key of Object.keys(job.extras)) {
      assert.ok(!['TITLE', 'MEDIA REP', 'IDEA/BRIEF'].includes(key), `${key} duplicated into extras`);
    }
  }
});

test('collects reference URLs out of the brief', () => {
  const jjk = JOBS.find(j => j.title === 'JJK music pose reel');
  assert.equal(jjk.briefUrls.length, 1);
  assert.match(jjk.briefUrls[0], /^https:\/\/www\.instagram\.com\/reel\//);
});

test('gives every job a unique id', () => {
  assert.equal(new Set(JOBS.map(j => j.id)).size, JOBS.length);
});
```

- [ ] **Step 2: Run the tests to confirm they fail**

Run: `node --test tests/normalise.test.js`
Expected: FAIL — cannot find module `../js/normalise.js`.

- [ ] **Step 3: Implement the normaliser**

Create `js/normalise.js`:

```js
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

/** Pull http(s) URLs out of free text, stripping trailing punctuation. */
export function extractUrls(text) {
  const found = String(text ?? '').match(/https?:\/\/[^\s]+/g) ?? [];
  return found.map(url => url.replace(/[),.]+$/, ''));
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
```

- [ ] **Step 4: Run the tests to confirm they pass**

Run: `node --test tests/normalise.test.js`
Expected: PASS, 13/13.

- [ ] **Step 5: Commit**

```bash
git add js/normalise.js tests/normalise.test.js
git commit -m "Normalise sheet rows into Job objects"
```

---

### Task 3: Derive the roster and detect near-duplicate names

The roster is derived from the sheet so crew added mid-trip appear without a redeploy. The risk this creates is a typo splitting one person in two — `Winnie` beside `Winne` — so the real person sees three jobs instead of four and believes it. Detect and report; never merge, never drop.

**Files:**
- Create: `js/roster.js`
- Create: `tests/roster.test.js`

**Interfaces:**
- Consumes: `Job[]` from `js/normalise.js`
- Produces:
  - `levenshtein(a: string, b: string) -> number`
  - `buildRoster(jobs: Job[]) -> { names: string[], byPerson: Map<string, Job[]>, duplicates: Array<{a: string, b: string}> }`

  `names` is sorted alphabetically, case-insensitively. `byPerson` maps the exact sheet spelling to that person's jobs, in sheet order.

- [ ] **Step 1: Write the failing tests**

Create `tests/roster.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCSV } from '../js/parse.js';
import { toJobs } from '../js/normalise.js';
import { buildRoster, levenshtein } from '../js/roster.js';

const CSV = readFileSync(new URL('./fixtures/content-schedule.csv', import.meta.url), 'utf8');
const JOBS = toJobs(parseCSV(CSV));

test('levenshtein measures edit distance', () => {
  assert.equal(levenshtein('Winne', 'Winnie'), 1);
  assert.equal(levenshtein('Kim', 'Kim'), 0);
  assert.equal(levenshtein('Emily', 'Jershon'), 7);
});

test('derives thirty crew from the real sheet', () => {
  const { names } = buildRoster(JOBS);
  assert.equal(names.length, 30);
});

test('indexes each person against their own jobs', () => {
  const { byPerson } = buildRoster(JOBS);
  assert.equal(byPerson.get('Phoebe').length, 4);
  assert.equal(byPerson.get('Emily').length, 4);
  assert.equal(byPerson.get('Jershon').length, 4);
  assert.equal(byPerson.get('Winne').length, 4);
  assert.equal(byPerson.get('Sanjay').length, 1);
});

test('every assignment reaches exactly one person bucket', () => {
  const { byPerson } = buildRoster(JOBS);
  const indexed = [...byPerson.values()].reduce((sum, jobs) => sum + jobs.length, 0);
  const assigned = JOBS.reduce((sum, job) => sum + job.people.length, 0);
  assert.equal(indexed, assigned, 'an assignment was dropped or duplicated');
});

test('sorts names case-insensitively', () => {
  const { names } = buildRoster(JOBS);
  const expected = [...names].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  assert.deepEqual(names, expected);
});

test('the real sheet currently has no near-duplicates', () => {
  const { duplicates } = buildRoster(JOBS);
  assert.deepEqual(duplicates, []);
});

test('flags a one-character typo as a near-duplicate', () => {
  const jobs = [
    { id: 'a', people: ['Winne'] },
    { id: 'b', people: ['Winnie'] },
  ];
  const { duplicates, names } = buildRoster(jobs);
  assert.equal(duplicates.length, 1);
  assert.deepEqual([duplicates[0].a, duplicates[0].b].sort(), ['Winne', 'Winnie']);
  assert.equal(names.length, 2, 'both spellings must still be listed');
});

test('flags case and whitespace variants', () => {
  const { duplicates } = buildRoster([
    { id: 'a', people: ['Soke Yee'] },
    { id: 'b', people: ['soke yee'] },
  ]);
  assert.equal(duplicates.length, 1);
});

test('does not flag genuinely different short names', () => {
  const { duplicates } = buildRoster([
    { id: 'a', people: ['Kim'] },
    { id: 'b', people: ['Tim'] },
    { id: 'c', people: ['Max'] },
  ]);
  assert.deepEqual(duplicates, [], 'short distinct names must not be merged');
});
```

- [ ] **Step 2: Run the tests to confirm they fail**

Run: `node --test tests/roster.test.js`
Expected: FAIL — cannot find module `../js/roster.js`.

- [ ] **Step 3: Implement the roster**

Create `js/roster.js`:

```js
/** Derives the crew list from the sheet and reports ambiguous spellings. */

/** Standard iterative Levenshtein edit distance. */
export function levenshtein(a, b) {
  if (a === b) return 0;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);

  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + cost);
    }
    previous = current;
  }
  return previous[b.length];
}

/** Case- and space-insensitive comparison key. */
function key(name) {
  return name.toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Build the crew list and the person → jobs index.
 *
 * Names are reported as near-duplicates, never merged: merging would
 * guess which spelling is correct, and guessing wrong hides a real job.
 */
export function buildRoster(jobs) {
  const byPerson = new Map();

  for (const job of jobs) {
    for (const person of job.people ?? []) {
      if (!byPerson.has(person)) byPerson.set(person, []);
      byPerson.get(person).push(job);
    }
  }

  const names = [...byPerson.keys()].sort((a, b) =>
    a.toLowerCase().localeCompare(b.toLowerCase()));

  const duplicates = [];
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      const [a, b] = [names[i], names[j]];
      const [ka, kb] = [key(a), key(b)];

      // Identical once case and spacing are ignored.
      if (ka === kb) { duplicates.push({ a, b }); continue; }

      // A single typo, but only for names long enough that one edit is
      // unlikely to be a genuinely different name (Kim vs Tim, Max vs Mac).
      if (Math.min(ka.length, kb.length) >= 5 && levenshtein(ka, kb) === 1) {
        duplicates.push({ a, b });
      }
    }
  }

  return { names, byPerson, duplicates };
}
```

- [ ] **Step 4: Run the tests to confirm they pass**

Run: `node --test tests/roster.test.js`
Expected: PASS, 9/9.

- [ ] **Step 5: Commit**

```bash
git add js/roster.js tests/roster.test.js
git commit -m "Derive roster from sheet and flag near-duplicate names"
```

---

### Task 4: Fiji-time day logic

The trip spans Melbourne (UTC+10) and Fiji (UTC+12). A phone left on Melbourne time shows the wrong day for the last two hours of every Fijian day, which would put the wrong shoot list in someone's hand at 10pm. "Today" is therefore always computed in `Pacific/Fiji`.

**Files:**
- Create: `js/days.js`
- Create: `tests/days.test.js`

**Interfaces:**
- Consumes: `Job[]` from `js/normalise.js`
- Produces:
  - `todayInFiji(now?: Date) -> string` — ISO date in `Pacific/Fiji`
  - `dayStatus(date: string, today: string) -> 'past' | 'today' | 'future'`
  - `groupByDay(jobs: Job[]) -> Array<{ date: string|null, label: string, jobs: Job[] }>` sorted ascending, undated last
  - `formatDayShort(date: string) -> string` — `"2026-08-03"` → `"Mon 3 Aug"`

- [ ] **Step 1: Write the failing tests**

Create `tests/days.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCSV } from '../js/parse.js';
import { toJobs } from '../js/normalise.js';
import { todayInFiji, dayStatus, groupByDay, formatDayShort } from '../js/days.js';

const CSV = readFileSync(new URL('./fixtures/content-schedule.csv', import.meta.url), 'utf8');
const JOBS = toJobs(parseCSV(CSV));

test('todayInFiji uses Fiji time, not the host timezone', () => {
  // 2026-08-03T20:00Z is 04 Aug 08:00 in Fiji (UTC+12).
  assert.equal(todayInFiji(new Date('2026-08-03T20:00:00Z')), '2026-08-04');
  // 2026-08-03T11:00Z is still 03 Aug 23:00 in Fiji.
  assert.equal(todayInFiji(new Date('2026-08-03T11:00:00Z')), '2026-08-03');
});

test('todayInFiji differs from Melbourne time late in the Fijian day', () => {
  // 22:00 Fiji on 5 Aug is 20:00 Melbourne on the same date — but at
  // 2026-08-05T12:30Z Fiji has ticked to the 6th while Melbourne has not.
  assert.equal(todayInFiji(new Date('2026-08-05T12:30:00Z')), '2026-08-06');
});

test('dayStatus classifies relative to today', () => {
  assert.equal(dayStatus('2026-08-02', '2026-08-05'), 'past');
  assert.equal(dayStatus('2026-08-05', '2026-08-05'), 'today');
  assert.equal(dayStatus('2026-08-09', '2026-08-05'), 'future');
});

test('groups the real sheet into its eight shoot days', () => {
  const days = groupByDay(JOBS);
  assert.equal(days.length, 8);
  assert.deepEqual(days.map(d => d.jobs.length), [5, 6, 7, 7, 2, 1, 2, 2]);
});

test('orders days ascending', () => {
  const dates = groupByDay(JOBS).map(d => d.date);
  assert.deepEqual(dates, [...dates].sort());
  assert.equal(dates[0], '2026-08-03');
  assert.equal(dates.at(-1), '2026-08-10');
});

test('carries the sheet label through for display', () => {
  assert.equal(groupByDay(JOBS)[0].label, 'Monday, 3 August 2026');
});

test('places undated jobs last rather than dropping them', () => {
  const withUndated = [...JOBS, {
    id: 'x', title: 'Mystery', date: null, dateLabel: '', people: ['Kim'],
  }];
  const days = groupByDay(withUndated);
  assert.equal(days.at(-1).date, null);
  assert.equal(days.at(-1).jobs.length, 1);
  assert.equal(days.reduce((n, d) => n + d.jobs.length, 0), withUndated.length);
});

test('formatDayShort renders a compact label', () => {
  assert.equal(formatDayShort('2026-08-03'), 'Mon 3 Aug');
  assert.equal(formatDayShort('2026-08-10'), 'Mon 10 Aug');
});
```

- [ ] **Step 2: Run the tests to confirm they fail**

Run: `node --test tests/days.test.js`
Expected: FAIL — cannot find module `../js/days.js`.

- [ ] **Step 3: Implement the day logic**

Create `js/days.js`:

```js
/** Day grouping and "today", always evaluated in Fiji time. */

export const TIMEZONE = 'Pacific/Fiji';

const ISO_IN_FIJI = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit',
});

const SHORT_LABEL = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short',
});

/**
 * Today's date in Fiji as "YYYY-MM-DD".
 *
 * Pinned to Fiji rather than the device clock: a phone still set to
 * Melbourne time is two hours behind and would show the wrong day's
 * shoot list every evening.
 */
export function todayInFiji(now = new Date()) {
  return ISO_IN_FIJI.format(now);   // en-CA formats as YYYY-MM-DD
}

export function dayStatus(date, today) {
  if (date === today) return 'today';
  return date < today ? 'past' : 'future';
}

/** "2026-08-03" -> "Mon 3 Aug" */
export function formatDayShort(date) {
  return SHORT_LABEL.format(new Date(`${date}T00:00:00Z`)).replace(',', '');
}

/** Group jobs by shoot day, ascending, with undated jobs last. */
export function groupByDay(jobs) {
  const byDate = new Map();

  for (const job of jobs) {
    const key = job.date ?? '';
    if (!byDate.has(key)) {
      byDate.set(key, { date: job.date ?? null, label: job.dateLabel || 'Date to be confirmed', jobs: [] });
    }
    byDate.get(key).jobs.push(job);
  }

  return [...byDate.values()].sort((a, b) => {
    if (a.date === null) return 1;
    if (b.date === null) return -1;
    return a.date.localeCompare(b.date);
  });
}
```

- [ ] **Step 4: Run the tests to confirm they pass**

Run: `node --test tests/days.test.js`
Expected: PASS, 8/8.

- [ ] **Step 5: Commit**

```bash
git add js/days.js tests/days.test.js
git commit -m "Add Fiji-time day grouping and today classification"
```

---

### Task 5: Three-layer store and the snapshot generator

Designed against silent staleness: someone opens the site with no signal, sees a cached roster, and shoots the wrong thing. The layer in use is always reported to the caller so the UI can say so.

**Files:**
- Create: `js/store.js`
- Create: `tools/build-snapshot.mjs`
- Create: `js/snapshot.js` (generated by the tool)
- Create: `tests/store.test.js`

**Interfaces:**
- Consumes: `parseCSV`, `toJobs`
- Produces:
  - `CSV_URL: string`
  - `CACHE_KEY: string` — `'roster-csv-cache-v1'`
  - `STALE_AFTER_MS: number` — 12 hours
  - `loadData(deps) -> Promise<Result>` where
    `deps = { fetchImpl, storage, snapshot, now }` (all injectable for tests) and
    `Result = { jobs: Job[], source: 'live'|'cache'|'snapshot', lastSynced: string|null, isStale: boolean, error: string|null }`
  - `isStale(lastSynced: string|null, now: Date) -> boolean`

- [ ] **Step 1: Generate the snapshot**

Create `tools/build-snapshot.mjs`:

```js
/** Regenerate js/snapshot.js from the live published CSV. Run: npm run snapshot */
import { writeFileSync } from 'node:fs';
import { CSV_URL } from '../js/store.js';

const response = await fetch(CSV_URL);
if (!response.ok) throw new Error(`Snapshot fetch failed: HTTP ${response.status}`);

const csv = await response.text();
if (!csv.startsWith('TITLE')) throw new Error('Unexpected CSV payload; refusing to write snapshot');

const contents = `/**
 * Generated by tools/build-snapshot.mjs — do not edit by hand.
 * Last resort fallback when the live sheet and the cache are both unavailable.
 */
export const SNAPSHOT_TAKEN_AT = ${JSON.stringify(new Date().toISOString())};
export const SNAPSHOT_CSV = ${JSON.stringify(csv)};
`;

writeFileSync(new URL('../js/snapshot.js', import.meta.url), contents);
console.log(`Snapshot written: ${csv.length} bytes`);
```

- [ ] **Step 2: Write the failing tests**

Create `tests/store.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadData, isStale, CACHE_KEY, STALE_AFTER_MS } from '../js/store.js';

const CSV = readFileSync(new URL('./fixtures/content-schedule.csv', import.meta.url), 'utf8');
const NOW = new Date('2026-08-05T02:00:00Z');

/** Minimal in-memory stand-in for localStorage. */
function makeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k),
    _map: map,
  };
}

const ok = () => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(CSV) });
const dead = () => Promise.reject(new Error('offline'));
const snapshot = { SNAPSHOT_CSV: CSV, SNAPSHOT_TAKEN_AT: '2026-08-01T00:00:00Z' };

test('uses the live sheet when the fetch succeeds', async () => {
  const result = await loadData({ fetchImpl: ok, storage: makeStorage(), snapshot, now: NOW });
  assert.equal(result.source, 'live');
  assert.equal(result.jobs.length, 32);
  assert.equal(result.error, null);
  assert.equal(result.isStale, false);
});

test('writes a successful fetch into the cache', async () => {
  const storage = makeStorage();
  await loadData({ fetchImpl: ok, storage, snapshot, now: NOW });
  const cached = JSON.parse(storage.getItem(CACHE_KEY));
  assert.equal(cached.csv, CSV);
  assert.equal(cached.at, NOW.toISOString());
});

test('falls back to the cache when the network fails', async () => {
  const storage = makeStorage({
    [CACHE_KEY]: JSON.stringify({ csv: CSV, at: '2026-08-05T01:00:00Z' }),
  });
  const result = await loadData({ fetchImpl: dead, storage, snapshot, now: NOW });
  assert.equal(result.source, 'cache');
  assert.equal(result.jobs.length, 32);
  assert.equal(result.lastSynced, '2026-08-05T01:00:00Z');
  assert.match(result.error, /offline/);
});

test('falls back to the snapshot when network and cache both fail', async () => {
  const result = await loadData({ fetchImpl: dead, storage: makeStorage(), snapshot, now: NOW });
  assert.equal(result.source, 'snapshot');
  assert.equal(result.jobs.length, 32);
});

test('treats a non-200 response as a failure', async () => {
  const notFound = () => Promise.resolve({ ok: false, status: 404, text: () => Promise.resolve('') });
  const result = await loadData({ fetchImpl: notFound, storage: makeStorage(), snapshot, now: NOW });
  assert.equal(result.source, 'snapshot');
  assert.match(result.error, /404/);
});

test('rejects a login page masquerading as CSV', async () => {
  const html = () => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve('<!DOCTYPE html><html>') });
  const result = await loadData({ fetchImpl: html, storage: makeStorage(), snapshot, now: NOW });
  assert.equal(result.source, 'snapshot');
});

test('survives corrupt cached JSON', async () => {
  const storage = makeStorage({ [CACHE_KEY]: 'not json{' });
  const result = await loadData({ fetchImpl: dead, storage, snapshot, now: NOW });
  assert.equal(result.source, 'snapshot');
});

test('isStale trips after twelve hours', () => {
  assert.equal(isStale(new Date(NOW.getTime() - 1000).toISOString(), NOW), false);
  assert.equal(isStale(new Date(NOW.getTime() - STALE_AFTER_MS - 1).toISOString(), NOW), true);
  assert.equal(isStale(null, NOW), true);
});

test('marks an old cache as stale', async () => {
  const storage = makeStorage({
    [CACHE_KEY]: JSON.stringify({ csv: CSV, at: '2026-08-01T00:00:00Z' }),
  });
  const result = await loadData({ fetchImpl: dead, storage, snapshot, now: NOW });
  assert.equal(result.isStale, true);
});
```

- [ ] **Step 3: Run the tests to confirm they fail**

Run: `node --test tests/store.test.js`
Expected: FAIL — cannot find module `../js/store.js`.

- [ ] **Step 4: Implement the store**

Create `js/store.js`:

```js
/** Three-layer data loading: live sheet, then cache, then baked snapshot. */

import { parseCSV } from './parse.js';
import { toJobs } from './normalise.js';

export const CSV_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vR7O1hwKp43vfSsP_xqcpfs1876MkWQhMbBbztzJl8yYTlqXHkI1o8ccwebcq5OeQ/pub?gid=440127887&single=true&output=csv';

export const CACHE_KEY = 'roster-csv-cache-v1';
export const STALE_AFTER_MS = 12 * 60 * 60 * 1000;

/** A published CSV always starts with the header row. Anything else is an error page. */
function looksLikeRoster(text) {
  return typeof text === 'string' && text.trimStart().startsWith('TITLE');
}

export function isStale(lastSynced, now = new Date()) {
  if (!lastSynced) return true;
  return now.getTime() - new Date(lastSynced).getTime() > STALE_AFTER_MS;
}

function build(csv, source, lastSynced, now, error) {
  return {
    jobs: toJobs(parseCSV(csv)),
    source,
    lastSynced,
    isStale: source === 'live' ? false : isStale(lastSynced, now),
    error: error ? String(error.message ?? error) : null,
  };
}

/**
 * Load the roster, degrading through three layers.
 *
 * All collaborators are injected so the whole ladder is testable without a
 * browser. The source is always reported: the UI must be able to tell the
 * user which layer they are looking at.
 */
export async function loadData({
  fetchImpl = fetch,
  storage = globalThis.localStorage,
  snapshot = {},
  now = new Date(),
} = {}) {
  let failure = null;

  // Layer 1 — live.
  try {
    const response = await fetchImpl(`${CSV_URL}&_=${now.getTime()}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const csv = await response.text();
    if (!looksLikeRoster(csv)) throw new Error('Response was not roster CSV');

    const at = now.toISOString();
    try { storage?.setItem(CACHE_KEY, JSON.stringify({ csv, at })); } catch { /* quota — not fatal */ }
    return build(csv, 'live', at, now, null);
  } catch (error) {
    failure = error;
  }

  // Layer 2 — last good copy.
  try {
    const raw = storage?.getItem(CACHE_KEY);
    if (raw) {
      const { csv, at } = JSON.parse(raw);
      if (looksLikeRoster(csv)) return build(csv, 'cache', at, now, failure);
    }
  } catch { /* corrupt cache — fall through */ }

  // Layer 3 — baked snapshot.
  if (looksLikeRoster(snapshot.SNAPSHOT_CSV)) {
    return build(snapshot.SNAPSHOT_CSV, 'snapshot', snapshot.SNAPSHOT_TAKEN_AT ?? null, now, failure);
  }

  return { jobs: [], source: 'none', lastSynced: null, isStale: true, error: String(failure?.message ?? 'No data available') };
}
```

- [ ] **Step 5: Run the tests to confirm they pass**

Run: `node --test tests/store.test.js`
Expected: PASS, 9/9.

- [ ] **Step 6: Generate the snapshot and run the whole suite**

```bash
npm run snapshot
node --test
```

Expected: snapshot written (~12,500 bytes), all suites pass.

- [ ] **Step 7: Commit**

```bash
git add js/store.js js/snapshot.js tools/build-snapshot.mjs tests/store.test.js
git commit -m "Add three-layer store with cache and snapshot fallback"
```

---

### Task 6: HTML shell and stylesheet

Palette and typography copied verbatim from the Z04 site so the two read as a pair. **Do not edit the Z04 directory** — it is reference only.

**Files:**
- Create: `index.html`
- Create: `tools/serve.mjs`

**Interfaces:**
- Consumes: nothing yet — `js/app.js` arrives in Task 7
- Note: this file references `manifest.webmanifest` and `js/app.js`, which are created in
  Tasks 9 and 7. Two console 404s between here and there are expected and are not defects.
- Produces: the DOM contract every view renders into:
  - `#sync-bar`, `#name-bar`, `#tab-bar`, `#view`, `#footer-note`
  - Tab buttons carry `data-tab="mine|today|all"`

- [ ] **Step 1: Create the shell**

Create `index.html`:

```html
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>Believe Fiji 2026 · Media Roster</title>
<meta name="description" content="Daily media roster for the Believe Fiji 2026 trip: what you are filming, when, where, and with whom.">
<meta name="theme-color" content="#15171a">
<link rel="manifest" href="manifest.webmanifest">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Oswald:wght@400;500;600;700&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500;600&display=swap" rel="stylesheet">
<style>
  :root{
    --graphite:#15171a; --graphite-2:#0f1113;
    --panel:#1d2124; --panel-2:#242a2d;
    --border:#2d3336; --border-soft:#252a2d;
    --ink:#ece9e1; --ink-dim:#9a9990; --ink-faint:#68675f;
    --amber:#e8a23d; --amber-ink:#3a2a10; --amber-dim:rgba(232,162,61,.14);
    --teal:#49b7a8; --teal-ink:#0c2b27; --teal-dim:rgba(73,183,168,.14);
    --danger:#d9635a; --danger-dim:rgba(217,99,90,.14);
    --radius:10px;
    --font-display:'Oswald',sans-serif;
    --font-body:'IBM Plex Sans',sans-serif;
    --font-mono:'IBM Plex Mono',monospace;
    --maxw:840px;
  }
  *{box-sizing:border-box;}
  html{-webkit-text-size-adjust:100%; text-size-adjust:100%;}
  body{
    margin:0;
    background:radial-gradient(1200px 600px at 50% -10%, #1a1d20 0%, var(--graphite) 55%), var(--graphite);
    color:var(--ink); font-family:var(--font-body); line-height:1.6;
    -webkit-font-smoothing:antialiased;
    padding-bottom:env(safe-area-inset-bottom);
  }
  a{color:var(--teal); overflow-wrap:anywhere;}
  a:focus-visible, button:focus-visible, select:focus-visible, input:focus-visible{
    outline:2px solid var(--amber); outline-offset:2px;
  }
  .wrap{max-width:var(--maxw); margin:0 auto; padding:0 16px;}

  /* ---------- sync bar ---------- */
  #sync-bar{
    font-family:var(--font-mono); font-size:11px; letter-spacing:.04em;
    padding:7px 16px; border-bottom:1px solid var(--border-soft);
    color:var(--ink-faint); display:flex; gap:10px; align-items:center;
  }
  #sync-bar .dot{width:7px; height:7px; border-radius:50%; background:var(--teal); flex-shrink:0;}
  #sync-bar.stale{background:var(--amber-dim); color:var(--amber); border-bottom-color:var(--amber);}
  #sync-bar.stale .dot{background:var(--amber);}
  #sync-bar.offline{background:var(--danger-dim); color:var(--danger); border-bottom-color:var(--danger);}
  #sync-bar.offline .dot{background:var(--danger);}
  #sync-bar .grow{flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;}
  #sync-bar button{
    background:none; border:1px solid currentColor; color:inherit; border-radius:5px;
    font-family:var(--font-mono); font-size:11px; padding:3px 9px; cursor:pointer; flex-shrink:0;
  }

  /* ---------- name bar ---------- */
  #name-bar{padding:18px 16px 12px; max-width:var(--maxw); margin:0 auto;}
  #name-bar .who{font-family:var(--font-display); font-size:clamp(26px,7vw,38px); text-transform:uppercase; line-height:1.05;}
  #name-bar .count{font-family:var(--font-mono); font-size:12px; color:var(--ink-dim); margin-top:4px;}
  #name-bar button.change{
    margin-top:10px; background:none; border:1px solid var(--border); color:var(--ink-dim);
    border-radius:6px; padding:6px 12px; font-family:var(--font-mono); font-size:12px; cursor:pointer;
  }

  /* ---------- tabs ---------- */
  #tab-bar{
    position:sticky; top:0; z-index:10; display:flex; gap:2px;
    background:rgba(15,17,19,.94); backdrop-filter:blur(8px);
    border-bottom:1px solid var(--border-soft); padding:0 16px;
    max-width:var(--maxw); margin:0 auto;
  }
  #tab-bar button{
    flex:1; background:none; border:none; border-bottom:2px solid transparent;
    color:var(--ink-faint); font-family:var(--font-mono); font-size:12px;
    letter-spacing:.08em; text-transform:uppercase; padding:13px 4px; cursor:pointer;
  }
  #tab-bar button[aria-selected="true"]{color:var(--amber); border-bottom-color:var(--amber);}

  /* ---------- day + card ---------- */
  #view{max-width:var(--maxw); margin:0 auto; padding:8px 16px 64px;}
  .day{margin:22px 0 0;}
  .day-head{
    display:flex; align-items:baseline; gap:10px; padding:8px 0;
    border-bottom:1px solid var(--border-soft); margin-bottom:12px;
  }
  .day-head h2{
    font-family:var(--font-display); font-size:16px; text-transform:uppercase;
    letter-spacing:.04em; margin:0; color:var(--ink);
  }
  .day-head .tag{font-family:var(--font-mono); font-size:11px; color:var(--ink-faint);}
  .day.is-today .day-head h2{color:var(--amber);}
  .day.is-past{opacity:.5;}

  .card{
    background:var(--panel); border:1px solid var(--border);
    border-radius:var(--radius); padding:15px 16px; margin-bottom:11px;
  }
  .day.is-today .card{border-color:#3a4145;}
  .card h3{font-family:var(--font-display); font-size:17px; font-weight:500; margin:0 0 9px; color:var(--ink);}
  .chips{display:flex; flex-wrap:wrap; gap:6px; margin-bottom:10px;}
  .chip{
    font-family:var(--font-mono); font-size:10.5px; letter-spacing:.05em;
    padding:3px 8px; border-radius:4px; background:var(--panel-2);
    color:var(--ink-dim); border:1px solid var(--border);
  }
  .chip.loc{color:var(--amber); border-color:rgba(232,162,61,.3); background:var(--amber-dim);}
  .chip.plat{color:var(--teal); border-color:rgba(73,183,168,.3); background:var(--teal-dim);}
  .field{margin-top:11px; padding-top:11px; border-top:1px dashed var(--border-soft);}
  .field .k{
    font-family:var(--font-mono); font-size:10px; letter-spacing:.1em;
    text-transform:uppercase; color:var(--ink-faint); margin-bottom:5px;
  }
  .field .v{white-space:pre-wrap; color:var(--ink-dim); font-size:14.5px;}
  .links{display:flex; flex-wrap:wrap; gap:7px; margin-top:9px;}
  .links a{
    font-family:var(--font-mono); font-size:11.5px; text-decoration:none;
    border:1px solid var(--border); border-radius:6px; padding:6px 11px;
    background:var(--panel-2); display:inline-block;
  }
  .crew{font-family:var(--font-mono); font-size:12px; color:var(--ink-dim);}
  .crew b{color:var(--amber); font-weight:500;}

  /* ---------- picker, filters, states ---------- */
  .picker{padding:8px 0 40px;}
  .picker input{
    width:100%; padding:12px 14px; border-radius:8px; font-size:16px;
    background:var(--panel); border:1px solid var(--border);
    color:var(--ink); font-family:var(--font-body); margin-bottom:12px;
  }
  .picker .grid{display:grid; grid-template-columns:repeat(auto-fill,minmax(140px,1fr)); gap:8px;}
  .picker .grid button{
    background:var(--panel); border:1px solid var(--border); color:var(--ink);
    border-radius:8px; padding:13px 10px; font-family:var(--font-body);
    font-size:15px; cursor:pointer; text-align:left;
  }
  .picker .grid button:hover{border-color:var(--amber); color:var(--amber);}
  .filters{display:flex; flex-wrap:wrap; gap:8px; margin:4px 0 8px;}
  .filters select{
    background:var(--panel); border:1px solid var(--border); color:var(--ink);
    border-radius:6px; padding:8px 10px; font-family:var(--font-mono); font-size:12px;
  }
  .empty{
    text-align:center; padding:40px 20px; color:var(--ink-faint);
    font-family:var(--font-mono); font-size:13px; line-height:1.8;
  }
  .empty strong{display:block; color:var(--ink-dim); font-size:15px; margin-bottom:6px;}
  .stepper{display:flex; align-items:center; gap:10px; margin:4px 0 12px;}
  .stepper button{
    background:var(--panel); border:1px solid var(--border); color:var(--ink);
    border-radius:6px; width:38px; height:34px; font-size:16px; cursor:pointer;
  }
  .stepper .label{
    flex:1; text-align:center; font-family:var(--font-mono); font-size:12.5px; color:var(--ink-dim);
  }
  #footer-note{
    max-width:var(--maxw); margin:0 auto; padding:0 16px 40px;
    font-family:var(--font-mono); font-size:11px; color:var(--ink-faint); line-height:1.7;
  }
  #footer-note .warn{color:var(--amber);}
</style>
</head>
<body>
  <div id="sync-bar"><span class="dot"></span><span class="grow">Loading roster…</span></div>
  <div id="name-bar"></div>
  <nav id="tab-bar" role="tablist">
    <button role="tab" data-tab="mine" aria-selected="true">My jobs</button>
    <button role="tab" data-tab="today" aria-selected="false">Today</button>
    <button role="tab" data-tab="all" aria-selected="false">All</button>
  </nav>
  <main id="view"></main>
  <footer id="footer-note"></footer>
  <script type="module" src="js/app.js"></script>
</body>
</html>
```

- [ ] **Step 2: Add a dependency-free dev server**

ES modules will not load from `file://` — the browser blocks them as cross-origin. A local
HTTP server is required for every browser check from here on.

Create `tools/serve.mjs`:

```js
/** Minimal static server for local checks. Run: node tools/serve.mjs */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const TYPES = {
  html: 'text/html', js: 'text/javascript', json: 'application/json',
  webmanifest: 'application/manifest+json', csv: 'text/csv', css: 'text/css',
};

const root = new URL('../', import.meta.url);

createServer(async (request, response) => {
  const path = decodeURIComponent(request.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
  try {
    const body = await readFile(new URL(path, root));
    response.writeHead(200, { 'content-type': TYPES[path.split('.').pop()] ?? 'text/plain' });
    response.end(body);
  } catch {
    response.writeHead(404).end('Not found');
  }
}).listen(8080, () => console.log('http://localhost:8080'));
```

Run it and open `http://localhost:8080`:

```bash
node tools/serve.mjs
```

Expected: the page loads dark with a three-tab bar. A console 404 for `js/app.js` is expected
at this stage — that file arrives in Task 7.

- [ ] **Step 3: Commit**

```bash
git add index.html tools/serve.mjs
git commit -m "Add app shell and stylesheet matching the Z04 visual language"
```

---

### Task 7: Views — name picker and My jobs

**Files:**
- Create: `js/views.js`
- Create: `js/app.js`
- Create: `tests/views.test.js`

**Interfaces:**
- Consumes: `Job[]`, `buildRoster`, `groupByDay`, `todayInFiji`, `dayStatus`, `formatDayShort`
- Produces (all pure string-returning, so they are testable without a DOM):
  - `renderJobCard(job, { highlight?: string }) -> string`
  - `renderDays(days, today, { highlight?: string, emptyMessage?: string }) -> string`
  - `renderPicker(names, query) -> string`
  - `renderMine(name, jobs, today) -> string`
  - `escapeHtml(text) -> string`
  - `linkify(text) -> string`

  `js/app.js` owns state: `{ name, tab, day, data, roster }`, persists the chosen name under `localStorage['roster-name']`, and re-renders on change.

- [ ] **Step 1: Write the failing tests**

Create `tests/views.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCSV } from '../js/parse.js';
import { toJobs } from '../js/normalise.js';
import { escapeHtml, linkify, renderJobCard, renderPicker, renderMine } from '../js/views.js';

const CSV = readFileSync(new URL('./fixtures/content-schedule.csv', import.meta.url), 'utf8');
const JOBS = toJobs(parseCSV(CSV));
const byTitle = t => JOBS.find(j => j.title.trim() === t);

test('escapeHtml neutralises injection from sheet content', () => {
  assert.equal(escapeHtml('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;');
  assert.equal(escapeHtml('Tom & "Jerry"'), 'Tom &amp; &quot;Jerry&quot;');
});

test('linkify escapes first, then links', () => {
  const html = linkify('see https://example.com/a <b>x</b>');
  assert.ok(html.includes('<a href="https://example.com/a"'));
  assert.ok(html.includes('&lt;b&gt;'), 'raw HTML from the sheet must stay escaped');
});

test('a job card carries the essentials', () => {
  const html = renderJobCard(byTitle('Jumping transition reel'));
  assert.ok(html.includes('Jumping transition reel'));
  assert.ok(html.includes('NADI'));
  assert.ok(html.includes('Instagram Reel'));
  assert.ok(html.includes('Phoebe'));
  assert.ok(html.includes('drive.google.com'), 'footage folder link missing');
});

test('a job card preserves a multi-line brief', () => {
  const html = renderJobCard(byTitle('NOC countdown #1'));
  assert.ok(html.includes('Night of celebration'));
  assert.ok(html.includes('1x shot of star talking'), 'shot list missing');
});

test('empty fields are omitted entirely', () => {
  const withShotList = renderJobCard(byTitle('NOC countdown #1'));
  assert.ok(withShotList.includes('Shot list'), 'guard: this job does have a shot list');

  const html = renderJobCard(byTitle('NOC setup'));
  assert.ok(!html.includes('Shot list'), 'empty shot list should not render a heading');
  assert.ok(!html.includes('STARS REP'));
  assert.ok(!html.includes('FILMED'));
});

test('a filled extra column does render', () => {
  const html = renderJobCard(byTitle('Day-in-the-life reel'));
  assert.ok(html.includes('NOTES'));
  assert.ok(html.includes('Flexible depending on testimonies'));
});

test('the highlighted person is marked among their crew', () => {
  const html = renderJobCard(byTitle('Jumping transition reel'), { highlight: 'Zoelynn' });
  assert.ok(html.includes('<b>Zoelynn</b>'));
});

test('the picker lists and filters names', () => {
  const names = ['Abigail', 'Emily', 'Phoebe'];
  assert.ok(renderPicker(names, '').includes('Phoebe'));
  const filtered = renderPicker(names, 'em');
  assert.ok(filtered.includes('Emily'));
  assert.ok(!filtered.includes('Phoebe'));
});

test('the picker explains an unmatched search rather than showing nothing', () => {
  const html = renderPicker(['Emily'], 'zzz');
  assert.ok(/not listed/i.test(html));
});

test('My jobs states plainly when there is nothing on today', () => {
  const html = renderMine('Sanjay', JOBS.filter(j => j.people.includes('Sanjay')), '2026-08-09');
  assert.ok(/nothing/i.test(html));
});

test('My jobs shows today\'s work when there is some', () => {
  const html = renderMine('Phoebe', JOBS.filter(j => j.people.includes('Phoebe')), '2026-08-03');
  assert.ok(html.includes('im so ready for missions'));
});
```

- [ ] **Step 2: Run the tests to confirm they fail**

Run: `node --test tests/views.test.js`
Expected: FAIL — cannot find module `../js/views.js`.

- [ ] **Step 3: Implement the views**

Create `js/views.js`:

```js
/** Pure string renderers — no DOM access, so they are testable under Node. */

import { groupByDay, dayStatus, formatDayShort } from './days.js';

export function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Escape first, then turn URLs into links. Order matters for safety. */
export function linkify(text) {
  return escapeHtml(text).replace(
    /https?:\/\/[^\s<]+/g,
    url => `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`,
  );
}

function field(label, value, { pre = true } = {}) {
  if (!value || !String(value).trim()) return '';   // per-cell progressive disclosure
  const body = pre ? linkify(value) : escapeHtml(value);
  return `<div class="field"><div class="k">${escapeHtml(label)}</div><div class="v">${body}</div></div>`;
}

export function renderJobCard(job, { highlight = null } = {}) {
  const chips = [
    ...job.locations.map(l => `<span class="chip loc">${escapeHtml(l)}</span>`),
    ...job.platforms.map(p => `<span class="chip plat">${escapeHtml(p)}</span>`),
    job.page ? `<span class="chip">${escapeHtml(job.page)}</span>` : '',
  ].join('');

  const crew = job.people.length
    ? `<div class="field"><div class="k">Crew</div><div class="crew">${
        job.people.map(p => (p === highlight ? `<b>${escapeHtml(p)}</b>` : escapeHtml(p))).join(' · ')
      }</div></div>`
    : '';

  const stars = job.stars.length
    ? `<div class="field"><div class="k">Stars</div><div class="crew">${
        job.stars.map(s => escapeHtml(s)).join(' · ')}</div></div>`
    : '';

  const links = [
    job.folder ? `<a href="${escapeHtml(job.folder)}" target="_blank" rel="noopener noreferrer">↗ Footage folder</a>` : '',
    ...job.briefUrls.map((url, i) =>
      `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">↗ Reference ${job.briefUrls.length > 1 ? i + 1 : ''}</a>`),
  ].filter(Boolean).join('');

  const extras = Object.entries(job.extras).map(([k, v]) => field(k, v)).join('');

  return `<article class="card">
    <h3>${escapeHtml(job.title)}</h3>
    <div class="chips">${chips}</div>
    ${field('Brief', job.brief)}
    ${field('Shot list', job.shotList)}
    ${links ? `<div class="links">${links}</div>` : ''}
    ${crew}${stars}${extras}
  </article>`;
}

export function renderDays(days, today, { highlight = null, emptyMessage = 'Nothing scheduled.' } = {}) {
  if (days.length === 0) return `<div class="empty">${escapeHtml(emptyMessage)}</div>`;

  return days.map(day => {
    const status = day.date ? dayStatus(day.date, today) : 'future';
    const short = day.date ? formatDayShort(day.date) : 'TBC';
    return `<section class="day is-${status}">
      <div class="day-head">
        <h2>${escapeHtml(short)}</h2>
        <span class="tag">${status === 'today' ? 'TODAY' : ''} ${day.jobs.length} job${day.jobs.length === 1 ? '' : 's'}</span>
      </div>
      ${day.jobs.map(job => renderJobCard(job, { highlight })).join('')}
    </section>`;
  }).join('');
}

export function renderPicker(names, query = '') {
  const q = query.trim().toLowerCase();
  const matches = q ? names.filter(n => n.toLowerCase().includes(q)) : names;

  const list = matches.length
    ? `<div class="grid">${matches.map(n =>
        `<button data-name="${escapeHtml(n)}">${escapeHtml(n)}</button>`).join('')}</div>`
    : `<div class="empty"><strong>Not listed yet</strong>
         Names appear here once you have a job on the schedule.<br>
         If you expected to see yours, check with the media lead.</div>`;

  return `<div class="picker">
    <input id="picker-search" type="search" placeholder="Find your name…"
           value="${escapeHtml(query)}" autocomplete="off">
    ${list}
  </div>`;
}

export function renderMine(name, jobs, today) {
  const days = groupByDay(jobs);
  const todayJobs = days.find(d => d.date === today);

  const banner = todayJobs
    ? ''
    : `<div class="empty"><strong>Nothing for you today</strong>
         You have no jobs scheduled on ${escapeHtml(formatDayShort(today))}.<br>
         Your upcoming jobs are below.</div>`;

  return banner + renderDays(days, today, {
    highlight: name,
    emptyMessage: 'You have no jobs on the schedule yet.',
  });
}
```

- [ ] **Step 4: Run the tests to confirm they pass**

Run: `node --test tests/views.test.js`
Expected: PASS, 11/11.

- [ ] **Step 5: Wire up the app**

Create `js/app.js`:

```js
/** Browser entry point: state, routing, and rendering. */

import { loadData, isStale } from './store.js';
import * as snapshot from './snapshot.js';
import { buildRoster } from './roster.js';
import { todayInFiji, groupByDay, formatDayShort } from './days.js';
import { renderDays, renderPicker, renderMine, escapeHtml } from './views.js';

const NAME_KEY = 'roster-name';

const state = {
  name: localStorage.getItem(NAME_KEY),
  tab: 'mine',
  query: '',
  day: null,
  data: null,
  roster: null,
};

const el = id => document.getElementById(id);

async function sync() {
  state.data = await loadData({ snapshot });
  state.roster = buildRoster(state.data.jobs);
  if (!state.day) state.day = todayInFiji();
  render();
}

function renderSyncBar() {
  const { source, lastSynced, error } = state.data;
  const stale = isStale(lastSynced, new Date());

  const label = {
    live: 'Live from the sheet',
    cache: 'Offline — showing your last download',
    snapshot: 'Offline — showing the pre-trip snapshot',
    none: 'No data available',
  }[source];

  const when = lastSynced
    ? new Date(lastSynced).toLocaleString('en-AU', { timeZone: 'Pacific/Fiji', dateStyle: 'medium', timeStyle: 'short' })
    : 'never';

  const bar = el('sync-bar');
  bar.className = source === 'live' ? '' : (source === 'none' ? 'offline' : (stale ? 'stale' : 'offline'));
  bar.innerHTML = `<span class="dot"></span>
    <span class="grow">${escapeHtml(label)} · synced ${escapeHtml(when)}</span>
    <button id="refresh">Refresh</button>`;
  el('refresh').onclick = () => { bar.querySelector('.grow').textContent = 'Syncing…'; sync(); };
}

function renderNameBar() {
  const bar = el('name-bar');
  if (state.tab !== 'mine' || !state.name) { bar.innerHTML = ''; return; }

  const count = state.roster.byPerson.get(state.name)?.length ?? 0;
  bar.innerHTML = `<div class="who">${escapeHtml(state.name)}</div>
    <div class="count">${count} job${count === 1 ? '' : 's'} this trip</div>
    <button class="change">Not you?</button>`;
  bar.querySelector('.change').onclick = () => {
    state.name = null; localStorage.removeItem(NAME_KEY); render();
  };
}

function renderFooter() {
  const dupes = state.roster.duplicates;
  const warning = dupes.length
    ? `<div class="warn">⚠ ${dupes.length} similar name${dupes.length === 1 ? '' : 's'} in the sheet: ${
        dupes.map(d => `${escapeHtml(d.a)} / ${escapeHtml(d.b)}`).join(', ')
      }. These are treated as different people — check the sheet if that is wrong.</div>`
    : '';
  el('footer-note').innerHTML =
    `${warning}<div>Read-only view of the CONTENT SCHEDULE sheet. Times shown in Fiji time.</div>`;
}

function renderTabs() {
  for (const button of el('tab-bar').querySelectorAll('button')) {
    button.setAttribute('aria-selected', String(button.dataset.tab === state.tab));
    button.onclick = () => { state.tab = button.dataset.tab; render(); };
  }
}

function stepper(today) {
  return `<div class="stepper">
    <button data-step="-1">‹</button>
    <div class="label">${escapeHtml(formatDayShort(state.day))}${state.day === today ? ' · TODAY' : ''}</div>
    <button data-step="1">›</button>
  </div>`;
}

function shiftDay(days) {
  const date = new Date(`${state.day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  state.day = date.toISOString().slice(0, 10);
  render();
}

function render() {
  const today = todayInFiji();
  renderSyncBar();
  renderTabs();
  renderNameBar();
  renderFooter();

  const view = el('view');

  if (state.tab === 'mine') {
    if (!state.name) {
      view.innerHTML = renderPicker(state.roster.names, state.query);
      const search = el('picker-search');
      search.oninput = e => { state.query = e.target.value; render(); el('picker-search').focus(); };
      for (const button of view.querySelectorAll('[data-name]')) {
        button.onclick = () => {
          state.name = button.dataset.name;
          localStorage.setItem(NAME_KEY, state.name);
          state.query = '';
          render();
        };
      }
      return;
    }
    view.innerHTML = renderMine(state.name, state.roster.byPerson.get(state.name) ?? [], today);
    return;
  }

  if (state.tab === 'today') {
    const day = groupByDay(state.data.jobs).find(d => d.date === state.day);
    view.innerHTML = stepper(today) + renderDays(
      day ? [day] : [],
      today,
      { highlight: state.name, emptyMessage: `Nothing scheduled for ${formatDayShort(state.day)}.` },
    );
    for (const button of view.querySelectorAll('[data-step]')) {
      button.onclick = () => shiftDay(Number(button.dataset.step));
    }
    return;
  }

  view.innerHTML = renderDays(groupByDay(state.data.jobs), today, { highlight: state.name });
}

sync();
```

- [ ] **Step 6: Verify in a browser**

Serve the directory and open `http://localhost:8080`. Check by hand:
- The picker lists 30 names; typing filters them
- Choosing `Phoebe` shows 4 jobs, with her name bold in the crew list
- Reloading keeps the chosen name
- `Not you?` returns to the picker
- The `Today` stepper moves between days
- Multi-line briefs keep their line breaks

- [ ] **Step 7: Commit**

```bash
git add js/views.js js/app.js tests/views.test.js
git commit -m "Add job cards, name picker, and the three tab views"
```

---

### Task 8: Filters on the All tab

32 jobs is a long scroll on a phone. The filters make the All tab usable as the fallback it is meant to be.

**Files:**
- Modify: `js/views.js` — add `renderFilters` and `applyFilters`
- Modify: `js/app.js` — filter state and the All branch
- Modify: `tests/views.test.js` — append filter tests

**Interfaces:**
- Consumes: `Job[]`
- Produces:
  - `filterOptions(jobs) -> { locations: string[], pages: string[], platforms: string[], people: string[] }`
  - `applyFilters(jobs, { location, page, platform, person }) -> Job[]` — a blank or absent value means "no filter"
  - `renderFilters(options, active) -> string`

- [ ] **Step 1: Append the failing tests to `tests/views.test.js`**

First extend the **existing import block at the top of the file** — do not add a second import
statement lower down — so it reads:

```js
import {
  escapeHtml, linkify, renderJobCard, renderPicker, renderMine,
  filterOptions, applyFilters, renderFilters,
} from '../js/views.js';
```

Then append these tests to the end of the file:

```js
test('filterOptions collects sorted distinct values', () => {
  const options = filterOptions(JOBS);
  assert.ok(options.locations.includes('NADI'));
  assert.ok(options.locations.includes('LAUTOKA'));
  assert.ok(options.platforms.includes('Instagram Reel'));
  assert.ok(options.pages.includes('College'));
  assert.equal(options.people.length, 30);
  assert.deepEqual(options.locations, [...options.locations].sort());
});

test('applyFilters with no criteria returns everything', () => {
  assert.equal(applyFilters(JOBS, {}).length, 32);
});

test('applyFilters narrows by person', () => {
  const filtered = applyFilters(JOBS, { person: 'Phoebe' });
  assert.equal(filtered.length, 4);
  assert.ok(filtered.every(j => j.people.includes('Phoebe')));
});

test('applyFilters matches any of a multi-value cell', () => {
  const filtered = applyFilters(JOBS, { location: 'LAUTOKA' });
  assert.ok(filtered.some(j => j.title === 'NOC photos'), 'multi-location job must match either location');
  assert.ok(filtered.every(j => j.locations.includes('LAUTOKA')));
});

test('applyFilters combines criteria', () => {
  const filtered = applyFilters(JOBS, { location: 'NADI', page: 'College' });
  assert.ok(filtered.every(j => j.locations.includes('NADI') && j.page === 'College'));
});

test('renderFilters marks the active option as selected', () => {
  const html = renderFilters(filterOptions(JOBS), { person: 'Emily' });
  assert.ok(html.includes('<option value="Emily" selected>'));
});
```

- [ ] **Step 2: Run to confirm the new tests fail**

Run: `node --test tests/views.test.js`
Expected: FAIL — `filterOptions is not exported`.

- [ ] **Step 3: Append to `js/views.js`**

```js
const distinct = values => [...new Set(values.filter(Boolean))].sort((a, b) =>
  a.toLowerCase().localeCompare(b.toLowerCase()));

export function filterOptions(jobs) {
  return {
    locations: distinct(jobs.flatMap(j => j.locations)),
    pages: distinct(jobs.map(j => j.page)),
    platforms: distinct(jobs.flatMap(j => j.platforms)),
    people: distinct(jobs.flatMap(j => j.people)),
  };
}

/** A blank or absent criterion means "no filter" — never an empty result. */
export function applyFilters(jobs, { location, page, platform, person } = {}) {
  return jobs.filter(job =>
    (!location || job.locations.includes(location)) &&
    (!page || job.page === page) &&
    (!platform || job.platforms.includes(platform)) &&
    (!person || job.people.includes(person)));
}

export function renderFilters(options, active = {}) {
  const select = (key, label, values) => `<select data-filter="${key}" aria-label="${escapeHtml(label)}">
      <option value="">${escapeHtml(label)}: all</option>
      ${values.map(v => `<option value="${escapeHtml(v)}"${active[key] === v ? ' selected' : ''}>${escapeHtml(v)}</option>`).join('')}
    </select>`;

  return `<div class="filters">
    ${select('person', 'Person', options.people)}
    ${select('location', 'Location', options.locations)}
    ${select('platform', 'Platform', options.platforms)}
    ${select('page', 'Page', options.pages)}
  </div>`;
}
```

- [ ] **Step 4: Run to confirm they pass**

Run: `node --test tests/views.test.js`
Expected: PASS, 17/17.

- [ ] **Step 5: Wire the filters into `js/app.js`**

Add `filters: {}` to `state`, extend the imports to include `renderFilters, filterOptions, applyFilters`, and replace the final line of `render()` with:

```js
  const options = filterOptions(state.data.jobs);
  const filtered = applyFilters(state.data.jobs, state.filters);
  view.innerHTML = renderFilters(options, state.filters)
    + `<div class="empty" style="padding:6px 0 0">${filtered.length} of ${state.data.jobs.length} jobs</div>`
    + renderDays(groupByDay(filtered), today, {
        highlight: state.name,
        emptyMessage: 'No jobs match those filters.',
      });
  for (const select of view.querySelectorAll('[data-filter]')) {
    select.onchange = () => {
      state.filters = { ...state.filters, [select.dataset.filter]: select.value };
      render();
    };
  }
```

- [ ] **Step 6: Verify in the browser**

Every filter narrows the list, the count updates, and clearing a filter restores the full 32.

- [ ] **Step 7: Commit**

```bash
git add js/views.js js/app.js tests/views.test.js
git commit -m "Add filters to the All tab"
```

---

### Task 9: Offline support and deployment

**Files:**
- Create: `sw.js`
- Create: `manifest.webmanifest`
- Create: `.nojekyll`
- Create: `.github/workflows/deploy.yml`
- Modify: `js/app.js` — register the service worker

**Interfaces:**
- Consumes: every file built so far
- Produces: a deployable site

- [ ] **Step 1: Create the service worker**

Create `sw.js`:

```js
/**
 * Caches the app shell so the site opens with no signal.
 *
 * The roster CSV is deliberately NOT cached here — js/store.js owns data
 * freshness, and a second cache layer would serve stale rosters behind its back.
 */
const CACHE = 'roster-shell-v1';
const SHELL = [
  './', './index.html', './manifest.webmanifest',
  './js/app.js', './js/views.js', './js/store.js', './js/roster.js',
  './js/days.js', './js/normalise.js', './js/parse.js', './js/snapshot.js',
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.hostname.includes('docs.google.com')) return;   // never intercept roster data
  if (event.request.method !== 'GET') return;

  event.respondWith(
    fetch(event.request)
      .then(response => {
        const copy = response.clone();
        caches.open(CACHE).then(cache => cache.put(event.request, copy)).catch(() => {});
        return response;
      })
      .catch(() => caches.match(event.request).then(hit => hit ?? caches.match('./index.html'))),
  );
});
```

- [ ] **Step 2: Create the manifest**

Create `manifest.webmanifest`:

```json
{
  "name": "Believe Fiji 2026 · Media Roster",
  "short_name": "Fiji Roster",
  "start_url": "./",
  "scope": "./",
  "display": "standalone",
  "background_color": "#15171a",
  "theme_color": "#15171a",
  "description": "Daily media roster for the Believe Fiji 2026 trip."
}
```

- [ ] **Step 3: Register the worker**

Append to `js/app.js`:

```js
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => { /* offline support is optional */ });
  });
}
```

- [ ] **Step 4: Add the deploy workflow**

```bash
touch .nojekyll
mkdir -p .github/workflows
cp "../Z04 BELIEVE FIJI MEDIA WEBSITE/.github/workflows/deploy.yml" .github/workflows/deploy.yml
```

Read the copied file to confirm it targets `main`, uploads `path: '.'`, and grants `pages: write`. **Do not modify anything inside the Z04 directory.**

- [ ] **Step 5: Run the full suite**

Run: `node --test`
Expected: all suites pass, 0 failures.

- [ ] **Step 6: Verify offline behaviour**

Serve the site, load it, then in DevTools set Network to *Offline* and reload.
Expected: the page still renders, and the sync bar reads "Offline — showing your last download".

- [ ] **Step 7: Commit**

```bash
git add sw.js manifest.webmanifest .nojekyll .github/workflows/deploy.yml js/app.js
git commit -m "Add offline shell caching, web manifest, and Pages deploy workflow"
```

---

## Verification checklist

Run before handing the site to the team:

- [ ] `node --test` — all suites pass
- [ ] 30 names in the picker; the chosen name survives a reload
- [ ] Phoebe, Emily, Jershon and Winne each show 4 jobs; Sanjay shows 1
- [ ] A multi-line brief keeps its line breaks and its reference link is tappable
- [ ] `NOC photos` lists all 9 crew
- [ ] Empty columns render nowhere; the two `NOTES` values do render
- [ ] Offline reload falls back and says which layer it is on
- [ ] The footer reports 0 near-duplicate names against the current sheet
- [ ] Editing a cell in the sheet appears on the site within ~5 minutes of a refresh

## Deployment

Publishing is **gated on the owner's explicit go-ahead** — it puts the roster on a public URL. When approved:

1. Create the GitHub repository `BELIEVE-FIJI-MEDIA-ROSTER-WEBSITE`
2. `git remote add origin` and push `main`
3. Enable Pages with source *GitHub Actions*
4. Confirm the deployed URL loads live sheet data on a phone
