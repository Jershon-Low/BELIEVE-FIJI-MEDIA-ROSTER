/** Three-layer data loading: live sheet, then cache, then baked snapshot. */

import { parseCSV } from './parse.js';
import { toJobs } from './normalise.js';

export const CSV_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vR7O1hwKp43vfSsP_xqcpfs1876MkWQhMbBbztzJl8yYTlqXHkI1o8ccwebcq5OeQ/pub?gid=440127887&single=true&output=csv';

export const CACHE_KEY = 'roster-csv-cache-v1';
export const STALE_AFTER_MS = 12 * 60 * 60 * 1000;

/**
 * A published CSV always starts with the header row. Anything else is an error page.
 *
 * Exported so `tools/build-snapshot.mjs` can apply the exact same check before
 * writing `js/snapshot.js` — there must be one definition of "looks like the
 * roster" shared by every place that decides whether a payload is trustworthy.
 */
export function looksLikeRoster(text) {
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
 * browser. The source is always reported — `'live' | 'cache' | 'snapshot' |
 * 'none'` — the UI must be able to tell the user which layer they are
 * looking at, including the terminal `'none'` case where every layer failed.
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
    // The ladder below only engages when `fetchImpl` *rejects* — it does
    // nothing if the request just hangs. On Fijian mobile data, or behind a
    // hotel/venue captive portal, a hang is more likely than a clean
    // rejection, and `sync()` in app.js awaits this before the first
    // render(), so an unbounded hang would leave the screen empty even for
    // someone with a perfectly good cached copy. AbortSignal.timeout turns
    // a hang into the same kind of rejection every other failure here
    // already handles.
    const response = await fetchImpl(`${CSV_URL}&_=${now.getTime()}`, { signal: AbortSignal.timeout(8000) });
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

  // Layer 3 — baked snapshot. This is the last layer; nothing is left to fall
  // back to, so — unlike layers 1 and 2 — a throw here must not escape as an
  // unhandled rejection. It must degrade to the labeled 'none' result below.
  try {
    if (looksLikeRoster(snapshot.SNAPSHOT_CSV)) {
      return build(snapshot.SNAPSHOT_CSV, 'snapshot', snapshot.SNAPSHOT_TAKEN_AT ?? null, now, failure);
    }
  } catch (error) {
    failure = error;
  }

  return { jobs: [], source: 'none', lastSynced: null, isStale: true, error: String(failure?.message ?? 'No data available') };
}
