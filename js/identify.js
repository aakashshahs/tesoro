// Works out which bank account or card a statement belongs to from BOTH the file name and the statement itself
// (bank name, savings/current/card, last 4 digits). Folder names are never used.
// Returns { institution, kind: 'bank'|'credit_card'|null, sub: 'Savings'|'Current'|null, last4, conflict, source }.
// Anything not stated in the file name or the statement stays null — callers then ask, never guess.

const BANKS = [
  ['HDFC Bank', /\bHDFC\b/i],
  ['ICICI Bank', /\bICICI\b/i],
  ['Axis Bank', /\bAXIS\b/i],
  ['SBI', /\bSTATE\s+BANK\s+OF\s+INDIA\b|\bSBI\b/i],
  ['Kotak', /\bKOTAK\b/i],
];

// Which formats are readable lives in readers.js (the reader registry).
export { isVerified } from './readers.js';

const ACC_RX = /(?:account|a\/c|acct)\s*(?:no|number|num)?\.?\s*[:\-]?\s*([X*#\dx\s-]{4,24}\d{4})\b/i;
const CARD_RX = /card\s*(?:no|number|num)\.?\s*[:\-]?\s*([X*#\dx\s-]{4,24}\d{4})\b/i;
const last4of = s => (String(s).replace(/\D/g, '').slice(-4) || null);

/** Reads what the file name says, e.g. "HDFC_Current_Acct_XXXXXXXX5678_2024.xls", "Name_Salaried_Acct_Statement_XXXXXXXX1234_...". */
export function fromFileName(fileName) {
  const n = String(fileName).replace(/\.[a-z0-9]+$/i, '').replace(/[_\-.]+/g, ' ');
  const inst = BANKS.find(([, rx]) => rx.test(n));
  const isCard = /\b(credit\s*card|cc|card)\b/i.test(n);
  const sub = /\bcurrent\b|\bca\b/i.test(n) ? 'Current' : /\b(salar(y|ied)|savings?|sb)\b/i.test(n) ? 'Savings' : null;
  const isSsy = /\b(ssy|sukanya)\b/i.test(n);
  const kind = isSsy ? 'ssy' : isCard ? 'credit_card' : (sub || /\b(acct|account|a c|statement of account)\b/i.test(n)) ? 'bank' : null;
  // last 4 only when it is clearly an account/card number: after masking (XXXX1234, ****1234) or after "acct/account/card/ending/no"
  const m = n.match(/[X*x#]{2,}\s?(\d{4})(?!\d)/) || n.match(/\b(?:acct|account|a c|card|ending|no)\s*(?:no)?\s*(\d{4})(?!\d)/i);
  return { institution: inst ? inst[0] : null, kind, sub, last4: m ? m[1] : null };
}

/** Reads what the statement's own heading says. */
export function fromContent(rows, headerIdx = -1) {
  const top = rows.slice(0, headerIdx >= 0 ? headerIdx : 30).map(r => (r || []).map(c => String(c ?? '').trim()).filter(Boolean).join(' ')).join('\n');
  // Footer lines (after the table, without a date) often carry the bank name, e.g. "HDFC Bank Cards Division". Transaction rows are never used.
  const foot = headerIdx >= 0 ? rows.slice(headerIdx + 1).filter(r => !(r || []).some(c => /\b\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}\b/.test(String(c ?? '')))).map(r => (r || []).join(' ')).join('\n') : '';
  const inst = BANKS.find(([, rx]) => rx.test(top)) || BANKS.find(([, rx]) => rx.test(foot));
  const card = top.match(CARD_RX), acc = top.match(ACC_RX);
  const kind = /sukanya|\bSSY\b/i.test(top) ? 'ssy' : card ? 'credit_card' : acc ? 'bank' : (/credit\s*card/i.test(top) ? 'credit_card' : null);
  const sub = /\bcurrent\s*(account|a\/c)\b/i.test(top) ? 'Current' : /\bsavings?\s*(account|a\/c)\b/i.test(top) ? 'Savings' : null;
  return { institution: inst ? inst[0] : null, kind, sub, last4: card ? last4of(card[1]) : acc ? last4of(acc[1]) : null };
}

export function identifyStatement(rows, fileName = '', headerIdx = -1) {
  const a = fromContent(rows, headerIdx), b = fromFileName(fileName);
  const conflicts = [];
  const pick = (k, label, show = v => v) => {
    // An SSY account is held at a bank: "bank account" in one place and "SSY" in the other agree.
    if (k === 'kind' && [a[k], b[k]].sort().join() === 'bank,ssy') return 'ssy';
    if (a[k] && b[k] && a[k] !== b[k]) { conflicts.push(`${label}: the statement says ${show(a[k])}, the file name says ${show(b[k])}`); return null; }
    return a[k] || b[k] || null;
  };
  const id = {
    institution: pick('institution', 'Bank'),
    kind: pick('kind', 'Type', v => v === 'credit_card' ? 'credit card' : v === 'ssy' ? 'SSY account' : 'bank account'),
    sub: a.sub || b.sub || null,   // savings/current is only used to name a new account
    last4: pick('last4', 'Number', v => '··' + v),
  };
  id.conflict = conflicts.length ? conflicts.join('; ') + '.' : null;
  id.source = { statement: a, fileName: b };
  return id;
}

/** Finds the saved account for an identified statement. Returns { account } or { candidates } (accounts that could be it). */
export function matchAccount(id, accounts) {
  const same = accounts.filter(a => a.institution === id.institution && a.type === id.kind && a.type !== 'cash');
  const exact = same.filter(a => a.last4 === id.last4);
  if (exact.length === 1) return { account: exact[0] };
  if (exact.length > 1) return { candidates: exact };
  return { candidates: same.filter(a => !a.last4) };
}

/** Name for an account Tesoro creates itself, from what the files say. */
export const accountNameFor = id => `${id.institution.replace(' Bank', '')} ${id.kind === 'credit_card' ? 'Credit Card' : id.sub || 'Bank'} ··${id.last4}`;
