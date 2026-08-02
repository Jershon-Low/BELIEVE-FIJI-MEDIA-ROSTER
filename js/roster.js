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
      // Deliberately Math.max, not Math.min: a distance-1 edit forces the
      // two lengths to differ by at most 1, so the two functions diverge
      // only right at this boundary — e.g. Luca (4) vs Lucas (5). Math.min
      // would gate on the shorter name and silently miss that pair.
      if (Math.max(ka.length, kb.length) >= 5 && levenshtein(ka, kb) === 1) {
        duplicates.push({ a, b });
      }
    }
  }

  return { names, byPerson, duplicates };
}
