// Tesoro — reporting periods (pure functions, no DOM, no globals).
// Months are 'YYYY-MM', dates are 'YYYY-MM-DD'. All date maths is done on integer
// day numbers derived from Date.UTC, so there are no local-timezone surprises.
// `today` is always passed in as 'YYYY-MM-DD' so everything is testable.
// Indian financial year: Apr–Mar. FY 2026-27 = Apr 2026–Mar 2027 (fyOf → 2026).
// Quarters/halves follow the FY: Q1 Apr–Jun, Q2 Jul–Sep, Q3 Oct–Dec, Q4 Jan–Mar; H1 Apr–Sep, H2 Oct–Mar.

export const PERIOD_TYPES = [['month', 'Month'], ['quarter', 'Quarter'], ['half', 'Half-year'], ['fy', 'Fin. year'], ['year', 'Year'], ['all', 'All time']];

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SPAN = { month: 1, quarter: 3, half: 6, fy: 12, year: 12 };
const pad = n => String(n).padStart(2, '0');
const ymParts = ym => [Number(String(ym).slice(0, 4)), Number(String(ym).slice(5, 7))];

/** 'YYYY-MM-DD' → integer day number (days since 1970-01-01, UTC). */
export function dayNum(d) { const s = String(d); return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 86400000; }
/** integer day number → 'YYYY-MM-DD'. */
export function fromDayNum(n) { const d = new Date(n * 86400000); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; }
export function addDays(d, n) { return fromDayNum(dayNum(d) + n); }

export function addMonths(ym, n) {
  const [y, m] = ymParts(ym); const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${pad((i % 12 + 12) % 12 + 1)}`;
}
/** Last day of the month, 'YYYY-MM-DD' (handles 28/29/30/31 and leap years). */
export function monthEnd(ym) { const [y, m] = ymParts(ym); return `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`; }
/** Inclusive list of months from a to b ([] if b < a). */
export function monthsBetween(a, b) { const out = []; for (let m = String(a).slice(0, 7); m <= String(b).slice(0, 7); m = addMonths(m, 1)) out.push(m); return out; }
/** FY start year of a month or date: 2026-04..2027-03 → 2026. */
export function fyOf(ym) { const [y, m] = ymParts(ym); return m >= 4 ? y : y - 1; }
export function fyLabel(y) { return `FY ${y}-${pad((y + 1) % 100)}`; }
const fyShort = y => `${pad(y % 100)}-${pad((y + 1) % 100)}`;
const monLabel = ym => { const [y, m] = ymParts(ym); return `${MON[m - 1]} ${y}`; };
/** "Oct–Dec 2026" when in one calendar year, else "Oct 2026–Mar 2027". */
function spanLabel(a, b) {
  const [ya, ma] = ymParts(a), [yb, mb] = ymParts(b);
  if (a === b) return monLabel(a);
  return ya === yb ? `${MON[ma - 1]}–${MON[mb - 1]} ${yb}` : `${monLabel(a)}–${monLabel(b)}`;
}
/** Months since April (0..11) — position inside the financial year. */
const fyIdx = ym => (ymParts(ym)[1] - 4 + 12) % 12;

/** First month of the period of `type` that contains anchorYm. */
function periodStart(type, ym) {
  if (type === 'month') return ym;
  if (type === 'quarter') return addMonths(ym, -(fyIdx(ym) % 3));
  if (type === 'half') return addMonths(ym, -(fyIdx(ym) % 6));
  if (type === 'fy') return addMonths(ym, -fyIdx(ym));
  if (type === 'year') return `${ymParts(ym)[0]}-01`;
  throw new Error('unknown period type ' + type);
}

/** Builds the range object from first/last month. */
function build(type, a, b, today, extra = {}) {
  const from = `${a}-01`, to = monthEnd(b);
  const totalDays = dayNum(to) - dayNum(from) + 1;
  const isRunning = !!today && today >= from && today <= to;
  const elapsedDays = !today ? totalDays : today < from ? 0 : Math.min(dayNum(today), dayNum(to)) - dayNum(from) + 1;
  return { type, a, b, from, to, months: monthsBetween(a, b), totalDays, isRunning, elapsedDays, inRange: d => !!d && String(d).slice(0, 10) >= from && String(d).slice(0, 10) <= to, ...extra };
}

/**
 * periodRange('quarter', '2026-11', { today:'2026-12-30' }) → Q3 FY 2026-27 (Oct–Dec 2026).
 * For 'all': from firstMonth (default: 36 months up to and including today's month) to today's month.
 */
export function periodRange(type, anchorYm, { today, firstMonth } = {}) {
  if (type === 'all') {
    const b = (today || anchorYm).slice(0, 7);
    const a = (firstMonth || addMonths(b, -35)).slice(0, 7);
    return build('all', a, b, today, { label: 'All time', shortLabel: 'All time', partialFirstFy: fyIdx(a) !== 0 });
  }
  const a = periodStart(type, String(anchorYm).slice(0, 7)), b = addMonths(a, SPAN[type] - 1);
  const fy = fyOf(a), [y] = ymParts(a);
  let label, shortLabel;
  if (type === 'month') { label = monLabel(a); shortLabel = `${MON[ymParts(a)[1] - 1]} ${pad(y % 100)}`; }
  else if (type === 'quarter') { const q = fyIdx(a) / 3 + 1; label = `Q${q} ${fyLabel(fy)} · ${spanLabel(a, b)}`; shortLabel = `Q${q} ${fyShort(fy)}`; }
  else if (type === 'half') { const h = fyIdx(a) / 6 + 1; label = `H${h} ${fyLabel(fy)} · ${spanLabel(a, b)}`; shortLabel = `H${h} ${fyShort(fy)}`; }
  else if (type === 'fy') { label = `${fyLabel(fy)} · ${spanLabel(a, b)}`; shortLabel = `FY ${fyShort(fy)}`; }
  else { label = `Calendar year ${y}`; shortLabel = String(y); }
  return build(type, a, b, today, { label, shortLabel });
}

/** Next (dir=+1) / previous (dir=-1) period's anchor; 'all' is returned unchanged. */
export function stepAnchor(type, anchorYm, dir) {
  if (type === 'all') return anchorYm;
  return addMonths(periodStart(type, String(anchorYm).slice(0, 7)), SPAN[type] * (dir < 0 ? -1 : 1));
}

/**
 * What to compare a period with:
 *  - month → the previous month;
 *  - quarter / half / fy / year → the same period one year earlier (Indian costs are seasonal:
 *    school fees in Apr/Jun, festivals in Oct/Nov, so last year's same stretch is the fair baseline);
 *  - 'all' → null.
 * While the period is still running, compare like-for-like: cutTo = comparison.from + (elapsedDays − 1),
 * capped at comparison.to. Otherwise cutTo = comparison.to.
 * Returns { range, cutTo, label, inRange(date) } — inRange respects cutTo.
 */
export function comparisonRange(range, { today } = {}) {
  if (!range || range.type === 'all') return null;
  const anchor = range.type === 'month' ? addMonths(range.a, -1) : addMonths(range.a, -12);
  const cmp = periodRange(range.type, anchor, { today });
  const running = !!range.isRunning;
  const cutTo = running ? fromDayNum(Math.min(dayNum(cmp.from) + Math.max(range.elapsedDays, 1) - 1, dayNum(cmp.to))) : cmp.to;
  const name = range.type === 'month' ? cmp.label : cmp.label.split(' · ')[0];
  const label = !running ? `vs ${name}` : range.type === 'month' ? `vs same days of ${cmp.label}` : 'vs same point last year';
  return { range: cmp, cutTo, label, from: cmp.from, to: cutTo, inRange: d => !!d && String(d).slice(0, 10) >= cmp.from && String(d).slice(0, 10) <= cutTo };
}

/** "3–9 Nov 2026", "3 Nov 2026", "28 Oct–3 Nov 2026", "28 Dec 2026–3 Jan 2027". */
export function dayRangeLabel(from, to) {
  const f = d => [+d.slice(8, 10), MON[+d.slice(5, 7) - 1], d.slice(0, 4)];
  const [d1, m1, y1] = f(from), [d2, m2, y2] = f(to);
  if (from === to) return `${d1} ${m1} ${y1}`;
  if (y1 !== y2) return `${d1} ${m1} ${y1}–${d2} ${m2} ${y2}`;
  if (m1 !== m2) return `${d1} ${m1}–${d2} ${m2} ${y2}`;
  return `${d1}–${d2} ${m2} ${y2}`;
}
export function dayLabel(d) { return dayRangeLabel(d, d); }
