// Tesoro reader registry — the single list of statement formats Tesoro can read.
// A file is imported only if a reader here is marked verified for its bank + kind.
// Add new readers with the "tesoro-reader-builder" procedure (see docs/READERS.md): one entry here,
// made-up tests in tests/run.mjs, and a check against a real sample before `verified` is set.
//
// kind:  bank | credit_card | ssy | cas | epf | broker
// proof: how the bank's own numbers prove nothing was missed or misread
//   'chain'        running balance on every row + printed statement summary (bank accounts)
//   'card-summary' opening − payments + purchases + charges = total dues, and both totals match (cards)
//   'ledger'       opening + deposits + interest − withdrawals = closing (SSY / PPF / EPF passbooks)
//   'holdings'     units × NAV/price = value per line, and the printed total (CAS / demat holdings)

export const READERS = [
  { id: 'hdfc-bank', institution: 'HDFC Bank', kind: 'bank', formats: ['xls', 'xlsx', 'csv'], proof: 'chain',
    verified: { on: '2026-12-30', sample: 'Savings ··7841, Apr–Dec 2026 (342 rows)' } },
  { id: 'hdfc-card', institution: 'HDFC Bank', kind: 'credit_card', formats: ['xls', 'xlsx'], proof: 'card-summary',
    verified: { on: '2026-12-30', sample: 'Card ··9447, Oct 2025 statement' } },
  // Received, not built yet — files wait in the folder until verified.
  { id: 'axis-card-pdf', institution: 'Axis Bank', kind: 'credit_card', formats: ['pdf'], proof: 'card-summary', verified: null, status: 'sample received' },
];

export const readerFor = id => READERS.find(r => r.verified && r.institution === id.institution && r.kind === id.kind) || null;
export const isVerified = id => !!readerFor(id);
export const kindLabel = k => ({ bank: 'bank account', credit_card: 'credit card', ssy: 'SSY', cas: 'CAS', epf: 'EPF passbook', broker: 'demat' }[k] || k);
