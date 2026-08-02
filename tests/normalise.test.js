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

test('extractUrls does not swallow prose glued directly onto a base64 tail', () => {
  // Real fixture quirk: the SETLOG brief has no space between the share
  // link's "igsh=...==" padding and the following sentence.
  const urls = extractUrls(
    'https://www.instagram.com/reel/DZV_2hqRHUb/?utm_source=ig_web_copy_link&igsh=MzRlODBiNWFlZA==HOURLY UPDATE ON THE PLANE'
  );
  assert.equal(urls.length, 1);
  assert.ok(urls[0].endsWith('MzRlODBiNWFlZA=='), `expected URL to end at the padding, got: ${urls[0]}`);
  assert.ok(!urls[0].includes('HOURLY'), `expected URL not to contain glued-on prose, got: ${urls[0]}`);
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

test('extras disclosure is per-cell, not per-column: exact counts for sparse columns', () => {
  // NOTES has exactly 2 filled cells and DATE TO UPLOAD exactly 1 across the
  // whole sheet. A per-column implementation (populate extras['NOTES'] on
  // every job because *some* row has a NOTES value) would pass the
  // "includes the filled one" checks above identically, since a per-cell
  // and a per-column rule are indistinguishable when a column has zero
  // filled cells (STARS REP/FILMED/UPLOADED?) or when you only check the
  // positive case. Counting how many jobs carry the key is what actually
  // tells the two implementations apart.
  const withNotes = JOBS.filter(j => 'NOTES' in j.extras);
  assert.equal(withNotes.length, 2, `expected exactly 2 jobs with NOTES, got ${withNotes.length}`);

  const withDateToUpload = JOBS.filter(j => 'DATE TO UPLOAD' in j.extras);
  assert.equal(withDateToUpload.length, 1, `expected exactly 1 job with DATE TO UPLOAD, got ${withDateToUpload.length}`);
  assert.equal(withDateToUpload[0].title, 'Stop Motion Reels');
  assert.equal(withDateToUpload[0].extras['DATE TO UPLOAD'], '04/08/2026');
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

test('extracts a clean URL from the SETLOG row despite prose glued onto its base64 tail', () => {
  const setlog = JOBS.find(j => j.title === 'SETLOG Instagram reel about travelling to FIJI');
  assert.equal(setlog.briefUrls.length, 1);
  assert.ok(setlog.briefUrls[0].endsWith('MzRlODBiNWFlZA=='), `got: ${setlog.briefUrls[0]}`);
  assert.ok(!setlog.briefUrls[0].includes('HOURLY'), `got: ${setlog.briefUrls[0]}`);
});

test('gives every job a unique id', () => {
  assert.equal(new Set(JOBS.map(j => j.id)).size, JOBS.length);
});
