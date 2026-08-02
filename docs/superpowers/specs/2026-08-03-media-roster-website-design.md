# Believe Fiji 2026 — Media Roster Website

**Date:** 2026-08-03
**Status:** Approved design, pending implementation plan

## Problem

The media roster lives in a Google Sheet (`FIJI 2026 - Media Schedule & Shotlist`, tab
`CONTENT SCHEDULE`). It holds 32 shoots across 8 days, 3–10 August 2026, assigned across
30 crew.

The sheet is **content-first**: one row is one video, and the crew assigned to it sit in a
comma-separated `MEDIA REP` cell such as `"Phoebe, Zoelynn, Soke Yee, Steffanie"`.

To answer *"what do I have to do today?"* a crew member must scan all 32 rows and read
inside every `MEDIA REP` cell. Several briefs run to ten or more lines, so the rows are tall
and only a handful fit on a phone screen. Feedback from the team is that this is too hard to
read, which is the problem this project exists to solve.

The fix is a transposition: present the same data **person-first**.

## Constraints

Established with the roster owner before design:

| Constraint | Decision |
| --- | --- |
| Liveness | The sheet changes daily during the trip. The site must pull the latest data on every load. |
| Devices | Phones, on Fijian mobile data. Dropouts are expected. Offline resilience is required. |
| Access | An unlisted public URL is acceptable, matching the existing Z04 site. No login. |
| Write access | **Read-only.** Treated as a safety feature — a phone cannot corrupt the schedule. |
| Timezone | "Today" is pinned to `Pacific/Fiji`, not the device clock. |
| Scope | Only the `CONTENT SCHEDULE` tab. |
| Urgency | The trip starts 3 August 2026 — day 1 is the day this spec was written. |

## Data shape

14 columns, and how each is used:

| Column | Fill | Use |
| --- | --- | --- |
| `TITLE` | 32/32 | Job card heading |
| `DATE TO FILM` | 32/32 | `"Monday, 3 August 2026"` — grouping key |
| `LOCATION` | 32/32 | Badge; may be multiple, e.g. `"NADI, LAUTOKA"` |
| `PAGE` | 32/32 | `Believe` / `College` / `BLV & PSC` |
| `SM` | 32/32 | Platform; may be multiple, e.g. `"TikTok, Instagram Reel"` |
| `IDEA/BRIEF` | 28/32 | Multi-line free text, often containing reference URLs |
| `SHOT LIST` | 17/32 | Multi-line free text |
| `FOOTAGE FOLDER` | 31/32 | Google Drive link |
| `MEDIA REP` | 32/32 | Comma-separated names — **the index key** |
| `STARS REP` | 0/32 | Empty today |
| `DATE TO UPLOAD` | 1/32 | Sparse |
| `FILMED` | 0/32 | Empty today |
| `UPLOADED?` | 0/32 | Empty today |
| `NOTES` | 2/32 | Sparse |

Distribution: 5/6/7/7/2/1/2/2 jobs per day across 3–10 August. Busiest crew have 4 jobs each
(Emily, Jershon, Phoebe, Winne); most have 1–2. **Per-person lists are short.** That is what
makes the person-first view viable — the site's job is to find those few rows, not paginate
many.

### Progressive disclosure rule

A field renders on a job card **when that job's cell has a value**, and is omitted when it
does not. This is a per-cell rule, not a per-column rule.

This means `STARS REP`, `FILMED` and `UPLOADED?` are invisible today and start appearing
automatically as they are filled in, with no code change. It also correctly shows the two
existing `NOTES` and one `DATE TO UPLOAD` rather than hiding a mostly-empty column.

Columns added to the sheet later that the site does not recognise are rendered generically as
a labelled row in the card's detail area, so new sheet columns surface rather than vanish.

## Architecture

A single `index.html` with inline CSS and vanilla JS. No framework, no build step, no
dependencies — the same shape as the Z04 site, and reusing its palette, typography
(Oswald / IBM Plex Sans / IBM Plex Mono) and dark viewfinder treatment so the two sites read
as a pair.

### Data connection

Google Sheets `File → Share → Publish to web → CONTENT SCHEDULE → CSV` produces a stable
public CSV URL. The page fetches and parses it client-side.

The published URL, confirmed live:

```
https://docs.google.com/spreadsheets/d/e/2PACX-1vR7O1hwKp43vfSsP_xqcpfs1876MkWQhMbBbztzJl8yYTlqXHkI1o8ccwebcq5OeQ/pub?gid=440127887&single=true&output=csv
```

Verified 2026-08-03: `HTTP 200`, `text/csv`, 12,531 bytes matching the local export, and
critically `Access-Control-Allow-Origin: *` — so a browser on GitHub Pages can fetch it
directly with no proxy. `Cache-Control: private, max-age=300` confirms the roughly five-minute
publish lag, which is immaterial for a daily shoot roster. The URL 307-redirects once before
serving; the final response carries the CORS header, and `fetch()` follows redirects by
default.

Chosen over the Sheets API v4 (needs a Cloud project and an exposed API key for no meaningful
gain) and over a GitHub Action cron committing `data.json` (free-tier cron fires late or is
skipped, which pairs badly with daily edits).

### Load sequence

Three layers, tried in order, so no state leaves the user with a blank screen:

1. Fetch the live published CSV
2. On failure — the last successful copy from `localStorage`
3. On failure — a snapshot baked into `index.html` at deploy time

The layer in use is always visible to the user, never silent.

### Modules

| Module | Responsibility |
| --- | --- |
| `parseCSV` | RFC-4180 parser: quoted fields, escaped quotes, embedded newlines and commas; trims header names |
| `normalise` | Row → job object; parses dates, splits names, extracts URLs from brief text |
| `roster` | Derives the name list from the sheet; detects near-duplicate names |
| `store` | Fetch/cache/snapshot orchestration; owns `lastSynced` |
| `views` | Renders the three tabs |

Flow: `CSV → parseCSV → normalise → index by person → render`.

The person index is a `Map<name, Job[]>` built once per sync, so switching names is instant on
a slow connection.

`parseCSV` is the highest-risk component. Briefs contain embedded newlines *and* commas inside
quoted cells — the NOC countdown brief is ten lines — so a naive `split(',')` destroys the
file. This is why the parser is written properly and tested rather than approximated.

## Views

Three tabs.

### 1. My call sheet — default

The crew member picks their name once; it persists in `localStorage`. The view then shows:

- A header: their name, and their job count for the trip
- **Today**, expanded, at the top
- **Upcoming** days below, collapsed
- Past days collapsed and de-emphasised

When someone has nothing on today, the view says so explicitly rather than rendering an empty
list that has to be interpreted.

### 2. Today

Every job scheduled for today, across all 30 crew. Serves the leads checking day coverage, and
answers the crew's usual follow-up question — who else is on this shoot.

Because "today" is pinned to Fiji time, the view includes day-stepper controls so anyone can
look at tomorrow the night before, or back at yesterday.

### 3. All

The full schedule, filterable by day, location, page, platform and person. The fallback for
anything the first two views do not answer.

### Job card

Carries everything needed to shoot the job, so nobody has to reopen the spreadsheet: title,
date, location badge, page, platform, full brief with line breaks preserved, shot list,
reference links as tappable chips, footage-folder link, and the other crew assigned to the
same job — information the sheet contains but effectively hides.

## Resilience

The failure mode being designed against is **silent staleness**: someone opens the site with no
signal, sees a cached older roster, and shoots the wrong thing.

- Every screen carries a sync stamp
- Fresh data: quiet grey
- Older than 12 hours: an amber warning bar, not a subtle timestamp
- Fetch failure falls back a layer and names the layer in use
- Manual refresh control, because "did it update?" needs an actionable answer
- A service worker caches the shell so the site opens cold with no signal, and can be added to
  the phone's home screen

## Name handling

The roster is **derived from the sheet**, not hard-coded: the name picker is built from the
distinct values found across all `MEDIA REP` cells. Crew added to the sheet during the trip
appear automatically, with no code change and no redeploy — which matters given the site is
live for the duration of a trip that is already under way.

Names are free text, so the risk is a typo silently splitting one person into two: `Winnie`
alongside `Winne` produces a phantom crew member holding some of the real person's jobs. The
real person then opens the site, sees three jobs instead of four, and trusts it.

A hard-coded canonical list cannot prevent this either — it would only reject the typo, and
rejecting means dropping the job entirely, which is worse. So instead the `roster` module
flags **near-duplicates**: names differing only by case, whitespace or a small edit distance
are surfaced as a quiet footer notice for the roster owner. Both names still render and no job
is ever dropped; the site reports the ambiguity rather than resolving it silently in either
direction.

This complements the conditional formatting already in the sheet, which highlights bad names
but cannot prevent them.

A crew member with no jobs assigned will not appear in a sheet-derived picker. The picker
therefore includes a search field and a plain "not listed yet" explanation, so someone absent
from the roster understands they have nothing assigned rather than concluding the site is
broken.

## Out of scope for v1

- **Writing `FILMED` / `UPLOADED?` from the site.** A published CSV is read-only by design, so
  write-back needs a Form or a backend. Both columns are empty today. The site displays them
  once filled, but does not set them. Confirmed as a deliberate safety property, not a gap.
- Authentication
- Push notifications
- Other workbook tabs

## Testing

`parseCSV` is tested against the real exported CSV: 32 jobs out, with explicit assertions on
the ten-line NOC countdown brief and on the nine-name `NOC photos` row, which together cover
embedded newlines, embedded commas and long name lists.

The remaining modules are thin enough to verify by inspection.

## Deployment

A new GitHub repository, deployed to GitHub Pages via a copy of the Z04 workflow
(`.github/workflows/deploy.yml`, push to `main`, plus `.nojekyll`).

## Inputs — all resolved 2026-08-03

1. **Published CSV URL** — supplied and verified live (see *Data connection*)
2. **Roster** — the 30 names derived from `MEDIA REP` are confirmed as the canonical list for
   now. Because the roster is derived from the sheet rather than hard-coded, crew added to the
   sheet later appear automatically.
3. **Repository** — local repository initialised. Creating the GitHub remote and pushing is
   held pending explicit confirmation, as it publishes the site.

### Header quirk

The live header row is `SM ` with a trailing space. Header names are trimmed on parse. Left
unhandled this silently drops the platform column, so it is called out here rather than left
as a discovery for whoever next touches the parser.
