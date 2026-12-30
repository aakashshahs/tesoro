// Tesoro — money metrics (pure functions, no DOM, no globals).
import { dayNum, fromDayNum, dayRangeLabel, dayLabel, addMonths } from './periods.js';

const get = (m, k) => (k == null || !m ? undefined : m instanceof Map ? m.get(k) : m[k]);
const r2 = x => Math.round((x + Number.EPSILON) * 100) / 100;

/**
 * classify(txn, catsById) — what a transaction means for the family's money.
 * Rules (in order):
 *  1. Missing category, or the 'Uncategorised' category:
 *       debit  → 'spend'         (counted as spending so totals are never understated, but flagged in counts)
 *       credit → 'uncategorised' (never income, so unknown money-in can't inflate income)
 *  2. kind 'transfer' → 'transfer' (Credit card bill, Self transfer, Family transfer: money moving, not spending),
 *       except the 'Cash withdrawal' category → 'cash-withdrawal' (tracked so cash spends can be reconciled).
 *     A card bill is never spend: the card purchases themselves are counted on the card account by txn_date,
 *     so nothing is counted twice.
 *  3. kind 'investment' or 'demat' → that kind, either direction (debits put money in, credits take it out).
 *  4. kind 'expense': debit → 'spend'; credit → 'refund' (a refund filed under the original category
 *     reduces that category — owner's decision).
 *  5. 'Refunds & cashback' (income kind) → 'refund' with no original category (credit adds, a debit/claw-back subtracts);
 *     it reduces net spending and shows as its own byCategory row.
 *  6. any other income kind → 'income' (credit adds; a debit is a reversal and subtracts).
 *  7. anything else (unknown kind) → treated like uncategorised (rule 1).
 */
export function classify(txn, catsById) {
  const cat = get(catsById, txn.category_id);
  const credit = txn.direction === 'credit';
  if (!cat || cat.name === 'Uncategorised') return credit ? 'uncategorised' : 'spend';
  if (cat.kind === 'transfer' || (cat.is_transfer && (!cat.kind || cat.kind === 'expense'))) return cat.name === 'Cash withdrawal' ? 'cash-withdrawal' : 'transfer';
  if (cat.group_name === 'Income' && (!cat.kind || cat.kind === 'expense')) return cat.name === 'Refunds & cashback' ? 'refund' : 'income';   // a custom Income category saved before kind was set
  if (cat.kind === 'investment' || cat.kind === 'demat') return cat.kind;
  if (cat.kind === 'expense') return credit ? 'refund' : 'spend';
  if (cat.kind === 'income') return cat.name === 'Refunds & cashback' ? 'refund' : 'income';
  return credit ? 'uncategorised' : 'spend';
}

const MODE_LABELS = { cash: 'Cash', credit_card: 'Credit card', debit_card: 'Debit card', gpay: 'GPay', upi: 'UPI', netbanking: 'Net banking', auto_debit: 'Auto-debit', emi: 'EMI', other: 'Other' };
/** Where the money came from: the account if known, else the payment mode. */
export function sourceKey(txn) { return txn.account_id ? txn.account_id : 'mode:' + (txn.payment_mode || 'other'); }
export function sourceLabel(key, accountsById) {
  if (String(key).startsWith('mode:')) { const m = key.slice(5); return MODE_LABELS[m] || m; }
  const a = get(accountsById, key);
  if (!a) return 'Unknown account';
  return a.last4 ? `${a.name} ··${a.last4}` : a.name;
}

/**
 * summarize(txns, catsById, accountsById, range) — totals for txns where range.inRange(txn_date).
 *  spent       = spend debits
 *  refunds     = refunds (expense-category credits + 'Refunds & cashback', signed)
 *  netSpent    = spent − refunds
 *  income      = income-kind credits (debits under income subtract)
 *  invested    = investment-kind debits − credits (net)
 *  demat       = { out: debits, in: credits, net: out − in } — kept separate, not part of leftOver
 *  leftOver    = income − netSpent − invested;  savingsRate = leftOver / income (null if income ≤ 0)
 *  byCategory  = [{ categoryId, spent, refunds, net }] by net desc (spend/refund only)
 *  bySource / byCategorySource = net spend by source (sums equal netSpent)
 *  cash        = { withdrawn (net of deposits), spentInCash (net spend with payment_mode 'cash' or a cash account), unaccounted }
 *  uncategorisedIn = uncategorised credits;  counts = number of txns per class (+ total, needsReview, uncategorisedSpend)
 */
export function summarize(txns, catsById, accountsById, range) {
  let spent = 0, refunds = 0, income = 0, invested = 0, dOut = 0, dIn = 0, withdrawn = 0, spentInCash = 0, uncategorisedIn = 0;
  const cats = new Map(), src = new Map(), catSrc = {};
  const counts = { total: 0, spend: 0, refund: 0, income: 0, investment: 0, demat: 0, transfer: 0, 'cash-withdrawal': 0, uncategorised: 0, needsReview: 0, uncategorisedSpend: 0 };
  for (const t of txns || []) {
    if (!range || !range.inRange(t.txn_date)) continue;
    const a = Number(t.amount) || 0, credit = t.direction === 'credit', sign = credit ? 1 : -1;
    const cls = classify(t, catsById);
    counts.total++; counts[cls]++; if (t.needs_review) counts.needsReview++;
    if (cls === 'spend' || cls === 'refund') {
      const cid = t.category_id ?? null;
      if (cls === 'spend' && (!get(catsById, cid) || get(catsById, cid).name === 'Uncategorised')) counts.uncategorisedSpend++;
      // net spend contribution: debit +a, credit −a (refund); a debit under 'Refunds & cashback' is a claw-back (+a)
      const s = credit ? -a : a;
      if (cls === 'spend') spent += a; else refunds += credit ? a : -a;
      const row = cats.get(cid) || { categoryId: cid, spent: 0, refunds: 0, net: 0 };
      if (cls === 'spend') row.spent += a; else row.refunds += credit ? a : -a;
      row.net += s; cats.set(cid, row);
      const k = sourceKey(t);
      src.set(k, (src.get(k) || 0) + s);
      const cs = (catSrc[cid] ||= {}); cs[k] = (cs[k] || 0) + s;
      const acc = get(accountsById, t.account_id);
      if (t.payment_mode === 'cash' || acc?.type === 'cash') spentInCash += s;
    } else if (cls === 'income') income += sign * a;
    else if (cls === 'investment') invested -= sign * a;
    else if (cls === 'demat') { if (credit) dIn += a; else dOut += a; }
    else if (cls === 'cash-withdrawal') withdrawn -= sign * a;
    else if (cls === 'uncategorised') uncategorisedIn += a;
  }
  const netSpent = r2(spent - refunds);
  income = r2(income); invested = r2(invested);
  const leftOver = r2(income - netSpent - invested);
  const byCategory = [...cats.values()].map(r => ({ categoryId: r.categoryId, spent: r2(r.spent), refunds: r2(r.refunds), net: r2(r.net) })).sort((x, y) => y.net - x.net);
  const bySource = [...src.entries()].map(([k, v]) => ({ sourceKey: k, label: sourceLabel(k, accountsById), amount: r2(v) })).sort((x, y) => y.amount - x.amount);
  for (const c in catSrc) for (const k in catSrc[c]) catSrc[c][k] = r2(catSrc[c][k]);
  withdrawn = r2(withdrawn); spentInCash = r2(spentInCash);
  return {
    spent: r2(spent), refunds: r2(refunds), netSpent, income, invested,
    demat: { out: r2(dOut), in: r2(dIn), net: r2(dOut - dIn) },
    leftOver, savingsRate: income > 0 ? leftOver / income : null,
    byCategory, bySource, byCategorySource: catSrc,
    cash: { withdrawn, spentInCash, unaccounted: r2(Math.max(0, withdrawn - spentInCash)) },
    uncategorisedIn: r2(uncategorisedIn), counts,
  };
}

/** byPeriod(txns, catsById, groups) — one {key, netSpent, income, invested} per group ({key, test(dateStr)}), same order. */
export function byPeriod(txns, catsById, groups) {
  return (groups || []).map(g => {
    const s = summarize(txns, catsById, {}, { inRange: g.test });
    return { key: g.key, netSpent: s.netSpent, income: s.income, invested: s.invested };
  });
}

/**
 * completeness(range, coverage, { today }) — is every source's data loaded for this period?
 * Tracking starts where data exists (owner's decision): days before a source's firstLoaded, and after it was closed, are never flagged.
 *  - bank: every day of [max(range.from, firstLoaded), min(range.to, today, closed)] must be inside a loaded statement range;
 *          each gap → "<name>: 3–9 Nov 2026 not loaded".
 *  - credit_card: purchases are known up to the last loaded statement date. If the window runs past it →
 *          "<name>: purchases after 23 Dec 2026 appear with the next statement". Two consecutive statements more than
 *          40 days apart (with the gap touching the window) → "<name>: <Mon YYYY> statement not loaded".
 *          No statements at all → "<name>: no statements loaded".
 * Returns { complete, notes:[{ sourceId, text }] }.
 */
export function completeness(range, coverage, { today } = {}) {
  const notes = [];
  for (const c of coverage || []) {
    const ends = [range.to]; if (today) ends.push(today); if (c.closed) ends.push(c.closed);
    const start = [range.from, c.firstLoaded].filter(Boolean).sort().pop();
    const end = ends.sort()[0];
    if (!start || start > end) continue;
    const s = dayNum(start), e = dayNum(end);
    const name = c.name || c.sourceId;
    if (c.type === 'credit_card') {
      const st = [...(c.statements || [])].sort();
      if (!st.length) { notes.push({ sourceId: c.sourceId, text: `${name}: no statements loaded` }); continue; }
      for (let i = 1; i < st.length; i++) {
        const p = dayNum(st[i - 1]), n = dayNum(st[i]);
        if (n - p > 40 && n > s && p < e) {
          const missing = addMonths(st[i - 1].slice(0, 7), 1);
          const [y, m] = missing.split('-');
          notes.push({ sourceId: c.sourceId, text: `${name}: ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m - 1]} ${y} statement not loaded` });
        }
      }
      const last = st[st.length - 1];
      if (dayNum(last) < e) notes.push({ sourceId: c.sourceId, text: `${name}: purchases after ${dayLabel(last)} appear with the next statement` });
    } else {
      // mark covered days, then report uncovered runs
      const iv = (c.ranges || []).map(r => [Math.max(dayNum(r.from), s), Math.min(dayNum(r.to), e)]).filter(([a, b]) => a <= b).sort((x, y) => x[0] - y[0]);
      let cur = s;
      for (const [a, b] of iv) {
        if (a > cur) notes.push({ sourceId: c.sourceId, text: `${name}: ${dayRangeLabel(fromDayNum(cur), fromDayNum(a - 1))} not loaded` });
        cur = Math.max(cur, b + 1);
      }
      if (cur <= e) notes.push({ sourceId: c.sourceId, text: `${name}: ${dayRangeLabel(fromDayNum(cur), fromDayNum(e))} not loaded` });
    }
  }
  return { complete: notes.length === 0, notes };
}
