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
    verified: { on: '2026-12-30', sample: 'Savings account statement, 342 rows' } },
  { id: 'hdfc-card', institution: 'HDFC Bank', kind: 'credit_card', formats: ['xls', 'xlsx'], proof: 'card-summary',
    verified: { on: '2026-12-30', sample: 'Credit card monthly statement' } },
  { id: 'axis-card-pdf', institution: 'Axis Bank', kind: 'credit_card', formats: ['pdf'], proof: 'card-summary',
    verified: { on: '2026-12-30', sample: 'Axis credit card monthly statement (PDF)' } },
  { id: 'hdfc-ssy', institution: 'HDFC Bank', kind: 'ssy', formats: ['xls', 'xlsx', 'csv'], proof: 'chain',
    verified: { on: '2026-12-30', sample: 'Sukanya Samriddhi account statements, 2 accounts' } },
  { id: 'epfo-passbook', institution: 'EPFO', kind: 'epf', formats: ['pdf'], proof: 'ledger',
    verified: { on: '2026-12-30', sample: 'EPF member passbook, one financial year' } },
  { id: 'nsdl-cas', institution: 'NSDL', kind: 'cas', formats: ['pdf'], proof: 'holdings',
    verified: { on: '2026-12-30', sample: 'NSDL CAS: NSDL + CDSL demat, mutual fund folios (single and joint)' } },
];

export const readerFor = id => READERS.find(r => r.verified && r.institution === id.institution && r.kind === id.kind) || null;
export const isVerified = id => !!readerFor(id);
export const kindLabel = k => ({ bank: 'bank account', credit_card: 'credit card', ssy: 'SSY', cas: 'CAS', epf: 'EPF passbook', broker: 'demat' }[k] || k);
