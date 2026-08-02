/** Day grouping and "today", always evaluated in Fiji time. */

export const TIMEZONE = 'Pacific/Fiji';

const ISO_IN_FIJI = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit',
});

const SHORT_LABEL = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short',
});

/**
 * Today's date in Fiji as "YYYY-MM-DD".
 *
 * Pinned to Fiji rather than the device clock: a phone still set to
 * Melbourne time is two hours behind and would show the wrong day's
 * shoot list every evening.
 */
export function todayInFiji(now = new Date()) {
  return ISO_IN_FIJI.format(now);   // en-CA formats as YYYY-MM-DD
}

export function dayStatus(date, today) {
  if (date === today) return 'today';
  return date < today ? 'past' : 'future';
}

/** "2026-08-03" -> "Mon 3 Aug" */
export function formatDayShort(date) {
  return SHORT_LABEL.format(new Date(`${date}T00:00:00Z`)).replace(',', '');
}

/** Group jobs by shoot day, ascending, with undated jobs last. */
export function groupByDay(jobs) {
  const byDate = new Map();

  for (const job of jobs) {
    const key = job.date ?? '';
    if (!byDate.has(key)) {
      byDate.set(key, { date: job.date ?? null, label: job.dateLabel || 'Date to be confirmed', jobs: [] });
    }
    byDate.get(key).jobs.push(job);
  }

  return [...byDate.values()].sort((a, b) => {
    if (a.date === null && b.date === null) return 0;
    if (a.date === null) return 1;
    if (b.date === null) return -1;
    return a.date < b.date ? -1 : 1;
  });
}
