/** Browser entry point: state, routing, and rendering. */

import { loadData, isStale } from './store.js';
import * as snapshot from './snapshot.js';
import { buildRoster } from './roster.js';
import { todayInFiji, groupByDay, formatDayShort } from './days.js';
import {
  renderDays, renderPicker, renderMine, escapeHtml,
  renderFilters, filterOptions, applyFilters,
} from './views.js';

const NAME_KEY = 'roster-name';

const state = {
  name: localStorage.getItem(NAME_KEY),
  tab: 'mine',
  query: '',
  day: null,
  data: null,
  roster: null,
  filters: {},
};

const el = id => document.getElementById(id);

async function sync() {
  state.data = await loadData({ snapshot });
  state.roster = buildRoster(state.data.jobs);
  if (!state.day) state.day = todayInFiji();
  render();
}

function renderSyncBar() {
  const { source, lastSynced, error } = state.data;
  const stale = isStale(lastSynced, new Date());

  const label = {
    live: 'Live from the sheet',
    cache: 'Offline — showing your last download',
    snapshot: 'Offline — showing the pre-trip snapshot',
    none: error ? `No data available — ${error}` : 'No data available',
  }[source];

  const when = lastSynced
    ? new Date(lastSynced).toLocaleString('en-AU', { timeZone: 'Pacific/Fiji', dateStyle: 'medium', timeStyle: 'short' })
    : 'never';

  const bar = el('sync-bar');
  bar.className = source === 'live' ? '' : (source === 'none' ? 'offline' : (stale ? 'stale' : 'offline'));
  bar.innerHTML = `<span class="dot"></span>
    <span class="grow">${escapeHtml(label)} · synced ${escapeHtml(when)}</span>
    <button id="refresh">Refresh</button>`;
  el('refresh').onclick = () => { bar.querySelector('.grow').textContent = 'Syncing…'; sync(); };
}

function renderNameBar() {
  const bar = el('name-bar');
  if (state.tab !== 'mine' || !state.name) { bar.innerHTML = ''; return; }

  const count = state.roster.byPerson.get(state.name)?.length ?? 0;
  bar.innerHTML = `<div class="who">${escapeHtml(state.name)}</div>
    <div class="count">${count} job${count === 1 ? '' : 's'} this trip</div>
    <button class="change">Not you?</button>`;
  bar.querySelector('.change').onclick = () => {
    state.name = null; localStorage.removeItem(NAME_KEY); render();
  };
}

function renderFooter() {
  const dupes = state.roster.duplicates;
  const warning = dupes.length
    ? `<div class="warn">⚠ ${dupes.length} similar name${dupes.length === 1 ? '' : 's'} in the sheet: ${
        dupes.map(d => `${escapeHtml(d.a)} / ${escapeHtml(d.b)}`).join(', ')
      }. These are treated as different people — check the sheet if that is wrong.</div>`
    : '';
  el('footer-note').innerHTML =
    `${warning}<div>Read-only view of the CONTENT SCHEDULE sheet. Times shown in Fiji time.</div>`;
}

function renderTabs() {
  for (const button of el('tab-bar').querySelectorAll('button')) {
    button.setAttribute('aria-selected', String(button.dataset.tab === state.tab));
    button.onclick = () => { state.tab = button.dataset.tab; render(); };
  }
}

function stepper(today) {
  return `<div class="stepper">
    <button data-step="-1">‹</button>
    <div class="label">${escapeHtml(formatDayShort(state.day))}${state.day === today ? ' · TODAY' : ''}</div>
    <button data-step="1">›</button>
  </div>`;
}

function shiftDay(days) {
  const date = new Date(`${state.day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  state.day = date.toISOString().slice(0, 10);
  render();
}

function render() {
  const today = todayInFiji();
  renderSyncBar();
  renderTabs();
  renderNameBar();
  renderFooter();

  const view = el('view');

  if (state.tab === 'mine') {
    if (!state.name) {
      view.innerHTML = renderPicker(state.roster.names, state.query);
      const search = el('picker-search');
      search.oninput = e => {
        state.query = e.target.value;
        // render() replaces #view's innerHTML, so the input is a fresh DOM
        // node afterwards — refocusing it alone drops the caret to the
        // default position. Capture and restore it explicitly.
        const caret = search.selectionStart;
        render();
        const next = el('picker-search');
        next.focus();
        next.setSelectionRange(caret, caret);
      };
      for (const button of view.querySelectorAll('[data-name]')) {
        button.onclick = () => {
          state.name = button.dataset.name;
          // Same operation js/store.js already wraps for a quota-exceeded
          // write. Under storage pressure (private browsing, a full device)
          // an unguarded throw here would happen inside the click handler,
          // so render() never runs and the button looks simply dead. Degrade
          // to "name not remembered next visit" instead — the in-memory
          // state.name assignment above stays outside the try so the
          // current session still works either way.
          try { localStorage.setItem(NAME_KEY, state.name); } catch { /* quota — not fatal */ }
          state.query = '';
          render();
        };
      }
      return;
    }
    view.innerHTML = renderMine(state.name, state.roster.byPerson.get(state.name) ?? [], today);
    return;
  }

  if (state.tab === 'today') {
    const day = groupByDay(state.data.jobs).find(d => d.date === state.day);
    view.innerHTML = stepper(today) + renderDays(
      day ? [day] : [],
      today,
      { highlight: state.name, emptyMessage: `Nothing scheduled for ${formatDayShort(state.day)}.` },
    );
    for (const button of view.querySelectorAll('[data-step]')) {
      button.onclick = () => shiftDay(Number(button.dataset.step));
    }
    return;
  }

  const options = filterOptions(state.data.jobs);
  const filtered = applyFilters(state.data.jobs, state.filters);
  view.innerHTML = renderFilters(options, state.filters)
    + `<div class="empty" style="padding:6px 0 0">${filtered.length} of ${state.data.jobs.length} jobs</div>`
    + renderDays(groupByDay(filtered), today, {
        highlight: state.name,
        emptyMessage: 'No jobs match those filters.',
      });
  for (const select of view.querySelectorAll('[data-filter]')) {
    select.onchange = () => {
      state.filters = { ...state.filters, [select.dataset.filter]: select.value };
      render();
    };
  }
}

sync();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => { /* offline support is optional */ });
  });
}
