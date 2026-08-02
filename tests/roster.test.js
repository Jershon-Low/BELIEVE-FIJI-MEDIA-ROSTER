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

test('flags Luca/Lucas despite the shorter spelling being only 4 characters', () => {
  // Real names from the sheet. min(4,5)=4 < 5 would have skipped this pair
  // entirely (the bug); max(4,5)=5 >= 5 correctly flags it.
  const jobs = [
    { id: 'a', people: ['Luca'] },
    { id: 'b', people: ['Lucas'] },
  ];
  const { duplicates, names } = buildRoster(jobs);
  assert.equal(duplicates.length, 1);
  assert.deepEqual([duplicates[0].a, duplicates[0].b].sort(), ['Luca', 'Lucas']);
  assert.equal(names.length, 2, 'both spellings must still be listed');
});

test('does not flag genuinely different short names', () => {
  const { duplicates } = buildRoster([
    { id: 'a', people: ['Kim'] },
    { id: 'b', people: ['Tim'] },
    { id: 'c', people: ['Max'] },
  ]);
  assert.deepEqual(duplicates, [], 'short distinct names must not be merged');
});
