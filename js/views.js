/** Pure string renderers — no DOM access, so they are testable under Node. */

import { groupByDay, dayStatus, formatDayShort } from './days.js';
import { URL_RE, isHttpUrl, stripTrailingPunctuation } from './normalise.js';

export function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * Escape first, then turn URLs into links. Order matters for safety.
 *
 * Uses the same URL_RE (and the same trailing-punctuation strip) as
 * `extractUrls` in normalise.js, so a link rendered inline in a Brief
 * always matches the link rendered as a Reference chip for the same text —
 * previously these disagreed on where a URL ends (see the SETLOG "igsh=…=="
 * regression this fixes).
 */
export function linkify(text) {
  return escapeHtml(text).replace(URL_RE, raw => {
    const url = stripTrailingPunctuation(raw);
    const trailing = raw.slice(url.length);   // punctuation stripped back out as plain text
    return `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>${trailing}`;
  });
}

function field(label, value, { pre = true } = {}) {
  if (!value || !String(value).trim()) return '';   // per-cell progressive disclosure
  const body = pre ? linkify(value) : escapeHtml(value);
  return `<div class="field"><div class="k">${escapeHtml(label)}</div><div class="v">${body}</div></div>`;
}

export function renderJobCard(job, { highlight = null } = {}) {
  const chips = [
    ...job.locations.map(l => `<span class="chip loc">${escapeHtml(l)}</span>`),
    ...job.platforms.map(p => `<span class="chip plat">${escapeHtml(p)}</span>`),
    job.page ? `<span class="chip">${escapeHtml(job.page)}</span>` : '',
  ].join('');

  const crew = job.people.length
    ? `<div class="field"><div class="k">Crew</div><div class="crew">${
        job.people.map(p => (p === highlight ? `<b>${escapeHtml(p)}</b>` : escapeHtml(p))).join(' · ')
      }</div></div>`
    : '';

  const stars = job.stars.length
    ? `<div class="field"><div class="k">Stars</div><div class="crew">${
        job.stars.map(s => escapeHtml(s)).join(' · ')}</div></div>`
    : '';

  // Only http(s) values become a clickable link — anything else (e.g. a
  // `javascript:` URI typed into the sheet by mistake or maliciously) is
  // shown as plain escaped text so the crew member still sees what the
  // sheet says, without the browser ever treating it as a navigable href.
  const folderLink = job.folder
    ? (isHttpUrl(job.folder)
        ? `<a href="${escapeHtml(job.folder)}" target="_blank" rel="noopener noreferrer">↗ Footage folder</a>`
        : `<span class="folder-invalid">Footage folder: ${escapeHtml(job.folder)}</span>`)
    : '';

  const links = [
    folderLink,
    ...job.briefUrls.map((url, i) =>
      `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">↗ Reference ${job.briefUrls.length > 1 ? i + 1 : ''}</a>`),
  ].filter(Boolean).join('');

  const extras = Object.entries(job.extras).map(([k, v]) => field(k, v)).join('');

  return `<article class="card">
    <h3>${escapeHtml(job.title)}</h3>
    <div class="chips">${chips}</div>
    ${field('Brief', job.brief)}
    ${field('Shot list', job.shotList)}
    ${links ? `<div class="links">${links}</div>` : ''}
    ${crew}${stars}${extras}
  </article>`;
}

export function renderDays(days, today, { highlight = null, emptyMessage = 'Nothing scheduled.' } = {}) {
  if (days.length === 0) return `<div class="empty">${escapeHtml(emptyMessage)}</div>`;

  return days.map(day => {
    const status = day.date ? dayStatus(day.date, today) : 'future';
    // If the date couldn't be parsed, show the sheet's own raw label rather
    // than discarding it for the literal string "TBC" — someone editing the
    // sheet daily still typed *something* meaningful into DATE TO FILM. Kept
    // unescaped here: `short` is escaped once, below, like every other case.
    const short = day.date ? formatDayShort(day.date) : day.label;
    return `<section class="day is-${status}">
      <div class="day-head">
        <h2>${escapeHtml(short)}</h2>
        <span class="tag">${status === 'today' ? 'TODAY' : ''} ${day.jobs.length} job${day.jobs.length === 1 ? '' : 's'}</span>
      </div>
      ${day.jobs.map(job => renderJobCard(job, { highlight })).join('')}
    </section>`;
  }).join('');
}

export function renderPicker(names, query = '') {
  const q = query.trim().toLowerCase();
  const matches = q ? names.filter(n => n.toLowerCase().includes(q)) : names;

  const list = matches.length
    ? `<div class="grid">${matches.map(n =>
        `<button data-name="${escapeHtml(n)}">${escapeHtml(n)}</button>`).join('')}</div>`
    : `<div class="empty"><strong>Not listed yet</strong>
         Names appear here once you have a job on the schedule.<br>
         If you expected to see yours, check with the media lead.</div>`;

  return `<div class="picker">
    <input id="picker-search" type="search" placeholder="Find your name…"
           value="${escapeHtml(query)}" autocomplete="off">
    ${list}
  </div>`;
}

export function renderMine(name, jobs, today) {
  // Zero jobs is its own case: a banner promising "your upcoming jobs are
  // below" would contradict the empty list rendered underneath it.
  if (jobs.length === 0) {
    return `<div class="empty"><strong>Nothing for you today</strong>
         You have no jobs on the schedule yet.</div>`;
  }

  const days = groupByDay(jobs);
  const todayJobs = days.find(d => d.date === today);

  const banner = todayJobs
    ? ''
    : `<div class="empty"><strong>Nothing for you today</strong>
         You have no jobs scheduled on ${escapeHtml(formatDayShort(today))}.<br>
         Your upcoming jobs are below.</div>`;

  return banner + renderDays(days, today, {
    highlight: name,
    emptyMessage: 'You have no jobs on the schedule yet.',
  });
}

const distinct = values => [...new Set(values.filter(Boolean))].sort((a, b) =>
  a.toLowerCase().localeCompare(b.toLowerCase()));

export function filterOptions(jobs) {
  return {
    locations: distinct(jobs.flatMap(j => j.locations)),
    pages: distinct(jobs.map(j => j.page)),
    platforms: distinct(jobs.flatMap(j => j.platforms)),
    people: distinct(jobs.flatMap(j => j.people)),
  };
}

/** A blank or absent criterion means "no filter" — never an empty result. */
export function applyFilters(jobs, { location, page, platform, person } = {}) {
  return jobs.filter(job =>
    (!location || job.locations.includes(location)) &&
    (!page || job.page === page) &&
    (!platform || job.platforms.includes(platform)) &&
    (!person || job.people.includes(person)));
}

export function renderFilters(options, active = {}) {
  const select = (key, label, values) => `<select data-filter="${key}" aria-label="${escapeHtml(label)}">
      <option value="">${escapeHtml(label)}: all</option>
      ${values.map(v => `<option value="${escapeHtml(v)}"${active[key] === v ? ' selected' : ''}>${escapeHtml(v)}</option>`).join('')}
    </select>`;

  return `<div class="filters">
    ${select('person', 'Person', options.people)}
    ${select('location', 'Location', options.locations)}
    ${select('platform', 'Platform', options.platforms)}
    ${select('page', 'Page', options.pages)}
  </div>`;
}
