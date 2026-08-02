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

test('a hung fetch still resolves to the cache layer, not an empty screen', async () => {
  // The real failure mode this covers is `fetchImpl` never settling at all
  // (imagine `fetchImpl: () => new Promise(() => {})`, i.e. a request stuck
  // behind a captive portal). The production fix wires `AbortSignal.timeout(8000)`
  // into the fetch call so that hang turns into a rejection after 8 real
  // seconds — but a unit test should not actually wait 8 seconds to prove
  // that. Instead this stub reproduces the *shape* of what AbortSignal.timeout
  // produces (a rejection whose error is named "AbortError") and additionally
  // asserts loadData actually wired a timeout signal into the call, so the
  // test still fails if the fix is reverted rather than merely re-testing
  // the pre-existing "any rejection falls back" behaviour.
  let capturedInit;
  const hangsThenAborts = (url, init) => {
    capturedInit = init;
    const error = new Error('The operation was aborted.');
    error.name = 'AbortError';
    return Promise.reject(error);
  };
  const storage = makeStorage({
    [CACHE_KEY]: JSON.stringify({ csv: CSV, at: '2026-08-05T01:00:00Z' }),
  });
  const result = await loadData({ fetchImpl: hangsThenAborts, storage, snapshot, now: NOW });
  assert.equal(result.source, 'cache');
  assert.equal(result.jobs.length, 32);
  assert.ok(capturedInit?.signal instanceof AbortSignal,
    'fetchImpl must be called with an AbortSignal so a real hang cannot block sync() forever');
});

test('degrades to "none" instead of throwing when the snapshot layer itself blows up', async () => {
  // parseCSV/toJobs are defensive against any malformed *string* (they coerce
  // missing cells with `?? ''` and never index past what a regex/split can
  // return), so no realistic CSV text makes them throw. To exercise the
  // Layer-3 guard meaningfully we stub the injected `snapshot` collaborator
  // itself: SNAPSHOT_CSV passes the `looksLikeRoster` check the first time
  // it is read (so the code commits to the snapshot branch), then throws on
  // the second read, simulating a broken/instrumented dependency the way a
  // real defect in a future snapshot pipeline might. Without the try/catch
  // around Layer 3, this throw would escape loadData as an unhandled
  // rejection instead of resolving to the documented terminal result.
  let reads = 0;
  const throwingSnapshot = {
    get SNAPSHOT_CSV() {
      reads += 1;
      if (reads === 1) return CSV;
      throw new Error('snapshot exploded');
    },
    SNAPSHOT_TAKEN_AT: '2026-08-01T00:00:00Z',
  };

  const result = await loadData({ fetchImpl: dead, storage: makeStorage(), snapshot: throwingSnapshot, now: NOW });
  assert.equal(result.source, 'none');
  assert.equal(result.jobs.length, 0);
  assert.match(result.error, /snapshot exploded/);
});
