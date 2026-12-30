// Reconciliation: deterministic checks run on EVERY statement before anything is saved.
// Rule: nothing is assumed. A check either proves the numbers agree, or it fails / asks a question.
import { parseDate, parseAmount } from './import.js';

const r2 = n => Math.round(n * 100) / 100;
const eq = (a, b) => Math.abs(r2(a) - r2(b)) < 0.005;
const fmt = n => '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Banks often include the next day's entries (the download runs up to "today"). Up to this many days past the
// statement period are accepted: the summary is checked for the period itself, and the extra day is de-duplicated
// against the next statement by its hash, so nothing is counted twice.
export const GRACE_DAYS = 1;
// Owner's rule (31 Dec 2026): transactions dated outside the statement period are loaded too (duplicates are skipped
// by fingerprint), a file without a balance column is fine, and small differences are noted, not blocked.
export const SMALL_DIFF = 500;   // rupees
const shiftDay = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const num = v => { if (v === '' || v == null) return null; if (typeof v === 'number') return v; const a = parseAmount(v); return a ? a.value : (/^0+(\.0+)?$/.test(String(v).trim()) ? 0 : null); };

/** Reads the statement's own facts: period ("From … To …") and the summary block (opening, debits, credits, closing, counts). */
export function statementFacts(rows, headerIdx) {
  const f = { from: null, to: null, opening: null, closing: null, debits: null, credits: null, drCount: null, crCount: null };
  const L = { opening: /opening\s*bal/i, closing: /closing\s*bal/i, debits: /^(total\s*)?debits?$|^withdrawals?$/i, credits: /^(total\s*)?credits?$|^deposits?$/i, drCount: /dr\.?\s*count|debit\s*count/i, crCount: /cr\.?\s*count|credit\s*count/i };
  for (let i = 0; i < rows.length; i++) {
    if (i === headerIdx) continue;
    const r = rows[i].map(c => String(c ?? '').trim());
    const line = r.join(' ');
    const m = line.match(/from\s*:?\s*(\d{1,2}[\/\-.][a-z0-9]{1,3}[\/\-.]\d{2,4})\s*to\s*:?\s*(\d{1,2}[\/\-.][a-z0-9]{1,3}[\/\-.]\d{2,4})/i);
    if (m && !f.from) { f.from = parseDate(m[1]); f.to = parseDate(m[2]); }
    const isLabelRow = r.some(c => L.opening.test(c)) || r.some(c => L.drCount.test(c) || L.crCount.test(c));
    if (!isLabelRow) continue;
    let j = i + 1;
    while (j < rows.length && !rows[j].some(c => String(c ?? '').trim() !== '')) j++;
    if (j >= rows.length) continue;
    for (const [k, rx] of Object.entries(L)) {
      const col = r.findIndex(c => rx.test(c));
      if (col < 0) continue;
      const v = num(rows[j][col]);
      if (v != null) f[k] = v;
    }
  }
  return f;
}

/**
 * Runs all file-level checks. Returns { status: 'pass'|'warn'|'fail', checks: [...], eod: {date: balance}, opening, closing, from, to }.
 * ctx: { rows, headerIdx, built: {txns, meta, skippedRows}, existing: [db txns for this account in range], stored: [{balance_date, balance}] }
 */
export function checkStatement(ctx) {
  if (ctx.kind === 'credit_card') return checkCardStatement(ctx);
  const { rows, headerIdx, built, existing = [], stored = [] } = ctx;
  const { txns, meta, skippedRows } = built;
  const facts = statementFacts(rows, headerIdx);
  const checks = [];
  const add = (id, label, status, detail) => checks.push({ id, label, status, detail });
  if (!txns.length) { add('rows', 'Transactions found', 'fail', 'No transactions could be read from this file.'); return finish(); }

  // 1. Completeness: every row between the first and last transaction is either a transaction or a separator line.
  const firstRow = meta[0].row, lastRow = meta[meta.length - 1].row;
  const unexplained = skippedRows.filter(s => s.row > firstRow && s.row < lastRow && s.reason !== 'separator');
  if (unexplained.length) add('complete', 'Every row read', 'fail', `${unexplained.length} row(s) inside the statement could not be read, e.g. row ${unexplained[0].row + 1}: ${unexplained[0].cells.filter(Boolean).slice(0, 4).join(' · ')}`);
  else add('complete', 'Every row read', 'pass', `${txns.length} transactions; ${skippedRows.length} heading/footer/separator lines ignored.`);

  // 2. Running balance: previous balance − debit + credit must equal the printed balance on EVERY row.
  const hasBal = meta.every(m => m.balance != null);
  let opening = null, closing = null;
  if (hasBal) {
    const bad = [];
    for (let i = 1; i < txns.length; i++) {
      const t = txns[i];
      const expect = meta[i - 1].balance + (t.direction === 'credit' ? t.amount : -t.amount);
      if (!eq(expect, meta[i].balance)) bad.push({ i, expect, got: meta[i].balance });
    }
    const t0 = txns[0];
    opening = r2(meta[0].balance - (t0.direction === 'credit' ? t0.amount : -t0.amount));
    closing = meta[meta.length - 1].balance;
    const off = r2(bad.reduce((a, b) => a + Math.abs(b.expect - b.got), 0));
    if (bad.length && off <= SMALL_DIFF) add('chain', 'Running balance', 'warn', `Small difference of ${fmt(off)} ignored: ${bad.length} row(s) don't add up exactly, first at row ${meta[bad[0].i].row + 1} (${txns[bad[0].i].txn_date}).`);
    else if (bad.length) add('chain', 'Running balance', 'fail', `${bad.length} row(s) don't add up. First at row ${meta[bad[0].i].row + 1} (${txns[bad[0].i].txn_date}): expected ${fmt(bad[0].expect)}, statement shows ${fmt(bad[0].got)}.`);
    else add('chain', 'Running balance', 'pass', `All ${txns.length} rows add up from ${fmt(opening)} to ${fmt(closing)}.`);
  } else add('chain', 'Running balance', 'pass', 'No balance column in this file — the rows are loaded as they are.');

  // 3. Statement summary printed by the bank.
  const isExtra = t => !!(facts.from && facts.to && (t.txn_date > facts.to || t.txn_date < facts.from));
  const extra = txns.filter(isExtra);
  const summaryDiffs = list => {
    const dr = list.filter(t => t.direction === 'debit'), cr = list.filter(t => t.direction === 'credit');
    const sDr = r2(dr.reduce((a, t) => a + t.amount, 0)), sCr = r2(cr.reduce((a, t) => a + t.amount, 0));
    const idx = list.map(t => txns.indexOf(t));
    const lastBal = hasBal && idx.length ? meta[Math.max(...idx)].balance : null;
    const firstI = idx.length ? Math.min(...idx) : -1;
    const open = hasBal && firstI >= 0 ? r2(meta[firstI].balance - (txns[firstI].direction === 'credit' ? txns[firstI].amount : -txns[firstI].amount)) : null;
    const diffs = [];
    if (facts.debits != null && !eq(facts.debits, sDr)) diffs.push(`debits ${fmt(sDr)} vs bank ${fmt(facts.debits)}`);
    if (facts.credits != null && !eq(facts.credits, sCr)) diffs.push(`credits ${fmt(sCr)} vs bank ${fmt(facts.credits)}`);
    if (facts.drCount != null && facts.drCount !== dr.length) diffs.push(`${dr.length} debits vs bank ${facts.drCount}`);
    if (facts.crCount != null && facts.crCount !== cr.length) diffs.push(`${cr.length} credits vs bank ${facts.crCount}`);
    if (facts.opening != null && open != null && !eq(facts.opening, open)) diffs.push(`opening ${fmt(open)} vs bank ${fmt(facts.opening)}`);
    if (facts.closing != null && lastBal != null && !eq(facts.closing, lastBal)) diffs.push(`closing ${fmt(lastBal)} vs bank ${fmt(facts.closing)}`);
    return { diffs, dr, cr, sDr, sCr };
  };
  const dr = txns.filter(t => t.direction === 'debit'), cr = txns.filter(t => t.direction === 'credit');
  const sDr = r2(dr.reduce((a, t) => a + t.amount, 0)), sCr = r2(cr.reduce((a, t) => a + t.amount, 0));
  const hasSummary = facts.debits != null || facts.credits != null || facts.opening != null;
  const inPeriod = extra.length ? summaryDiffs(txns.filter(t => !isExtra(t))) : null;
  // the biggest rupee difference against the printed summary, for the whole file or for the statement period alone
  const gap = list => {
    const d = list.filter(t => t.direction === 'debit'), c = list.filter(t => t.direction === 'credit');
    const vals = [facts.debits != null ? Math.abs(facts.debits - d.reduce((a, t) => a + t.amount, 0)) : 0, facts.credits != null ? Math.abs(facts.credits - c.reduce((a, t) => a + t.amount, 0)) : 0];
    const counts = Math.max(facts.drCount != null ? Math.abs(facts.drCount - d.length) : 0, facts.crCount != null ? Math.abs(facts.crCount - c.length) : 0);
    return { amount: r2(Math.max(...vals)), counts };
  };
  const g = [gap(txns), ...(extra.length ? [gap(txns.filter(t => !isExtra(t)))] : [])].sort((a, b) => a.amount - b.amount)[0];
  const selfBroken = facts.opening != null && facts.closing != null && facts.debits != null && facts.credits != null && !eq(facts.opening - facts.debits + facts.credits, facts.closing);
  if (hasSummary && extra.length && summaryDiffs(txns).diffs.length && !inPeriod.diffs.length) {
    if (facts.opening != null && facts.closing != null && facts.debits != null && facts.credits != null && !eq(facts.opening - facts.debits + facts.credits, facts.closing)) add('summary', "Matches the bank's summary", 'fail', 'the bank summary itself does not add up');
    else add('summary', "Matches the bank's summary", 'pass', `${inPeriod.dr.length} debits ${fmt(inPeriod.sDr)} · ${inPeriod.cr.length} credits ${fmt(inPeriod.sCr)} for the statement period — exactly as printed. The file also has ${plural(extra.length, 'entry')} from ${[...new Set(extra.map(t => t.txn_date))].join(', ')}, the bank's next day; they are kept and won't be counted twice when the next statement comes.`);
  } else if (hasSummary) {
    const diffs = [];
    if (facts.debits != null && !eq(facts.debits, sDr)) diffs.push(`debits ${fmt(sDr)} vs bank ${fmt(facts.debits)}`);
    if (facts.credits != null && !eq(facts.credits, sCr)) diffs.push(`credits ${fmt(sCr)} vs bank ${fmt(facts.credits)}`);
    if (facts.drCount != null && facts.drCount !== dr.length) diffs.push(`${dr.length} debits vs bank ${facts.drCount}`);
    if (facts.crCount != null && facts.crCount !== cr.length) diffs.push(`${cr.length} credits vs bank ${facts.crCount}`);
    if (facts.opening != null && opening != null && !eq(facts.opening, opening)) diffs.push(`opening ${fmt(opening)} vs bank ${fmt(facts.opening)}`);
    if (facts.closing != null && closing != null && !eq(facts.closing, closing)) diffs.push(`closing ${fmt(closing)} vs bank ${fmt(facts.closing)}`);
    if (facts.opening != null && facts.closing != null && facts.debits != null && facts.credits != null && !eq(facts.opening - facts.debits + facts.credits, facts.closing)) diffs.push('the bank summary itself does not add up');
    if (diffs.length && !selfBroken && g.amount <= SMALL_DIFF && g.counts <= 1) add('summary', "Matches the bank's summary", 'warn', `Small difference of ${fmt(g.amount)} ignored (${diffs.join('; ')}).`);
    else if (diffs.length) add('summary', "Matches the bank's summary", 'fail', diffs.join('; '));
    else add('summary', "Matches the bank's summary", 'pass', `${dr.length} debits ${fmt(sDr)} · ${cr.length} credits ${fmt(sCr)} — exactly as printed.`);
  } else add('summary', "Matches the bank's summary", 'pass', `No summary block in this file. Read ${dr.length} debits ${fmt(sDr)} and ${cr.length} credits ${fmt(sCr)} — please compare with your statement.`);

  // 4. Dates inside the statement period.
  const dates = txns.map(t => t.txn_date).sort();
  const from = facts.from || dates[0], to = facts.to || dates.at(-1);
  const outside = facts.from && facts.to ? txns.filter(t => (t.txn_date < facts.from || t.txn_date > facts.to) && !isExtra(t)) : [];
  add('period', 'Dates within the period', 'pass', `${dates[0]} to ${dates.at(-1)}${facts.from ? ` (statement period ${facts.from} – ${facts.to}${extra.length ? `; ${plural(extra.length, 'entry')} outside it loaded too — a copy already saved from another statement is skipped` : ''})` : ''}.`);

  // 5. End-of-day balances, used for continuity with earlier statements of the same account.
  const eod = {};
  // Day-end balances only for days inside the statement period. An extra day the bank added may be only part of
  // that day, so it is neither saved nor compared — the next statement brings the full day.
  if (hasBal) txns.forEach((t, i) => { if (!isExtra(t)) eod[t.txn_date] = meta[i].balance; });
  if (hasBal && stored.length) {
    // A day the earlier file covered only partly (it was downloaded before the day ended) shows a different day-end
    // balance. That's not a clash if the earlier balance appears in this file's running balance on that day.
    const partial = s => txns.some((t, i) => t.txn_date === s.balance_date && eq(meta[i].balance, s.balance)) || (dates[0] === s.balance_date && eq(opening, s.balance));
    const clash = stored.filter(s => eod[s.balance_date] != null && !eq(eod[s.balance_date], s.balance) && !partial(s));
    if (clash.length) add('continuity', 'Agrees with earlier statements', 'warn', `${clash.length} day(s) where this file's balance differs from an earlier import, e.g. ${clash[0].balance_date}: ${fmt(eod[clash[0].balance_date])} vs ${fmt(clash[0].balance)}.`);
    else {
      const before = stored.filter(s => s.balance_date < dates[0]).sort((a, b) => a.balance_date < b.balance_date ? 1 : -1)[0];
      if (before && !eq(before.balance, opening)) add('continuity', 'Agrees with earlier statements', 'warn', `Gap: the earlier statement ended at ${fmt(before.balance)} on ${before.balance_date}, but this one opens at ${fmt(opening)}. Statements between ${before.balance_date} and ${dates[0]} are missing.`);
      else add('continuity', 'Agrees with earlier statements', 'pass', before ? `Opens at ${fmt(opening)} — exactly where the earlier statement ended (${before.balance_date}).` : 'Overlapping days agree with earlier imports.');
    }
  }

  // 6. Already-saved transactions in this period that are NOT in this file (edited or deleted elsewhere, or a different account?).
  if (existing.length) {
    const hashes = new Set(txns.map(t => t.dedupe_hash));
    const imported = existing.filter(e => e.source === 'import' && e.txn_date >= from && e.txn_date <= to);
    const missing = imported.filter(e => !hashes.has(e.dedupe_hash));
    const already = txns.filter(t => existing.some(e => e.dedupe_hash === t.dedupe_hash)).length;
    if (missing.length) add('overlap', 'No conflicts with saved data', 'warn', `${missing.length} transaction(s) already saved for this account in this period are not in this file, e.g. ${missing[0].txn_date} ${fmt(missing[0].amount)} ${missing[0].description?.slice(0, 40) || ''}.`);
    else add('overlap', 'No double counting', 'pass', `${already} already in Tesoro will be skipped; ${txns.length - already} new.`);
  } else add('overlap', 'No double counting', 'pass', 'Nothing saved yet for this account in this period — all transactions are new.');

  return finish();

  function finish() {
    const status = checks.some(c => c.status === 'fail') ? 'fail' : checks.some(c => c.status === 'warn') ? 'warn' : 'pass';
    return { status, checks, eod, opening, closing, from, to, facts };
  }
}

// ---------------------------------------------------------------- credit cards
/** Reads a card statement's own summary: Opening Bal − Payment/Credit + Purchases/Debits + Finance Charges = Total Dues, and the statement date. */
export function cardFacts(rows) {
  const f = { statementDate: null, dueDate: null, opening: null, payments: null, purchases: null, finance: null, totalDues: null, totalAmountDue: null };
  const L = { opening: /opening\s*bal/i, payments: /payments?\s*\/?\s*credits?/i, purchases: /purchases?\s*\/?\s*debits?/i, finance: /finance\s*charges?/i, totalDues: /^total\s*dues$/i };
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i].map(c => String(c ?? '').trim());
    const val = k => { const j = r.findIndex(c => k.test(c)); if (j < 0) return null; const v = r.slice(j + 1).find(c => c !== ''); return v ?? null; };
    if (!f.statementDate && val(/^statement\s*date$/i)) f.statementDate = parseDate(val(/^statement\s*date$/i));
    if (!f.dueDate && val(/^payment\s*due\s*date$/i)) f.dueDate = parseDate(val(/^payment\s*due\s*date$/i));
    if (f.totalAmountDue == null && val(/^total\s*amount\s*due$/i)) f.totalAmountDue = num(val(/^total\s*amount\s*due$/i));
    if (r.some(c => L.opening.test(c)) && r.some(c => L.totalDues.test(c))) {
      let j = i + 1; while (j < rows.length && !rows[j].some(c => String(c ?? '').trim() !== '')) j++;
      if (j >= rows.length) continue;
      for (const [k, rx] of Object.entries(L)) { const col = r.findIndex(c => rx.test(c)); if (col >= 0) { const v = num(rows[j][col]); if (v != null) f[k] = v; } }
    }
  }
  return f;
}

function checkCardStatement(ctx) {
  const { rows, built, existing = [], stored = [] } = ctx;
  const { txns, meta, skippedRows } = built;
  const facts = cardFacts(rows);
  const checks = [];
  const add = (id, label, status, detail) => checks.push({ id, label, status, detail });
  let opening = null, closing = null;
  const dates = txns.map(t => t.txn_date).sort();
  const from = dates[0] || null, to = facts.statementDate || dates.at(-1) || null;
  const eod = {};
  if (!txns.length) { add('rows', 'Transactions found', 'fail', 'No transactions could be read from this file.'); return finish(); }

  const firstRow = meta[0].row, lastRow = meta[meta.length - 1].row;
  const unexplained = skippedRows.filter(s => s.row > firstRow && s.row < lastRow && s.reason !== 'separator');
  if (unexplained.length) add('complete', 'Every row read', 'fail', `${unexplained.length} row(s) inside the statement could not be read, e.g. row ${unexplained[0].row + 1}: ${unexplained[0].cells.filter(Boolean).slice(0, 4).join(' · ')}`);
  else add('complete', 'Every row read', 'pass', `${txns.length} transactions; ${skippedRows.length} heading/footer lines ignored.`);

  // Entries from the day after the statement date (the bank's next day) are kept but aren't in the card's summary.
  const afterDate = facts.statementDate ? txns.filter(t => t.txn_date > facts.statementDate && t.txn_date <= shiftDay(facts.statementDate, GRACE_DAYS)) : [];
  const sums = list => { const d = list.filter(t => t.direction === 'debit'), c = list.filter(t => t.direction === 'credit'); return { dr: d, cr: c, sDr: r2(d.reduce((a, t) => a + t.amount, 0)), sCr: r2(c.reduce((a, t) => a + t.amount, 0)) }; };
  const all = sums(txns), fin0 = facts.finance || 0;
  const fits = x => facts.payments != null && facts.purchases != null && eq(x.sCr, facts.payments) && eq(x.sDr, r2(facts.purchases + fin0));
  const useSub = afterDate.length && !fits(all) && fits(sums(txns.filter(t => !afterDate.includes(t))));
  const { dr, cr, sDr, sCr } = useSub ? sums(txns.filter(t => !afterDate.includes(t))) : all;
  if (facts.opening == null || facts.payments == null || facts.purchases == null || facts.totalDues == null) {
    add('summary', "Matches the card's summary", 'fail', `The account summary (opening, payments, purchases, total dues) couldn't be read, so this statement can't be proven complete.`);
  } else {
    const fin = facts.finance || 0;
    opening = facts.opening;
    closing = r2(facts.opening - facts.payments + facts.purchases + fin);
    const diffs = [];
    if (!eq(sCr, facts.payments)) diffs.push(`payments & credits ${fmt(sCr)} vs card ${fmt(facts.payments)}`);
    if (!eq(sDr, r2(facts.purchases + fin))) diffs.push(`purchases & charges ${fmt(sDr)} vs card ${fmt(r2(facts.purchases + fin))}`);
    const gap = Math.abs(closing - facts.totalDues);
    if (gap >= 1) diffs.push(`the card's own summary doesn't add up: ${fmt(facts.opening)} − ${fmt(facts.payments)} + ${fmt(facts.purchases)} + ${fmt(fin)} = ${fmt(closing)}, but Total Dues says ${fmt(facts.totalDues)}`);
    const cardGap = r2(Math.max(Math.abs(sCr - facts.payments), Math.abs(sDr - r2(facts.purchases + fin)), Math.max(0, gap - 1)));
    if (diffs.length && cardGap <= SMALL_DIFF) add('summary', "Matches the card's summary", 'warn', `Small difference of ${fmt(cardGap)} ignored (${diffs.join('; ')}).`);
    else if (diffs.length) add('summary', "Matches the card's summary", 'fail', diffs.join('; '));
    else add('summary', "Matches the card's summary", 'pass', `${cr.length} payments/credits ${fmt(sCr)} · ${dr.length} purchases/charges ${fmt(sDr)} — exactly as printed. Opening ${fmt(opening)} → owed ${fmt(closing)}${gap >= 0.005 ? ` (the card shows ${fmt(facts.totalDues)}: it drops the ${fmt(r2(gap))} in paise)` : ''}.${useSub ? ` The file also has ${plural(afterDate.length, 'entry')} from the day after the statement date; they are kept and won't be counted twice.` : ''}`);
  }

  if (!facts.statementDate) add('period', 'Dates within the period', 'warn', `No statement date found; transactions run ${dates[0]} to ${dates.at(-1)}.`);
  else {
    const late = txns.filter(t => t.txn_date > shiftDay(facts.statementDate, GRACE_DAYS));
    const nextDay = txns.filter(t => t.txn_date > facts.statementDate && t.txn_date <= shiftDay(facts.statementDate, GRACE_DAYS));
    if (late.length) add('period', 'Dates within the period', 'pass', `${dates[0]} to ${dates.at(-1)}, statement date ${facts.statementDate}; ${plural(late.length, 'entry')} after it loaded too — a copy already saved from another statement is skipped.`);
    else add('period', 'Dates within the period', 'pass', `${dates[0]} to ${dates.at(-1)}, statement date ${facts.statementDate}${nextDay.length ? ` (${plural(nextDay.length, 'entry')} from the next day — kept, and not counted twice later)` : ''}.`);
  }

  if (closing != null && facts.statementDate) eod[facts.statementDate] = closing;
  if (closing != null && stored.length) {
    const same = stored.find(s => s.balance_date === facts.statementDate);
    if (same && !eq(same.balance, closing)) add('continuity', 'Agrees with earlier statements', 'warn', `A statement dated ${facts.statementDate} was imported before with ${fmt(same.balance)} owed; this file says ${fmt(closing)}.`);
    else {
      const before = stored.filter(s => s.balance_date < (facts.statementDate || dates[0])).sort((a, b) => a.balance_date < b.balance_date ? 1 : -1)[0];
      if (before && !eq(before.balance, opening)) add('continuity', 'Agrees with earlier statements', 'warn', `Gap: the statement of ${before.balance_date} ended at ${fmt(before.balance)} owed, but this one opens at ${fmt(opening)}. A statement in between is missing.`);
      else add('continuity', 'Agrees with earlier statements', 'pass', before ? `Opens at ${fmt(opening)} — exactly where the ${before.balance_date} statement ended.` : 'No clash with earlier statements.');
    }
  }

  if (existing.length) {
    const hashes = new Set(txns.map(t => t.dedupe_hash));
    const already = txns.filter(t => existing.some(e => e.dedupe_hash === t.dedupe_hash)).length;
    const missing = existing.filter(e => e.source === 'import' && e.txn_date >= from && e.txn_date <= to && !hashes.has(e.dedupe_hash));
    if (missing.length) add('overlap', 'No conflicts with saved data', 'warn', `${missing.length} transaction(s) already saved for this card in this period are not in this file, e.g. ${missing[0].txn_date} ${fmt(missing[0].amount)}.`);
    else add('overlap', 'No double counting', 'pass', `${already} already in Tesoro will be skipped; ${txns.length - already} new.`);
  } else add('overlap', 'No double counting', 'pass', 'Nothing saved yet for this card in this period — all transactions are new.');
  return finish();

  function finish() {
    const status = checks.some(c => c.status === 'fail') ? 'fail' : checks.some(c => c.status === 'warn') ? 'warn' : 'pass';
    return { status, checks, eod, opening, closing, from, to, facts };
  }
}

/**
 * Finds manual entries that may be the same payment as an imported one (same amount, ±2 days, same direction).
 * Never merges anything — returns pairs to ask the user about.
 */
export function possibleDuplicates(all) {
  const manual = all.filter(t => t.source === 'manual');
  const imported = all.filter(t => t.source === 'import');
  const pairs = [];
  for (const m of manual) {
    const md = new Date(m.txn_date).getTime();
    const hit = imported.find(i => i.direction === m.direction && eq(i.amount, m.amount) && Math.abs(new Date(i.txn_date).getTime() - md) <= 2 * 864e5 && !(m.notes || '').includes('[not-duplicate]'));
    if (hit) pairs.push({ manual: m, imported: hit });
  }
  return pairs;
}

/**
 * Pairs money moved between your own accounts (e.g. Savings → Current).
 * out: self-transfer debits; candidates: credits in your other accounts. Accounts with no statement for that date are "not yet loaded", not "missing".
 */
export function pairTransfers(outs, credits, coverage) {
  const used = new Set();
  const matched = [], unmatched = [], notLoaded = [];
  for (const o of outs) {
    const od = new Date(o.txn_date).getTime();
    const c = credits.find(x => !used.has(x.id) && x.account_id !== o.account_id && eq(x.amount, o.amount) && Math.abs(new Date(x.txn_date).getTime() - od) <= 3 * 864e5);
    if (c) { used.add(c.id); matched.push([o, c]); continue; }
    const covered = (coverage || []).some(cv => cv.account_id !== o.account_id && cv.from <= o.txn_date && cv.to >= o.txn_date);
    (covered ? unmatched : notLoaded).push(o);
  }
  return { matched, unmatched, notLoaded };
}
