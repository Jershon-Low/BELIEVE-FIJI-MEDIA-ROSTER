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
