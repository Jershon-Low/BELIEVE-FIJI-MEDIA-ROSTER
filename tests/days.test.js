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

test('multiple undated jobs collapse into a single trailing group', () => {
  // Pins the invariant groupByDay's comparator relies on: at most one
  // null-dated group ever reaches the sort. If the grouping key ever
  // changes such that undated jobs land in separate groups, the sort
  // comparator's null/null branch (returning 0) is not antisymmetric-safe
  // for more than one such group, so this should fail loudly rather than
  // silently reorder.
  const withUndated = [...JOBS,
    { id: 'x', title: 'Mystery 1', date: null, dateLabel: '', people: ['Kim'] },
    { id: 'y', title: 'Mystery 2', date: null, dateLabel: '', people: ['Sam'] },
    { id: 'z', title: 'Mystery 3', date: null, dateLabel: '', people: ['Lee'] },
  ];
  const days = groupByDay(withUndated);
  const undatedGroups = days.filter(d => d.date === null);
  assert.equal(undatedGroups.length, 1);
  assert.equal(days.at(-1).date, null);
  assert.equal(days.reduce((n, d) => n + d.jobs.length, 0), withUndated.length);
});

test('formatDayShort renders a compact label', () => {
  assert.equal(formatDayShort('2026-08-03'), 'Mon 3 Aug');
  assert.equal(formatDayShort('2026-08-10'), 'Mon 10 Aug');
});
