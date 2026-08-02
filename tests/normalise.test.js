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
