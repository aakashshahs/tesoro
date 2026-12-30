// Works out which bank account or card a statement belongs to by reading the statement itself
// (bank name + account/card number printed on it). Folder names are never used.
// Returns { institution, kind: 'bank'|'credit_card'|null, last4, conflict } — any field can be null
// when the statement does not say it; callers must then ask, never guess.

const BANKS = [
  ['HDFC Bank', /\bHDFC\s*BANK\b/i],
  ['ICICI Bank', /\bICICI\s*BANK\b/i],
  ['Axis Bank', /\bAXIS\s*BANK\b/i],
  ['SBI', /\bSTATE\s+BANK\s+OF\s+INDIA\b|\bSBI\b/i],
];

// Readers that have been checked against a real statement of that kind.
export const VERIFIED_READERS = [{ institution: 'HDFC Bank', kind: 'bank' }];
export const isVerified = id => VERIFIED_READERS.some(r => r.institution === id.institution && r.kind === id.kind);

const ACC_RX = /(?:account|a\/c|acct)\s*(?:no|number|num)?\.?\s*[:\-]?\s*([X*#\dx\s-]{4,24}\d{4})\b/i;
const CARD_RX = /card\s*(?:no|number|num)\.?\s*[:\-]?\s*([X*#\dx\s-]{4,24}\d{4})\b/i;
const last4of = s => (String(s).replace(/\D/g, '').slice(-4) || null);

export function identifyStatement(rows, fileName = '', headerIdx = -1) {
  const top = rows.slice(0, headerIdx >= 0 ? headerIdx : 30).map(r => (r || []).map(c => String(c ?? '').trim()).filter(Boolean).join(' ')).join('\n');
  const inst = BANKS.find(([, rx]) => rx.test(top));
  const card = top.match(CARD_RX);
  const acc = top.match(ACC_RX);
  const kind = card ? 'credit_card' : acc ? 'bank' : (/credit\s*card/i.test(top) ? 'credit_card' : null);
  let last4 = card ? last4of(card[1]) : acc ? last4of(acc[1]) : null;
  // The bank also prints the number in the download's file name, e.g. "..._XXXXXXXX7841_...". Used to confirm, or when the sheet lacks it.
  const fm = String(fileName).match(/[X*x]{3,}(\d{4})(?!\d)/);
  const fromName = fm ? fm[1] : null;
  let conflict = null;
  if (last4 && fromName && last4 !== fromName) conflict = `The statement says ··${last4} but the file name says ··${fromName}.`;
  if (!last4) last4 = fromName;
  return { institution: inst ? inst[0] : null, kind, last4, conflict };
}

/** Finds the saved account for an identified statement. Returns { account } or { candidates } (accounts that could be it). */
export function matchAccount(id, accounts) {
  const same = accounts.filter(a => a.institution === id.institution && a.type === id.kind && a.type !== 'cash');
  const exact = same.filter(a => a.last4 === id.last4);
  if (exact.length === 1) return { account: exact[0] };
  if (exact.length > 1) return { candidates: exact };
  return { candidates: same.filter(a => !a.last4) };
}
