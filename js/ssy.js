// Sukanya Samriddhi (SSY) interest verification.
// Rules (Ministry of Finance / SSA Scheme): interest is worked out for each calendar month on the LOWEST balance
// between the close of the 5th day and the end of the month, at the rate notified for that quarter, and credited
// once a year at the end of the financial year (31 March), rounded to the nearest rupee. Max deposit ₹1,50,000 per FY;
// amounts above that earn no interest.
//
// Only rates confirmed from official notifications are listed. If a month's rate is missing, verification for that
// year is reported as "rate not loaded" — never assumed.
export const SSY_RATES = [
  { from: '2024-01', to: '2026-12', rate: 8.2, source: 'MoF notifications: 8.2% from Q4 FY24 through Q3 FY27 (Oct–Dec 2026)' },
];
export const SSY_MAX_PER_FY = 150000;

export function rateFor(ym) {
  const r = SSY_RATES.find(x => ym >= x.from && ym <= x.to);
  return r ? r.rate : null;
}
const pad = n => String(n).padStart(2, '0');
const roundRupee = x => Math.floor(x + 0.5);

/**
 * ledger: [{ date: 'YYYY-MM-DD', amount: number (+ in, − out), kind: 'opening'|'deposit'|'interest'|'withdrawal' }]
 * Returns the expected interest for financial year fy (fy = 2025 → 1 Apr 2025 – 31 Mar 2026).
 */
export function ssyExpected(ledger, fy) {
  const fyStart = `${fy}-04-01`, fyEnd = `${fy + 1}-03-31`;
  const L = [...ledger].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  // this year's own interest credit is the RESULT, so it must not feed the calculation
  const isThisYearsInterest = e => e.kind === 'interest' && e.date >= `${fy + 1}-03-25` && e.date <= `${fy + 1}-04-05`;
  let bal = L.filter(e => e.date < fyStart).reduce((a, e) => a + e.amount, 0);
  const opening = bal;
  const months = [], missingRates = [], late = [];
  let deposits = 0;
  for (let k = 0; k < 12; k++) {
    const y = k < 9 ? fy : fy + 1, m = ((k + 3) % 12) + 1, ym = `${y}-${pad(m)}`;
    const inMonth = L.filter(e => e.date.startsWith(ym) && !isThisYearsInterest(e));
    // balance at the close of the 5th
    for (const e of inMonth.filter(e => +e.date.slice(8) <= 5)) bal += e.amount;
    let min = bal;
    for (const e of inMonth.filter(e => +e.date.slice(8) > 5)) { bal += e.amount; min = Math.min(min, bal); }
    inMonth.filter(e => e.kind === 'deposit').forEach(e => { deposits += e.amount; if (+e.date.slice(8) > 5) late.push(e); });
    const rate = rateFor(ym);
    if (rate == null) missingRates.push(ym);
    months.push({ ym, minBalance: Math.round(min * 100) / 100, rate, interest: rate == null ? null : min * rate / 1200 });
  }
  const raw = months.reduce((a, x) => a + (x.interest || 0), 0);
  return {
    fy, fyStart, fyEnd, opening, months, deposits, missingRates,
    expected: missingRates.length ? null : roundRupee(raw),
    late: late.map(e => ({ ...e, lostInterest: Math.round(e.amount * (rateFor(e.date.slice(0, 7)) || 0) / 1200 * 100) / 100 })),
    excess: Math.max(0, deposits - SSY_MAX_PER_FY),
  };
}

/**
 * Verifies every financial year the ledger fully covers. coverage: { from, to } of loaded statements.
 * Returns findings: [{ severity: 'fail'|'warn'|'question'|'pass', fy, title, body }]
 */
export function ssyVerify(ledger, coverage, label = 'SSY') {
  const out = [];
  if (!ledger.length || !coverage?.from) return [{ severity: 'question', title: `${label}: statement needed`, body: 'Load this SSY account statement (with its opening balance) so the interest can be checked.' }];
  const fy0 = +coverage.from.slice(0, 4);
  const firstFy = coverage.from <= `${fy0}-04-01` ? fy0 : fy0 + 1;   // first FY whose start we can see (or earlier, via the opening balance)
  const lastFy = +coverage.to.slice(0, 4);
  for (let fy = (coverage.from.slice(5) <= '04-01' ? fy0 : firstFy) - (coverage.from.slice(5) < '04-01' ? 1 : 0); fy <= lastFy; fy++) {
    if (coverage.from > `${fy}-04-01` && !ledger.some(e => e.kind === 'opening' && e.date <= `${fy}-04-01`)) continue;
    if (coverage.to < `${fy + 1}-03-31`) continue;
    const r = ssyExpected(ledger, fy);
    const name = `FY ${fy}-${String(fy + 1).slice(2)}`;
    const actual = ledger.filter(e => e.kind === 'interest' && e.date >= `${fy + 1}-03-25` && e.date <= `${fy + 1}-04-05`).reduce((a, e) => a + e.amount, 0);
    if (r.expected == null) out.push({ severity: 'question', fy, title: `${label} ${name}: rate not loaded`, body: `The notified SSY rate for ${r.missingRates.join(', ')} isn't in Tesoro yet, so this year can't be checked. Nothing has been assumed.` });
    else if (!actual) out.push({ severity: 'fail', fy, title: `${label} ${name}: interest not found`, body: `Expected about ₹${r.expected.toLocaleString('en-IN')} credited on 31 Mar ${fy + 1}, but no interest credit appears in the statement.` });
    else if (Math.abs(actual - r.expected) > 1) out.push({ severity: 'fail', fy, title: `${label} ${name}: interest differs by ₹${Math.abs(actual - r.expected).toLocaleString('en-IN')}`, body: `Credited ₹${actual.toLocaleString('en-IN')}; expected ₹${r.expected.toLocaleString('en-IN')} at the notified rate on the lowest balance after the 5th of each month. Check with the bank.` });
    else out.push({ severity: 'pass', fy, title: `${label} ${name}: interest correct`, body: `₹${actual.toLocaleString('en-IN')} credited — matches the expected ₹${r.expected.toLocaleString('en-IN')}.` });
    r.late.forEach(e => out.push({ severity: 'warn', fy, title: `${label}: deposit after the 5th (${e.date})`, body: `₹${e.amount.toLocaleString('en-IN')} reached the account after the 5th, so it earned no interest for that month (about ₹${e.lostInterest.toLocaleString('en-IN')} lost). Deposit on or before the 5th.` }));
    if (r.excess > 0) out.push({ severity: 'warn', fy, title: `${label} ${name}: over the ₹1.5 lakh limit`, body: `Deposits were ₹${r.deposits.toLocaleString('en-IN')} — ₹${r.excess.toLocaleString('en-IN')} above the yearly limit earns no interest.` });
  }
  return out;
}
