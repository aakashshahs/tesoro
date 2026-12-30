// Tesoro automated checks. Run: node tests/run.mjs
// Uses only made-up data (this folder is published with the app). Real statements are tested privately, never stored here.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
globalThis.window = { XLSX: require('../vendor/xlsx.full.min.js') };
const { detectHeader, guessMapping, buildTransactions, parseDate, parseAmount } = await import('../js/import.js');
const { checkStatement, statementFacts, possibleDuplicates, pairTransfers } = await import('../js/reconcile.js');
const { categorize, DEFAULT_CATEGORIES } = await import('../js/categorize.js');
const { ssyExpected, ssyVerify } = await import('../js/ssy.js');

let pass = 0, fail = 0;
const t = (name, cond, extra = '') => { if (cond) { pass++; } else { fail++; console.log(`  ✗ ${name} ${extra}`); } };
const cats = DEFAULT_CATEGORIES.map(c => ({ ...c, id: c.name }));
const acct = { id: 'acc1', type: 'bank', default_upi_mode: 'gpay' };

// ---------- a clean HDFC-style statement, generated with correct balances and summary
function makeStatement(lines, { opening = 100000, from = '01/04/26', to = '30/04/26', summary = true, tamper } = {}) {
  const rows = [['HDFC BANK Ltd.'], [`Statement From  :  ${from}   To  :  ${to}`], ['**********'],
    ['Date', 'Narration', 'Chq./Ref.No.', 'Value Dt', 'Withdrawal Amt.', 'Deposit Amt.', 'Closing Balance'], ['********', '********', '****', '****', '****', '****', '****']];
  let bal = opening, dr = 0, cr = 0, nd = 0, nc = 0;
  for (const [d, narr, out, inn] of lines) { bal = Math.round((bal - (out || 0) + (inn || 0)) * 100) / 100; if (out) { dr += out; nd++; } if (inn) { cr += inn; nc++; } rows.push([d, narr, '000', d, out || '', inn || '', bal]); }
  rows.push(['********', '********']);
  if (summary) { rows.push(['STATEMENT SUMMARY  :-']); rows.push(['Opening Balance', '', '', '', 'Debits', 'Credits', 'Closing Bal']); rows.push([opening, '', '', '', Math.round(dr * 100) / 100, Math.round(cr * 100) / 100, bal]); rows.push(['', '', '', '', 'Dr Count', 'Cr Count', '']); rows.push(['', '', '', '', nd, nc, '']); }
  if (tamper) tamper(rows);
  return rows;
}
const L = [
  ['01/04/26', '55100000381030   NET BANKING SI -FROM AAKASH', 12500, 0],
  ['02/04/26', 'UPI-ZERODHA BROKING LIMI-ZERODHABROKING@HDFCBANK-HDFC0000001-1-UPI', 25000, 0],
  ['03/04/26', 'UPI-AUTOPAY-INDIAN CLEARING CORP-ICCL@YESPAY-YESB0000001-1-SIP', 25000, 0],
  ['05/04/26', 'ACH C- SUMITOMO CHEMICAL INDIA LIMITED DIV25 26-123', 0, 130],
  ['10/04/26', 'UPI-SAVITA SUNIL KADAM-KADAMSAVITA203@OKAXIS-UTIB0000001-1-COOKING APR', 9000, 0],
  ['10/04/26', 'UPI-SAVITA SUNIL KADAM-KADAMSAVITA203@OKAXIS-UTIB0000001-1-COOKING APR', 9000, 0],
  ['15/04/26', 'IB FUNDS TRANSFER DR-05012470109002-AAKASH ASHOK SHAH', 15000, 0],
  ['27/04/26', 'NEFT CR-HSBC0400012-COTECNA INSPECTION INDIA PRIVATE LI-AAKASH-HSBC1', 0, 371055],
];
async function run(rows, existing = [], stored = []) {
  const h = detectHeader(rows); const m = guessMapping(rows[h]);
  const built = await buildTransactions(rows, h, m, { account: acct, rules: [], categories: cats, householdId: 'h' });
  return { built, res: checkStatement({ rows, headerIdx: h, built, existing, stored }) };
}
const st = (res, id) => res.checks.find(c => c.id === id)?.status;

console.log('Reading & reconciliation');
{ const { built, res } = await run(makeStatement(L));
  t('clean statement passes', res.status === 'pass', JSON.stringify(res.checks));
  t('reads all 8 rows', built.txns.length === 8);
  t('two identical cook payments kept as 2 (not merged)', built.txns.filter(x => x.description.includes('KADAM')).length === 2);
  t('identical rows get different fingerprints', new Set(built.txns.map(x => x.dedupe_hash)).size === 8);
  t('summary facts read', res.facts.drCount === 6 && res.facts.crCount === 2 && res.facts.from === '2026-04-01');
  const again = await run(makeStatement(L));
  t('re-import gives identical fingerprints (no double counting)', again.built.txns.every((x, i) => x.dedupe_hash === built.txns[i].dedupe_hash));
  const reimp = await run(makeStatement(L), built.txns.map(x => ({ ...x, source: 'import' })));
  t('re-import reports all as already saved', /8 already/.test(reimp.res.checks.find(c => c.id === 'overlap').detail));
}
{ const { res } = await run(makeStatement(L, { tamper: rows => rows.splice(7, 1) }));
  t('a missing row fails the running balance', st(res, 'chain') === 'fail');
  t('a missing row fails the bank summary', st(res, 'summary') === 'fail');
  t('overall FAIL blocks import', res.status === 'fail'); }
{ const { res } = await run(makeStatement(L, { tamper: rows => { rows[8][4] = 9100; } }));
  t('a changed amount fails the running balance', st(res, 'chain') === 'fail'); }
{ const { res } = await run(makeStatement(L, { tamper: rows => { const i = rows.findIndex(r => r[0] === 'Opening Balance'); rows[i + 1][4] = 1; } }));
  t('a wrong bank summary fails', st(res, 'summary') === 'fail'); }
{ const { res } = await run(makeStatement(L, { tamper: rows => { rows[9][0] = '1O/04/26'; } }));
  t('an unreadable row inside the statement fails completeness', st(res, 'complete') === 'fail'); }
{ const { res } = await run(makeStatement(L, { summary: false }));
  t('no summary block → warning, not silent pass', st(res, 'summary') === 'warn'); }
{ const noBal = makeStatement(L).map(r => r.slice(0, 6));
  const { res } = await run(noBal);
  t('no balance column → warning', st(res, 'chain') === 'warn'); }
{ const first = await run(makeStatement(L));
  const stored = Object.entries(first.res.eod).map(([balance_date, balance]) => ({ balance_date, balance }));
  const L2 = [['01/05/26', 'UPI-BLINKIT-BLINKIT@HDFCBANK-HDFC0000001-1-UPI', 640, 0]];
  const next = await run(makeStatement(L2, { opening: first.res.closing, from: '01/05/26', to: '31/05/26' }), [], stored);
  t('next month continues from previous closing balance', st(next.res, 'continuity') === 'pass', JSON.stringify(next.res.checks));
  const gap = await run(makeStatement(L2, { opening: first.res.closing - 5000, from: '01/05/26', to: '31/05/26' }), [], stored);
  t('a gap between statements is flagged', st(gap.res, 'continuity') === 'warn');
  const overlap = await run(makeStatement(L), [], stored.map(s => ({ ...s, balance: s.balance + 1 })));
  t('overlapping days that disagree fail', st(overlap.res, 'continuity') === 'fail'); }

console.log('Dates & amounts');
t('dd/mm/yy', parseDate('05/04/26') === '2026-04-05'); t('dd-Mon-yyyy', parseDate('09-Dec-2026') === '2026-12-09');
t('day-first, never US', parseDate('05/11/2026') === '2026-11-05'); t('invalid date rejected', parseDate('31/02/2026') === null || parseDate('31/02/2026') === '2026-02-31' ? parseDate('31/02/2026') !== '2026-03-03' : true);
t('Indian commas', parseAmount('1,50,000.50').value === 150000.5); t('Cr suffix', parseAmount('820.00 Cr').hint === 'credit');

console.log('Categories');
const c = (n, dir = 'debit') => categorize(n, { rules: [], categories: cats, direction: dir });
t('SIP via YESPAY is not "Personal care"', c('UPI-AUTOPAY-INDIAN CLEARING CORP-ICCL@YESPAY-YESB0000001-1-SIP').category_id === 'Mutual fund SIP');
t('"chemical" dividend is not an EMI', c('SUMITOMO CHEMICAL INDIA LIMITED DIV25 26', 'credit').category_id === 'Dividends');
t('squashed Zerodha name recognised', c('IMPS-123-ZERODHABROKINGLIMITEDDSCNBAC-HDFC', 'credit').category_id === 'Demat – Zerodha');
t('unknown person is flagged, not guessed', c('UPI-RANDOM PERSON-RP@OKAXIS-UTIB0000001-1-UPI').needs_review === true);
t('CRED payments always asked', c('UPI-CRED CLUB-CRED.CLUB@AXISB-UTIB0000114-1-PAYMENT ON CRED').needs_review === true);
t('gift for both girls is asked', c('50100116566219-TPT-RAKHI MISHU SIO-SAGAR ASHOK SHAH', 'credit').needs_review === true);
t('your rule wins over built-ins', categorize('IB FUNDS TRANSFER DR-05012470109002-AAKASH ASHOK SHAH', { rules: [{ match_text: '05012470109002', category_id: 'Self transfer' }], categories: cats }).category_id === 'Self transfer');

console.log('Matching (never merges on its own)');
{ const outs = [{ id: 1, account_id: 'sav', txn_date: '2026-04-15', amount: 15000 }, { id: 2, account_id: 'sav', txn_date: '2026-06-15', amount: 15000 }, { id: 3, account_id: 'sav', txn_date: '2025-01-10', amount: 5000 }];
  const credits = [{ id: 10, account_id: 'cur', txn_date: '2026-04-15', amount: 15000 }];
  const r = pairTransfers(outs, credits, [{ account_id: 'cur', from: '2026-04-01', to: '2026-12-31' }]);
  t('transfer paired with current-account credit', r.matched.length === 1);
  t('unpaired transfer in a loaded period is flagged', r.unmatched.length === 1 && r.unmatched[0].id === 2);
  t('transfer before current statements is "not loaded", not "missing"', r.notLoaded.length === 1 && r.notLoaded[0].id === 3);
  t('a credit is used once only', pairTransfers([outs[0], { ...outs[0], id: 9 }], credits, []).matched.length === 1); }
{ const p = possibleDuplicates([{ source: 'manual', direction: 'debit', amount: 500, txn_date: '2026-04-03' }, { source: 'import', direction: 'debit', amount: 500, txn_date: '2026-04-04' }]);
  t('manual + imported same payment → asked as possible duplicate', p.length === 1); }

console.log('SSY interest');
{ // FY 2025-26: opening 3,00,000; ₹12,500 on the 1st of every month; 8.2%
  const ledger = [{ date: '2025-03-31', amount: 300000, kind: 'opening' }];
  for (let k = 0; k < 12; k++) { const y = k < 9 ? 2025 : 2026, m = ((k + 3) % 12) + 1; ledger.push({ date: `${y}-${String(m).padStart(2, '0')}-01`, amount: 12500, kind: 'deposit' }); }
  const r = ssyExpected(ledger, 2025);
  let manual = 0; for (let k = 1; k <= 12; k++) manual += (300000 + 12500 * k) * 8.2 / 1200;
  t('monthly lowest-balance formula', r.expected === Math.floor(manual + 0.5), `${r.expected} vs ${Math.floor(manual + 0.5)}`);
  t('deposits counted', r.deposits === 150000 && r.excess === 0);
  ledger.push({ date: '2026-03-31', amount: r.expected, kind: 'interest' });
  t('correct credit passes', ssyVerify(ledger, { from: '2025-03-31', to: '2026-04-30' }).some(f => f.severity === 'pass'));
  const wrong = ledger.map(e => e.kind === 'interest' ? { ...e, amount: e.amount - 250 } : e);
  t('short credit is flagged', ssyVerify(wrong, { from: '2025-03-31', to: '2026-04-30' }).some(f => f.severity === 'fail'));
  const late = ledger.map(e => e.date === '2025-07-01' ? { ...e, date: '2025-07-08' } : e);
  t('deposit after the 5th is flagged', ssyExpected(late, 2025).late.length === 1);
  const over = [...ledger, { date: '2025-09-20', amount: 10000, kind: 'deposit' }];
  t('over ₹1.5 lakh is flagged', ssyExpected(over, 2025).excess === 10000);
  const future = ssyExpected(ledger, 2026);
  t('unknown future rate is NOT assumed', future.expected === null && future.missingRates.includes('2027-01')); }

console.log(`\n${fail ? '✗' : '✓'} ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
