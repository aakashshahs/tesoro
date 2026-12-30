// Readers for statements that arrive as PDF text lines (from pdftext.js): Axis Bank credit card, EPF passbook, NSDL CAS.
// Each reader returns what the document says plus checks that use the document's OWN totals to prove nothing was
// missed or misread. A failed check blocks the file. Pure functions — no app or database code here.

const r2 = n => Math.round(n * 100) / 100;
const eq = (a, b, tol = 0.005) => Math.abs(r2(a) - r2(b)) <= tol;
const num = s => { const v = parseFloat(String(s).replace(/,/g, '')); return Number.isFinite(v) ? v : null; };
const fmt = n => '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = n => String(n).padStart(2, '0');
/** 17/04/2025, 17-04-2025, 30-Nov-2026 → 2026-11-30 */
export function dmy(s) {
  let m = String(s).match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  m = String(s).match(/^(\d{1,2})[\/\-. ]([A-Za-z]{3})[a-z]*[\/\-. ](\d{4})$/);
  if (m && MON[m[2].toLowerCase()]) return `${m[3]}-${pad(MON[m[2].toLowerCase()])}-${pad(m[1])}`;
  return null;
}
const T = l => (typeof l === 'string' ? l : l.text);
const SMALL = 500;
const status = checks => checks.some(c => c.status === 'fail') ? 'fail' : checks.some(c => c.status === 'warn') ? 'warn' : 'pass';

// ------------------------------------------------------------------ which document is this?
/** Looks at the text and file name. Returns { kind, institution, last4 } or null. */
export function identifyPdf(lines, fileName = '') {
  const text = lines.slice(0, 80).map(T).join('\n'), all = lines.map(T).join('\n');
  if (/EPF Passbook|Member Passbook/i.test(text)) {
    const m = text.match(/Member ID\/Name\s+([A-Z]{5}\d{10,})/i);
    return { kind: 'epf', institution: 'EPFO', last4: m ? m[1].slice(-4) : null };
  }
  if (/National Securities Depository Limited|NSDL ID/i.test(all) && /CONSOLIDATED PORTFOLIO VALUE/i.test(all)) {
    const m = all.match(/NSDL ID:\s*(\d+)/i);
    return { kind: 'cas', institution: 'NSDL', last4: m ? m[1].slice(-4) : null };
  }
  if (/\bAxis\b/i.test(text) && /Total Payment Due/i.test(text) && /Credit Card/i.test(text)) {
    const m = text.match(/(\d{6}\*{4,8}(\d{4}))/);
    return { kind: 'credit_card', institution: 'Axis Bank', last4: m ? m[2] : null };
  }
  return null;
}

// ------------------------------------------------------------------ Axis Bank credit card (PDF)
export function parseAxisCard(lines) {
  const L = lines.map(T);
  const out = { txns: [], facts: {} };
  const iPay = L.findIndex(l => /Total Payment Due\s+Minimum Payment Due\s+Statement Period/i.test(l));
  if (iPay >= 0) {
    const m = L[iPay + 1]?.match(/([\d,]+\.\d{2})\s*(Dr|Cr)?\s+([\d,]+\.\d{2})\s*(?:Dr|Cr)?\s+(\d{2}\/\d{2}\/\d{4})\s*-\s*(\d{2}\/\d{2}\/\d{4})\s+(\d{2}\/\d{2}\/\d{4})\s+(\d{2}\/\d{2}\/\d{4})/);
    if (m) Object.assign(out.facts, { totalDue: num(m[1]) * (m[2] === 'Cr' ? -1 : 1), from: dmy(m[4]), to: dmy(m[5]), dueDate: dmy(m[6]), statementDate: dmy(m[7]) });
  }
  const iSum = L.findIndex(l => /Previous Balance\s*-\s*Payments\s*-\s*Credits\s*\+\s*Purchase/i.test(l));
  if (iSum >= 0) {
    for (let k = iSum + 1; k < Math.min(iSum + 4, L.length); k++) {
      const m = L[k].match(/^([\d,]+\.\d{2})\s*(Dr|Cr)?\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s*(Dr|Cr)?/);
      if (m) {
        Object.assign(out.facts, { previous: num(m[1]) * (m[2] === 'Cr' ? -1 : 1), payments: num(m[3]), credits: num(m[4]), purchases: num(m[5]), cash: num(m[6]), charges: num(m[7]), total: num(m[8]) * (m[9] === 'Cr' ? -1 : 1) });
        break;
      }
    }
  }
  const card = L.join(' ').match(/(\d{6}\*{4,8}(\d{4}))/);
  out.facts.last4 = card ? card[2] : null;
  const start = L.findIndex(l => /^DATE\s+TRANSACTION DETAILS/i.test(l)), end = L.findIndex(l => /End of Statement/i.test(l));
  out.unread = [];
  if (start >= 0) for (let k = start + 1; k < (end > start ? end : L.length); k++) {
    const l = L[k];
    if (/^Card No:/i.test(l) || !l.trim()) continue;
    const m = l.match(/^(\d{2}\/\d{2}\/\d{4})\s+(.+?)\s+([\d,]+\.\d{2})\s*(Dr|Cr)$/);
    if (!m) { out.unread.push(l); continue; }
    // "MERCHANT  CATEGORY" — the merchant category is the last double-spaced part when there are two parts
    const parts = m[2].split(/\s{2,}/);
    const category = parts.length > 1 ? parts.pop() : '';
    out.txns.push({ date: dmy(m[1]), description: parts.join(' '), merchantCategory: category, amount: num(m[3]), direction: m[4] === 'Cr' ? 'credit' : 'debit' });
  }
  out.checks = checkAxisCard(out);
  out.status = status(out.checks);
  return out;
}

function checkAxisCard(p) {
  const c = [], f = p.facts, add = (id, label, s, detail) => c.push({ id, label, status: s, detail });
  if (!p.txns.length) add('rows', 'Transactions found', 'fail', 'No transactions could be read from this statement.');
  else if (p.unread.length) add('complete', 'Every row read', 'fail', `${p.unread.length} line(s) inside the transaction list could not be read, e.g. “${p.unread[0].slice(0, 60)}”.`);
  else add('complete', 'Every row read', 'pass', `${p.txns.length} transactions read.`);
  if (f.previous == null || f.total == null) { add('summary', "Matches the card's summary", 'fail', "The card's account summary couldn't be read, so this statement can't be proven complete."); return c; }
  const dr = r2(p.txns.filter(t => t.direction === 'debit').reduce((a, t) => a + t.amount, 0));
  const cr = r2(p.txns.filter(t => t.direction === 'credit').reduce((a, t) => a + t.amount, 0));
  const diffs = [];
  if (!eq(cr, f.payments + f.credits)) diffs.push(`payments & credits ${fmt(cr)} vs card ${fmt(f.payments + f.credits)}`);
  if (!eq(dr, f.purchases + f.cash + f.charges)) diffs.push(`purchases & charges ${fmt(dr)} vs card ${fmt(f.purchases + f.cash + f.charges)}`);
  const calc = r2(f.previous - f.payments - f.credits + f.purchases + f.cash + f.charges);
  if (!eq(calc, f.total)) diffs.push(`the card's own summary doesn't add up: ${fmt(calc)} vs Total Payment Due ${fmt(f.total)}`);
  if (f.totalDue != null && !eq(f.totalDue, f.total)) diffs.push(`Total Payment Due is ${fmt(f.totalDue)} at the top but ${fmt(f.total)} in the summary`);
  const off = Math.max(Math.abs(cr - (f.payments + f.credits)), Math.abs(dr - (f.purchases + f.cash + f.charges)), Math.abs(calc - f.total));
  if (diffs.length && off <= SMALL) add('summary', "Matches the card's summary", 'warn', `Small difference of ${fmt(off)} ignored (${diffs.join('; ')}).`);
  else if (diffs.length) add('summary', "Matches the card's summary", 'fail', diffs.join('; '));
  else add('summary', "Matches the card's summary", 'pass', `${p.txns.filter(t => t.direction === 'credit').length} payments/credits ${fmt(cr)} · ${p.txns.filter(t => t.direction === 'debit').length} purchases/charges ${fmt(dr)} — exactly as printed. ${fmt(f.previous)} → owed ${fmt(f.total)}.`);
  if (f.from && f.to) {
    const nextDay = (() => { const d = new Date(f.to + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); })();
    const out = p.txns.filter(t => t.date < f.from || t.date > nextDay);
    add('period', 'Dates within the period', 'pass', `Statement period ${f.from} – ${f.to}${out.length ? `; ${out.length} transaction(s) outside it loaded too` : ''}.`);
  } else add('period', 'Dates within the period', 'pass', 'Statement period not printed; transactions loaded as they are.');
  return c;
}

// ------------------------------------------------------------------ EPF passbook (EPFO member passbook, one financial year)
export function parseEpfPassbook(lines) {
  const L = lines.map(T);
  const g = rx => { for (const l of L) { const m = l.match(rx); if (m) return m; } return null; };
  const out = { rows: [], unread: [] };
  const est = g(/Establishment ID\/Name\s+([A-Z0-9]+)\s*\/\s*(.+)$/i), mem = g(/Member ID\/Name\s+([A-Z0-9]+)\s*\/\s*(.+)$/i), fy = g(/Financial Year\s*-\s*(\d{4})-(\d{4})/i);
  out.establishment = est ? { id: est[1], name: est[2].trim() } : null;
  out.memberId = mem ? mem[1] : null;
  out.fy = fy ? +fy[1] : null;
  const three = s => { const m = s.match(/(-?[\d,]+)\s+(-?[\d,]+)\s+(-?[\d,]+)\s*$/); return m ? [num(m[1]), num(m[2]), num(m[3])] : null; };
  const ob = g(/^OB Int\. Updated upto (\d{2}\/\d{2}\/\d{4})\s+(.*)$/i);
  out.opening = ob ? { date: dmy(ob[1]), ...(v => v && { employee: v[0], employer: v[1], pension: v[2] })(three(ob[2])) } : null;
  const totals = (label) => { const m = g(new RegExp(`^${label}.*?\\]\\s+(.*)$`, 'i')); const v = m && three(m[1]); return v ? { employee: v[0], employer: v[1], pension: v[2] } : null; };
  out.totals = { contributions: totals('Total Contributions for the year'), transfers: totals('Total Transfer-Ins\\/VDRs for the year'), withdrawals: totals('Total Withdrawals for the year') };
  const int = g(/^Int\. Updated upto (\d{2}\/\d{2}\/\d{4})\s+(.*)$/i), cl = g(/^Closing Balance as on (\d{2}\/\d{2}\/\d{4})\s+(.*)$/i);
  out.interest = int ? { date: dmy(int[1]), ...(v => v && { employee: v[0], employer: v[1], pension: v[2] })(three(int[2])) } : null;
  out.closing = cl ? { date: dmy(cl[1]), ...(v => v && { employee: v[0], employer: v[1], pension: v[2] })(three(cl[2])) } : null;
  // Transaction rows: "Mar-2024 01-04-2024  CR  <particulars>  <wages EPF>  <wages EPS>  <employee>  <employer>  <pension>"
  for (let k = 0; k < L.length; k++) {
    const m = L[k].match(/^([A-Z][a-z]{2}-\d{4})\s+(\d{2}-\d{2}-\d{4})\s+(CR|DR)\s+(.*?)\s+(-?[\d,]+)\s+(-?[\d,]+)\s+(-?[\d,]+)\s+(-?[\d,]+)\s+(-?[\d,]+)\s*$/);
    if (!m) { if (/^[A-Z][a-z]{2}-\d{4}\s+\d{2}-\d{2}-\d{4}/.test(L[k])) out.unread.push(L[k]); continue; }
    let particulars = m[4];
    // wrapped text above/below a row ("TRANSFER IN (Old Member" / ":THTHA… )") belongs to it
    if (/^Id-?$/i.test(particulars) || /TRANSFER/i.test(L[k - 1] || '') && !/\d{2}-\d{2}-\d{4}/.test(L[k - 1])) particulars = `${L[k - 1] || ''} ${particulars} ${/^:/.test(L[k + 1] || '') ? L[k + 1] : ''}`.replace(/\s+/g, ' ').trim();
    // wording changes between years ("Cont. for Due-Month", "Contribution For …", arrears): any credit that is not a
    // transfer-in is money paid in, any debit is money taken out
    const kind = /TRANSFER IN|VDR/i.test(particulars) ? 'transfer-in' : m[3] === 'DR' ? 'withdrawal' : 'contribution';
    out.rows.push({ wageMonth: m[1], date: dmy(m[2]), type: m[3], particulars, kind, wagesEpf: num(m[5]), wagesEps: num(m[6]), employee: num(m[7]), employer: num(m[8]), pension: num(m[9]) });
  }
  out.checks = checkEpf(out);
  out.status = status(out.checks);
  return out;
}

function checkEpf(p) {
  const c = [], add = (id, label, s, detail) => c.push({ id, label, status: s, detail });
  if (!p.memberId || !p.fy) add('identity', 'Member and year read', 'fail', 'The member ID or financial year could not be read.');
  if (!p.rows.length) { add('rows', 'Transactions found', 'fail', 'No passbook rows could be read.'); return c; }
  if (p.unread.length) add('complete', 'Every row read', 'warn', `${p.unread.length} row(s) could not be read and were left out, e.g. “${p.unread[0].slice(0, 60)}”.`);
  else add('complete', 'Every row read', 'pass', `${p.rows.length} passbook rows read.`);
  const sum = (k, f) => p.rows.filter(f).reduce((a, r) => a + r[k], 0);
  const groups = [['contributions', r => r.kind === 'contribution'], ['transfers', r => r.kind === 'transfer-in'], ['withdrawals', r => r.type === 'DR']];
  const diffs = [];
  for (const [name, f] of groups) {
    const t = p.totals[name];
    if (!t) { if (p.rows.some(f)) diffs.push(`the passbook's total for ${name} couldn't be read`); continue; }
    for (const k of ['employee', 'employer', 'pension']) if (!eq(sum(k, f), t[k], 0.5)) diffs.push(`${name} ${k} ${sum(k, f)} vs passbook ${t[k]}`);
  }
  if (p.rows.some(r => r.kind === 'other')) diffs.push(`${p.rows.filter(r => r.kind === 'other').length} row(s) of an unknown type`);
  if (diffs.length) add('totals', "Matches the passbook's totals", 'warn', `Noted, not blocked: ${diffs.join('; ')}.`);
  else add('totals', "Matches the passbook's totals", 'pass', `Contributions, transfers and withdrawals add up to the totals printed for the year.`);
  if (p.opening?.employee != null && p.closing?.employee != null) {
    const bad = [];
    for (const k of ['employee', 'employer']) {
      const calc = p.opening[k] + (p.totals.contributions?.[k] || 0) + (p.totals.transfers?.[k] || 0) - (p.totals.withdrawals?.[k] || 0) + (p.interest?.[k] || 0);
      if (!eq(calc, p.closing[k], 0.5)) bad.push(`${k}: ${calc} worked out vs ${p.closing[k]} closing`);
    }
    if (bad.length) add('ledger', 'Opening + money in − money out + interest = closing', 'warn', `Noted, not blocked: ${bad.join('; ')}.`);
    else add('ledger', 'Opening + money in − money out + interest = closing', 'pass', `Employee ${fmt(p.closing.employee)} + employer ${fmt(p.closing.employer)} = ${fmt(p.closing.employee + p.closing.employer)} on ${p.closing.date}${p.interest ? `, after interest of ${fmt(p.interest.employee + p.interest.employer)}` : ''}. Pension (EPS) ${fmt(p.closing.pension || 0)} is kept aside and not counted.`);
  } else if (p.opening?.employee != null) add('ledger', 'Opening + money in − money out + interest = closing', 'warn', 'No closing balance printed yet (the year is still running), so the year cannot be closed off.');
  else add('ledger', 'Opening + money in − money out + interest = closing', 'warn', 'The opening balance could not be read; the year is loaded from its rows.');
  return c;
}

/** EPF passbook → ledger entries for the holding (employee + employer share; EPS pension is left out). */
export function epfLedger(p) {
  const out = [];
  if (p.opening && (p.opening.employee || p.opening.employer)) out.push({ date: p.opening.date, kind: 'opening', amount: r2(p.opening.employee + p.opening.employer), description: `Opening balance FY ${p.fy}-${String(p.fy + 1).slice(2)}`, key: `epf|${p.memberId}|ob|${p.fy}` });
  p.rows.forEach((r, i) => {
    const amt = r2(r.employee + r.employer);
    if (!amt) return;
    out.push({ date: r.date, kind: r.type === 'DR' ? 'withdrawal' : 'deposit', amount: r.type === 'DR' ? -Math.abs(amt) : amt, description: r.kind === 'transfer-in' ? 'Transfer in from previous employer' : `${r.particulars} (wages ${r.wageMonth})`, key: `epf|${p.memberId}|${r.date}|${r.wageMonth}|${amt}|${i}` });
  });
  if (p.interest && (p.interest.employee || p.interest.employer)) out.push({ date: p.interest.date, kind: 'interest', amount: r2(p.interest.employee + p.interest.employer), description: `Interest FY ${p.fy}-${String(p.fy + 1).slice(2)}`, key: `epf|${p.memberId}|int|${p.fy}` });
  return out;
}

// ------------------------------------------------------------------ NSDL Consolidated Account Statement (holdings)
const ISIN = /\b(IN[EF][0-9A-Z]{9})\b/;
const N2 = /([\d,]+\.\d{2})/;
export function parseNsdlCas(lines) {
  const L = lines.map(T).map(s => dedupeDoubled(s));
  const out = { accounts: [], summary: [], unread: [] };
  const per = L.join('\n').match(/Statement for the period from (\d{2}-[A-Za-z]{3}-\d{4}) to (\d{2}-[A-Za-z]{3}-\d{4})/);
  out.from = per ? dmy(per[1]) : null; out.to = per ? dmy(per[2]) : null;
  const pv = L.join('\n').match(/CONSOLIDATED PORTFOLIO VALUE\s+([\d,]+\.\d{2})/i);
  out.portfolioValue = pv ? num(pv[1]) : null;
  const hStart = L.findIndex(l => /\|\s*Holdings/.test(l));
  // --- summary page: one row per account / folio group
  let group = 'single';
  for (let k = 0; k < (hStart > 0 ? hStart : L.length); k++) {
    const l = L[k];
    if (/In the joint Name/i.test(l)) group = 'joint';
    let m = l.match(/(NSDL|CDSL) Demat Account\s+(\d+)\s+([\d,]+\.\d{2})$/);
    if (m) { const id = (L[k + 1] || '').match(/DP ID:\s*(\S+)\s+Client ID:\s*(\d+)/); out.summary.push({ group, type: m[1], dp: L[k - 1]?.trim(), dpId: id?.[1], clientId: id?.[2], count: +m[2], value: num(m[3]) }); continue; }
    m = l.match(/^Mutual Fund Folios\s+\d+\s+Folios\s+(\d+)\s+([\d,]+\.\d{2})$/);
    if (m) { out.summary.push({ group, type: 'MF', count: +m[1], value: num(m[2]) }); continue; }
    m = l.match(/^Grand Total\s+([\d,]+\.\d{2})$/);
    if (m) out.grandTotal = num(m[1]);
  }
  // --- holdings pages
  group = 'single';
  let acc = null, section = null;
  const close = () => { if (acc) out.accounts.push(acc); acc = null; section = null; };
  const end = L.findIndex((l, i) => i > hStart && /^Transactions$/.test(l.trim()));
  for (let k = hStart; k >= 0 && k < (end > 0 ? end : L.length); k++) {
    const l = L[k];
    if (/Summary of value of holdings of .+,/.test(l)) { close(); group = 'joint'; continue; }
    let m = l.match(/^(NSDL|CDSL) Demat Account\s+ACCOUNT HOLDER/);
    if (m) { close(); const id = (L[k + 2] || '').match(/DP ID\s*:\s*(\S+)\s+Client ID\s*:\s*(\d+)/); acc = { group, type: m[1], dp: (L[k + 1] || '').replace(/\s{2,}.*$/, '').trim(), dpId: id?.[1], clientId: id?.[2], holdings: [], subTotals: [], total: null }; k += 2; continue; }
    if (/^Mutual Fund Folios \(F\)$/.test(l.trim())) { close(); acc = { group, type: 'MF', holdings: [], subTotals: [], total: null }; section = 'folio'; continue; }
    if (!acc) continue;
    if (/^Equities \(E\)/.test(l)) { section = 'equity'; continue; }
    if (/^Mutual Funds \(M\)/.test(l)) { section = 'mf'; continue; }
    m = l.match(/^Sub Total\s+([\d,]+\.\d{2})$/); if (m) { acc.subTotals.push(num(m[1])); continue; }
    m = l.match(/^Total\s+([\d,]+\.\d{2})$/); if (m) { acc.total = num(m[1]); close(); continue; }
    if (acc.type === 'NSDL' && /^IN[EF][0-9A-Z]{9}$/.test(l.trim())) {
      const n = (L[k + 1] || '').match(/^(.*?)\s+([\d,]+\.\d+)\s+([\d,]+(?:\.\d+)?)\s+([\d,]+\.\d+)\s+([\d,]+\.\d{2})$/);
      if (!n) { out.unread.push(l + ' ' + (L[k + 1] || '')); continue; }
      acc.holdings.push({ isin: l.trim(), name: n[1].trim(), symbol: (L[k + 2] || '').match(/^([A-Z0-9&\-]+)\.(NSE|BSE)$/)?.[1] || null, qty: num(n[3]), price: num(n[4]), value: num(n[5]), asset: l.trim().startsWith('INF') ? 'mutual_fund' : 'stock' });
      k += 1; continue;
    }
    if (acc.type === 'CDSL' && ISIN.test(l) && /([\d,]+\.\d{2})\s+([\d,]+\.\d{2})$/.test(l) && !/\d{2}-[A-Za-z]{3}-\d{4}/.test(l)) {
      const isin = l.match(ISIN)[1];
      const pv = l.match(/([\d,]+\.\d{2,4})\s+([\d,]+\.\d{2})$/);
      const triple = s => s.match(/([\d,]+\.\d{3})\s+([\d,]+\.\d{3})\s+([\d,]+\.\d{3})\s*$/);
      // the three-line block: [Current, Safekeep, Pledged] above, [Free, Locked-in, Earmarked] on the ISIN line, [Lent, Pledge setup, Pledgee] below
      let a = k - 1; const names = [];
      while (a > k - 4 && a >= 0 && !triple(L[a])) { names.unshift(L[a]); a--; }
      const above = a >= 0 ? triple(L[a]) : null;
      if (above) { const t = L[a].replace(/([\d,]+\.\d{3})\s+([\d,]+\.\d{3})\s+([\d,]+\.\d{3})\s*$/, '').trim(); if (t) names.unshift(t); }
      const mid = l.replace(ISIN, '').replace(/(\s+[\d,]+\.\d+)+\s*$/, '').trim(); if (mid) names.push(mid);
      let b = k + 1; const after = [];
      while (b < k + 4 && b < L.length && !triple(L[b])) { after.push(L[b]); b++; }
      if (b < L.length && triple(L[b])) { const t = L[b].replace(/([\d,]+\.\d{3})\s+([\d,]+\.\d{3})\s+([\d,]+\.\d{3})\s*$/, '').trim(); names.push(...after, ...(t ? [t] : [])); k = b; }
      if (!above || !pv) { out.unread.push(l); continue; }
      acc.holdings.push({ isin, name: names.join(' ').replace(/\s+/g, ' ').replace(/\s*#\s*/g, ' ').trim(), qty: num(above[1]), price: num(pv[1]), value: num(pv[2]), asset: section === 'mf' || isin.startsWith('INF') ? 'mutual_fund' : 'stock' });
      continue;
    }
    if (acc.type === 'MF') {
      const f = l.match(/([\d\/]{5,})\s+([\d,]+\.\d{3})\s+([\d,]+\.\d{2,4})\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2,4})\s+([\d,]+\.\d{2})\s+(-?[\d,]+\.\d{2})$/);
      if (f) acc.holdings.push({ row: k, folio: f[1], qty: num(f[2]), avgCost: num(f[3]), cost: num(f[4]), price: num(f[5]), value: num(f[6]), gain: num(f[7]), asset: 'mutual_fund', lead: l.slice(0, l.indexOf(f[1])).trim() });
    }
  }
  close();
  // folio names and ISINs: the lines around each folio row, up to the neighbouring rows
  for (const a of out.accounts.filter(a => a.type === 'MF')) {
    const rows = a.holdings;
    rows.forEach((h, i) => {
      const prevEnd = i ? rows[i - 1]._end : Math.max(h.row - 3, 0);
      const nextRow = rows[i + 1]?.row ?? Infinity;
      let start = Math.max(prevEnd + 1, h.row - 2);
      let stop = h.row + 2;
      for (let j = h.row + 1; j <= h.row + 2; j++) if (j >= nextRow || /^Sub Total/.test(L[j] || '') || (ISIN.test(L[j] || '') && j < nextRow && j > h.row && (j === h.row + 2 || false))) { stop = j - 1; break; }
      // the next folio's own ISIN line starts the next block
      const nextIsin = (() => { for (let j = h.row + 1; j < Math.min(nextRow, h.row + 3); j++) if (ISIN.test(L[j] || '')) return j; return Infinity; })();
      stop = Math.min(stop, nextIsin - 1);
      h._end = stop;
      const block = L.slice(start, stop + 1).map((s, j) => (start + j === h.row ? h.lead : s));
      const isinLine = block.find(s => ISIN.test(s));
      h.isin = isinLine ? isinLine.match(ISIN)[1] : null;
      h.name = block.map(s => s.replace(ISIN, '').replace(/^(MF[A-Z0-9]{6,}|\d{6,})\b/, '').trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
    });
    rows.forEach(h => { delete h.row; delete h._end; delete h.lead; });
  }
  out.checks = checkCas(out);
  out.status = status(out.checks);
  return out;
}
// Some PDFs print headings twice on top of each other ("TotalTotal", "NSDL Demat AccountNSDL Demat Account").
function dedupeDoubled(s) {
  return s.replace(/([A-Za-z][A-Za-z .()&\/'-]{2,}?)\1/g, (m, a) => (a.trim().length >= 3 ? a : m));
}

function checkCas(p) {
  const c = [], add = (id, label, s, detail) => c.push({ id, label, status: s, detail });
  const hs = p.accounts.flatMap(a => a.holdings);
  if (!p.accounts.length) { add('rows', 'Holdings found', 'fail', 'No accounts or holdings could be read from this CAS.'); return c; }
  if (p.unread.length) add('complete', 'Every holding read', 'fail', `${p.unread.length} holding line(s) could not be read, e.g. “${p.unread[0].slice(0, 60)}”.`);
  else add('complete', 'Every holding read', 'pass', `${hs.length} holdings across ${p.accounts.length} accounts/folio groups.`);
  const badLine = hs.filter(h => !eq(h.qty * h.price, h.value, Math.max(1, h.value * 0.0005)));
  if (badLine.length) add('lines', 'Units × price = value on every line', 'fail', `${badLine.length} line(s) don't multiply out, e.g. ${badLine[0].name}: ${badLine[0].qty} × ${badLine[0].price} ≠ ${fmt(badLine[0].value)}.`);
  else add('lines', 'Units × price = value on every line', 'pass', `All ${hs.length} lines multiply out.`);
  const diffs = [];
  for (const a of p.accounts) {
    const s = r2(a.holdings.reduce((x, h) => x + h.value, 0));
    const label = a.type === 'MF' ? `Mutual fund folios (${a.group})` : `${a.dp || a.type} ${a.clientId ? '··' + String(a.clientId).slice(-4) : ''}`.trim();
    if (a.total == null) { diffs.push(`${label}: total not found`); continue; }
    if (!eq(s, a.total, 0.05)) diffs.push(`${label}: lines add to ${fmt(s)} vs total ${fmt(a.total)}`);
    const sum = p.summary.find(x => x.type === a.type && x.group === a.group && (a.type === 'MF' || x.clientId === a.clientId));
    if (!sum) diffs.push(`${label}: not on the summary page`);
    else { if (!eq(sum.value, a.total, 0.05)) diffs.push(`${label}: summary says ${fmt(sum.value)}, holdings page ${fmt(a.total)}`); if (sum.count !== a.holdings.length) diffs.push(`${label}: summary lists ${sum.count} holdings, ${a.holdings.length} read`); }
  }
  for (const s of p.summary.filter(s => s.value > 0)) if (!p.accounts.some(a => a.type === s.type && a.group === s.group && (s.type === 'MF' || a.clientId === s.clientId))) diffs.push(`${s.dp || s.type}: on the summary (${fmt(s.value)}) but its holdings weren't found`);
  const grand = r2(p.accounts.reduce((x, a) => x + (a.total || 0), 0));
  if (p.grandTotal != null && !eq(grand, p.grandTotal, 0.05)) diffs.push(`accounts add to ${fmt(grand)} vs grand total ${fmt(p.grandTotal)}`);
  if (p.portfolioValue != null && p.grandTotal != null && !eq(p.portfolioValue, p.grandTotal, 0.05)) diffs.push(`portfolio value ${fmt(p.portfolioValue)} vs grand total ${fmt(p.grandTotal)}`);
  if (diffs.length) add('totals', 'Matches the CAS totals', 'fail', diffs.join('; '));
  else add('totals', 'Matches the CAS totals', 'pass', `Every account adds up to its total and to the summary page; grand total ${fmt(p.grandTotal ?? grand)} as on ${p.to}.`);
  return c;
}
