// Tesoro UI kit — pure functions that return HTML strings. No DOM access except
// chartTheme()/seriesColors(), which read the CSS custom properties in css/app.css.
//
// Conventions
// - Every text argument is escaped. Arguments whose name ends in `Html`
//   (iconHtml, actionHtml, statsHtml) are inserted as-is: pass trusted markup only.
// - `attrs` may be an object ({ 'data-id': 7 } → data-id="7", values escaped;
//   true → bare attribute; false/null → omitted) or a pre-built trusted string.
// - Amounts: pass a number and the component formats it with money(); pass a
//   string to show it verbatim (escaped).
import { icon } from './icons.js';

const MINUS = '\u2212';

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export function attrs(a) {
  if (!a) return '';
  if (typeof a === 'string') return ' ' + a.trim();
  return Object.entries(a).filter(([, v]) => v !== false && v != null)
    .map(([k, v]) => v === true ? ` ${esc(k)}` : ` ${esc(k)}="${esc(v)}"`).join('');
}

const trim0 = s => s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;

/** ₹ amount. Full: Indian grouping, no decimals (₹1,24,500). Compact: ₹850 · ₹45.2K · ₹1.24 L · ₹2.1 Cr. */
export function money(n, { compact = false } = {}) {
  const v = Number(n) || 0;
  const neg = v < 0 && Math.round(Math.abs(v)) !== 0;
  const a = Math.abs(v);
  let out;
  if (!compact) {
    out = Math.round(a).toLocaleString('en-IN', { maximumFractionDigits: 0 });
  } else if (Math.round(a) < 1000) {
    out = String(Math.round(a));
  } else {
    // pick the unit after rounding, so 99,990 becomes ₹1 L rather than ₹100K
    const k = +(a / 1e3).toFixed(1), l = +(a / 1e5).toFixed(2), cr = +(a / 1e7).toFixed(2);
    if (k < 100) out = trim0((a / 1e3).toFixed(1)) + 'K';
    else if (l < 100) out = trim0((a / 1e5).toFixed(2)) + ' L';
    else out = (cr >= 100 ? Math.round(cr).toLocaleString('en-IN') : trim0((a / 1e7).toFixed(2))) + ' Cr';
  }
  return (neg ? MINUS : '') + '₹' + out;
}

const amountText = (v, opts) => typeof v === 'number' ? money(v, opts) : esc(v ?? '');

// ------------------------------------------------------------------ controls

/** Segmented period types + ‹ label › stepper. canStep: boolean, or { prev, next } booleans. */
export function periodSwitcher({ types = [], current, label = '', canStep = true } = {}) {
  const prev = typeof canStep === 'object' ? canStep.prev !== false : !!canStep;
  const next = typeof canStep === 'object' ? canStep.next !== false : !!canStep;
  return `<div class="period">
  <div class="seg scroll" role="group" aria-label="Period">${types.map(([v, l]) =>
    `<button type="button" data-period="${esc(v)}" class="${v === current ? 'on' : ''}" aria-pressed="${v === current}">${esc(l)}</button>`).join('')}</div>
  <div class="stepper">
    <button type="button" data-step="-1" aria-label="Previous period"${prev ? '' : ' disabled'}>${icon('chevron-left', 18)}</button>
    <span class="stepper-label" aria-live="polite">${esc(label)}</span>
    <button type="button" data-step="1" aria-label="Next period"${next ? '' : ' disabled'}>${icon('chevron-right', 18)}</button>
  </div>
</div>`;
}

/** Everyone / Mine / Shared. Values match app.js S.scope: all | mine | shared. */
export function scopeSwitch({ current = 'all' } = {}) {
  return `<div class="seg scope" role="group" aria-label="Whose money">${[['all', 'Everyone'], ['mine', 'Mine'], ['shared', 'Shared']].map(([v, l]) =>
    `<button type="button" data-scope="${v}" class="${v === current ? 'on' : ''}" aria-pressed="${v === current}">${l}</button>`).join('')}</div>`;
}

/** Horizontal scrolling filter chips. */
export function filterBar(chips = []) {
  return `<div class="chips filters" role="group" aria-label="Filters">${chips.map(c =>
    `<button type="button" class="chip ${c.on ? 'on' : ''}" data-filter="${esc(c.key)}" aria-pressed="${!!c.on}">${esc(c.label)}${c.count != null ? `<span class="count num">${esc(c.count)}</span>` : ''}</button>`).join('')}</div>`;
}

// ------------------------------------------------------------------ figures

/** Small figure tile. tone: neutral | good | bad (colours the value only). */
export function statTile({ label, value, sub = '', tone = 'neutral' } = {}) {
  return `<div class="stat tone-${esc(tone)}"><span class="stat-label">${esc(label)}</span><b class="stat-value num">${amountText(value, { compact: true })}</b>${sub ? `<span class="stat-sub">${esc(sub)}</span>` : ''}</div>`;
}

/**
 * The one hero number of a screen.
 * delta: { pct, label, up, good? } — arrow follows `up`; colour is good (green) when
 *   `good` is true, bad (red) when false. Default: up = bad (spending context).
 * note: shown as a quiet "incomplete data" line.  chartId: renders a <canvas id> slot.
 */
export function heroCard({ label, value, delta, note, statsHtml = '', chartId } = {}) {
  let d = '';
  if (delta && delta.pct != null && isFinite(delta.pct)) {
    const good = delta.good ?? !delta.up;
    d = `<span class="delta ${delta.up ? 'up' : 'down'} ${good ? 'is-good' : 'is-bad'}">${icon(delta.up ? 'arrow-up-right' : 'arrow-down-left', 14)}<span class="num">${Math.abs(delta.pct).toFixed(0)}%</span>${delta.label ? ` <span class="delta-label">${esc(delta.label)}</span>` : ''}</span>`;
  }
  return `<section class="card hero">
  <div class="label">${esc(label)}</div>
  <div class="big num">${amountText(value)}</div>
  ${d}
  ${chartId ? `<div class="spark"><canvas id="${esc(chartId)}" role="img" aria-label="${esc(label)} trend"></canvas></div>` : ''}
  ${note ? `<p class="incomplete">${icon('info-circle', 14)}<span>${esc(note)}</span></p>` : ''}
  ${statsHtml ? `<div class="hero-stats">${statsHtml}</div>` : ''}
</section>`;
}

// ------------------------------------------------------------------ lists

/** A tappable list row. badges: strings or { text, tone: 'warn'|'bad'|'question'|'good' }. */
export function listRow({ iconHtml = '', title, sub = '', amount, credit = false, badges = [], attrs: a } = {}) {
  const b = (badges || []).filter(Boolean).map(x => typeof x === 'string'
    ? `<span class="badge">${esc(x)}</span>`
    : `<span class="badge ${x.tone ? 'tone-' + esc(x.tone) : ''}">${esc(x.text)}</span>`).join('');
  const interactive = a && (typeof a === 'string' || Object.keys(a).length);
  const amt = amount == null || amount === '' ? '' : `<div class="amt num ${credit ? 'credit' : ''}">${credit && typeof amount === 'number' ? '+' : ''}${amountText(amount)}</div>`;
  return `<div class="row"${interactive ? ' tabindex="0"' : ''}${attrs(a)}>${iconHtml}<div class="mid"><span class="t1">${esc(title)}</span>${sub || b ? `<span class="t2">${b}${sub ? `<span class="t2-text">${esc(sub)}</span>` : ''}</span>` : ''}</div>${amt}</div>`;
}

/** Neutral icon tile for list rows (category tiles are neutral by design). tone: '' | good | bad | warn | question. */
export function iconTile(name, { tone = '', size = 'sm' } = {}) {
  return `<span class="tile ${size === 'sm' ? 'sm' : ''} ${tone ? 'tone-' + esc(tone) : ''}">${icon(name, size === 'sm' ? 17 : 19)}</span>`;
}

export function sectionHead(title, actionHtml = '') {
  return `<div class="section-title"><h2>${esc(title)}</h2>${actionHtml}</div>`;
}

export function emptyState({ iconHtml = '', title, text = '', actionHtml = '' } = {}) {
  return `<div class="empty">${iconHtml ? `<span class="tile">${iconHtml}</span>` : ''}<h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}${actionHtml ? `<div class="empty-action">${actionHtml}</div>` : ''}</div>`;
}

/** Inline message. tone: info | warn | bad (| question). */
export function banner({ tone = 'info', text, actionHtml = '' } = {}) {
  const ic = { info: 'info-circle', warn: 'alert-triangle', bad: 'alert-triangle', question: 'help-circle', good: 'circle-check' }[tone] || 'info-circle';
  return `<div class="banner tone-${esc(tone)}" role="${tone === 'bad' ? 'alert' : 'status'}">${icon(ic, 18)}<span class="banner-text">${esc(text)}</span>${actionHtml ? `<span class="banner-action">${actionHtml}</span>` : ''}</div>`;
}

/** Loading placeholder. kind: hero | list | chart | tiles | row | text */
export function skeleton(kind = 'list') {
  const row = `<div class="sk-row"><span class="sk sk-tile"></span><span class="sk-lines"><span class="sk sk-line w60"></span><span class="sk sk-line w35"></span></span><span class="sk sk-line w20"></span></div>`;
  const k = {
    hero: `<div class="card sk-card"><span class="sk sk-line w35"></span><span class="sk sk-big"></span><span class="sk sk-line w20"></span><span class="sk sk-chart short"></span></div>`,
    chart: `<div class="card sk-card"><span class="sk sk-line w35"></span><span class="sk sk-chart"></span></div>`,
    tiles: `<div class="stats">${'<div class="stat"><span class="sk sk-line w60"></span><span class="sk sk-line w35 tall"></span></div>'.repeat(3)}</div>`,
    row,
    list: `<div class="list sk-list">${row.repeat(4)}</div>`,
    text: `<div class="sk-lines"><span class="sk sk-line"></span><span class="sk sk-line w60"></span></div>`,
  }[kind] || '';
  return `<div class="sk-wrap" aria-busy="true" aria-label="Loading">${k}</div>`;
}

// ------------------------------------------------------------------ charts (HTML)

/** Horizontal bars with direct labels. pct is 0–100 of the track; when omitted it is value / max. */
export function barList(rows = []) {
  const max = Math.max(...rows.map(r => typeof r.value === 'number' ? Math.abs(r.value) : 0), 1);
  return `<div class="bars">${rows.map(r => {
    const pct = Math.max(0, Math.min(100, r.pct ?? (typeof r.value === 'number' ? Math.abs(r.value) / max * 100 : 0)));
    const interactive = r.attrs && (typeof r.attrs === 'string' || Object.keys(r.attrs).length);
    return `<div class="bar-row"${interactive ? ' tabindex="0"' : ''}${attrs(r.attrs)}><div class="bar-top"><span class="bar-label">${esc(r.label)}</span><span class="bar-val num">${amountText(r.value)}</span></div><div class="bar-track"><i style="width:${pct.toFixed(1)}%"></i></div>${r.sub ? `<span class="bar-sub">${esc(r.sub)}</span>` : ''}</div>`;
  }).join('')}</div>`;
}

const SERIES = ['--s1', '--s2', '--s3', '--s4', '--s5', '--s6'];
const colorCss = (c, i) => !c ? `var(${SERIES[i % SERIES.length]})` : c.startsWith('--') ? `var(${c})` : c;

/** Part-of-whole bar ("paid from") with a compact legend. color: CSS colour, '--var', or omitted (series order). */
export function stackedBar(segments = []) {
  const segs = segments.filter(s => +s.value > 0);
  const total = segs.reduce((a, s) => a + +s.value, 0) || 1;
  return `<div class="stacked">
  <div class="stack-bar" role="img" aria-label="${esc(segs.map(s => `${s.label} ${Math.round(s.value / total * 100)}%`).join(', '))}">${segs.map((s, i) =>
    `<i style="flex:${+s.value};background:${colorCss(s.color, i)}" title="${esc(s.label)}"></i>`).join('')}</div>
  <div class="legend">${segs.map((s, i) => `<div><span class="dot" style="background:${colorCss(s.color, i)}"></span><span class="nm">${esc(s.label)}</span><b class="num">${money(s.value, { compact: true })}</b><span class="pc num">${Math.round(s.value / total * 100)}%</span></div>`).join('')}</div>
</div>`;
}

// ------------------------------------------------------------------ Chart.js theme

const cssVar = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** The six categorical series colours (validated for colour-blind separation), in fixed order. */
export function seriesColors() { return SERIES.map(cssVar); }

/** Apply Tesoro defaults to Chart.js 4. Call again after a theme change. */
export function chartTheme(Chart) {
  if (!Chart) return;
  const d = Chart.defaults;
  const font = cssVar('--font') || 'system-ui, sans-serif';
  d.font.family = font; d.font.size = 12; d.font.weight = 500;
  d.color = cssVar('--muted');
  d.borderColor = cssVar('--line');
  d.maintainAspectRatio = false;
  d.plugins.legend.display = false;
  Object.assign(d.plugins.tooltip, {
    backgroundColor: cssVar('--ink'), titleColor: cssVar('--surface'), bodyColor: cssVar('--surface'),
    titleFont: { family: font, weight: 600, size: 12 }, bodyFont: { family: font, weight: 600, size: 13 },
    padding: 10, cornerRadius: 10, displayColors: false, caretSize: 5, boxPadding: 4,
  });
  d.elements.bar.borderRadius = 6;
  d.elements.bar.borderSkipped = 'start';
  d.elements.line.borderWidth = 2;
  d.elements.line.tension = 0.3;
  d.elements.point.radius = 0;
  d.elements.point.hoverRadius = 4;
  d.elements.point.hitRadius = 12;
  d.elements.arc.borderWidth = 0;
  d.interaction.mode = 'index';
  d.interaction.intersect = false;
  const scale = d.scale; // base for every axis type
  scale.grid.color = cssVar('--grid') || cssVar('--line');
  scale.grid.drawTicks = false;
  scale.border.display = false;
  scale.ticks.padding = 8;
  if (d.scales?.linear) { d.scales.linear.beginAtZero = true; d.scales.linear.ticks = { ...(d.scales.linear.ticks || {}), maxTicksLimit: 5 }; }
  if (d.scales?.category) d.scales.category.ticks = { ...(d.scales.category.ticks || {}), autoSkipPadding: 6, maxRotation: 0 };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) d.animation = false;
  else if (d.animation) d.animation.duration = 400;
}
