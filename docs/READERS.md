# Tesoro statement readers

A **reader** turns one kind of statement (one bank × one kind of account × one file format) into Tesoro transactions or holdings, **and proves it read everything correctly** using the bank's own printed numbers. A file is imported only when a *verified* reader exists for it; otherwise it waits in the folder.

## Where things live
| Part | File |
|---|---|
| Registry (which readers exist, verified or not) | `js/readers.js` |
| Which account a file belongs to (file name + statement heading/footer) | `js/identify.js` |
| Reading rows from Excel/CSV | `js/import.js` (`readRows`, `detectHeader`, `guessMapping`, `buildTransactions`) |
| Proof checks per kind | `js/reconcile.js` (`checkStatement` → bank chain, `checkCardStatement`) · `js/ssy.js` |
| Folder sync that runs readers | `syncFolder()` in `js/app.js` |
| Tests (made-up data only) | `tests/run.mjs` |

## Contract every reader must meet
1. **Identify** — bank, kind and last 4 digits from the file name and/or the statement heading/footer. Never from the folder name, never from transaction rows. Disagreement ⇒ not imported.
2. **Read every row** — each row between the first and last transaction is either a transaction or an explained separator. Anything else ⇒ fail.
3. **Prove** with the bank's own numbers (the `proof` field):
   - `chain` — running balance on every row, plus the printed summary (counts, debits, credits, opening, closing).
   - `card-summary` — opening − payments + purchases + charges = total dues; transaction totals equal the printed payment and purchase totals. Paise the bank drops are explained, not hidden.
   - `ledger` — opening + deposits + interest − withdrawals = closing (SSY, PPF, EPF).
   - `holdings` — units × price = value on each line, and lines add up to the printed total (CAS, demat).
4. **Continuity** — opening agrees with the previous statement's closing for the same account; a gap ⇒ question; a clash ⇒ fail.
5. **No double counting** — stable `dedupe_hash`; re-importing the same file adds nothing.
6. **Never assume** — unknown payee, unclear category, missing rate ⇒ a question in Review / Checks & alerts.

## Adding a reader (checklist)
1. Get one real sample. Inspect it only with masked output (names, numbers longer than 5 digits, addresses hidden). Never copy it into the app folder or tests.
2. Note layout: heading lines, identifier lines, table header, amount/direction style, summary block, footer.
3. Extend `identify.js` if the bank or identifier pattern is new.
4. Reuse the generic reader if the table fits it; otherwise add a parser (PDF → rows via pdf.js, column positions from the header line).
5. Add or reuse the proof check in `reconcile.js`.
6. Add made-up tests in `tests/run.mjs`: clean pass, missing row fails, wrong total fails, out-of-period fails, continuity gap warns, re-import adds nothing, identification incl. conflict.
7. Run `node tests/run.mjs` (all pass) and the private real-sample check (all proof checks pass).
8. Mark the registry entry `verified: { on, sample }`. Bump the version in `sw.js` and the More page.
9. Delete the working copy of the real sample.

## Added 30–31 Dec 2026
| Reader | Kind | Format | Proof |
|---|---|---|---|
| axis-card-pdf | Axis Bank credit card | PDF (pdf.js, on the device) | previous − payments − credits + purchases + cash + charges = total due; transactions add to the summary |
| hdfc-ssy | Sukanya Samriddhi (HDFC Bank) | XLS | running balance + bank summary (same as savings); saved to Investments, not spending |
| epfo-passbook | EPF member passbook | PDF | rows add to the yearly totals; opening + contributions + transfers − withdrawals + interest = closing (employee + employer; EPS pension kept aside) |
| nsdl-cas | NSDL CAS | PDF | units × price = value on every line; each account adds to its total and the summary page; grand total = portfolio value |

PDF text is rebuilt into lines by `js/pdftext.js`; the parsers in `js/investreaders.js` are pure and tested with made-up statements in `tests/run.mjs`.
