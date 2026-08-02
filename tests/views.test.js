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
