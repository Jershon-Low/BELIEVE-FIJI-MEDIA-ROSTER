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
