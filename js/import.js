// Statement import: read CSV/XLS/XLSX, find the header row, map columns, build transactions.
import { categorize, inferMode, cleanMerchant } from './categorize.js';

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };

/** Reads a File into an array of rows (arrays of cells). */
export async function readRows(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith('.pdf')) throw new Error('PDF statements arrive in the next update. For now, download the CSV or Excel version from net banking.');
  let wb;
  if (name.endsWith('.csv') || name.endsWith('.txt')) {
    // raw:true stops the library guessing US-style dates from text like 05/11/2026
    wb = window.XLSX.read(await file.text(), { type: 'string', raw: true });
  } else {
    wb = window.XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  }
  // Use the sheet with the most non-empty rows
  let best = [];
  for (const sn of wb.SheetNames) {
    const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: true, defval: '' })
      .map(r => r.map(c => (typeof c === 'string' ? c.trim() : c)));
    if (rows.filter(r => r.some(c => c !== '')).length > best.filter(r => r.some(c => c !== '')).length) best = rows;
  }
  return best;
}

const RX = {
  date: /^(txn\.?\s*|transaction\s*|tran\s*|posting\s*)?date|^date$/i,
  valueDate: /value\s*d(ate|t)/i,
  description: /narration|description|particulars|details|remarks|merchant|transaction\s*details/i,
  debit: /withdrawal|debit|^dr\.?$|dr\.?\s*amount|paid\s*out/i,
  credit: /deposit|credit|^cr\.?$|cr\.?\s*amount|paid\s*in/i,
  amount: /^amount|amount\s*\(|^amt|transaction\s*amount|inr$/i,
  drcr: /dr\s*\/\s*cr|cr\s*\/\s*dr|debit\s*\/\s*credit|^type$|^dr\/cr$/i,
  balance: /closing\s*balance|^balance|balance\s*\(|running\s*balance/i,
};

/** Finds the header row: first row in the top 60 that has a date column and an amount-like column. */
export function detectHeader(rows) {
  for (let i = 0; i < Math.min(rows.length, 60); i++) {
    const cells = rows[i].map(c => String(c ?? '').trim());
    const hasDate = cells.some(c => RX.date.test(c) || RX.valueDate.test(c));
    const hasAmt = cells.some(c => RX.debit.test(c) || RX.credit.test(c) || RX.amount.test(c));
    const hasDesc = cells.some(c => RX.description.test(c));
    if (hasDate && hasAmt && hasDesc) return i;
  }
  for (let i = 0; i < Math.min(rows.length, 60); i++) {
    const cells = rows[i].map(c => String(c ?? '').trim());
    if (cells.some(c => RX.date.test(c)) && cells.some(c => RX.debit.test(c) || RX.amount.test(c))) return i;
  }
  return -1;
}

/** Guesses which column is which. Returns indexes (or -1). */
export function guessMapping(header) {
  const h = header.map(c => String(c ?? '').trim());
  const find = (rx, not) => h.findIndex(c => c && rx.test(c) && !(not && not.test(c)));
  let date = find(RX.date, RX.valueDate);
  if (date < 0) date = find(RX.valueDate);
  const debit = find(RX.debit, RX.drcr);
  const credit = find(RX.credit, RX.drcr);
  const drcr = find(RX.drcr);
  const amount = find(RX.amount, /withdrawal|deposit|debit|credit/i);
  const description = find(RX.description);
  const split = debit >= 0 && credit >= 0;
  const balance = find(RX.balance);
  return { date, description, mode: split ? 'split' : 'single', debit: split ? debit : -1, credit: split ? credit : -1, amount: split ? -1 : (amount >= 0 ? amount : debit), drcr, balance, positiveIs: null };
}

const pad = n => String(n).padStart(2, '0');
const isoOf = (y, m, d) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y > 1990 && y < 2100) ? `${y}-${pad(m)}-${pad(d)}` : null;
const fullYear = y => (y < 100 ? 2000 + y : y);

/** Parses Indian-style (day-first) dates. Returns YYYY-MM-DD or null. */
export function parseDate(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date && !isNaN(v)) {
    const d = new Date(v.getTime() + 12 * 3600e3); // absorbs the library's timezone drift
    return isoOf(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }
  if (typeof v === 'number' && v > 20000 && v < 80000) { // Excel serial date
    const d = new Date(Math.round((v - 25569) * 86400e3) + 12 * 3600e3);
    return isoOf(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  const s = String(v).trim();
  let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return isoOf(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{1,2})[\/\-. ](\d{1,2})[\/\-. ](\d{2,4})\b/))) return isoOf(fullYear(+m[3]), +m[2], +m[1]);
  if ((m = s.match(/^(\d{1,2})[\/\-. ]?([a-z]{3,4})[a-z]*[\/\-., ]+'?(\d{2,4})\b/i)) && MONTHS[m[2].toLowerCase()]) return isoOf(fullYear(+m[3]), MONTHS[m[2].toLowerCase()], +m[1]);
  if ((m = s.match(/^([a-z]{3,4})[a-z]*[ \-]+(\d{1,2}),?[ \-]+(\d{2,4})\b/i)) && MONTHS[m[1].toLowerCase()]) return isoOf(fullYear(+m[3]), MONTHS[m[1].toLowerCase()], +m[2]);
  return null;
}

/** Parses "1,234.50", "1,234.50 Dr", "(500)", "-500", "₹ 99". Returns { value, hint: 'debit'|'credit'|null } or null. */
export function parseAmount(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return v === 0 ? null : { value: Math.abs(v), hint: v < 0 ? 'neg' : null };
  let s = String(v).trim();
  let hint = null;
  if (/\bcr\.?$/i.test(s)) hint = 'credit';
  else if (/\bdr\.?$/i.test(s)) hint = 'debit';
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s) || /-$/.test(s);
  s = s.replace(/[^0-9.]/g, '');
  const n = parseFloat(s);
  if (!isFinite(n) || n === 0) return null;
  return { value: Math.round(n * 100) / 100, hint: hint || (neg ? 'neg' : null) };
}

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Converts mapped rows into transaction objects ready to insert.
 * opts: { account, rules, categories, visibility, householdId }
 */
export async function buildTransactions(rows, headerIdx, map, opts) {
  const { account } = opts;
  const positiveIs = map.positiveIs || (account.type === 'credit_card' ? 'debit' : 'credit');
  const out = [];
  const meta = [];        // per transaction: { row, balance } — used by the reconciliation checks
  const skippedRows = []; // every row we did not turn into a transaction, with the reason
  const seen = {};
  let skipped = 0;
  const balCol = map.balance ?? -1;
  const isDecor = r => r.every(c => c === '' || /^[*\-=_\s]+$/.test(String(c)));
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i];
    const date = parseDate(r[map.date]);
    if (!date) {
      if (r.some(c => c !== '')) { skipped++; skippedRows.push({ row: i, reason: isDecor(r) ? 'separator' : 'no date', cells: r }); }
      continue;
    }
    let amt = null, direction = null;
    if (map.mode === 'split') {
      const d = parseAmount(r[map.debit]);
      const c = parseAmount(r[map.credit]);
      if (d) { amt = d.value; direction = 'debit'; }
      else if (c) { amt = c.value; direction = 'credit'; }
    } else {
      const a = parseAmount(r[map.amount]);
      if (a) {
        amt = a.value;
        const flag = map.drcr >= 0 ? String(r[map.drcr] || '').trim().toLowerCase() : '';
        if (flag) direction = /^c|credit/.test(flag) ? 'credit' : 'debit';
        else if (a.hint === 'credit' || a.hint === 'debit') direction = a.hint;
        else if (a.hint === 'neg') direction = positiveIs === 'debit' ? 'credit' : 'debit';
        else direction = positiveIs;
      }
    }
    if (!amt) { skipped++; skippedRows.push({ row: i, reason: 'date but no amount', cells: r }); continue; }
    const description = String(r[map.description] ?? '').replace(/\s+/g, ' ').trim();
    const cat = categorize(description, { ...opts, direction, amount: amt });
    const key = `${account.id}|${date}|${amt}|${direction}|${description.toLowerCase()}`;
    seen[key] = (seen[key] || 0) + 1;
    out.push({
      household_id: opts.householdId,
      account_id: account.id,
      txn_date: date,
      amount: amt,
      direction,
      description,
      merchant: cleanMerchant(description),
      category_id: cat.category_id,
      needs_review: !!cat.needs_review,
      review_reason: cat.reason || null,
      tags: cat.tags?.length ? [...cat.tags] : [],
      ...(cat.member_id ? { member_id: cat.member_id } : {}),   // only sent once the household has family members (v2.1)
      payment_mode: cat.payment_mode || inferMode(description, account),
      visibility: opts.visibility || 'private',
      source: 'import',
      dedupe_hash: await sha256(key + '|' + seen[key]),
    });
    const b = balCol >= 0 ? parseAmount(r[balCol]) : null;
    meta.push({ row: i, balance: b ? (b.hint === 'neg' || b.hint === 'debit' ? -b.value : b.value) : (balCol >= 0 && (r[balCol] === 0 || r[balCol] === '0' || r[balCol] === '0.00') ? 0 : null) });
  }
  // Salary sanity check: a "Salary" credit far from the usual amount may be a bonus or reimbursement
  const salId = opts.categories.find(c => c.name === 'Salary')?.id;
  const sal = out.filter(t => t.category_id === salId && t.direction === 'credit');
  if (sal.length >= 3) {
    const sorted = sal.map(t => t.amount).sort((a, b) => a - b);
    const med = sorted[Math.floor(sorted.length / 2)];
    sal.forEach(t => { if (Math.abs(t.amount - med) > med * 0.15) { t.needs_review = true; t.review_reason = `Usual salary is about ₹${Math.round(med).toLocaleString('en-IN')} — salary, bonus or reimbursement?`; } });
  }
  return { txns: out, skipped, meta, skippedRows };
}
