# Tesoro — notes for Claude Code

Tesoro is a family expense and investment tracker. It's an installable web app (PWA) for phone and laptop, built for a household in India (₹, Indian financial year April–March).

- **Users:** one household (two adults) today; it must also work for any other household.
- **Hosting:** GitHub Pages at https://aakashshahs.github.io/tesoro/ (repo `aakashshahs/tesoro`).
- **Backend:** Supabase, with Postgres and row-level security (RLS).

Read the owner's private `PROGRESS.md` first (kept OUT of this repo because the repo is public). It records every decision the owner has made and what is still open. `docs/READERS.md` explains how statement readers are added.

## Stack

- **App:** plain ES-module JavaScript, with no build step and no framework.
  - Open `index.html` over any static server.
  - Libraries are vendored in `vendor/`: supabase.js, Chart.js 4, SheetJS (xlsx), pdf.js 6.2.108.
  - `sw.js` is a network-first service worker. Its `SHELL` list must name every module the app imports. Bump `CACHE` on each release.
  - `index.html` has a startup watchdog. Keep its file list in step with `SHELL`.
- **Config:** `js/config.js` holds the Supabase URL and anon key.
  - It isn't in this bundle: `js/config.example.js` is a blank copy. Blank values run the app in **demo mode**, with sample data saved in localStorage under the key `ft_demo_v3`.
  - **Never overwrite the filled-in `config.js` on GitHub.** Never put a service_role key in the app.
- **Database:**
  - `schema.sql` creates a fresh database.
  - `migration_v1_5.sql` → `v1_9` → `v2_1` → `v2_2` → `v2_3` upgrade an existing one. Each is re-runnable, and v2_1 rolls back if counts or sums change.
  - The owner runs SQL himself in the Supabase SQL Editor. Give him files plus plain steps.

## Layout

| File | What it does |
|---|---|
| `js/app.js` | All screens and routing: Home, Spending, Investments, Statements, Inbox, Settings, Review, Search, Agents, Import |
| `js/backend.js` | Supabase backend and the demo (localStorage) backend, with the same API: select / insert / insertIgnore / upsert / update / remove |
| `js/import.js` | Reads XLS/CSV rows, detects the header, guesses columns, builds transactions with dedupe hashes |
| `js/reconcile.js` | Checks on every bank and card file: running balance, printed summary, continuity, overlap, one-extra-day grace; also the full-sweep helpers |
| `js/identify.js` | Works out the account (bank, kind, last 4 digits) from the file name and the statement. Never from the folder name |
| `js/readers.js` | Registry of verified readers. Only verified ones import |
| `js/pdftext.js` | PDF to text lines with pdf.js, on the device |
| `js/investreaders.js` | Axis card PDF, EPF passbook PDF and NSDL CAS PDF parsers, each with checks (pure functions) |
| `js/periods.js`, `js/metrics.js` | Period ranges and comparisons; classify and summarise (spent, refunds, income, invested, left over, paid from) |
| `js/ui.js`, `css/app.css` | Design system and components; `styleguide.html` |
| `js/categorize.js` | Default categories, learning rules (payee key + direction), gift and member detection |
| `js/notes.js` | Works out which answer a written Inbox note means |
| `js/members.js`, `js/onboarding.js` | Family members and the 3-step first-run setup |
| `js/folder.js` | Folder sync with the File System Access API (Chrome/Edge on the laptop); processed files move to `Processed` |
| `js/agents.js` | Event bus for the live Agents screen |
| `js/ssy.js` | Sukanya Samriddhi interest check |
| `js/voice.js` | Adding an expense by voice |

## Tests

- **Unit tests:** `node tests/run.mjs`. It must print `✓ N passed, 0 failed`; 211 checks at handover.
- **Fixtures are made up.** Never commit real statements, names or account numbers. There is a test that fails if family names appear in `js/`.
- **Browser checks** were done with Playwright and Chrome against `python3 -m http.server`, at 390 px and 1280 px wide, in light and dark mode.

## Non-negotiable rules from the owner

1. **Never assume.** When unsure, raise a question in the Inbox. Don't guess, and don't merge on a guess.
2. **Reconciliation, but not in the way (owner's rule, 31 Dec 2026).** Checks run on every file, but only an unreadable file or a difference over ₹500 blocks it. Transactions outside the statement period are loaded (duplicates are skipped by fingerprint); a file without a balance column is fine; small differences are written to Activity, never asked in the Inbox. EPF: load each year's passbook so the years follow on. Transfers to your own accounts are Self transfer on both sides, so spending is counted once, where the money is spent.
3. **No double counting.**
   - Use dedupe hashes everywhere.
   - Split parents are replaced by their parts.
   - Card bills and self-transfers aren't spending.
   - SSY, EPF and CAS go to Investments (`holdings` + `holding_txns`), never to spending.
4. **Statements stay on the owner's laptop.** Only extracted transactions and holdings go to Supabase.
5. **Generic household.** No hard-coded names, banks or accounts.
6. **Clean, minimal design** that works on phone and laptop.
7. **Plan, review, then build** for anything big. Don't make impulsive changes.
8. **Answers he has already given are in his private PROGRESS.md.** Don't ask them again.
9. **The repo is public.** Never commit real names, account numbers, UPI IDs, balances or statements — not in code, tests, migrations or docs.

## Adding a statement reader

Follow `docs/READERS.md`:
1. Get a sample from the owner.
2. Inspect it with masked output only.
3. Write a pure parser with checks that use the document's own totals.
4. Add made-up fixtures to `tests/run.mjs`.
5. Verify against the real sample.
6. Add a `verified` entry in `js/readers.js`.
7. Delete the sample.

## Releasing

1. Run the tests.
2. Bump `CACHE` in `sw.js` and the version in the Settings footer (search `APP_NAME} v`).
3. Give the owner a zip without `js/config.js`, plus any migrations and their run order. Tell him to back up first: the Free plan has no backups, so use the SQL snapshot into the `backup_YYYYMMDD` schema.
