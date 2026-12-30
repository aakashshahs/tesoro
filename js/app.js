import { api, isDemo, AUTH_PROVIDERS } from './backend.js';
import { readRows, detectHeader, guessMapping, buildTransactions } from './import.js';
import { parseNarration, payeeKey, categorize } from './categorize.js';
import { checkStatement, possibleDuplicates, pairTransfers } from './reconcile.js';
import { ssyVerify } from './ssy.js';
import { identifyStatement, matchAccount, isVerified, accountNameFor, fromFileName } from './identify.js';
import { pdfLines } from './pdftext.js';
import { identifyPdf, parseAxisCard, parseEpfPassbook, parseNsdlCas, epfLedger } from './investreaders.js';
import { RELATIONS, parseNicknames, memberLabel } from './members.js';
import { interpretNote } from './notes.js';
import { renderOnboarding, emptyOnboardingState, validateStep, memberRows, onboardingSteps } from './onboarding.js';
import { READERS, kindLabel, readerFor } from './readers.js';
import { PERIOD_TYPES, periodRange, stepAnchor, comparisonRange, monthsBetween, addMonths, fyOf, fyLabel } from './periods.js';
import { summarize, byPeriod, completeness, sourceKey, sourceLabel } from './metrics.js';
import { periodSwitcher, scopeSwitch, heroCard, statTile, barList, stackedBar, emptyState, money, chartTheme, seriesColors, skeleton as uiSkeleton } from './ui.js';
import { AGENTS, LOG, STATE, onAgents, emit as aEmit, start as aStart, step as aStep, report as aRep, count as aCount } from './agents.js';
import { icon } from './icons.js';
import { parseSpoken, speechSupported, listen } from './voice.js';
import { folderSupported, getHandle, pickFolder, clearHandle, hasPermission, scan, moveToProcessed, ensureLayout } from './folder.js';

// ------------------------------------------------------------------ constants
const APP_NAME = 'Tesoro';
const MODES = [
  { v: 'cash', l: 'Cash', i: 'cash' }, { v: 'credit_card', l: 'Credit card', i: 'credit-card' }, { v: 'debit_card', l: 'Debit card', i: 'wallet' },
  { v: 'gpay', l: 'GPay', i: 'brand-google' }, { v: 'other_upi', l: 'Other UPI', i: 'device-mobile' }, { v: 'netbanking', l: 'Net banking', i: 'building-bank' },
  { v: 'auto_debit', l: 'Auto-debit', i: 'repeat' }, { v: 'emi', l: 'EMI', i: 'calendar-due' },
];
const MODE_COLOR = { cash: '--c-mint', credit_card: '--c-indigo', debit_card: '--c-sky', gpay: '--c-amber', other_upi: '--c-violet', netbanking: '--c-teal', auto_debit: '--c-rose', emi: '--c-orange' };
const ASSETS = [
  { v: 'stock', l: 'Stocks', i: 'chart-candle', c: '--c-indigo' }, { v: 'mutual_fund', l: 'Mutual funds', i: 'chart-pie-2', c: '--c-teal' },
  { v: 'fd', l: 'Fixed deposits', i: 'building-bank', c: '--c-sky' }, { v: 'ppf', l: 'PPF', i: 'shield-check', c: '--c-violet' },
  { v: 'epf', l: 'EPF', i: 'briefcase', c: '--c-orange' }, { v: 'nps', l: 'NPS', i: 'old', c: '--c-gray' },
  { v: 'ssy', l: 'Sukanya Samriddhi', i: 'mood-kid', c: '--c-rose' }, { v: 'gold', l: 'Gold', i: 'diamond', c: '--c-amber' },
  { v: 'real_estate', l: 'Real estate', i: 'building-estate', c: '--c-mint' }, { v: 'cash', l: 'Bank & cash', i: 'cash-banknote', c: '--c-teal' },
  { v: 'insurance', l: 'Insurance', i: 'shield-check', c: '--c-coral' }, { v: 'other', l: 'Other', i: 'coins', c: '--c-gray' },
];
const POLICY_TYPES = [['term', 'Term plan'], ['health', 'Health'], ['life', 'Life / endowment'], ['ulip', 'ULIP'], ['other', 'Other']];
const FREQS = [['yearly', 'Yearly'], ['half_yearly', 'Half-yearly'], ['quarterly', 'Quarterly'], ['monthly', 'Monthly'], ['single', 'Single premium']];
// Term & health cover has no cash value, so it is tracked but not added to net worth.
const hasValue = h => h.asset_type !== 'insurance' || ['life', 'ulip'].includes(h.policy_type);
const PLATFORMS = ['Zerodha', 'HDFC Sec', 'ICICI Direct', 'Religare', 'AMC direct', 'EPFO', 'Bank', 'Post office', 'Physical', 'Other'];
const INSTITUTIONS = ['HDFC Bank', 'ICICI Bank', 'SBI', 'Axis Bank', 'Other'];
const CAT_ICON = {
  'Household help': 'users', 'Electricity & gas': 'bulb', 'Mobile & internet': 'wifi', 'Building & society': 'building-estate', 'Home & furniture': 'home', 'Household supplies': 'home-2',
  'Groceries & food supplies': 'shopping-cart', 'Dining out & delivery': 'tools-kitchen-2',
  'School fees': 'school', 'Classes & activities': 'mood-kid', 'Books & supplies': 'list-details',
  'Clothes & accessories': 'shopping-bag', 'Personal care': 'scissors', 'Entertainment': 'movie', 'Gifts given': 'gift', 'Donations': 'heart-handshake', 'Subscriptions': 'device-tv',
  'Travel': 'plane', 'Fuel & local transport': 'car', 'Health & medical': 'pill',
  'Insurance premiums': 'shield-check', 'Taxes': 'receipt-tax', 'Loan EMIs': 'building-bank', 'Bank & demat charges': 'receipt-2',
  'Miscellaneous': 'category', 'Uncategorised': 'help-circle',
  'Salary': 'moneybag', 'Reimbursements': 'arrow-back-up', 'Dividends': 'coins', 'Interest': 'pig-money', 'Refunds & cashback': 'receipt-refund', 'Gifts received': 'gift', 'Other income': 'cash',
  'Sukanya Samriddhi': 'mood-kid', 'Mutual fund SIP': 'chart-pie-2', 'Gold': 'diamond', 'Other investments': 'chart-line',
  'Demat – Zerodha': 'chart-candle', 'Demat – HDFC Securities': 'chart-candle', 'Demat – other brokers': 'chart-candle',
  'Credit card bill': 'credit-card-pay', 'Self transfer': 'transfer', 'Cash withdrawal': 'cash-banknote', 'Family transfer': 'users',
};
const GROUP_COLOR = { Household: '--c-indigo', Food: '--c-orange', Education: '--c-violet', Lifestyle: '--c-rose', Travel: '--c-amber', Health: '--c-coral', Finance: '--c-teal', Other: '--c-gray', Income: '--c-mint', Investments: '--c-sky', Demat: '--c-indigo', Transfers: '--c-gray', Home: '--c-indigo', Bills: '--c-sky', Transport: '--c-amber', Kids: '--c-violet' };
const CHART_VARS = ['--s1', '--s2', '--s3', '--s4', '--s5', '--s6', '--s-neutral'];   // series colours only — red and amber are kept for problems and warnings
// Five destinations (plan v1.0): Settings sits behind the avatar; Import, Review, Search and Agents fold into these.
const NAV = [
  { id: 'home', i: 'home', l: 'Home' }, { id: 'txns', i: 'receipt-2', l: 'Spending' }, { id: 'invest', i: 'chart-pie-2', l: 'Investments' },
  { id: 'statements', i: 'calendar-event', l: 'Statements' }, { id: 'alerts', i: 'bell', l: 'Inbox', badge: true },
];

const PROVIDERS = {
  google: { l: 'Google', logo: '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>' },
  azure: { l: 'Microsoft', sub: 'Outlook / Hotmail', logo: '<svg width="18" height="18" viewBox="0 0 23 23" aria-hidden="true"><path fill="#f35325" d="M1 1h10v10H1z"/><path fill="#81bc06" d="M12 1h10v10H12z"/><path fill="#05a6f0" d="M1 12h10v10H1z"/><path fill="#ffba08" d="M12 12h10v10H12z"/></svg>' },
  apple: { l: 'Apple', logo: '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.4 12.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9-1.7 0-3.3 1-4.2 2.6-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8s2 .8 3.4.8 2.2-1.3 3.1-2.5c1-1.4 1.4-2.8 1.4-2.9 0 0-2.7-1-2.7-4.1zM13.9 5c.7-.9 1.2-2 1-3.2-1 .1-2.3.7-3 1.6-.7.8-1.2 2-1.1 3.1 1.2.1 2.3-.6 3.1-1.5z"/></svg>' },
};

// ------------------------------------------------------------------ state & helpers
const ymOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
function store(k, v) { try { if (v === undefined) return localStorage.getItem('ft_' + k); if (v === null) localStorage.removeItem('ft_' + k); else localStorage.setItem('ft_' + k, v); } catch { return null; } }
const S = {
  session: null, householdId: null, displayName: '', household: null, members: [], categories: [], accounts: [], rules: [], budgets: [], holdings: null,
  month: ymOf(new Date()), period: store('period') || 'month', scope: store('scope') || 'all', txCache: null, charts: [], txFilter: { q: '', cat: '', mode: '', tag: '' }, holder: 'All',
};
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const fmt = n => inr.format(Math.round(n || 0));
const fmtShort = n => { const a = Math.abs(n); return (n < 0 ? '-' : '') + (a >= 1e7 ? '₹' + (a / 1e7).toFixed(2) + ' Cr' : a >= 1e5 ? '₹' + (a / 1e5).toFixed(2) + ' L' : fmt(a)); };
const bigNum = n => { const s = fmt(n); return `<small>₹</small>${s.replace('₹', '')}`; };
const pad = n => String(n).padStart(2, '0');
const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => isoDate(new Date());
const yesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return isoDate(d); };
const addM = (ym, n) => { const [y, m] = ym.split('-').map(Number); return ymOf(new Date(y, m - 1 + n, 1)); };
const mStart = ym => ym + '-01';
const mEnd = ym => { const [y, m] = ym.split('-').map(Number); return isoDate(new Date(y, m, 0)); };
const mLabel = (ym, short) => new Date(ym + '-01T00:00').toLocaleDateString('en-IN', { month: short ? 'short' : 'long', year: short ? undefined : 'numeric' });
const dLabel = d => { if (d === today()) return 'Today'; if (d === yesterday()) return 'Yesterday'; return new Date(d + 'T00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }); };
const sum = (rows, f = r => r.amount) => rows.reduce((a, r) => a + Number(f(r) || 0), 0);
const me = () => S.session?.userId;
const cat = id => S.categories.find(c => c.id === id);
const modeOf = v => MODES.find(m => m.v === v) || { l: v, i: 'wallet' };
const assetOf = v => ASSETS.find(a => a.v === v) || ASSETS.at(-1);
const memberName = uid => uid === me() ? 'You' : (S.members.find(m => m.user_id === uid)?.display_name || 'Partner');
const acct = id => S.accounts.find(a => a.id === id);
const kindOf = c => c?.kind || (c?.is_transfer ? 'transfer' : c?.group_name === 'Income' ? 'income' : 'expense');
const tKind = t => kindOf(cat(t.category_id));
const isSpend = t => t.direction === 'debit' && tKind(t) === 'expense';
// ---- tags: free-form labels on any transaction or investment, e.g. #goa2026, #birthday
const normTag = t => String(t || '').trim().replace(/^#+/, '').replace(/\s+/g, '-').toLowerCase().slice(0, 30);
const tagsOf = x => Array.isArray(x?.tags) ? x.tags : [];
const tagChips = (tags, cls = '') => tags.map(t => `<span class="tag ${cls}">#${esc(t)}</span>`).join('');
function knownTags() {
  const set = new Set();
  (S.txCache?.rows || []).forEach(t => tagsOf(t).forEach(x => set.add(x)));
  (S.holdings || []).forEach(h => tagsOf(h).forEach(x => set.add(x)));
  (S.allTags || []).forEach(x => set.add(x));
  return [...set].sort();
}
/** Tag editor: chips + input with suggestions. Returns a getter for the current tags. */
function tagEditor(root, initial = []) {
  let tags = [...new Set(initial.map(normTag).filter(Boolean))];
  const box = $('.tag-editor', root);
  const draw = () => {
    box.innerHTML = tags.map((t, i) => `<span class="tag on">#${esc(t)}<button type="button" data-rm="${i}" aria-label="Remove ${esc(t)}">×</button></span>`).join('')
      + `<input class="tag-input" placeholder="${tags.length ? 'Add tag' : 'Add tags, e.g. goa2026, birthday'}" list="tag-list" enterkeyhint="done" aria-label="Add tag">`
      + `<datalist id="tag-list">${knownTags().filter(t => !tags.includes(t)).map(t => `<option value="${esc(t)}">`).join('')}</datalist>`;
    $$('[data-rm]', box).forEach(b => b.onclick = () => { tags.splice(+b.dataset.rm, 1); draw(); });
    const inp = $('.tag-input', box);
    const add = () => { const v = normTag(inp.value); if (v && !tags.includes(v)) tags.push(v); inp.value = ''; draw(); $('.tag-input', box).focus(); };
    inp.onkeydown = e => { if (e.key === 'Enter' || e.key === ',' || e.key === ' ') { e.preventDefault(); add(); } else if (e.key === 'Backspace' && !inp.value && tags.length) { tags.pop(); draw(); $('.tag-input', box).focus(); } };
    inp.onchange = () => { if (knownTags().includes(normTag(inp.value))) add(); };
    inp.onblur = () => { if (inp.value.trim()) add(); };
  };
  draw();
  return () => { const pending = normTag($('.tag-input', box)?.value); if (pending && !tags.includes(pending)) tags.push(pending); return tags; };
}
const tagField = () => `<label class="field"><span>Tags</span></label><div class="tag-editor"></div>`;

const flow = (rows, kind) => { let out = 0, inn = 0; rows.forEach(t => { if (tKind(t) === kind) { if (t.direction === 'debit') out += +t.amount; else inn += +t.amount; } }); return { out, in: inn, net: out - inn }; };
const initials = n => String(n || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
const cssVar = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const haptic = () => { try { navigator.vibrate?.(8); } catch { /* not supported */ } };
const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

function catColor(c) { return GROUP_COLOR[c?.group_name] || '--c-gray'; }
function tile(iconName, colorVar, cls = '', emoji = '') {
  return `<span class="tile ${cls}" style="background:color-mix(in srgb, var(${colorVar}) 15%, transparent);color:var(${colorVar})">${emoji || icon(iconName, cls === 'sm' ? 17 : 19)}</span>`;
}
function catTile(c, cls = '') {
  const ic = CAT_ICON[c?.name];
  return tile(ic || 'tag', catColor(c), cls, ic ? '' : (c?.icon || ''));
}
function toast(msg, err = false) {
  const el = $('#toast');
  el.innerHTML = icon(err ? 'alert-triangle' : 'circle-check', 18) + `<span>${esc(msg)}</span>`;
  el.className = 'show' + (err ? ' err' : '');
  clearTimeout(toast.t); toast.t = setTimeout(() => (el.className = ''), err ? 4500 : 2400);
}
async function guard(fn, okMsg) {
  try { const r = await fn(); if (okMsg) { toast(okMsg); haptic(); } return r === undefined ? true : r; }
  catch (e) { console.error(e); toast(e.message || 'Something went wrong', true); return undefined; }
}
function applyTheme() { const t = store('theme'); if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; }
function killCharts() { S.charts.forEach(c => c.destroy()); S.charts = []; }
function chart(id, cfg) {
  const el = document.getElementById(id);
  if (!el || !window.Chart) return;
  Chart.defaults.color = cssVar('--muted');
  Chart.defaults.borderColor = cssVar('--line');
  Chart.defaults.font.family = cssVar('--font');
  Chart.defaults.font.weight = 600;
  Object.assign(Chart.defaults.plugins.tooltip, { backgroundColor: cssVar('--ink'), titleColor: cssVar('--surface'), bodyColor: cssVar('--surface'), padding: 10, cornerRadius: 10, displayColors: false });
  S.charts.push(new Chart(el, cfg));
}

// ------------------------------------------------------------------ sheet (modal)
function openSheet(title, html, mount) {
  const root = $('#sheet-root');
  root.innerHTML = `<div class="sheet-backdrop"><div class="sheet" role="dialog" aria-label="${esc(title)}"><div class="grab"></div>
    <div class="sheet-head"><h2>${esc(title)}</h2><button class="icon-btn" data-close aria-label="Close">${icon('x', 18)}</button></div>${html}</div></div>`;
  const bd = $('.sheet-backdrop', root);
  bd.addEventListener('click', e => { if (e.target === bd || e.target.closest('[data-close]')) closeSheet(); });
  mount?.($('.sheet', root));
}
function closeSheet() { $('#sheet-root').innerHTML = ''; }
function twoTap(btn, label, fn) {
  btn.addEventListener('click', async () => {
    if (btn.dataset.armed) { btn.disabled = true; await fn(); btn.disabled = false; return; }
    btn.dataset.armed = '1'; const old = btn.innerHTML; btn.textContent = label;
    setTimeout(() => { delete btn.dataset.armed; btn.innerHTML = old; }, 3000);
  });
}

// ------------------------------------------------------------------ data
async function loadRef() {
  const hid = S.householdId;
  const [members, households, categories, accounts, rules, budgets] = await Promise.all([
    api.select('household_members', { eq: { household_id: hid } }),
    api.select('households', { eq: { id: hid } }),
    api.select('categories', { eq: { household_id: hid }, order: ['sort_order', true] }),
    api.select('accounts', { eq: { household_id: hid } }),
    api.select('category_rules', { eq: { household_id: hid } }),
    api.select('budgets', { eq: { household_id: hid } }),
  ]);
  Object.assign(S, { members, household: households[0], categories, accounts, rules, budgets });
  try { S.familyMembers = await api.select('family_members', { eq: { household_id: hid } }); S.hasFamilyTable = true; }
  catch { S.familyMembers = []; S.hasFamilyTable = false; }   // database not upgraded to v2.1 yet
  try { const parts = await api.select('transactions', { notNull: 'split_of', select: 'split_of' }); S.splitParents = new Set(parts.map(x => x.split_of)); S.hasSplit = true; }
  catch { S.splitParents = new Set(); S.hasSplit = false; }   // database not upgraded to v2.2 yet
  S.displayName = members.find(m => m.user_id === me())?.display_name || '';
}
async function txWindow() {
  const R = curRange(), cmp = comparisonRange(R, { today: todayIso() });
  const all = S.period === 'all';
  const from = all ? null : [R.from, cmp?.range.from, addMonths(R.b, -11) + '-01'].filter(Boolean).sort()[0], to = R.to, key = S.period + '|' + from + '|' + to;
  if (S.txCache?.key === key) return S.txCache.rows;
  const rows = await api.select('transactions', all ? { lte: { txn_date: to }, order: ['txn_date', false] } : { gte: { txn_date: from }, lte: { txn_date: to }, order: ['txn_date', false] });
  if (all && rows.length) S.firstMonth = rows.at(-1).txn_date.slice(0, 7);
  S.txCache = { key, rows };
  return rows;
}
const invalidate = () => { S.txCache = null; };
// A split payment counts through its parts, never twice. Used by every screen that adds money up.
function countable(rows) {
  const parents = new Set(rows.filter(t => t.split_of).map(t => t.split_of));
  return parents.size ? rows.filter(t => !parents.has(t.id)) : rows;
}
function scoped(rows) {
  rows = countable(rows);
  if (S.scope === 'mine') return rows.filter(t => t.owner_id === me());
  if (S.scope === 'shared') return rows.filter(t => t.visibility === 'shared');
  return rows;
}

// ------------------------------------------------------------------ boot & routing
async function boot() {
  applyTheme();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
  const qs = new URLSearchParams(location.search + '&' + location.hash.replace(/^#/, ''));
  const authErr = qs.get('error_description');
  S.session = await api.session();
  if (authErr) setTimeout(() => toast(decodeURIComponent(authErr.replace(/\+/g, ' ')), true), 300);
  if (location.search.includes('code=') || authErr || /access_token=/.test(location.hash)) history.replaceState(null, '', location.pathname + (route() !== 'home' ? '#' + route() : ''));
  api.onAuth(async s => {
    if ((s?.userId || null) === (S.session?.userId || null)) return;
    S.session = s; S.householdId = null; S.holdings = null; invalidate(); await afterAuth();
  });
  window.addEventListener('hashchange', () => S.householdId && render());
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => S.householdId && !store('theme') && render());
  await afterAuth();
}
async function afterAuth() {
  if (!S.session) return renderAuth();
  const mem = await guard(() => api.select('household_members', { eq: { user_id: me() } }));
  if (!mem) return;
  if (!mem.length) return renderOnboard();
  S.householdId = mem[0].household_id;
  await guard(loadRef);
  render();
  if (S.hasFamilyTable && !S.familyMembers.length && !store('setupDone:' + S.householdId)) setTimeout(setupSheet, 300);
  autoSync().finally(() => guard(runReconciliation));
}
function route() { const r = location.hash.replace(/^#\/?/, '').split('?')[0]; return NAV.some(n => n.id === r) || ['review', 'search', 'agents', 'import', 'more'].includes(r) ? r : 'home'; }
const go = r => { if (route() === r) render(); else location.hash = '#' + r; };

function render() {
  killCharts(); closeSheet();
  const r = route();
  const addLabel = r === 'invest' ? 'Add investment' : 'Add expense';
  const navItem = n => `<a href="#${n.id}" class="${r === n.id ? 'active' : ''}" aria-label="${n.l}">${icon(n.i, 22)}<span>${n.l}</span>${n.badge ? '<span class="nbadge hidden" data-badge></span>' : ''}</a>`;
  $('#app').innerHTML = `
    <div class="shell">
      <aside class="side">
        <div class="brand"><span class="brand-mark">₹</span>${APP_NAME}</div>
        ${NAV.map(n => `<a href="#${n.id}" class="${r === n.id ? 'active' : ''}">${icon(n.i, 20)}${n.l}${n.badge ? ' <span class="nbadge hidden" data-badge></span>' : ''}</a>`).join('')}
        <button class="btn primary" data-add>${icon('plus', 18)}${addLabel}</button>
        <a class="foot" href="#more" aria-label="Settings"><span class="avatar sm">${esc(initials(S.displayName))}</span><div><b>${esc(S.displayName)}</b><div class="tiny muted">${esc(S.household?.name || '')} · Settings</div></div></a>
      </aside>
      <div><main class="content" id="main"></main></div>
    </div>
    <nav class="nav" aria-label="Main">${NAV.map(navItem).join('')}<button class="add" data-add aria-label="${addLabel}">${icon('plus', 26)}</button></nav>`;
  $$('[data-add]').forEach(b => b.onclick = () => { haptic(); r === 'invest' ? holdingSheet() : txnSheet(); });
  const main = $('#main');
  if (S.openAlerts != null) setTimeout(() => $$('[data-badge]').forEach(el => { el.textContent = S.openAlerts || ''; el.classList.toggle('hidden', !S.openAlerts); }), 0);
  ({ home: screenHome, txns: screenTxns, import: screenImport, invest: screenInvest, more: screenMore, review: screenReview, search: screenSearch, alerts: screenAlerts, agents: screenAgents, statements: screenStatements })[r](main);
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('#sheet-root')?.innerHTML) { e.preventDefault(); closeSheet(); return; }
  if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement?.tagName || '')) { e.preventDefault(); go('search'); }
});
const demoBanner = () => isDemo ? `<div class="demo-banner">${icon('info-circle', 16)}Demo mode — sample data, saved only in this browser.</div>` : '';
const head = (title, sub = '', right = '') => `${demoBanner()}<div class="page-head"><div class="grow">${sub ? `<div class="sub">${sub}</div>` : ''}<h1>${title}</h1></div>${right}</div>`;
const skeleton = () => `<div class="sk" style="height:220px;border-radius:22px"></div><div class="sk" style="height:70px;margin-top:16px"></div><div class="sk" style="height:260px;margin-top:16px;border-radius:22px"></div>`;

// ------------------------------------------------------------------ auth & onboarding
function renderAuth() {
  applyTheme();
  const provs = AUTH_PROVIDERS.filter(p => PROVIDERS[p]);
  $('#app').innerHTML = `<div class="auth"><span class="brand-mark">₹</span><h1>${APP_NAME}</h1><p class="muted">Your family's money, in one calm place.</p>
    <div class="card">
      ${isDemo ? `<div class="note" style="margin:0 0 6px">${icon('info-circle', 18)}<span>Demo: any button signs you in as <b>me@demo</b>. Try <b>wife@demo</b> with email to see her view.</span></div>` : ''}
      ${provs.map(p => `<button class="btn block oauth" data-oauth="${p}">${PROVIDERS[p].logo}<span>Continue with ${PROVIDERS[p].l}</span></button>`).join('')}
      ${provs.length ? '<div class="or">or use email</div>' : ''}
      <label class="field"><span>Email</span><input id="em" type="email" autocomplete="email" value="${isDemo ? 'me@demo' : ''}"></label>
      <label class="field"><span>Password</span><input id="pw" type="password" autocomplete="current-password" minlength="8" placeholder="At least 8 characters"></label>
      <button class="btn primary block" id="in" style="margin-top:18px">Sign in</button>
      <button class="btn ghost block" id="up" style="margin-top:6px">New here? Create account</button>
      <p class="small muted" id="msg" style="margin-top:10px"></p>
      ${provs.length ? `<p class="tiny muted" style="margin-top:6px">Microsoft covers Outlook and Hotmail addresses. Signing in with Google or Microsoft using the same email as an existing Tesoro login opens that same account — no duplicate.</p>` : ''}
    </div></div>`;
  $$('[data-oauth]').forEach(b => b.onclick = async () => { b.disabled = true; await guard(() => api.oauth(b.dataset.oauth)); b.disabled = false; });
  const go2 = async create => {
    const email = $('#em').value.trim(), pw = $('#pw').value;
    if (!email || (!isDemo && pw.length < 8)) return toast('Enter email and a password of at least 8 characters', true);
    const res = await guard(() => (create ? api.signUp(email, pw) : api.signIn(email, pw)));
    if (res?.needsConfirm) $('#msg').textContent = 'Check your inbox and confirm your email, then sign in.';
  };
  $('#in').onclick = () => go2(false);
  $('#up').onclick = () => go2(true);
  $('#pw').onkeydown = e => { if (e.key === 'Enter') go2(false); };
}
function renderOnboard() {
  $('#app').innerHTML = `<div class="auth"><span class="brand-mark">₹</span><h1>Set up your household</h1><p class="muted">One person creates it; the other joins with the invite code.</p>
    <div class="card">
      <label class="field"><span>Your name (shown to your family)</span><input id="dn" placeholder="e.g. Rahul"></label>
      <label class="field"><span>New household name</span><input id="hn" placeholder="e.g. Our home"></label>
      <button class="btn primary block" id="create" style="margin-top:16px">Create household</button>
      <div class="or">or join one</div>
      <label class="field"><span>Invite code</span><input id="code" placeholder="8-character code" autocapitalize="off"></label>
      <button class="btn block" id="join" style="margin-top:12px">Join household</button>
      <button class="btn ghost block" id="out" style="margin-top:8px">Sign out</button>
    </div></div>`;
  const name = () => { const v = $('#dn').value.trim(); if (!v) toast('Enter your name first', true); return v; };
  $('#create').onclick = async () => { const n = name(); if (!n) return; if (await guard(() => api.rpc('create_household', { p_name: $('#hn').value.trim() || 'Our home', p_display_name: n }))) afterAuth(); };
  $('#join').onclick = async () => { const n = name(); if (!n) return; if (await guard(() => api.rpc('join_household', { p_code: $('#code').value.trim(), p_display_name: n }))) afterAuth(); };
  $('#out').onclick = () => api.signOut();
}

// ------------------------------------------------------------------ shared controls
// ------------------------------------------------------------------ PERIOD CONTROLS (month · quarter · half · FY · year · all)
const todayIso = () => isoDate(new Date());
const curRange = () => periodRange(S.period, S.month, { today: todayIso(), firstMonth: S.firstMonth });
function controls({ scope = true } = {}) {
  const r = curRange();
  return `<div class="toolbar">${periodSwitcher({ types: PERIOD_TYPES, current: S.period, label: r.label, canStep: S.period !== 'all' })}${scope ? scopeSwitch({ current: S.scope }) : ''}</div>`;
}
function wireControls(main, rerender) {
  $$('[data-step]', main).forEach(b => b.onclick = () => { S.month = stepAnchor(S.period, S.month, +b.dataset.step); rerender(); });
  $$('[data-period]', main).forEach(b => b.onclick = () => { S.period = b.dataset.period; store('period', S.period); rerender(); });
  $$('[data-scope]', main).forEach(b => b.onclick = () => { S.scope = b.dataset.scope; store('scope', S.scope); rerender(); });
}
const catsById = () => Object.fromEntries(S.categories.map(c => [c.id, c]));
const acctsById = () => Object.fromEntries(S.accounts.map(a => [a.id, a]));

/** What statements are loaded, per account, for the completeness note (tracking starts at each account's first statement). */
async function loadCoverage() {
  if (S.coverage && Date.now() - S.coverage.at < 60000) return S.coverage.list;
  const batches = (await api.select('import_batches', { eq: { owner_id: me() } }).catch(() => [])).filter(b => b.period_from && b.period_to && b.account_id);
  const list = [];
  for (const a of S.accounts.filter(a => a.owner_id === me() && (a.type === 'bank' || a.type === 'credit_card'))) {
    const bs = batches.filter(b => b.account_id === a.id).sort((x, y) => (x.period_from < y.period_from ? -1 : 1));
    if (!bs.length) continue;
    list.push({ sourceId: a.id, name: `${a.name}${a.last4 && !a.name.includes(a.last4) ? ' ··' + a.last4 : ''}`, type: a.type, ranges: bs.map(b => ({ from: b.period_from, to: b.period_to })), statements: bs.map(b => b.period_to), firstLoaded: bs[0].period_from, closed: a.closed_on || null });
  }
  S.coverage = { at: Date.now(), list };
  return list;
}

const srcName = (k, A) => k.startsWith('mode:') ? modeOf(k.slice(5)).l : sourceLabel(k, A);
// "Paid from" for display: same-named sources merged, modes in plain words, top five + "Other".
function paidFrom(bySource) {
  const by = {};
  for (const x of bySource) {
    if (!(x.amount > 0)) continue;
    const label = x.sourceKey.startsWith('mode:') ? modeOf(x.sourceKey.slice(5)).l : x.label;
    by[label] = (by[label] || 0) + x.amount;
  }
  const list = Object.entries(by).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }));
  const rest = list.slice(5).reduce((a, x) => a + x.value, 0);
  return [...list.slice(0, 5), ...(rest > 0 ? [{ label: 'Other', value: rest, color: '--s-neutral' }] : [])];
}

// ------------------------------------------------------------------ HOME (one hero number, one job: how am I doing this period?)
async function screenHome(main) {
  killCharts();
  const header = head(esc(S.displayName || 'Hello'), greeting(), `<button class="icon-btn" data-go="search" aria-label="Search everything">${icon('search', 20)}</button><button class="icon-btn bell" data-go="alerts" aria-label="Inbox">${icon('bell', 20)}<span class="nbadge hidden" data-badge></span></button><button class="avatar" aria-label="Settings" data-go="more">${esc(initials(S.displayName))}</button>`);
  main.innerHTML = header + controls() + uiSkeleton('hero') + uiSkeleton('chart');
  wireControls(main, () => screenHome(main));
  const [rows, coverage] = await Promise.all([guard(txWindow), guard(loadCoverage)]);
  if (!rows) return;
  const all = scoped(rows), C = catsById(), A = acctsById(), today = todayIso();
  const R = curRange(), cmp = comparisonRange(R, { today });
  const sm = summarize(all, C, A, R), prev = cmp ? summarize(all, C, A, cmp) : null;
  const delta = prev && prev.netSpent ? ((sm.netSpent - prev.netSpent) / prev.netSpent) * 100 : null;
  const comp = completeness(R, coverage || [], { today });
  // running total: by day within a month, by month for longer periods
  const byDay = R.type === 'month';
  const keys = rr => byDay ? Array.from({ length: rr.totalDays }, (_, i) => addDays(rr.from, i)) : rr.months;
  const spendIn = (list, k) => summarize(list.filter(t => byDay ? t.txn_date === k : t.txn_date.startsWith(k)), C, A, { inRange: () => true }).netSpent;
  const runCum = (rr, stop) => { let run = 0; return keys(rr).filter(k => !stop || k <= stop).map(k => (run += spendIn(all, k))); };
  const curThis = runCum(R, byDay ? today : today.slice(0, 7)), curPrev = cmp ? runCum(cmp.range) : [];
  // bars: the period's months (or the 12 months up to it); all time grouped by financial year
  let groups;
  if (R.type === 'all' && R.months.length > 24) { const ys = [...new Set(R.months.map(m => fyOf(m)))]; groups = ys.map(y => ({ key: fyLabel(y), label: fyLabel(y).replace('FY ', ''), test: d => d >= `${y}-04-01` && d <= `${y + 1}-03-31` })); }
  else { const ms = R.months.length >= 3 ? R.months : monthsBetween(addMonths(R.b, -11), R.b); groups = ms.map(m => ({ key: m, label: mLabel(m, true) + (ms.length > 12 ? ' ' + m.slice(2, 4) : ''), test: d => d.startsWith(m) })); }
  const bars = byPeriod(all, C, groups);
  // needs-you strip: one line, only what is waiting
  const toReview = rows.filter(t => t.needs_review && t.owner_id === me()).length;
  const needs = [S.openAlerts && { n: S.openAlerts, t: S.openAlerts === 1 ? 'question in your Inbox' : 'questions in your Inbox', go: 'alerts', tone: 'question' },
    toReview && { n: toReview, t: 'to categorise', go: 'review', tone: 'warn' },
    !comp.complete && { n: comp.notes.length, t: comp.notes.length === 1 ? 'statement gap in this period' : 'statement gaps in this period', go: 'statements', tone: 'bad' }].filter(Boolean);
  const uncSpent = sm.byCategory.filter(c => !c.categoryId || cat(c.categoryId)?.name === 'Uncategorised').reduce((a, c) => a + c.net, 0);
  const top = sm.byCategory.filter(c => c.net > 0).slice(0, 6);
  const other = sm.byCategory.filter(c => c.net > 0).slice(6).reduce((a, c) => a + c.net, 0);
  const prevName = cmp?.label || '';
  main.innerHTML = header + controls() + `
    ${needs.length ? `<div class="needs">${needs.map(x => `<button class="need tone-${x.tone}" data-go="${x.go}"><span class="need-n num">${x.n}</span><span>${esc(x.t)}</span>${icon('chevron-right', 16)}</button>`).join('')}</div>` : ''}
    <div class="cols"><div>
      ${heroCard({ label: `Spent · ${R.label}${R.isRunning && R.type !== 'all' ? ` · to date (${R.elapsedDays} of ${R.totalDays} days)` : ''}`, value: sm.netSpent,
        delta: delta == null ? null : { pct: delta, up: delta > 0, label: prevName },
        note: [uncSpent >= 1 ? `Includes ${money(uncSpent)} not yet categorised — some may be transfers or card bills. Answer in Review.` : '', comp.complete ? '' : `Incomplete · ${comp.notes[0].text}${comp.notes.length > 1 ? ` (+${comp.notes.length - 1} more)` : ''}`].filter(Boolean).join(' · '),
        chartId: 'c-spark',
        statsHtml: [statTile({ label: 'Money in', value: sm.income }), statTile({ label: 'Invested', value: sm.invested }), statTile({ label: 'Left over', value: sm.leftOver, sub: sm.income <= 0 ? 'no money in yet' : sm.leftOver >= 0 ? `${Math.round(sm.savingsRate * 100)}% of money in` : 'spent more than came in', tone: sm.leftOver >= 0 ? 'good' : 'bad' })].join('') })}
      <div class="card"><div class="card-head"><h2>${R.type === 'all' && groups.length && !/^\d{4}-/.test(groups[0].key) ? 'Year by year' : R.months.length >= 3 ? 'Month by month' : 'Last 12 months'}</h2><div class="key"><span><i style="background:var(--s1)"></i>Spent</span><span><i style="background:var(--s2)"></i>Money in</span></div></div>
        <div class="chart-box tall"><canvas id="c-trend" role="img" aria-label="Spent and money in by period"></canvas></div></div>
    </div><div>
      <div class="card"><div class="card-head"><h2>Where it went</h2><button class="link" data-go="txns">All ${icon('chevron-right', 15)}</button></div>
        ${top.length ? barList([...top.map(c => ({ label: C[c.categoryId]?.name || 'Uncategorised', value: c.net, sub: `${Math.round(c.net / sm.netSpent * 100)}% of spending`, attrs: { 'data-cat': c.categoryId || '' } })), ...(other > 0 ? [{ label: 'Everything else', value: other }] : [])])
          : emptyState({ iconHtml: icon('receipt-2', 24), title: 'No spending in this period', text: 'Add an expense with + or bring in a statement from the Statements screen.' })}
      </div>
      ${sm.bySource.length ? `<div class="card"><div class="card-head"><h2>Paid from</h2><span class="tiny muted">card purchases count on the card</span></div>${stackedBar(paidFrom(sm.bySource))}
        ${sm.cash.unaccounted > 0 ? `<p class="tiny muted" style="margin:10px 0 0">${money(sm.cash.unaccounted)} of cash withdrawn isn't explained yet — add cash expenses with + so it shows where it went.</p>` : ''}</div>` : ''}
      <div class="card"><div class="card-head"><h2>Recent</h2><button class="link" data-go="txns">See all ${icon('chevron-right', 15)}</button></div>
        ${all.filter(t => R.inRange(t.txn_date)).length ? `<div class="list">${all.filter(t => R.inRange(t.txn_date)).slice(0, 5).map(txRow).join('')}</div>` : '<p class="small muted">Nothing in this period yet.</p>'}
      </div>
    </div></div>`;
  wireControls(main, () => screenHome(main));
  wireTxRows(main, rows);
  $$('[data-go]', main).forEach(b => b.onclick = () => go(b.dataset.go));
  $$('[data-cat]', main).forEach(el => el.onclick = () => { S.txFilter = { ...S.txFilter, q: '', cat: el.dataset.cat, mode: '', src: '' }; go('txns'); });
  chartTheme(window.Chart);
  const [s1, s2] = seriesColors();
  chart('c-spark', { type: 'line', data: { labels: keys(cmp && curPrev.length > curThis.length ? cmp.range : R).map((_, i) => i + 1), datasets: [
      { data: curThis, borderColor: s1, borderWidth: 2.5, tension: .3, pointRadius: 0, fill: false },
      { data: curPrev, borderColor: cssVar('--muted'), borderWidth: 1.5, borderDash: [4, 4], tension: .3, pointRadius: 0, fill: false }] },
    options: { interaction: { intersect: false, mode: 'index' }, scales: { x: { display: false }, y: { display: false, beginAtZero: true } },
      plugins: { tooltip: { callbacks: { title: c => byDay ? `Day ${c[0].label}` : `Month ${c[0].label}`, label: c => `${c.datasetIndex ? prevName.replace(/^vs /, '') : 'This period'}: ${money(c.raw)}` } } } } });
  chart('c-trend', { type: 'bar', data: { labels: groups.map(g => g.label), datasets: [
      { label: 'Spent', data: bars.map(b => b.netSpent), backgroundColor: s1, borderRadius: 6, maxBarThickness: 18 },
      { label: 'Money in', data: bars.map(b => b.income), backgroundColor: s2, borderRadius: 6, maxBarThickness: 18 }] },
    options: { interaction: { intersect: false, mode: 'index' }, plugins: { tooltip: { callbacks: { label: c => `${c.dataset.label}: ${money(c.raw)}` } } },
      scales: { y: { beginAtZero: true, ticks: { callback: v => money(v, { compact: true }), maxTicksLimit: 5 }, border: { display: false } }, x: { grid: { display: false }, border: { display: false } } } } });
}

function findRecurring(rows) {
  const groups = {};
  rows.forEach(t => {
    const key = (t.merchant || t.description || '').toLowerCase().replace(/[0-9]+/g, '').replace(/\s+/g, ' ').trim();
    if (key) (groups[key] ||= []).push(t);
  });
  const out = [];
  for (const list of Object.values(groups)) {
    const months = new Set(list.map(t => t.txn_date.slice(0, 7)));
    if (months.size < 3) continue;
    const perMonth = [...months].map(m => Math.max(...list.filter(t => t.txn_date.startsWith(m)).map(t => +t.amount)));
    const sorted = [...perMonth].sort((a, b) => a - b);
    const med = sorted[Math.floor(sorted.length / 2)];
    if (perMonth.filter(a => Math.abs(a - med) <= med * 0.15).length / perMonth.length < 0.7) continue;
    const last = list.reduce((a, b) => (a.txn_date > b.txn_date ? a : b));
    out.push({ name: last.merchant || last.description, months: months.size, amount: med, mode: last.payment_mode });
  }
  return out.sort((a, b) => b.amount - a.amount).slice(0, 10);
}

// ------------------------------------------------------------------ transaction row
function txRow(t) {
  const c = cat(t.category_id);
  const who = t.owner_id !== me() ? `<span class="badge">${esc(memberName(t.owner_id))}</span>` : '';
  const rv = t.needs_review ? `<span class="badge" style="background:color-mix(in srgb, var(--warn) 18%, transparent);color:var(--warn)">Review</span>` : '';
  return `<div class="row" data-tx="${t.id}">${catTile(c)}
    <div class="mid"><span class="t1">${esc(t.merchant || t.description || c?.name || 'Expense')}</span>
    <span class="t2">${icon(modeOf(t.payment_mode).i, 13)}${esc(modeOf(t.payment_mode).l)} · ${esc(c?.name || 'Uncategorised')} ${t.split_of ? '<span class="badge">Part of a split</span>' : ''}${who}${rv}${icon(t.visibility === 'shared' ? 'users' : 'lock', 12)}</span>${tagsOf(t).length ? `<span class="tags">${tagChips(tagsOf(t))}</span>` : ''}</div>
    <div class="amt ${t.direction === 'credit' ? 'credit' : ''}">${t.direction === 'credit' ? '+' : '−'}${fmt(t.amount)}</div></div>`;
}
function wireTxRows(root, rows) {
  $$('[data-tx]', root).forEach(el => el.onclick = async () => {
    const t = rows.find(x => x.id === el.dataset.tx);
    if (t?.split_of) {   // a part is changed only through its split, so the parts always add up to the payment
      const parent = rows.find(x => x.id === t.split_of) || (await guard(() => api.select('transactions', { eq: { id: t.split_of } })))?.[0];
      return parent ? splitSheet(parent) : toast('The payment this part belongs to was not found', true);
    }
    txnSheet(t);
  });
}

// ------------------------------------------------------------------ EXPENSES
async function screenTxns(main) {
  const header = head('Spending', 'Where did the money go?', `<button class="icon-btn" data-go="search" aria-label="Search everything">${icon('search', 20)}</button><button class="icon-btn" data-voice aria-label="Add by voice">${icon('microphone', 20)}</button><button class="icon-btn" data-go="import" aria-label="Import statement">${icon('file-upload', 20)}</button>`);
  main.innerHTML = header + controls() + skeleton();
  wireControls(main, () => screenTxns(main));
  const rows = await guard(txWindow);
  if (!rows) return;
  const f = S.txFilter; f.src ??= '';
  const Rg = curRange(), C = catsById(), A = acctsById(), cmp = comparisonRange(Rg, { today: todayIso() });
  const monthRows = scoped(rows).filter(t => Rg.inRange(t.txn_date));
  const sm = summarize(scoped(rows), C, A, Rg), prevSm = cmp ? summarize(scoped(rows), C, A, cmp) : null;
  const prevBy = Object.fromEntries((prevSm?.byCategory || []).map(c => [c.categoryId, c.net]));
  const srcKeys = [...new Set(monthRows.map(sourceKey))];
  const positive = sm.byCategory.filter(c => c.net > 0), restNet = sm.netSpent - positive.slice(0, 8).reduce((a, c) => a + c.net, 0);
  const catCards = positive.slice(0, 8).map(c => {
    const p = prevBy[c.categoryId], ch = p ? Math.round((c.net - p) / p * 100) : null;
    const by = Object.entries(sm.byCategorySource[c.categoryId] || {}).filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1]);
    const chg = ch == null || ch === 0 ? '' : `${ch > 0 ? '▲' : '▼'} ${Math.abs(ch)}% vs ${cmp.range.shortLabel} · `;
    return { label: C[c.categoryId]?.name || 'Uncategorised', value: c.net, sub: `${chg}${by.slice(0, 3).map(([k, v]) => `${srcName(k, A)} ${money(v, { compact: true })}`).join(' · ')}${by.length > 3 ? ' · …' : ''}`, attrs: { 'data-fc2': c.categoryId || '' } };
  });
  if (positive.length > 8 || Math.abs(restNet) >= 1) catCards.push({ label: positive.length > 8 ? `Everything else${sm.refunds ? ' (after refunds)' : ''}` : 'Refunds', value: restNet, sub: positive.length > 8 ? `${positive.length - 8} more categories` : 'money back on earlier spending' });
  const monthBudgets = Rg.type === 'month' ? S.budgets : [];
  const uncId = S.categories.find(c => c.name === 'Uncategorised')?.id;
  const catCounts = {};
  monthRows.forEach(t => { const k = t.category_id || uncId; catCounts[k] = (catCounts[k] || 0) + 1; });
  const catChips = Object.entries(catCounts).sort((a, b) => b[1] - a[1]);
  const modeCounts = {};
  monthRows.forEach(t => { modeCounts[t.payment_mode] = (modeCounts[t.payment_mode] || 0) + 1; });
  const monthTags = [...new Set(monthRows.flatMap(tagsOf))].sort();

  main.innerHTML = header + controls() + `
    ${catCards.length ? `<div class="card"><div class="card-head"><h2>By category</h2><span class="tiny muted">with what paid for it</span></div>${barList(catCards)}</div>` : ''}
    ${monthBudgets.length ? `<div class="card"><div class="card-head"><h2>Budgets this month</h2></div>${barList(monthBudgets.map(b => { const spent = b.category_id ? (sm.byCategory.find(c => c.categoryId === b.category_id)?.net ?? 0) : sm.netSpent; return { label: b.category_id ? cat(b.category_id)?.name || '—' : 'Overall', value: spent, pct: Math.min(100, spent / b.monthly_amount * 100), sub: `${money(spent, { compact: true })} of ${money(b.monthly_amount, { compact: true })}` }; }))}</div>` : ''}
    <div class="search" style="margin-top:6px">${icon('search', 18)}<input id="q" type="search" placeholder="Search merchant, note, amount or #tag" value="${esc(f.q)}"></div>
    <div class="chips" style="margin-top:12px">
      <button class="chip ${!f.cat ? 'on' : ''}" data-fc="">All <span class="count">${monthRows.length}</span></button>
      ${monthRows.some(t => t.needs_review) ? `<button class="chip ${f.cat === '__review' ? 'on' : ''}" data-fc="__review">${icon('help-circle', 14)}Needs review <span class="count">${monthRows.filter(t => t.needs_review).length}</span></button>` : ''}
      ${catChips.map(([k, n]) => `<button class="chip ${f.cat === k ? 'on' : ''}" data-fc="${k}">${esc(cat(k)?.name || 'Uncategorised')} <span class="count">${n}</span></button>`).join('')}
    </div>
    ${srcKeys.length > 1 ? `<div class="chips"><button class="chip ${!f.src ? 'on' : ''}" data-fs="">Paid from: any</button>${srcKeys.map(k => `<button class="chip ${f.src === k ? 'on' : ''}" data-fs="${esc(k)}">${esc(srcName(k, A))}</button>`).join('')}</div>` : ''}
    ${monthTags.length ? `<div class="chips">${monthTags.map(t => `<button class="chip ${f.tag === t ? 'on' : ''}" data-ft="${esc(t)}">#${esc(t)}</button>`).join('')}</div>` : ''}
    <div id="tx-list"></div>`;
  wireControls(main, () => screenTxns(main));
  $$('[data-go]', main).forEach(b => b.onclick = () => go(b.dataset.go));
  $$('[data-voice]', main).forEach(b => b.onclick = () => voiceSheet());
  const draw = () => {
    const q = f.q.toLowerCase();
    const list = monthRows
      .filter(t => !f.cat || (f.cat === '__review' ? t.needs_review : (t.category_id || uncId) === f.cat))
      .filter(t => !f.mode || t.payment_mode === f.mode)
      .filter(t => !f.src || sourceKey(t) === f.src)
      .filter(t => !f.tag || tagsOf(t).includes(f.tag))
      .filter(t => !q || (q.startsWith('#') ? tagsOf(t).some(x => x.startsWith(normTag(q))) : [t.merchant, t.description, t.notes, cat(t.category_id)?.name, String(t.amount), ...tagsOf(t).map(x => '#' + x)].some(x => String(x || '').toLowerCase().includes(q))));
    const byDay = {};
    list.forEach(t => (byDay[t.txn_date] ||= []).push(t));
    const days = Object.keys(byDay).sort().reverse();
    const lsm = summarize(list, C, A, Rg);
    $('#tx-list').innerHTML = `<div class="summary-strip"><div><span>Spent</span><b>${fmtShort(lsm.netSpent)}</b></div><div><span>Money in</span><b class="good">${fmtShort(lsm.income)}</b></div><div><span>Entries</span><b>${list.length}</b></div></div>` +
      (list.length ? days.map(d => `<div class="day-head"><span>${dLabel(d)}</span><span class="num">${fmt(sum(byDay[d].filter(isSpend)))}</span></div><div class="list">${byDay[d].map(txRow).join('')}</div>`).join('')
        : `<div class="card empty"><span class="tile">${icon('search', 26)}</span><h2>Nothing here</h2><p class="small">No transactions match these filters.</p></div>`);
    wireTxRows($('#tx-list'), rows);
  };
  $('#q').oninput = e => { f.q = e.target.value; draw(); };
  $$('[data-fc]', main).forEach(b => b.onclick = () => { f.cat = b.dataset.fc; $$('[data-fc]', main).forEach(x => x.classList.toggle('on', x === b)); draw(); });
  $$('[data-ft]', main).forEach(b => b.onclick = () => { f.tag = f.tag === b.dataset.ft ? '' : b.dataset.ft; $$('[data-ft]', main).forEach(x => x.classList.toggle('on', x.dataset.ft === f.tag)); draw(); });
  $$('[data-fs]', main).forEach(b => b.onclick = () => { f.src = b.dataset.fs; $$('[data-fs]', main).forEach(x => x.classList.toggle('on', x === b)); draw(); });
  $$('[data-fc2]', main).forEach(b => b.onclick = () => { f.cat = b.dataset.fc2; $$('[data-fc]', main).forEach(x => x.classList.toggle('on', x.dataset.fc === f.cat)); draw(); $('#tx-list').scrollIntoView({ behavior: 'smooth' }); });
  $$('[data-fm]', main).forEach(b => b.onclick = () => { f.mode = b.dataset.fm; $$('[data-fm]', main).forEach(x => x.classList.toggle('on', x === b)); draw(); });
  draw();
}

// ------------------------------------------------------------------ add / edit expense
function txnSheet(t, prefill = null) {
  const isNew = !t;
  const owner = isNew || t.owner_id === me();
  const uncId = S.categories.find(c => c.name === 'Uncategorised')?.id;
  const base = { txn_date: today(), direction: 'debit', payment_mode: store('lastMode') || 'cash', visibility: store('lastVis') || 'private', category_id: null, account_id: S.accounts.find(a => a.owner_id === me() && a.type === 'cash')?.id };
  const d = t || { ...base, ...(prefill || {}) };
  if (prefill && prefill.payment_mode !== 'cash') d.account_id = null;
  const myAccounts = S.accounts.filter(a => a.owner_id === me() || a.id === d.account_id);
  // most-used categories first
  const usage = {};
  (S.txCache?.rows || []).forEach(r => { usage[r.category_id] = (usage[r.category_id] || 0) + 1; });
  const cats = S.categories.filter(c => c.id !== uncId).sort((a, b) => (usage[b.id] || 0) - (usage[a.id] || 0) || a.sort_order - b.sort_order);
  let showAll = false;
  let selCat = d.category_id;
  const catGrid = () => {
    let list = showAll ? cats : cats.slice(0, 11);
    if (selCat && !list.some(c => c.id === selCat) && cat(selCat)) list = [cat(selCat), ...list.slice(0, 10)];
    return list.map(c => `<button type="button" data-cat="${c.id}" class="${c.id === selCat ? 'on' : ''}">${catTile(c, 'sm')}<span>${esc(c.name.split(/ [&/] /)[0])}</span></button>`).join('')
      + (showAll ? '' : `<button type="button" data-more>${tile('category', '--c-gray', 'sm')}<span>More</span></button>`);
  };
  const heard = prefill?.heard ? `<div class="note" style="margin:0 0 12px">${icon('microphone', 18)}<span>“${esc(prefill.heard)}”${prefill.missing?.length ? `<br><b>Please check: ${esc(prefill.missing.join(', '))}</b>` : '<br>Check and tap Add.'}</span></div>` : '';
  openSheet(isNew ? 'New expense' : 'Edit transaction', `${heard}
    ${isNew && !prefill ? `<button type="button" class="chip" data-say style="margin:0 0 12px">${icon('microphone', 15)}Say it instead</button>` : ''}
    <div class="seg full"><button data-dir="debit" class="${d.direction === 'debit' ? 'on' : ''}">Money out</button><button data-dir="credit" class="${d.direction === 'credit' ? 'on' : ''}">Money in</button></div>
    <div class="amount-wrap"><span>₹</span><input id="amt" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0" value="${d.amount ?? ''}" aria-label="Amount"></div>
    <input id="mer" placeholder="What was it for? e.g. Vegetables, Swiggy" value="${esc(d.merchant || d.description || '')}" aria-label="Description">
    <div class="field-label">Category</div>
    <div class="cat-grid" id="cats">${catGrid()}</div>
    <div class="field-label">Paid with</div>
    <div class="mode-row">${MODES.map(m => `<button type="button" data-mode="${m.v}" class="${d.payment_mode === m.v ? 'on' : ''}">${icon(m.i, 16)}${m.l}</button>`).join('')}</div>
    <div class="field-label">Date</div>
    <div class="date-row"><button type="button" class="chip" data-day="${today()}">Today</button><button type="button" class="chip" data-day="${yesterday()}">Yesterday</button><input id="dt" type="date" value="${d.txn_date}" aria-label="Date"></div>
    <label class="field"><span>Account</span><select id="acc"><option value="">Not linked</option>${myAccounts.map(a => `<option value="${a.id}" ${a.id === d.account_id ? 'selected' : ''}>${esc(a.name)}${a.owner_id !== me() ? ' (' + esc(memberName(a.owner_id)) + ')' : ''}</option>`).join('')}</select></label>
    <div class="switch-row">${icon('users', 20)}<div class="grow"><b>Share with family</b><small>${owner ? 'Off = only you can see it' : `Added by ${esc(memberName(t.owner_id))} · shared`}</small></div>
      <label class="switch"><input type="checkbox" id="vis" ${d.visibility === 'shared' ? 'checked' : ''} ${owner ? '' : 'disabled'} aria-label="Share with family"><i></i></label></div>
    ${S.familyMembers?.length ? `<label class="field"><span>For whom <small class="muted">(optional)</small></span><select id="who"><option value="">Everyone / not specific</option>${S.familyMembers.map(m => `<option value="${m.id}" ${m.id === (d.member_id || '') ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>` : ''}
    <label class="field"><span>Notes</span><input id="notes" value="${esc(d.notes || '')}" placeholder="Optional"></label>
    ${tagField()}
    ${t?.needs_review ? `<div class="note" style="margin-top:14px">${icon('help-circle', 18)}<span>${esc(t.review_reason || 'Tesoro wasn\'t sure about this one.')} Saving marks it as reviewed.</span></div>` : ''}
    ${t?.source === 'import' && t.description ? `<p class="tiny muted" style="margin-top:8px">Statement text: ${esc(t.description)}</p>` : ''}
    ${!isNew && !t.split_of && owner && S.hasSplit ? `<button type="button" class="btn sm" id="split" style="margin-top:10px">${icon('category', 15)}${S.splitParents?.has(t.id) ? 'Edit split' : 'Split across categories'}</button>` : ''}
    <label class="check"><input type="checkbox" id="remember" ${!isNew && t.source === 'import' && !isPerson(t) ? 'checked' : ''}><span>Use this category for future ${t?.direction === 'credit' ? 'money from' : 'payments to'} “<b id="rem-name">${esc(t?.description ? payeeKey(t.description, d.merchant) : (d.merchant || '…'))}</b>”${isPerson(t) ? ' <small class="muted">(a person — tick only if it is always for the same thing)</small>' : ''}</span></label>
    <label class="check"><input type="checkbox" id="remember-tags"><span>Also add these tags to their future transactions <small class="muted">(leave off for one-off tags like a trip)</small></span></label>
    <div class="sheet-foot">
      ${!isNew && owner ? `<button class="btn danger" id="del" aria-label="Delete">${icon('trash', 18)}</button>` : ''}
      <button class="btn primary" id="save">${isNew ? 'Add expense' : 'Save changes'}</button>
    </div>`, sheet => {
    let dir = d.direction, mode = d.payment_mode;
    const syncDays = () => $$('[data-day]', sheet).forEach(b => b.classList.toggle('on', b.dataset.day === $('#dt', sheet).value));
    const wireCats = () => {
      $$('[data-cat]', sheet).forEach(b => b.onclick = () => { selCat = b.dataset.cat; haptic(); $$('[data-cat]', sheet).forEach(x => x.classList.toggle('on', x === b)); });
      $('[data-more]', sheet)?.addEventListener('click', () => { showAll = true; $('#cats', sheet).innerHTML = catGrid(); wireCats(); });
    };
    wireCats(); syncDays();
    const getTags = tagEditor(sheet, tagsOf(d));
    $('[data-say]', sheet)?.addEventListener('click', () => voiceSheet());
    const locked = !isNew && (t.source === 'import' || S.splitParents?.has(t.id));
    if (locked) {
      ['#amt', '#dt'].forEach(q => { const el = $(q, sheet); if (el) { el.readOnly = true; el.title = 'From the statement — fixed so it keeps matching the bank'; } });
      $$('[data-dir],[data-day]', sheet).forEach(b => { b.disabled = true; });
      $('#amt', sheet)?.closest('.amount-wrap')?.insertAdjacentHTML('afterend', `<p class="tiny muted" style="text-align:center;margin:-6px 0 10px">${S.splitParents?.has(t.id) ? 'This payment is split — change the parts with “Edit split”.' : 'Amount, date and direction come from the statement, so they stay fixed.'}</p>`);
    }
    $$('[data-dir]', sheet).forEach(b => b.onclick = () => { if (locked) return; dir = b.dataset.dir; $$('[data-dir]', sheet).forEach(x => x.classList.toggle('on', x === b)); });
    $$('[data-mode]', sheet).forEach(b => b.onclick = () => { mode = b.dataset.mode; $$('[data-mode]', sheet).forEach(x => x.classList.toggle('on', x === b)); });
    $$('[data-day]', sheet).forEach(b => b.onclick = () => { $('#dt', sheet).value = b.dataset.day; syncDays(); });
    $('#dt', sheet).onchange = syncDays;
    $('#mer', sheet).oninput = e => { if (!t?.description) $('#rem-name', sheet).textContent = e.target.value || '…'; };
    $('#acc', sheet).onchange = e => { const a = acct(e.target.value); if (a?.type === 'credit_card') { mode = 'credit_card'; $$('[data-mode]', sheet).forEach(x => x.classList.toggle('on', x.dataset.mode === mode)); } };
    if (isNew && !prefill) setTimeout(() => $('#amt', sheet).focus(), 60);
    $('#save', sheet).onclick = async () => {
      const amount = parseFloat($('#amt', sheet).value);
      const merchant = $('#mer', sheet).value.trim();
      if (!(amount > 0)) return toast('Enter an amount', true);
      if (!$('#dt', sheet).value) return toast('Pick a date', true);
      const categoryId = selCat || uncId || null;
      const row = { amount: locked ? t.amount : Math.round(amount * 100) / 100, direction: locked ? t.direction : dir, merchant, txn_date: locked ? t.txn_date : $('#dt', sheet).value, category_id: categoryId, payment_mode: mode, account_id: $('#acc', sheet).value || null, notes: $('#notes', sheet).value.trim() || null };
      row.tags = getTags();
      if ($('#who', sheet)) row.member_id = $('#who', sheet).value || null;
      if (owner) row.visibility = $('#vis', sheet).checked ? 'shared' : 'private';
      if (t?.needs_review) { row.needs_review = false; row.review_reason = null; }
      if (isNew) row.description = merchant;
      const ok = await guard(async () => {
        if (isNew) await api.insert('transactions', [{ ...row, household_id: S.householdId, owner_id: me(), source: 'manual' }]);
        else await api.update('transactions', t.id, row);
        const key = t?.description ? payeeKey(t.description, merchant) : merchant;
        if ($('#remember', sheet).checked && key && categoryId && categoryId !== uncId) await saveRule(key, categoryId, { tags: $('#remember-tags', sheet).checked ? (row.tags || []) : [], direction: dir });
        return true;
      }, isNew ? 'Expense added' : 'Saved');
      if (!ok) return;
      if (owner) store('lastVis', row.visibility);
      store('lastMode', mode);
      invalidate(); closeSheet(); render();
    };
    $('#split', sheet)?.addEventListener('click', () => splitSheet(t));
    if (!isNew && owner) twoTap($('#del', sheet), 'Tap again', async () => {
      if (await guard(async () => { for (const pt of await api.select('transactions', { eq: { split_of: t.id } }).catch(() => [])) await api.remove('transactions', pt.id); return api.remove('transactions', t.id); }, 'Deleted') !== undefined) { invalidate(); closeSheet(); render(); }
    });
  });
}

// Split one payment (e.g. an Amazon order) into parts. The statement row stays untouched for reconciliation;
// its parts are what count in spending. Parts must add up to the original amount, to the paisa.
async function splitSheet(t) {
  const existing = (await guard(() => api.select('transactions', { eq: { split_of: t.id } }))) || [];
  const parts = existing.length ? existing.map(p => ({ category_id: p.category_id, amount: p.amount, note: p.merchant })) : [{ category_id: t.category_id, amount: t.amount, note: '' }, { category_id: '', amount: '', note: '' }];
  const catOpts = sel => `<option value="">Category…</option>${S.categories.filter(c => c.name !== 'Uncategorised').sort((a, b) => a.name.localeCompare(b.name)).map(c => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}`;
  const draw = () => `<p class="small muted" style="margin-top:0">${esc(t.merchant || t.description)} · ${fmt(t.amount)} on ${esc(dLabel(t.txn_date))}</p>
    <div id="parts">${parts.map((p, i) => `<div class="split-row" data-i="${i}"><select data-k="category_id">${catOpts(p.category_id)}</select><input data-k="amount" type="number" inputmode="decimal" step="0.01" min="0" placeholder="₹" value="${p.amount}"><input data-k="note" placeholder="What (optional)" value="${esc(p.note || '')}"><button type="button" class="btn sm" data-rm="${i}" aria-label="Remove part">${icon('x', 14)}</button></div>`).join('')}</div>
    <button type="button" class="btn sm" id="addpart">${icon('plus', 14)}Add a part</button>
    <p class="small" id="remain" style="margin:14px 0 0"></p>
    <div class="sheet-foot">${existing.length ? '<button class="btn danger" id="unsplit">Undo split</button>' : ''}<button class="btn primary" id="savesplit">Save split</button></div>`;
  openSheet('Split this payment', draw(), function wire(sheet) {
    const read = () => $$('.split-row', sheet).forEach(r => { const p = parts[+r.dataset.i]; $$('[data-k]', r).forEach(el => { p[el.dataset.k] = el.dataset.k === 'amount' ? el.value : el.value; }); });
    const remain = () => { read(); const left = Math.round((t.amount - parts.reduce((a, p) => a + (parseFloat(p.amount) || 0), 0)) * 100) / 100; $('#remain', sheet).innerHTML = left === 0 ? `<span style="color:var(--accent-ink)">${icon('circle-check', 14)} Parts add up to ${fmt(t.amount)}</span>` : `<span style="color:var(--bad)">${left > 0 ? fmt(left) + ' still to assign' : fmt(-left) + ' more than the payment'}</span>`; return left; };
    const redraw = () => { read(); closeSheet(); openSheet('Split this payment', draw(), wire); };
    $$('input,select', sheet).forEach(el => el.oninput = remain);
    remain();
    $('#addpart', sheet).onclick = () => { read(); parts.push({ category_id: '', amount: '', note: '' }); redraw(); };
    $$('[data-rm]', sheet).forEach(b => b.onclick = () => { read(); if (parts.length > 2) { parts.splice(+b.dataset.rm, 1); redraw(); } else toast('A split needs at least two parts', true); });
    $('#unsplit', sheet)?.addEventListener('click', async () => { if (await guard(async () => { for (const p of existing) await api.remove('transactions', p.id); return true; }, 'Split removed')) { S.splitParents?.delete(t.id); invalidate(); closeSheet(); render(); } });
    $('#savesplit', sheet).onclick = async () => {
      if (remain() !== 0) return toast('The parts must add up to the payment exactly', true);
      if (parts.some(p => !p.category_id || !(parseFloat(p.amount) > 0))) return toast('Give every part a category and an amount', true);
      const ok = await guard(async () => {
        // new parts first, then the old ones: a failure part-way never leaves the payment without parts
        await api.insert('transactions', parts.map(p => ({ household_id: t.household_id, owner_id: t.owner_id, account_id: t.account_id, txn_date: t.txn_date, direction: t.direction, payment_mode: t.payment_mode, visibility: t.visibility, amount: Math.round(parseFloat(p.amount) * 100) / 100, category_id: p.category_id, merchant: p.note || t.merchant, description: t.description, source: 'split', split_of: t.id, tags: t.tags || [] })));
        for (const p of existing) await api.remove('transactions', p.id);
        aEmit('applier', `Split ${fmt(t.amount)} into ${parts.length} parts`, { level: 'pass', detail: parts.map(p => `${cat(p.category_id)?.name} ${fmt(p.amount)}`).join(' · ') });
        return true;
      }, 'Split saved');
      if (ok) { S.splitParents?.add(t.id); invalidate(); closeSheet(); render(); }
    };
  });
}


// ------------------------------------------------------------------ FIRST-RUN SETUP (any household, three short steps)
function setupSheet() {
  const st = emptyOnboardingState();
  st.householdName = S.household?.name || '';
  st.members = [{ name: S.displayName || '', nicknames: '', relation: 'self' }];
  st.folderSupported = folderSupported();
  let step = 0, files = null;
  const steps = onboardingSteps();
  const show = () => { closeSheet(); openSheet(steps[step].title, renderOnboarding(step, st), wire); };
  const wire = sheet => {
    const sync = () => {
      $$('[data-ob-field="household-name"]', sheet).forEach(el => { st.householdName = el.value; });
      $$('[data-ob-member]', sheet).forEach(el => { st.members[+el.dataset.index][el.dataset.obMember] = el.value; });
      $$('[data-ob-account]', sheet).forEach(el => { st.accounts[+el.dataset.index][el.dataset.obAccount] = el.value; });
    };
    $$('input,select', sheet).forEach(el => el.addEventListener('input', sync));
    const fileIn = $('[data-ob-file]', sheet);
    if (fileIn) fileIn.onchange = () => { files = [...fileIn.files]; st.fileNames = files.map(f => f.name); show(); };
    sheet.addEventListener('click', async e => {
      const b = e.target.closest('[data-ob-action]'); if (!b) return;
      sync();
      const act = b.dataset.obAction, i = +b.dataset.index;
      if (act === 'add-member') { st.members.push({ name: '', nicknames: '', relation: 'child' }); return show(); }
      if (act === 'remove-member') { st.members.splice(i, 1); return show(); }
      if (act === 'add-account') { st.accounts.push({ kind: b.dataset.kind || 'bank', institution: '', last4: '' }); return show(); }
      if (act === 'remove-account') { st.accounts.splice(i, 1); return show(); }
      if (act === 'connect-folder') { const h = await guard(() => pickFolder()); if (h && h !== true) { st.folderName = h.name; show(); } return; }
      if (act === 'upload-file') { fileIn?.click(); return; }
      if (act === 'back') { step = Math.max(0, step - 1); return show(); }
      if (act === 'next') { st.errors = validateStep(step, st); if (Object.keys(st.errors).length) return show(); step++; return show(); }
      if (act === 'finish') {
        const ok = await guard(async () => {
          const rows = memberRows(st, S.householdId);
          if (rows.length) await api.insert('family_members', rows);
          for (const x of st.accounts.filter(x => x.institution || x.last4)) {
            await api.insert('accounts', [{ household_id: S.householdId, owner_id: me(), name: `${x.institution || (x.kind === 'credit_card' ? 'Card' : 'Bank')}${x.last4 ? ' ··' + x.last4 : ''}`, institution: x.institution || null, type: x.kind === 'credit_card' ? 'credit_card' : 'bank', last4: x.last4 || null }]);
          }
          if (st.householdName.trim() && st.householdName.trim() !== S.household?.name) await api.update('households', S.householdId, { name: st.householdName.trim() }).catch(() => {});
          store('setupDone:' + S.householdId, '1');
          return true;
        }, 'All set');
        if (!ok) return;
        await guard(loadRef); closeSheet();
        if (files?.length) { S.importPreload = { name: files[0].name, file: files[0] }; go('import'); } else if (st.folderName) go('statements'); else render();
      }
    });
  };
  show();
}

// ------------------------------------------------------------------ FAMILY MEMBERS (Settings)
function memberSheet(m) {
  const isNew = !m;
  openSheet(isNew ? 'Add a family member' : 'Edit family member', `
    <label class="field"><span>Name</span><input id="fm-name" value="${esc(m?.name || '')}" placeholder="First name"></label>
    <label class="field"><span>Nicknames <small class="muted">(comma-separated, as written in payment notes)</small></span><input id="fm-nick" value="${esc((m?.nicknames || []).join(', '))}" placeholder="e.g. Ashu"></label>
    <label class="field"><span>Relation</span><select id="fm-rel">${RELATIONS.map(([v, l]) => `<option value="${v}" ${v === (m?.relation || 'child') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
    <p class="tiny muted">Tesoro uses names and nicknames to file gifts and school fees under the right person. Nothing is guessed: unclear notes become a question.</p>
    <div class="sheet-foot">${isNew ? '' : '<button class="btn danger" id="fm-del">Remove</button>'}<button class="btn primary" id="fm-save">${isNew ? 'Add' : 'Save'}</button></div>`, sheet => {
    $('#fm-save', sheet).onclick = async () => {
      const name = $('#fm-name', sheet).value.trim();
      if (!name) return toast('Enter a name', true);
      const row = { name, nicknames: parseNicknames($('#fm-nick', sheet).value), relation: $('#fm-rel', sheet).value };
      if (await guard(() => isNew ? api.insert('family_members', [{ ...row, household_id: S.householdId }]) : api.update('family_members', m.id, row), isNew ? 'Added' : 'Saved')) { await guard(loadRef); closeSheet(); render(); }
    };
    if (!isNew) twoTap($('#fm-del', sheet), 'Tap again to remove', async () => { if (await guard(() => api.remove('family_members', m.id), 'Removed') !== undefined) { await guard(loadRef); closeSheet(); render(); } });
  });
}

function voiceSheet() {
  const can = speechSupported();
  const examples = ['Cash, paid 500 to Ramesh for vegetables yesterday', 'GPay 1200 to Dr Mehta for medicines on 20 December', 'Spent 2,450 on petrol with credit card', 'Received 15000 from Anil today'];
  openSheet('Add by voice', `
    ${can ? `<div style="display:flex;flex-direction:column;align-items:center;gap:12px;padding:10px 0 4px">
      <button class="mic" id="mic" aria-label="Start speaking">${icon('microphone', 34)}</button>
      <div class="small muted" id="mic-state">Tap the mic and speak</div>
    </div>` : `<div class="note" style="margin:0 0 6px">${icon('info-circle', 18)}<span>Voice isn't available in this browser — type the same sentence below. On your phone, use Chrome for voice.</span></div>`}
    <div class="transcript" id="said" aria-live="polite"></div>
    <label class="field"><span>Or type it</span><input id="typed" placeholder="e.g. paid 350 cash for milk today" enterkeyhint="go"></label>
    <div class="field-label">You can say</div>
    <div class="chips" style="flex-wrap:wrap;margin:0;padding:0">${examples.map(e => `<button type="button" class="chip" data-ex="${esc(e)}">${esc(e)}</button>`).join('')}</div>
    <p class="tiny muted" style="margin-top:12px">Mention the amount, how you paid (cash, GPay, card…), who or what for, and the day (today, yesterday, tomorrow, “on 3rd”, “25 December”, “last Monday”).</p>
    <div class="sheet-foot"><button class="btn primary" id="go-fill" disabled>${icon('wand', 18)}Fill in expense</button></div>`, sheet => {
    let text = '', rec = null;
    const setText = v => { text = v.trim(); $('#said', sheet).textContent = text ? `“${text}”` : ''; $('#go-fill', sheet).disabled = !text; };
    const finish = () => {
      if (!text) return;
      const r = parseSpoken(text, { categories: S.categories, rules: S.rules, members: S.familyMembers, defaultMode: store('lastMode') || 'cash' });
      if (!r.amount) return toast("I couldn't find an amount — try again or type it", true);
      closeSheet(); haptic();
      txnSheet(null, { ...r, heard: text, amount: r.amount });
    };
    $('#typed', sheet).oninput = e => setText(e.target.value);
    $('#typed', sheet).onkeydown = e => { if (e.key === 'Enter') finish(); };
    $$('[data-ex]', sheet).forEach(b => b.onclick = () => { $('#typed', sheet).value = b.dataset.ex; setText(b.dataset.ex); });
    $('#go-fill', sheet).onclick = finish;
    const mic = $('#mic', sheet);
    if (mic) mic.onclick = () => {
      if (rec) { rec.stop(); return; }
      mic.classList.add('on'); $('#mic-state', sheet).textContent = 'Listening… tap to stop';
      try {
        rec = listen({
          onText: v => setText(v),
          onError: msg => toast(msg, true),
          onEnd: () => { rec = null; mic.classList.remove('on'); $('#mic-state', sheet).textContent = text ? 'Got it — tap Fill in, or speak again' : 'Tap the mic and speak'; if (text) finish(); },
        });
      } catch (e) { rec = null; mic.classList.remove('on'); toast('Voice input is not available here — type instead.', true); }
    };
  });
}

// A payment to an individual (UPI / IMPS / NEFT to a person's name or phone) — learning is asked, not automatic.
function isPerson(t) {
  if (!t?.description) return false;
  const p = parseNarration(t.description);
  if (!['UPI', 'IMPS', 'NEFT', 'TRANSFER'].includes(p.channel)) return false;
  const h = (p.handle || '').toLowerCase();
  return /^\d{10}@|^[a-z]+[.\-_]?[a-z]*\d*@(ok(axis|sbi|hdfcbank|icici)|ybl|ibl|axl|apl|paytm|upi)$/.test(h) || (!h && /^[a-z]+( [a-z]+){1,3}$/i.test(p.payee || ''));
}
// Learns from your answer: future transactions from the same payee get this category (and tags), and rows from
// that payee still waiting for review are filed the same way. Rows you already confirmed are never changed.
async function saveRule(key, categoryId, { tags = [], direction = null, quiet = false } = {}) {
  const match = String(key || '').toLowerCase().trim();
  if (match.length < 3 || !categoryId) return 0;
  const fin = aStart('applier', `Learning: “${match}” → ${cat(categoryId)?.name}${tags.length ? ' · #' + tags.join(' #') : ''}`);
  const rule = { household_id: S.householdId, match_text: match, category_id: categoryId, tags, direction };
  await api.upsert('category_rules', [rule], 'household_id,match_text,direction');
  S.rules = await api.select('category_rules', { eq: { household_id: S.householdId } });
  const saved = S.rules.find(r => r.match_text === match && (r.direction ?? null) === (direction ?? null)) || rule;
  const unc = S.categories.find(c => c.name === 'Uncategorised')?.id;
  const all = await api.select('transactions', { eq: { owner_id: me() } });
  const waiting = all.filter(t => (t.needs_review || !t.category_id || t.category_id === unc) && (!direction || t.direction === direction));
  let n = 0;
  for (const t of waiting) {
    const r = categorize(t.description || t.merchant || '', { rules: [saved], categories: S.categories, members: S.familyMembers, direction: t.direction, amount: t.amount });
    if (r.via !== 'rule') continue;
    await api.update('transactions', t.id, { category_id: categoryId, needs_review: false, review_reason: null, tags: [...new Set([...(t.tags || []), ...tags])] });
    n++;
  }
  fin(`Rule saved · ${n} waiting transaction${n === 1 ? '' : 's'} from this payee filed the same way`);
  if (n && !quiet) toast(`Remembered · ${n} similar updated`);
  return n;
}

// ------------------------------------------------------------------ SEARCH (expenses, income, investments — all dates)
async function screenSearch(main) {
  const st = S.search ||= { q: '', type: 'all', tag: '' };
  main.innerHTML = head('Search', 'Expenses, income & investments') + skeleton();
  let [txns, holdings] = await Promise.all([
    guard(() => api.select('transactions', { order: ['txn_date', false] })),
    guard(() => api.select('holdings', { eq: { household_id: S.householdId } })),
  ]);
  if (!txns || txns === true || !holdings || holdings === true) return;
  txns = countable(txns);
  S.holdings = holdings;
  const allTags = [...new Set([...txns.flatMap(tagsOf), ...holdings.flatMap(tagsOf)])].sort();
  S.allTags = allTags;
  main.innerHTML = head('Search', 'Expenses, income & investments — every date') + `
    <div class="search">${icon('search', 18)}<input id="sq" type="search" placeholder="Name, note, category, amount or #tag" value="${esc(st.q)}" autocomplete="off"></div>
    <div class="chips" style="margin-top:12px">${[['all', 'Everything'], ['expense', 'Spending'], ['income', 'Income'], ['invest', 'Investments'], ['other', 'Demat & transfers']].map(([v, l]) => `<button class="chip ${st.type === v ? 'on' : ''}" data-ty="${v}">${l}</button>`).join('')}</div>
    ${allTags.length ? `<div class="chips">${allTags.map(t => `<button class="chip ${st.tag === t ? 'on' : ''}" data-tg="${esc(t)}">#${esc(t)}</button>`).join('')}</div>` : `<p class="tiny muted" style="margin:4px 2px 0">No tags yet — add them on any expense or investment.</p>`}
    <div id="sres"></div>`;
  const draw = () => {
    const q = st.q.trim().toLowerCase();
    const tagQ = q.startsWith('#') ? normTag(q) : '';
    const hit = (fields, tags) => (!st.tag || tags.includes(st.tag)) && (!q || (tagQ ? tags.some(x => x.startsWith(tagQ)) : fields.some(x => String(x ?? '').toLowerCase().includes(q)) || tags.some(x => x.includes(q.replace(/^#/, '')))));
    const tOk = t => st.type === 'all' || (st.type === 'expense' && tKind(t) === 'expense') || (st.type === 'income' && tKind(t) === 'income') || (st.type === 'invest' && tKind(t) === 'investment') || (st.type === 'other' && ['demat', 'transfer'].includes(tKind(t)));
    const tx = (q || st.tag || st.type !== 'all') ? txns.filter(t => tOk(t) && hit([t.merchant, t.description, t.notes, cat(t.category_id)?.name, cat(t.category_id)?.group_name, acct(t.account_id)?.name, String(t.amount), t.txn_date], tagsOf(t))) : [];
    const hs = (st.type === 'all' || st.type === 'invest') && (q || st.tag) ? holdings.filter(h => hit([h.name, h.platform, h.holder_label, h.notes, h.identifier, assetOf(h.asset_type).l, String(h.current_value ?? '')], tagsOf(h))) : [];
    const box = $('#sres', main);
    if (!q && !st.tag && st.type === 'all') { box.innerHTML = `<div class="card empty"><span class="tile">${icon('search', 26)}</span><h2>Search everything</h2><p class="small">Try “swiggy”, “school fees”, “25000”, “#goa2026” or a category like “subscriptions”.</p></div>`; return; }
    const out = sum(tx.filter(t => t.direction === 'debit')), inn = sum(tx.filter(t => t.direction === 'credit'));
    const editable = tx.filter(t => t.owner_id === me() || t.visibility === 'shared');
    box.innerHTML = `
      <div class="summary-strip"><div><span>Matches</span><b>${tx.length + hs.length}</b></div><div><span>Paid out</span><b>${fmtShort(out)}</b></div><div><span>Received</span><b class="good">${fmtShort(inn)}</b></div></div>
      ${tx.length ? `<div style="display:flex;gap:8px;margin:12px 0 0;flex-wrap:wrap"><button class="btn sm" id="bulk-tag">${icon('tag', 15)}Tag these ${editable.length}</button></div>` : ''}
      ${hs.length ? `<div class="section-title"><h2>Investments</h2><span class="small muted num">${fmtShort(sum(hs, h => hasValue(h) ? (h.current_value ?? h.invested_amount) : 0))}</span></div>
        <div class="list">${hs.map(h => `<div class="row" data-h="${h.id}">${tile(assetOf(h.asset_type).i, assetOf(h.asset_type).c, 'sm')}<div class="mid"><span class="t1">${esc(h.name)}</span><span class="t2">${esc(assetOf(h.asset_type).l)} · ${esc(h.holder_label)}${h.platform ? ' · ' + esc(h.platform) : ''}</span>${tagsOf(h).length ? `<span class="tags">${tagChips(tagsOf(h))}</span>` : ''}</div><div class="amt">${h.asset_type === 'insurance' && !hasValue(h) ? fmtShort(h.cover_amount || 0) + '<small class="muted">cover</small>' : fmt(h.current_value ?? h.invested_amount ?? 0)}</div></div>`).join('')}</div>` : ''}
      ${tx.length ? `<div class="section-title"><h2>Transactions</h2><span class="small muted">${tx.length > 300 ? 'showing latest 300' : ''}</span></div>
        <div class="list">${tx.slice(0, 300).map(t => txRow(t).replace('<span class="t2">', `<span class="t2">${esc(dLabel(t.txn_date))} ${t.txn_date.slice(0, 4)} · `)).join('')}</div>` : ''}
      ${!tx.length && !hs.length ? `<div class="card empty"><h2>No matches</h2><p class="small">Try fewer letters, or a different filter.</p></div>` : ''}`;
    wireTxRows(box, txns);
    $$('[data-h]', box).forEach(el => el.onclick = () => holdingSheet(holdings.find(h => h.id === el.dataset.h)));
    $('#bulk-tag', box)?.addEventListener('click', () => openSheet(`Tag ${editable.length} transactions`, `
      <p class="small muted">Adds a tag to every transaction in these results that you can edit.</p>${tagField()}
      <div class="sheet-foot"><button class="btn primary" id="apply">Add tag</button></div>`, sheet => {
      const get = tagEditor(sheet, []);
      $('#apply', sheet).onclick = async () => {
        const add = get(); if (!add.length) return toast('Type a tag first', true);
        const ok = await guard(async () => { for (const t of editable) { const next = [...new Set([...tagsOf(t), ...add])]; await api.update('transactions', t.id, { tags: next }); t.tags = next; } return true; }, `Tagged ${editable.length}`);
        if (ok) { invalidate(); closeSheet(); screenSearch(main); }
      };
    }));
  };
  $('#sq', main).oninput = e => { st.q = e.target.value; draw(); };
  $$('[data-ty]', main).forEach(b => b.onclick = () => { st.type = b.dataset.ty; $$('[data-ty]', main).forEach(x => x.classList.toggle('on', x === b)); draw(); });
  $$('[data-tg]', main).forEach(b => b.onclick = () => { st.tag = st.tag === b.dataset.tg ? '' : b.dataset.tg; $$('[data-tg]', main).forEach(x => x.classList.toggle('on', x.dataset.tg === st.tag)); draw(); });
  draw();
  setTimeout(() => $('#sq', main)?.focus(), 50);
}

// ------------------------------------------------------------------ CHECKS & ALERTS (the reconciler's report + questions)
// What each kind of question means, what we need from you, and the answers you can give.
// An answer with `keep: true` leaves the item open (e.g. "I'll upload it") until the data arrives.
const QUESTION_KINDS = {
  gap: { label: 'Missing statement', ask: 'Can you add the statement for the missing period?', options: [
    { v: 'upload', l: "I'll put it in the TESORO folder", keep: true }, { v: 'no-activity', l: 'No transactions happened in that period' }, { v: 'not-available', l: "I can't get this statement" }] },
  transfer: { label: 'Transfer check', ask: 'Where did this money go?', options: [
    { v: 'not-loaded', l: "To my own account — its statement isn't loaded yet", keep: true }, { v: 'outside', l: 'To an account of mine or my family that is not in Tesoro' }, { v: 'not-mine', l: "To someone else — it isn't a transfer", cat: true }] },
  'transfer-label': { label: 'Transfer check', ask: 'Is this money you moved between your own accounts?', options: [
    { v: 'self', l: 'Yes — mark both sides as Self transfer' }, { v: 'income', l: "No — it's real income, leave it" }] },
  cardbill: { label: 'Card payment check', ask: 'Which card was this, or where was it paid from?', options: [
    { v: 'not-loaded', l: "A card whose statement isn't loaded yet", keep: true }, { v: 'outside', l: 'Paid from an account not in Tesoro' }, { v: 'not-card', l: "It wasn't a card bill", cat: true }] },
  duplicate: { label: 'Possible duplicate', ask: 'Is this the same payment twice?', options: [
    { v: 'same', l: 'Same payment — remove the one I typed' }, { v: 'different', l: 'Different payments — keep both' }] },
  review: { label: 'Categories', ask: 'Tell Tesoro what these payments were for. You answer once per payee; it remembers.', options: [], link: 'review' },
  ssy: { label: 'SSY check', ask: 'What would you like to do about this?', options: [
    { v: 'upload', l: "I'll add the statement to the TESORO folder", keep: true }, { v: 'checking', l: "I'll check with the bank", keep: true }, { v: 'correct', l: "I've checked — the bank's figure is right" }, { v: 'no-statement', l: "I don't have that statement" }] },
  import: { label: 'Statement not imported', ask: 'What would you like to do with this file?', options: [
    { v: 'fresh', l: "I'll download a fresh copy into the folder", keep: true }, { v: 'ignore', l: 'Ignore this file' }] },
  newhold: { label: 'New holding from a statement', ask: 'Is it the same account as one you added by hand?', options: [
    { v: 'different', l: "No — they're different accounts, keep both" }, { v: 'same', l: "Yes — I've deleted the hand-entered one" }] },
  premium: { label: 'Premium due', ask: 'Has this premium been paid?', options: [{ v: 'paid', l: 'Yes, paid' }, { v: 'not-yet', l: 'Not yet — remind me', keep: true }] },
  coverage: { label: 'Missing statement', ask: 'Can you add this statement?', options: [
    { v: 'upload', l: "I'll put it in the TESORO folder", keep: true }, { v: 'no-activity', l: 'No statement exists (no activity)' }, { v: 'not-available', l: "I can't get this statement" }] },
};
const qId = n => 'Q-' + String(n.id).replace(/[^a-z0-9]/gi, '').slice(0, 4).toUpperCase();
const qKind = n => QUESTION_KINDS[n.kind] || { label: n.severity === 'fail' ? 'Problem found' : 'For your information', ask: 'Anything to add?', options: [{ v: 'noted', l: 'Understood' }] };

/** Applies an answer: the data change it implies (if any), then records the answer on the question. */
async function applyAnswer(n, choice, note, categoryId) {
  const k = qKind(n), opt = k.options.find(o => o.v === choice) || { v: choice, l: choice };
  const fin = aStart('applier', `Answer: ${opt.l}`);
  if (n.kind === 'duplicate' && choice === 'same') {
    const t = (await api.select('transactions', { eq: { id: n.ref.manual } }))[0];
    if (t) { store('removed:' + n.id, JSON.stringify(t)); await api.remove('transactions', t.id); }
  }
  if (n.kind === 'duplicate' && choice === 'different') { const t = (await api.select('transactions', { eq: { id: n.ref.manual } }))[0]; if (t) await api.update('transactions', t.id, { notes: `${t.notes || ''} [not-duplicate]`.trim() }); }
  if (n.kind === 'transfer-label' && choice === 'self') { const selfId = S.categories.find(c => c.name === 'Self transfer')?.id; for (const id of n.ref.ids) await api.update('transactions', id, { category_id: selfId, needs_review: false, review_reason: null }); }
  if (opt.cat && categoryId && n.ref?.txn) await api.update('transactions', n.ref.txn, { category_id: categoryId, needs_review: false, review_reason: null });
  const label = opt.cat && categoryId ? `${opt.l} → ${cat(categoryId)?.name}` : opt.l;
  await api.update('notifications', n.id, { answer_choice: choice, answer: [label, note].filter(Boolean).join(' — '), answered_at: new Date().toISOString(), ...(opt.keep ? {} : { status: 'resolved', resolved_at: new Date().toISOString() }) });
  fin(opt.keep ? `Noted: ${label} · kept open until the data arrives` : `Applied: ${label}`);
}

async function screenAlerts(main) {
  main.innerHTML = head('Inbox', 'Questions for you') + skeleton();
  if (!S.recon) await guard(runReconciliation);
  const notes = (await guard(() => api.select('notifications', { eq: { owner_id: me() }, order: ['created_at', false] }))) || [];
  const open = notes.filter(n => n.status === 'open');
  const order = { fail: 0, question: 1, warn: 2, info: 3 };
  open.sort((a, b) => (!!a.answer_choice - !!b.answer_choice) || order[a.severity] - order[b.severity]);
  const waiting = open.filter(n => !n.answer_choice), pending = open.filter(n => n.answer_choice);
  const answered = notes.filter(n => n.status === 'resolved' && n.answer).slice(0, 20);
  const sevColor = { fail: '--c-rose', question: '--c-violet', warn: '--c-amber', info: '--c-sky' };
  const catOptions = () => `<option value="">Choose what it was…</option>${S.categories.filter(c => c.name !== 'Uncategorised').sort((a, b) => a.name.localeCompare(b.name)).map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}`;
  const qCard = n => { const k = qKind(n); return `<div class="qcard" data-q="${n.id}" style="--qc:var(${sevColor[n.severity] || '--c-sky'})">
      <div class="q-top"><span class="q-kind">${esc(k.label)}</span><span class="q-id" title="Use this number to answer in chat">${qId(n)}</span>${n.severity === 'fail' ? '<span class="q-sev">Needs attention</span>' : ''}</div>
      <h3>${esc(n.title)}</h3>
      ${n.body ? `<p class="q-found"><b>What Tesoro found:</b> ${esc(n.body)}</p>` : ''}
      <p class="q-ask">${esc(k.ask)}</p>
      ${k.link ? `<button class="btn primary" data-link="${k.link}">${icon('tag', 16)}Answer in Review</button>` : `
      <div class="q-opts">${k.options.map(o => `<label class="q-opt"><input type="radio" name="q-${n.id}" value="${o.v}" ${o.cat ? 'data-cat' : ''}><span>${esc(o.l)}</span></label>`).join('')}</div>
      <select class="q-cat hidden">${catOptions()}</select>
      <textarea class="q-note" rows="2" placeholder="Or just write what happened — e.g. “this went to my SBI account”"></textarea>
      <p class="tiny muted q-hint">Pick an answer, write a note, or both. Tesoro shows what it understood before changing anything.</p>
      <div class="q-confirm hidden"></div>
      <div class="q-foot"><button class="btn primary" data-send>Send answer</button></div>`}
    </div>`; };
  main.innerHTML = head('Inbox', S.recon?.at ? `Checked ${new Date(S.recon.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : 'Questions and checks', `<button class="btn sm" id="run">${icon('refresh', 16)}Check again</button>`) + `
    <div class="q-summary">
      <div><b>${waiting.length}</b><span>waiting for you</span></div>
      <div><b>${pending.length}</b><span>answered, waiting</span></div>
      <div><b>${answered.length}</b><span>answered</span></div>
    </div>
    ${waiting.length ? waiting.map(qCard).join('') : `<div class="card empty"><span class="tile" style="background:var(--accent-soft);color:var(--accent-ink)">${icon('circle-check', 26)}</span><h2>Nothing to answer</h2><p class="small">Every check passed, or you've answered everything.</p></div>`}
    ${pending.length ? `<div class="section-title"><h2>Answered — waiting</h2></div><div class="list">${pending.map(n => `<div class="row" style="cursor:default;align-items:flex-start">${tile('clock-hour-4', '--c-sky', 'sm')}<div class="mid"><span class="t1" style="white-space:normal">${esc(n.title)}</span><span class="t2" style="white-space:normal;display:block">${n.answer_choice === 'note' ? `Your note: “${esc(n.answer)}” — nothing changed yet. Pick an answer with Change, or tell Claude in chat: ${qId(n)} and your note.` : `Your answer: ${esc(n.answer)}`}</span></div><button class="btn sm" data-reopen="${n.id}">Change</button></div>`).join('')}</div>` : ''}
    ${answered.length ? `<div class="section-title"><h2>Recently answered</h2></div><div class="list">${answered.map(n => `<div class="row" style="cursor:default;align-items:flex-start">${tile('circle-check', '--c-mint', 'sm')}<div class="mid"><span class="t1" style="white-space:normal">${esc(n.title)}</span><span class="t2" style="white-space:normal;display:block">${n.answer_choice === 'note' ? `Your note: “${esc(n.answer)}” — nothing changed yet. Pick an answer with Change, or tell Claude in chat: ${qId(n)} and your note.` : `Your answer: ${esc(n.answer)}`}</span></div><button class="btn sm" data-undo="${n.id}">Undo</button></div>`).join('')}</div>` : ''}`;
  $('#run', main).onclick = async e => { e.currentTarget.disabled = true; await guard(runReconciliation, 'Checked everything again'); screenAlerts(main); };
  $$('[data-link]', main).forEach(b => b.onclick = () => go(b.dataset.link));
  // Undo reopens the question (data changes such as a removed duplicate are not reversed here; they are re-asked if still relevant)
  $$('[data-undo]', main).forEach(b => b.onclick = async () => { if (await guard(async () => {
    const saved = store('removed:' + b.dataset.undo);   // put back an entry this answer removed
    if (saved) { const { id, created_at, updated_at, ...row } = JSON.parse(saved); await api.insert('transactions', [row]); store('removed:' + b.dataset.undo, null); invalidate(); }
    return api.update('notifications', b.dataset.undo, { status: 'open', resolved_at: null, answer_choice: null, answer: null, answered_at: null });
  }, 'Undone — the question is open again')) screenAlerts(main); });
  $$('[data-reopen]', main).forEach(b => b.onclick = async () => { if (await guard(() => api.update('notifications', b.dataset.reopen, { answer_choice: null, answer: null, answered_at: null }))) screenAlerts(main); });
  $$('.qcard', main).forEach(card => {
    const n = notes.find(x => x.id === card.dataset.q), sel = $('.q-cat', card);
    $$('input[type=radio]', card).forEach(r => r.onchange = () => { card.classList.add('chosen'); sel?.classList.toggle('hidden', !r.hasAttribute('data-cat')); });
    const send = $('[data-send]', card);
    if (!send) return;
    const box = $('.q-confirm', card), noteEl = $('.q-note', card), k = qKind(n);
    const finish = async (choice, catId) => {
      send.disabled = true;
      const ok = await guard(() => applyAnswer(n, choice, noteEl.value.trim(), catId), 'Answer saved');
      if (ok) { card.classList.add('done'); invalidate(); await guard(runReconciliation); screenAlerts(main); } else send.disabled = false;
    };
    const noteOnly = async () => {
      send.disabled = true;
      const ok = await guard(() => api.update('notifications', n.id, { answer_choice: 'note', answer: noteEl.value.trim(), answered_at: new Date().toISOString() }), 'Note saved — nothing was changed');
      if (ok) screenAlerts(main); else send.disabled = false;
    };
    // Shows what Tesoro understood and lets you pick; nothing happens until a button is pressed.
    const ask = (html, buttons) => {
      box.innerHTML = `<p class="small" style="margin:0 0 10px">${html}</p><div class="q-choices">${buttons.map((b, i) => `<button type="button" class="btn sm ${i === 0 ? 'primary' : ''}" data-i="${i}">${esc(b.l)}</button>`).join('')}</div>`;
      box.classList.remove('hidden');
      $$('[data-i]', box).forEach(el => el.onclick = () => buttons[+el.dataset.i].go());
      box.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    };
    const optOf = v => k.options.find(x => x.v === v);
    const optLabel = (v, catId) => { const o = optOf(v); return o ? o.l + (o.cat && catId ? ` → ${cat(catId)?.name}` : '') : v; };
    noteEl.oninput = () => box.classList.add('hidden');
    send.onclick = async () => {
      const r = $('input[type=radio]:checked', card), note = noteEl.value.trim();
      if (!r && !note) return toast('Pick an answer or write a note', true);
      const meant = note ? interpretNote(k.options, note, S.categories) : null;
      const usable = m => m && !(optOf(m.v)?.cat && !m.categoryId);   // a "what was it" answer needs a category
      const picked = r ? { v: r.value, isCat: r.hasAttribute('data-cat') } : null;
      if (picked) picked.catId = picked.isCat ? (sel.value || meant?.categoryId || null) : null;
      if (picked?.isCat && !picked.catId) return toast('Choose what it was, or name the category in your note', true);
      if (!picked) {   // a note on its own
        if (usable(meant)) return ask(`From your note, Tesoro will: <b>${esc(optLabel(meant.v, meant.categoryId))}</b>.`, [
          { l: 'Yes, do that', go: () => finish(meant.v, meant.categoryId) }, { l: 'No — just save my note', go: noteOnly }]);
        return ask(`Tesoro couldn't match your note to one of the answers, so it won't change anything. It will save your note and keep the question open. To get it applied, pick an answer, or tell Claude in chat: <b>${esc(qId(n))}</b> and your note.`, [
          { l: 'Save my note', go: noteOnly }, { l: "I'll pick an answer", go: () => box.classList.add('hidden') }]);
      }
      if (meant && meant.v !== picked.v) return ask(`Your note sounds like <b>${esc(optLabel(meant.v, meant.categoryId))}</b>, but you picked <b>${esc(optLabel(picked.v, picked.catId))}</b>. Which should Tesoro do?`, [
        ...(usable(meant) ? [{ l: optLabel(meant.v, meant.categoryId), go: () => finish(meant.v, meant.categoryId) }] : []),
        { l: optLabel(picked.v, picked.catId), go: () => finish(picked.v, picked.catId) },
        { l: 'Neither — just save my note', go: noteOnly }]);
      finish(picked.v, picked.catId);
    };
  });
}

// ------------------------------------------------------------------ AGENTS (live view of the engines at work)
const STAGES = [['found', 'Found'], ['read', 'Read'], ['identify', 'Identify'], ['reader', 'Reader'], ['account', 'Account'], ['parse', 'Parse'], ['prove', 'Prove'], ['save', 'Save']];
const LV = { pass: ['circle-check', '--c-mint'], done: ['circle-check', '--c-mint'], warn: ['alert-triangle', '--c-amber'], fail: ['x', '--c-rose'], question: ['help-circle', '--c-violet'], info: ['arrow-right', '--c-sky'] };
const STATUS_L = { idle: 'Idle', working: 'Working', done: 'Done', blocked: 'Blocked a file', waiting: 'Needs you' };
const agentOf = id => AGENTS.find(a => a.id === id);
const clock = t => new Date(t).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

// Two made-up HDFC-style statements for the test run: one clean, one with a single amount changed.
function sampleStatement(tamper) {
  const lines = [['02/12/26', 'UPI-GROCER-SHOP@OKAXIS-UTIB0000001-1-UPI', 1640, 0], ['04/12/26', 'UPI-BLINKIT-BLINKIT@HDFCBANK-HDFC0000001-2-UPI', 820, 0], ['09/12/26', 'NEFT CR-SAMPLE EMPLOYER-SALARY DEC', 0, 150000], ['12/12/26', 'ACH D- SAMPLE INSURANCE-POLICY', 4000, 0], ['18/12/26', 'UPI-UNKNOWN PERSON-PERSON@OKSBI-SBIN0000001-3-UPI', 2500, 0], ['24/12/26', 'UPI-SWIGGY-SWIGGY@ICICI-ICIC0000001-4-UPI', 640, 0]];
  let bal = 50000, dr = 0, cr = 0, nd = 0, nc = 0;
  const body = lines.map(([d, n, o, i]) => { bal = Math.round((bal - o + i) * 100) / 100; if (o) { dr += o; nd++; } if (i) { cr += i; nc++; } return [d, n, '0', d, o || '', i || '', bal]; });
  if (tamper) body[1][4] = 870;
  const rows = [['HDFC BANK Ltd.  Statement of accounts'], ['Account No :******0000  Sample'], ['Statement From  :  01/12/26   To  :  31/12/26'], [''], ['Date', 'Narration', 'Chq./Ref.No.', 'Value Dt', 'Withdrawal Amt.', 'Deposit Amt.', 'Closing Balance'], ...body, [''], ['STATEMENT SUMMARY  :-'], ['Opening Balance', 'Debits', 'Credits', 'Closing Bal'], [50000, dr, cr, bal], ['Dr Count', 'Cr Count'], [nd, nc]];
  const csv = rows.map(r => r.join(',')).join('\n');
  const name = tamper ? 'Sample_HDFC_Savings_XXXXXXXX0000_altered.csv' : 'Sample_HDFC_Savings_XXXXXXXX0000_Dec2026.csv';
  return new File([csv], name, { type: 'text/csv' });
}

async function testRun() {
  const res = { imported: 0, dupes: 0, files: 0, warned: 0, created: [], ask: [], needsSetup: [], unknown: [], unverified: [], pdf: [], errors: [] };
  const done = aStart('loader', 'Test run with two made-up statements');
  for (const f of [sampleStatement(false), sampleStatement(true)]) await processFile({ file: f, name: f.name, where: `Test / ${f.name}`, res, askBy: {}, dryRun: true });
  done(`Test run finished · ${res.tested || 0} passed · ${res.errors.length} blocked · nothing saved`, res.errors.length ? 'fail' : 'done');
  await runReconciliation();
}

function screenAgents(main) {
  const hasFolder = folderSupported();
  main.innerHTML = head('Agents', 'Live processing') + `
    <div class="card hero agents-hero"><div class="label">${icon('sparkles', 15)}Tesoro agents</div>
      <div class="big" id="ag-headline" style="font-size:1.7rem">All agents idle</div>
      <div class="hero-sub" id="ag-sub">Statements are read on this device. Every step below is measured live.</div>
      <div class="ag-actions">
        ${hasFolder ? `<button class="btn sm lime" id="ag-sync">${icon('refresh', 16)}Sync folder</button>` : ''}
        <button class="btn sm ghost-light" id="ag-check">${icon('shield-check', 16)}Run all checks</button>
        <button class="btn sm ghost-light" id="ag-test">${icon('sparkles', 16)}Test run</button>
      </div></div>
    <div class="ag-grid" id="ag-grid"></div>
    <div class="card" style="margin-top:14px"><div class="section-title" style="margin:0 0 10px"><h2>Pipeline</h2><span class="tiny muted" id="pl-file">waiting for a file</span></div><div class="pipeline" id="pipeline">${STAGES.map(([k, l], i) => `<div class="pl-step" data-st="${k}"><span class="pl-dot">${i + 1}</span><span class="pl-l">${l}</span></div>`).join('')}</div></div>
    <div class="section-title"><h2>Live activity</h2><span class="tiny muted"><span class="live-dot"></span>live</span></div>
    <div class="list feed" id="feed"></div>
    <p class="tiny muted" style="margin:10px 4px 0">Test run uses two made-up statements (one with an altered amount) and saves nothing. Real statements never leave this device; only checked transactions go to your database.</p>`;
  const grid = $('#ag-grid', main), feed = $('#feed', main), pl = { file: '', stage: '', fail: false, reached: new Set() };
  const card = a => {
    const s = STATE[a.id];
    const extra = a.id === 'reader' ? `${READERS.filter(r => r.verified).length} verified · ${READERS.filter(r => !r.verified).length} waiting` : Object.entries(s.counts).map(([k, v]) => `${v} ${k}`).join(' · ') || '—';
    return `<div class="ag-card ${s.status}" data-ag="${a.id}">
      <div class="ag-top">${tile(a.icon, a.color, 'sm')}<span class="ag-pill ${s.status}">${s.status === 'working' ? '<i class="spin"></i>' : ''}${STATUS_L[s.status] || s.status}</span></div>
      <div class="tiny muted" style="margin-top:10px">Agent ${a.n}</div><b class="ag-name">${a.name}</b>
      <div class="tiny muted">${a.role}</div>
      <div class="ag-now">${esc(s.current || (a.id === 'reader' ? READERS.filter(r => r.verified).map(r => r.id).join(', ') : 'Waiting for work'))}</div>
      <div class="ag-foot"><span>${esc(extra)}</span><span>${s.lastMs != null ? s.lastMs + ' ms' : ''}</span></div></div>`;
  };
  const paintCards = () => { grid.innerHTML = AGENTS.map(card).join(''); const w = AGENTS.filter(a => STATE[a.id].status === 'working'); $('#ag-headline', main).textContent = w.length ? `${w.map(a => a.name).join(' + ')} working…` : LOG[0] ? 'Ready' : 'All agents idle'; if (LOG[0]) $('#ag-sub', main).textContent = `Last activity ${clock(LOG[0].at)} · ${LOG.length} steps logged this session`; };
  const paintPipe = () => {
    $('#pl-file', main).textContent = pl.file || 'waiting for a file';
    const idx = STAGES.findIndex(([k]) => k === pl.stage);
    $$('.pl-step', main).forEach((el, i) => { el.className = 'pl-step' + (i < idx || (i === idx && !pl.fail && pl.reached.has('save') && pl.stage === 'save') ? ' ok' : '') + (i === idx ? (pl.fail ? ' bad' : ' now') : ''); });
  };
  const row = ev => { const [ic, col] = LV[ev.level] || LV.info; const a = agentOf(ev.agent); return `<div class="row feed-row" style="cursor:default;align-items:flex-start">${tile(ic, col, 'sm')}<div class="mid"><span class="t1" style="white-space:normal">${esc(ev.title)}</span>${ev.detail ? `<span class="t2" style="white-space:normal;display:block">${esc(ev.detail)}</span>` : ''}<span class="tiny muted">${clock(ev.at)} · ${a ? a.name : ev.agent}${ev.file ? ' · ' + esc(ev.file) : ''}</span></div>${ev.ms != null ? `<span class="tiny muted" style="white-space:nowrap">${ev.ms} ms</span>` : ''}</div>`; };
  feed.innerHTML = LOG.slice(0, 60).map(row).join('') || `<div class="row" style="cursor:default"><div class="mid"><span class="t2">Nothing yet — tap Test run, Sync folder or Run all checks.</span></div></div>`;
  paintCards(); paintPipe();
  // Events arrive in bursts of a few milliseconds; they are shown one by one (≈90 ms apart) so each step can be seen. Timings shown are the real ones.
  const queue = [];
  let timer = null;
  const drain = () => {
    const ev = queue.shift();
    if (!ev || !document.body.contains(feed)) { timer = null; return; }
    if (feed.querySelector('.mid .t2') && !feed.querySelector('.feed-row')) feed.innerHTML = '';
    feed.insertAdjacentHTML('afterbegin', row(ev));
    feed.firstElementChild.classList.add('enter');
    while (feed.children.length > 80) feed.lastElementChild.remove();
    if (ev.file && ev.stage) { if (ev.file !== pl.file) { pl.file = ev.file; pl.reached = new Set(); pl.fail = false; } pl.stage = ev.stage; pl.reached.add(ev.stage); if (ev.level === 'fail') pl.fail = true; paintPipe(); }
    paintCards();
    timer = setTimeout(drain, 90);
  };
  const off = onAgents(ev => { queue.push(ev); if (!timer) drain(); });
  const stop = new MutationObserver(() => { if (!document.body.contains(feed)) { off(); stop.disconnect(); } });
  stop.observe(document.body, { childList: true, subtree: true });
  const busy = async (btn, fn) => { btn.disabled = true; try { await guard(fn); } finally { btn.disabled = false; refreshBadge(); } };
  if (hasFolder) $('#ag-sync', main).onclick = e => busy(e.currentTarget, async () => { const r = await syncFolder({ interactive: true }); if (r) S.folderResult = r; });
  $('#ag-check', main).onclick = e => busy(e.currentTarget, runReconciliation);
  $('#ag-test', main).onclick = e => busy(e.currentTarget, testRun);
}


// ------------------------------------------------------------------ STATEMENTS (folder, upload, what is loaded)
async function screenStatements(main) {
  main.innerHTML = head('Statements', 'Is all our data in?') + skeleton();
  if (!S.recon) await guard(runReconciliation);
  const r = S.recon || { accounts: [] };
  const fmtRange = g => `${dLabel(g.from)} ${g.from.slice(0, 4)} – ${dLabel(g.to)} ${g.to.slice(0, 4)}`;
  main.innerHTML = head('Statements', 'Is all our data in?', `<button class="btn sm" data-go="agents">${icon('sparkles', 16)}Activity</button>`) + `
    <div class="cols"><div>
      <div class="card" id="folder-card"><p class="small muted">Checking your statements folder…</p></div>
      <div class="card"><div class="card-head"><h2>One-off file</h2></div>
        <p class="small muted" style="margin:0 0 12px">Not using the folder? Upload a bank or card statement (Excel or CSV) and it goes through the same checks.</p>
        <button class="btn" data-go="import">${icon('file-upload', 16)}Upload a statement</button></div>
    </div><div>
      <div class="card"><div class="card-head"><h2>What is loaded</h2><span class="tiny muted">month-by-month calendar arrives in the next update</span></div>
        ${r.accounts.length ? `<div class="list">${r.accounts.map(x => `<div class="row" style="cursor:default">${tile(x.account.type === 'credit_card' ? 'credit-card' : 'building-bank', '--c-gray', 'sm')}<div class="mid"><span class="t1">${esc(x.account.name)}</span><span class="t2" style="white-space:normal">${x.ranges.length ? x.ranges.map(fmtRange).join(' · ') : 'No statement loaded yet'}${x.ranges.length > 1 ? ' · <b style="color:var(--bad)">gap in between</b>' : ''}</span></div><div class="amt">${x.txns}<small class="muted"> rows</small></div></div>`).join('')}</div>`
          : '<p class="small muted">Nothing loaded yet. Connect your folder or upload a statement.</p>'}
      </div>
      <div class="card"><div class="card-head"><h2>Statements Tesoro can read</h2></div>
        <div class="list">${READERS.map(x => `<div class="row" style="cursor:default">${tile(x.verified ? 'circle-check' : 'clock-hour-4', x.verified ? '--c-mint' : '--c-gray', 'sm')}<div class="mid"><span class="t1">${esc(x.institution)} ${esc(kindLabel(x.kind))}${x.formats.length === 1 && x.formats[0] === 'pdf' ? ' (PDF)' : ''}</span><span class="t2">${x.verified ? `Checked on a real statement, ${esc(x.verified.on)}` : 'Waiting for a sample statement'}</span></div></div>`).join('')}</div>
      </div>
    </div></div>`;
  $$('[data-go]', main).forEach(b => b.onclick = () => go(b.dataset.go));
  if ($('#folder-card', main)) loadFolderCard(main);
}

// ------------------------------------------------------------------ REVIEW INBOX
async function screenReview(main) {
  main.innerHTML = head('Review', 'Tesoro needs your help') + skeleton();
  const all = await guard(() => api.select('transactions', { eq: { needs_review: true }, order: ['txn_date', false] }));
  if (!all || all === true) return;
  const rows = all.filter(t => t.owner_id === me());
  const groups = {};
  rows.forEach(t => {
    const payee = (parseNarration(t.description).payee || t.merchant || 'Unknown').replace(/\b\d{6,}\b/g, '').replace(/\s{2,}/g, ' ').trim();
    const key = payee.toLowerCase() + '|' + t.direction + '|' + (t.review_reason || '').slice(0, 20);
    (groups[key] ||= { payee, dir: t.direction, reason: t.review_reason, txns: [] }).txns.push(t);
  });
  const list = Object.values(groups).sort((a, b) => sum(b.txns) - sum(a.txns));
  const uncId = S.categories.find(c => c.name === 'Uncategorised')?.id;
  const opts = (g) => {
    const cur = g.txns[0].category_id !== uncId ? g.txns[0].category_id : '';
    const kinds = g.dir === 'credit' ? ['income', 'demat', 'transfer', 'investment', 'expense'] : ['expense', 'investment', 'demat', 'transfer', 'income'];
    return `<option value="">Choose a category…</option>` + kinds.map(k => {
      const cs = S.categories.filter(c => kindOf(c) === k && c.id !== uncId);
      return cs.length ? `<optgroup label="${{ expense: 'Spending', income: 'Income', investment: 'Investments', demat: 'Demat', transfer: 'Transfers (not spending)' }[k]}">${cs.map(c => `<option value="${c.id}" ${c.id === cur ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</optgroup>` : '';
    }).join('');
  };
  main.innerHTML = head('Review', `${rows.length} transaction${rows.length === 1 ? '' : 's'} · ${list.length} payee${list.length === 1 ? '' : 's'}`) + (list.length ? `
    <div class="note" style="margin:0 0 14px">${icon('sparkles', 18)}<span>Answer once per payee. With “Remember” ticked, future statements file these automatically.</span></div>
    ${list.map((g, i) => `<div class="card" data-g="${i}">
      <div class="row" style="cursor:default;padding:0 0 10px">${tile(g.dir === 'credit' ? 'arrow-down-left' : 'arrow-up-right', g.dir === 'credit' ? '--c-mint' : '--c-amber')}
        <div class="mid"><span class="t1" style="white-space:normal">${esc(g.payee)}</span><span class="t2">${g.txns.length}× · ${g.dir === 'credit' ? 'received' : 'paid'} ${fmt(sum(g.txns))} · ${esc(dLabel(g.txns.at(-1).txn_date))}${g.txns.length > 1 ? ' – ' + esc(dLabel(g.txns[0].txn_date)) : ''}</span></div></div>
      <p class="small" style="margin-bottom:10px">${icon('help-circle', 14)} ${esc(g.reason || 'What was this?')}</p>
      <p class="tiny muted" style="margin-bottom:10px;word-break:break-all">${esc(g.txns[0].description || '')}</p>
      <select data-cat="${i}">${opts(g)}</select>
      <div style="display:flex;align-items:center;gap:10px;margin-top:12px;flex-wrap:wrap">
        <label class="check" style="margin:0;flex:1"><input type="checkbox" data-rem="${i}" ${isPerson(g.txns[0]) ? '' : 'checked'}><span>${isPerson(g.txns[0]) ? 'Always use this for this person?' : 'Use this for future payments to this payee'}</span></label>
        <button class="btn sm" data-ok="${i}">Looks right</button><button class="btn sm primary" data-save="${i}">Save</button>
      </div></div>`).join('')}` : `<div class="card empty"><span class="tile" style="background:var(--accent-soft);color:var(--accent-ink)">${icon('circle-check', 28)}</span><h2>All clear</h2><p class="small">Nothing needs your attention.</p></div>`);
  const done = (i, msg) => { const el = $(`[data-g="${i}"]`, main); el.style.opacity = .4; el.style.pointerEvents = 'none'; toast(msg); invalidate(); };
  $$('[data-save]', main).forEach(b => b.onclick = async () => {
    const i = +b.dataset.save, g = list[i], catId = $(`[data-cat="${i}"]`, main).value;
    if (!catId) return toast('Choose a category first', true);
    const ok = await guard(async () => {
      const fin = aStart('applier', `Applying: ${g.payee || 'payee'} → ${cat(catId)?.name}`);
      for (const t of g.txns) await api.update('transactions', t.id, { category_id: catId, needs_review: false, review_reason: null });
      const key = payeeKey(g.txns[0].description, g.payee);
      const rule = $(`[data-rem="${i}"]`, main).checked && key.length >= 3;
      if (rule) await saveRule(key, catId, { direction: g.dir, quiet: true });
      fin(`${g.txns.length} row(s) filed under ${cat(catId)?.name}${rule ? ' · rule saved for future imports' : ''}`);
      return true;
    });
    if (ok) done(i, `Saved ${g.txns.length} · ${cat(catId)?.name}`);
  });
  $$('[data-ok]', main).forEach(b => b.onclick = async () => {
    const i = +b.dataset.ok, g = list[i];
    if (g.txns[0].category_id === uncId) return toast('Choose a category first', true);
    if (await guard(async () => { for (const t of g.txns) await api.update('transactions', t.id, { needs_review: false, review_reason: null }); return true; })) done(i, 'Marked as reviewed');
  });
}

// ------------------------------------------------------------------ IMPORT
function screenImport(main) {
  const mine = S.accounts.filter(a => a.owner_id === me() && a.type !== 'cash' && a.is_active !== false);
  const st = { account: mine.find(a => a.id === store('lastAcc')) || mine[0], rows: null, header: -1, map: null, built: null, vis: 'private', file: null };
  const steps = n => `<div class="steps">${[1, 2, 3].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</div>`;
  const header = head('Import statement', 'Bank & card statements');
  const preload = S.importPreload; S.importPreload = null;

  const step1 = () => {
    main.innerHTML = header + steps(1) + (mine.length ? `
      <div class="card"><h2>Which account is this for?</h2>
        <div class="chips" style="margin:12px 0 0;flex-wrap:wrap">${mine.map(a => `<button class="chip ${a.id === st.account?.id ? 'on' : ''}" data-acc="${a.id}">${icon(a.type === 'credit_card' ? 'credit-card' : 'building-bank', 15)}${esc(a.name)}</button>`).join('')}
          <button class="chip" id="add-acc">${icon('plus', 15)}Add</button></div>
        <div class="field-label">Statement file</div>
        <label class="drop" id="drop"><span class="tile">${icon('file-spreadsheet', 24)}</span><b>Tap to choose, or drop a file here</b><span class="small muted">CSV or Excel (.xls, .xlsx) from net banking</span><input type="file" id="file" accept=".csv,.xls,.xlsx,.txt,.pdf"></label>
        <div class="note">${icon('checks', 18)}<span>Uploading the same statement twice is safe — duplicates are skipped automatically.</span></div>
        <p class="tiny muted" style="margin-top:12px">PDF works for Axis card statements, EPF passbooks and the NSDL CAS; SSY statements are read too. Password-protected PDFs: save an unlocked copy first.</p>
      </div>` : `<div class="card empty"><span class="tile">${icon('building-bank', 26)}</span><h2>Add an account first</h2><p class="small" style="margin-bottom:14px">Add your bank accounts and credit cards, then import their statements.</p><button class="btn primary" id="add-acc">${icon('plus', 18)}Add account</button></div>`);
    $('#add-acc', main)?.addEventListener('click', () => accountSheet(null, () => screenImport(main)));
    $$('[data-acc]', main).forEach(b => b.onclick = () => { st.account = acct(b.dataset.acc); store('lastAcc', st.account.id); $$('[data-acc]', main).forEach(x => x.classList.toggle('on', x === b)); });
    const drop = $('#drop', main);
    if (drop) ['dragenter', 'dragover'].forEach(e => drop.addEventListener(e, () => drop.classList.add('over')));
    if (drop) ['dragleave', 'drop'].forEach(e => drop.addEventListener(e, () => drop.classList.remove('over')));
    $('#file', main)?.addEventListener('change', async e => {
      const file = e.target.files[0]; if (!file) return;
      if (!(await handleFile(file))) e.target.value = '';
    });
  };

  const handleFile = async file => {
    st.file = file;
    if (/\.pdf$/i.test(file.name) || /\b(ssy|sukanya)\b/i.test(file.name.replace(/[_\-.]+/g, ' '))) {
      const res = { imported: 0, dupes: 0, files: 0, warned: 0, created: [], ask: [], needsSetup: [], unknown: [], unverified: [], pdf: [], errors: [], investments: [], oneOff: true }, askBy = {};
      await guard(() => processFile({ file, name: file.name, where: file.name, res, askBy, prefer: st.account }));
      if (Object.keys(askBy).length) res.errors.push(`Choose the card this statement belongs to above (${Object.values(askBy).map(x => idLabel(x.id)).join(', ')}) and upload it again — or put it in your TESORO folder.`);
      invalidate(); folderResultSheet(res); refreshBadge();
      return false;
    }
    const rows = await guard(() => readRows(file));
    if (!rows || rows === true) return false;
    st.rows = rows; st.header = detectHeader(rows);
    if (st.header < 0) { toast("Couldn't find the column headings. Is this a transaction statement?", true); return false; }
    const sig = rows[st.header].map(c => String(c).trim().toLowerCase()).join('|');
    const saved = st.account.import_mapping;
    st.map = saved && saved.signature === sig ? { ...saved } : { ...guessMapping(rows[st.header]), signature: sig };
    step2();
    return true;
  };

  const step2 = () => {
    const hdr = st.rows[st.header];
    const m = st.map;
    const opt = sel => `<option value="-1">— none —</option>` + hdr.map((h, i) => `<option value="${i}" ${+sel === i ? 'selected' : ''}>${esc(h || 'Column ' + (i + 1))}</option>`).join('');
    const sample = st.rows.slice(st.header + 1).find(r => r.some(c => c !== '')) || [];
    const isCard = st.account.type === 'credit_card';
    const remembered = st.account.import_mapping?.signature === m.signature;
    main.innerHTML = header + steps(2) + `
      <div class="card"><div class="card-head"><h2>Check the columns</h2><span class="badge">${icon('file-spreadsheet', 13)}${esc(st.file.name)}</span></div>
        <p class="small muted">${remembered ? 'Using your saved settings for this account.' : 'Matched automatically — fix anything that looks off. It is remembered for next time.'}</p>
        <div class="row2">
          <label class="field"><span>Date</span><select data-k="date">${opt(m.date)}</select></label>
          <label class="field"><span>Description</span><select data-k="description">${opt(m.description)}</select></label>
        </div>
        <label class="field"><span>Amounts are shown as</span><select id="mode"><option value="split" ${m.mode === 'split' ? 'selected' : ''}>Separate debit & credit columns</option><option value="single" ${m.mode === 'single' ? 'selected' : ''}>One amount column</option></select></label>
        <div class="row2 ${m.mode === 'split' ? '' : 'hidden'}" id="split">
          <label class="field"><span>Debit / withdrawal</span><select data-k="debit">${opt(m.debit)}</select></label>
          <label class="field"><span>Credit / deposit</span><select data-k="credit">${opt(m.credit)}</select></label>
        </div>
        <div class="${m.mode === 'single' ? '' : 'hidden'}" id="single">
          <div class="row2">
            <label class="field"><span>Amount</span><select data-k="amount">${opt(m.amount)}</select></label>
            <label class="field"><span>Dr/Cr column</span><select data-k="drcr">${opt(m.drcr)}</select></label>
          </div>
          <label class="field"><span>Plain positive amounts mean</span><select id="pos"><option value="debit" ${(m.positiveIs || (isCard ? 'debit' : 'credit')) === 'debit' ? 'selected' : ''}>Money spent</option><option value="credit" ${(m.positiveIs || (isCard ? 'debit' : 'credit')) === 'credit' ? 'selected' : ''}>Money received</option></select></label>
        </div>
        ${isCard ? '' : `<label class="field"><span>UPI payments from this account were made with</span><select id="upi"><option value="gpay" ${st.account.default_upi_mode === 'gpay' ? 'selected' : ''}>GPay</option><option value="other_upi" ${st.account.default_upi_mode !== 'gpay' ? 'selected' : ''}>Other UPI app</option></select></label>`}
        <div class="switch-row">${icon('users', 20)}<div class="grow"><b>Share these with family</b><small>Off = only you can see them</small></div><label class="switch"><input type="checkbox" id="vis" ${m.visibility === 'shared' ? 'checked' : ''}><i></i></label></div>
        <p class="tiny muted" style="margin-top:12px">First row: ${sample.map(c => esc(c instanceof Date ? c.toDateString() : c)).filter(Boolean).slice(0, 6).join(' · ')}</p>
        <div class="sheet-foot"><button class="btn" id="back">Back</button><button class="btn primary" id="next">Preview ${icon('arrow-right', 17)}</button></div>
      </div>`;
    $$('[data-k]', main).forEach(s => s.onchange = () => { m[s.dataset.k] = +s.value; });
    $('#mode', main).onchange = e => { m.mode = e.target.value; $('#split', main).classList.toggle('hidden', m.mode !== 'split'); $('#single', main).classList.toggle('hidden', m.mode !== 'single'); };
    $('#back', main).onclick = step1;
    $('#next', main).onclick = async () => {
      if (m.date < 0) return toast('Pick the date column', true);
      if (m.mode === 'split' ? (m.debit < 0 && m.credit < 0) : m.amount < 0) return toast('Pick the amount column(s)', true);
      m.positiveIs = $('#pos', main).value;
      st.vis = $('#vis', main).checked ? 'shared' : 'private';
      const upi = $('#upi', main)?.value;
      st.account = { ...st.account, default_upi_mode: upi || st.account.default_upi_mode };
      st.built = await guard(() => buildTransactions(st.rows, st.header, m, { account: st.account, rules: S.rules, categories: S.categories, members: S.familyMembers, visibility: st.vis, householdId: S.householdId }));
      if (!st.built || st.built === true) return;
      if (!st.built.txns.length) return toast('No transactions found with these columns. Check Date and Amount.', true);
      step3();
    };
  };

  const step3 = async () => {
    const { txns, skipped } = st.built;
    main.innerHTML = header + steps(3) + `<div class="card"><p class="small muted">${icon('refresh', 14)} Running reconciliation checks…</p></div>`;
    const check = await guard(() => prepareChecks(st.account, st.rows, st.header, st.built));
    if (!check || check === true) return step2();
    st.check = check;
    const out = txns.filter(t => t.direction === 'debit'), inn = txns.filter(t => t.direction === 'credit');
    const unc = txns.filter(t => cat(t.category_id)?.name === 'Uncategorised').length;
    const dates = txns.map(t => t.txn_date).sort();
    main.innerHTML = header + steps(3) + checksCard(check) + `
      <div class="card"><h2>Looks right?</h2>
        <div class="kpis">
          <div class="kpi"><span>Transactions</span><b>${txns.length}</b></div>
          <div class="kpi"><span>Period</span><b class="small">${dLabel(dates[0])} – ${dLabel(dates.at(-1))}</b></div>
          <div class="kpi"><span>Money out</span><b>${fmt(sum(out))}</b></div>
          <div class="kpi"><span>Money in</span><b class="good">${fmt(sum(inn))}</b></div>
        </div>
        ${unc ? `<p class="small warn">${unc} couldn't be categorised — fix them after importing and the app will learn.</p>` : ''}
        ${skipped ? `<p class="tiny muted">${skipped} heading, total or blank rows ignored.</p>` : ''}
        <div class="list preview">${txns.slice(0, 30).map(t => { const c = cat(t.category_id); return `<div class="row" style="cursor:default">${catTile(c, 'sm')}<div class="mid"><span class="t1">${esc(t.merchant)}</span><span class="t2">${dLabel(t.txn_date)} · ${icon(modeOf(t.payment_mode).i, 12)}${esc(c?.name || '')}</span></div><div class="amt ${t.direction === 'credit' ? 'credit' : ''}">${t.direction === 'credit' ? '+' : '−'}${fmt(t.amount)}</div></div>`; }).join('')}</div>
        ${txns.length > 30 ? `<p class="tiny muted" style="margin-top:8px">…and ${txns.length - 30} more</p>` : ''}
        <div class="sheet-foot"><button class="btn" id="back">Back</button><button class="btn accent" id="go" ${check.status === 'fail' ? 'disabled' : ''}>${icon(check.status === 'fail' ? 'lock' : 'check', 18)}${check.status === 'fail' ? 'Blocked' : `Import ${txns.length}`}</button></div>
      </div>`;
    $('#back', main).onclick = step2;
    $('#go', main).onclick = async e => {
      const btn = e.currentTarget; btn.disabled = true; btn.textContent = 'Importing…';
      const res = await guard(() => commitImport({ account: st.account, fileName: st.file.name, built: st.built, check: st.check, map: st.map, vis: st.vis }));
      if (!res || res === true) { btn.disabled = false; btn.textContent = `Import ${txns.length}`; return; }
      haptic(); invalidate();
      if (preload?.after) await guard(() => preload.after());
      const rep = await guard(runReconciliation);
      const lastMonth = dates.at(-1).slice(0, 7);
      main.innerHTML = header + `<div class="card empty"><span class="tile" style="background:var(--accent-soft);color:var(--accent-ink)">${icon('circle-check', 28)}</span>
        <h2>${res.n} new transaction${res.n === 1 ? '' : 's'} imported</h2>
        <p class="small">${txns.length - res.n ? `${txns.length - res.n} were already in the app and skipped.` : 'Everything was new.'}</p>
        <p class="small">${icon('circle-check', 14)} Statement reconciled${st.check.status === 'warn' ? ' with warnings (see Inbox)' : ' — every check passed'}.${S.openAlerts ? ` <a href="#alerts">${S.openAlerts} item${S.openAlerts > 1 ? 's' : ''} need you →</a>` : ''}</p>
        ${preload ? `<p class="small">Saved the column settings — next month this statement imports by itself. File moved to <b>Processed</b>.</p>` : ''}
        <div class="sheet-foot" style="position:static;background:none"><button class="btn" id="again">Import another</button><button class="btn primary" id="view">View ${mLabel(lastMonth, true)}</button></div></div>`;
      $('#again', main).onclick = () => screenImport(main);
      $('#view', main).onclick = () => { S.month = lastMonth; S.txFilter = { q: '', cat: '', mode: '' }; go('txns'); };
    };
  };
  if (preload) { st.account = preload.account; handleFile(preload.file).then(ok => { if (!ok) step1(); }); }
  else step1();
}

// ------------------------------------------------------------------ IMPORT PIPELINE (checks → save → reconcile)
/** Runs every reconciliation check for a parsed statement against what is already saved. */
async function prepareChecks(account, rows, headerIdx, built) {
  const dates = built.txns.map(t => t.txn_date).sort();
  const [existing, stored] = await Promise.all([
    dates.length ? api.select('transactions', { eq: { account_id: account.id }, gte: { txn_date: dates[0] }, lte: { txn_date: dates.at(-1) } }) : [],
    api.select('account_balances', { eq: { account_id: account.id } }),
  ]);
  return checkStatement({ rows, headerIdx, built, existing, stored, kind: account.type });
}
/** Saves a statement that passed its checks: batch record, transactions (duplicates skipped), daily balances. */
async function commitImport({ account, fileName, built, check, map, vis }) {
  if (check.status === 'fail') throw new Error('Import blocked — this file failed a reconciliation check.');
  const [batch] = await api.insert('import_batches', [{
    household_id: S.householdId, owner_id: me(), account_id: account.id, file_name: fileName, file_type: fileName.split('.').pop().toLowerCase(), row_count: 0,
    status: check.status, checks: check.checks, period_from: check.from, period_to: check.to, opening_balance: check.opening, closing_balance: check.closing,
  }]);
  const inserted = await api.insertIgnore('transactions', built.txns.map(t => ({ ...t, owner_id: me(), import_batch_id: batch.id })), 'owner_id,dedupe_hash');
  await api.update('import_batches', batch.id, { row_count: inserted.length });
  const bal = Object.entries(check.eod || {}).map(([balance_date, balance]) => ({ account_id: account.id, household_id: S.householdId, owner_id: me(), balance_date, balance, batch_id: batch.id }));
  for (let i = 0; i < bal.length; i += 500) await api.upsert('account_balances', bal.slice(i, i + 500), 'account_id,balance_date');
  if (map) { const upd = await api.update('accounts', account.id, { import_mapping: { ...map, visibility: vis || map.visibility || 'private' }, default_upi_mode: account.default_upi_mode || null }); Object.assign(acct(account.id), upd); }
  // Small differences are written to Activity only — no Inbox question (owner's rule). A file that was blocked
  // earlier and now loads closes its old "not imported" question.
  await closeImportQuestions(fileName);
  return { n: inserted.length, batch };
}
const checksCard = check => `<div class="card" style="margin-top:0"><div class="card-head"><h2>Reconciliation</h2><span class="badge" style="${check.status === 'fail' ? 'background:color-mix(in srgb,var(--bad) 15%,transparent);color:var(--bad)' : check.status === 'warn' ? 'background:color-mix(in srgb,var(--warn) 18%,transparent);color:var(--warn)' : 'background:var(--accent-soft);color:var(--accent-ink)'}">${check.status === 'fail' ? 'Blocked' : check.status === 'warn' ? 'Check warnings' : 'All checks passed'}</span></div>
  <div class="list">${check.checks.map(c => `<div class="row" style="cursor:default">${tile(c.status === 'pass' ? 'circle-check' : c.status === 'warn' ? 'alert-triangle' : 'x', c.status === 'pass' ? '--c-mint' : c.status === 'warn' ? '--c-amber' : '--c-rose', 'sm')}<div class="mid"><span class="t1">${esc(c.label)}</span><span class="t2" style="white-space:normal">${esc(c.detail)}</span></div></div>`).join('')}</div>
  ${check.status === 'fail' ? `<p class="small bad" style="margin-top:10px">${icon('lock', 14)} Nothing was saved. A statement must pass every check before it's imported, so your numbers stay exact. Send me this file and I'll fix the reader.</p>` : ''}</div>`;

/** Money sent to or received from one of your own accounts (its number ends in that account's last 4 digits)
 *  is a Self transfer on this side — the spending is counted where the money is finally spent. */
function markOwnTransfers(txns, account) {
  const selfId = S.categories.find(c => c.name === 'Self transfer')?.id;
  const mine = myAccounts().filter(a => a.id !== account.id && a.type === 'bank' && a.last4);
  if (!selfId || !mine.length) return;
  for (const t of txns) {
    const nums = String(t.description || '').match(/\d{9,18}/g) || [];
    if (nums.some(n => mine.some(a => n.endsWith(a.last4))) && /TRANSFER|IB FUNDS|NEFT|IMPS|RTGS|UPI|SI\b|TPT/i.test(t.description || '')) {
      t.category_id = selfId; t.needs_review = false; t.review_reason = null;
    }
  }
}
async function closeImportQuestions(fileName) {
  const open = await api.select('notifications', { eq: { owner_id: me(), status: 'open', kind: 'import' } }).catch(() => []);
  // at a full sweep every old "not imported" question is closed: a file that still can't be read raises it again at the next sync
  for (const n of open.filter(n => !fileName || n.severity === 'warn' || String(n.fingerprint || '').endsWith(':' + fileName))) await api.update('notifications', n.id, { status: 'resolved', resolved_at: new Date().toISOString() });
}
/** Creates or updates notifications (one per fingerprint; a resolved one is not reopened). */
async function notify(list) {
  if (!list.length) return;
  const rows = list.map(n => ({ household_id: S.householdId, owner_id: me(), kind: n.kind, severity: n.severity, title: n.title, body: n.body || null, ref: n.ref || null, fingerprint: n.fingerprint }));
  const existing = await api.select('notifications', { eq: { owner_id: me() } });
  const byFp = Object.fromEntries(existing.map(e => [e.fingerprint, e]));
  const fresh = rows.filter(r => !byFp[r.fingerprint]);
  const upd = rows.filter(r => byFp[r.fingerprint] && byFp[r.fingerprint].status === 'open');
  // a question closed automatically (not answered by you) comes back when its condition is true again
  const back = rows.filter(r => byFp[r.fingerprint] && byFp[r.fingerprint].status === 'resolved' && !byFp[r.fingerprint].answer_choice && (r.kind === 'review' || r.kind === 'import'));
  for (const r of back) await api.update('notifications', byFp[r.fingerprint].id, { status: 'open', resolved_at: null, title: r.title, body: r.body, severity: r.severity, ref: r.ref });
  if (fresh.length) await api.insert('notifications', fresh);
  for (const r of upd) await api.update('notifications', byFp[r.fingerprint].id, { title: r.title, body: r.body, severity: r.severity, ref: r.ref });
}

/**
 * The reconciler: re-checks ALL saved data and turns every gap or doubt into a notification/question.
 * Deterministic — it never guesses, merges or changes amounts on its own.
 */
async function runReconciliation() {
  const finish = aStart('reconciler', 'Full sweep of all saved data');
  await closeImportQuestions(null).catch(() => {});   // old 'small difference' questions are no longer asked
  const [txns, batches, holdings, htx, notes] = await Promise.all([
    api.select('transactions', { order: ['txn_date', true] }),
    api.select('import_batches', { eq: { owner_id: me() } }),
    api.select('holdings', { eq: { household_id: S.householdId } }),
    api.select('holding_txns', { eq: { household_id: S.householdId } }),
    api.select('notifications', { eq: { owner_id: me() } }),
  ]);
  const mine = txns.filter(t => t.owner_id === me());
  aEmit('reconciler', 'Loaded saved data', { level: 'pass', detail: `${mine.length} transactions · ${batches.length} statements · ${holdings.length} investments` });
  const found = [];
  const report = { accounts: [], transfers: null, duplicates: 0, review: 0, ssy: [] };
  // 1. Coverage per account: which periods are loaded, and gaps between statements
  for (const a of S.accounts.filter(a => a.owner_id === me() && a.type !== 'cash')) {
    const bs = batches.filter(b => b.account_id === a.id && b.period_from).sort((x, y) => (x.period_from < y.period_from ? -1 : 1));
    const merged = [];
    for (const b of bs) { const last = merged.at(-1); if (last && b.period_from <= addDays(last.to, 1)) { if (b.period_to > last.to) { last.to = b.period_to; last.closing = b.closing_balance; } } else merged.push({ from: b.period_from, to: b.period_to, opening: b.opening_balance, closing: b.closing_balance }); }
    // a gap of a few days between statements is the bank's billing day or a weekend, not a missing statement
    for (let i = 1; i < merged.length; i++) if (dayDiff(merged[i - 1].to, merged[i].from) > 5) found.push({ kind: 'gap', severity: 'question', title: `${a.name}: statements missing`, body: `Nothing loaded from ${addDays(merged[i - 1].to, 1)} to ${addDays(merged[i].from, -1)}. Please add that statement so no transaction is missed.`, fingerprint: `gap:${a.id}:${merged[i - 1].to}:${merged[i].from}` });
    const failed = bs.filter(b => b.status === 'warn');
    report.accounts.push({ account: a, ranges: merged, statements: bs.length, warnings: failed.length, txns: mine.filter(t => t.account_id === a.id).length });
  }
  { const gaps = found.filter(f => f.kind === 'gap').length; aEmit('reconciler', 'Statement coverage', { level: gaps ? 'question' : 'pass', detail: `${report.accounts.length} accounts · ${gaps ? gaps + ' gap(s) between statements' : 'no gaps between loaded statements'}` }); }
  // 2. Transfers between your own accounts must appear on both sides. Unpaired ones are written to Activity, not asked:
  // they can't cause double counting, and the other statement usually just isn't loaded yet (owner's rule, 31 Dec 2026)
  const quiet = [];
  const selfId = S.categories.find(c => c.name === 'Self transfer')?.id;
  const outs = mine.filter(t => t.category_id === selfId && t.direction === 'debit' && t.account_id);
  const coverage = report.accounts.flatMap(r => r.ranges.map(g => ({ account_id: r.account.id, from: g.from, to: g.to })));
  const credits = mine.filter(t => t.direction === 'credit' && t.account_id);
  const tp = pairTransfers(outs, credits, coverage);
  report.transfers = { matched: tp.matched.length, unmatched: tp.unmatched.length, notLoaded: tp.notLoaded.length };
  tp.unmatched.forEach(o => (ASK_TRANSFERS ? found : quiet).push({ kind: 'transfer', severity: 'question', title: `Transfer of ${fmt(o.amount)} on ${dLabel(o.txn_date)} not found in the other account`, body: `${acct(o.account_id)?.name || 'An account'} sent ${fmt(o.amount)} as a self transfer, but no matching credit appears in your other loaded accounts within 3 days. Where did it go?`, ref: { txn: o.id }, fingerprint: `transfer:${o.id}` }));
  // a credit that pairs exactly with money you sent from your own account is that same money arriving: label it
  // Self transfer on both sides automatically, so it is neither income nor spending (owner's rule, 31 Dec 2026)
  for (const [o, c] of tp.matched) for (const t of [o, c]) if (t.category_id !== selfId && selfId) { await api.update('transactions', t.id, { category_id: selfId, needs_review: false, review_reason: null }); t.category_id = selfId; }
  const relabel = [];
  if (relabel.length) found.push({ kind: 'transfer-label', severity: 'question', title: `${relabel.length} incoming transfer${relabel.length > 1 ? 's' : ''} match money you sent yourself`, body: 'They pair exactly (same amount, within 3 days) with self transfers from your other account. Mark them as Self transfer so they are not counted as income?', ref: { ids: relabel }, fingerprint: `transfer-label:${relabel.length}:${relabel[0]}` });
  aEmit('reconciler', 'Self transfers on both sides', { level: tp.unmatched.length ? 'question' : 'pass', detail: `${tp.matched.length} paired · ${tp.unmatched.length} unpaired · ${tp.notLoaded.length} other side not loaded yet` });
  // 2b. Credit card bills: every payment leaving a bank account must arrive on a card statement, and every payment a card received must have left a bank account
  const billId = S.categories.find(c => c.name === 'Credit card bill')?.id;
  const typeOf = id => acct(id)?.type;
  const billOuts = mine.filter(t => t.category_id === billId && t.direction === 'debit' && typeOf(t.account_id) === 'bank');
  const cardIns = mine.filter(t => t.direction === 'credit' && typeOf(t.account_id) === 'credit_card' && t.category_id === billId);
  const cardCov = coverage.filter(c => typeOf(c.account_id) === 'credit_card'), bankCov = coverage.filter(c => typeOf(c.account_id) === 'bank');
  const bp = pairTransfers(billOuts, cardIns, cardCov);
  const back = pairTransfers(cardIns, billOuts, bankCov);
  report.cardBills = { matched: bp.matched.length, unmatched: bp.unmatched.length + back.unmatched.length, notLoaded: bp.notLoaded.length + back.notLoaded.length };
  bp.unmatched.forEach(o => (ASK_TRANSFERS ? found : quiet).push({ kind: 'cardbill', severity: 'question', title: `Card payment of ${fmt(o.amount)} on ${dLabel(o.txn_date)} not found on a card statement`, body: `${acct(o.account_id)?.name || 'Your bank'} paid ${fmt(o.amount)} towards a credit card, but no loaded card statement shows it arriving within 3 days. Which card was it for — or is that card's statement not loaded yet?`, ref: { txn: o.id }, fingerprint: `cardbill:${o.id}` }));
  back.unmatched.forEach(c => (ASK_TRANSFERS ? found : quiet).push({ kind: 'cardbill', severity: 'question', title: `${acct(c.account_id)?.name || 'Card'} received ${fmt(c.amount)} on ${dLabel(c.txn_date)} — paid from where?`, body: `No loaded bank account shows this payment leaving within 3 days. Was it paid from another account (e.g. one not in Tesoro), or through CRED?`, ref: { txn: c.id }, fingerprint: `cardbill-in:${c.id}` }));
  aEmit('reconciler', 'Card bills on both sides', { level: report.cardBills.unmatched ? 'question' : 'pass', detail: `${report.cardBills.matched} paired · ${report.cardBills.unmatched} unpaired · ${report.cardBills.notLoaded} other side not loaded yet` });
  // 3. Manual entries that may duplicate an imported one
  const dups = possibleDuplicates(mine);
  report.duplicates = dups.length;
  dups.forEach(d => found.push({ kind: 'duplicate', severity: 'question', title: `Same payment twice? ${fmt(d.manual.amount)}`, body: `You added “${d.manual.merchant || 'an expense'}” on ${dLabel(d.manual.txn_date)} by hand, and the statement has ${fmt(d.imported.amount)} on ${dLabel(d.imported.txn_date)} (${(d.imported.merchant || '').slice(0, 30)}). If they're the same, the manual one should go so it isn't counted twice.`, ref: { manual: d.manual.id, imported: d.imported.id }, fingerprint: `dup:${d.manual.id}:${d.imported.id}` }));
  aEmit('reconciler', 'Typed vs imported duplicates', { level: dups.length ? 'question' : 'pass', detail: dups.length ? `${dups.length} possible — asking you` : 'none found' });
  // 4. Items waiting for your answer
  report.review = mine.filter(t => t.needs_review).length;
  if (report.review) found.push({ kind: 'review', severity: 'question', title: `${report.review} transaction${report.review > 1 ? 's' : ''} need a category`, body: "Tesoro couldn't be sure what these were for. Answer once per payee in Review.", fingerprint: `review:open` });
  aEmit('reconciler', 'Categories confirmed', { level: report.review ? 'question' : 'pass', detail: report.review ? `${report.review} waiting in Review` : 'every row has a category' });
  // 5. SSY interest, per account
  for (const h of holdings.filter(h => h.asset_type === 'ssy')) {
    const ledger = htx.filter(x => x.holding_id === h.id).map(x => ({ date: x.txn_date, amount: Number(x.amount), kind: x.kind }));
    const dates = ledger.map(x => x.date).sort();
    const res = ssyVerify(ledger, dates.length ? { from: dates[0], to: dates.at(-1) } : null, h.name);
    report.ssy.push({ holding: h, findings: res });
    res.filter(f => f.severity !== 'pass').forEach(f => found.push({ kind: 'ssy', severity: f.severity === 'fail' ? 'fail' : f.severity, title: f.title, body: f.body, ref: { holding: h.id }, fingerprint: `ssy:${h.id}:${f.fy || 'x'}:${f.title}` }));
  }
  { const s = report.ssy.flatMap(x => x.findings); aEmit('reconciler', 'SSY interest', { level: s.some(f => f.severity === 'fail') ? 'fail' : s.some(f => f.severity !== 'pass') ? 'question' : 'pass', detail: report.ssy.length ? `${report.ssy.length} account(s) · ${s.filter(f => f.severity === 'pass').length} year(s) verified` : 'no SSY accounts yet' }); }
  // 6. Insurance premiums due in the next 30 days
  holdings.filter(h => h.asset_type === 'insurance' && h.next_premium_due && (new Date(h.next_premium_due) - Date.now()) / 864e5 <= 30)
    .forEach(h => found.push({ kind: 'premium', severity: 'info', title: `${h.name}: premium due ${dLabel(h.next_premium_due)}`, body: h.premium_amount ? `${fmt(h.premium_amount)} · ${h.holder_label}` : h.holder_label, ref: { holding: h.id }, fingerprint: `premium:${h.id}:${h.next_premium_due}` }));
  await notify(found);
  // close reconciler-owned notifications whose condition no longer exists
  const live = new Set(found.map(f => f.fingerprint));
  const auto = ['gap', 'transfer', 'transfer-label', 'cardbill', 'duplicate', 'review', 'ssy', 'premium'];
  for (const n of notes.filter(n => n.status === 'open' && auto.includes(n.kind) && !live.has(n.fingerprint))) await api.update('notifications', n.id, { status: 'resolved', resolved_at: new Date().toISOString() });
  report.at = new Date().toISOString();
  { const q = found.filter(f => f.severity === 'question').length, fl = found.filter(f => f.severity === 'fail').length; finish(fl ? `Sweep done · ${fl} failed · ${q} question(s)` : q ? `Sweep done · ${q} question(s) for you` : 'Sweep done · all reconciled', fl ? 'fail' : q ? 'question' : 'done'); }
  S.recon = report;
  store('reconAt', report.at);
  await refreshBadge();
  return report;
}
const ASK_TRANSFERS = false;
const dayDiff = (a, b) => Math.round((new Date(b + 'T00:00') - new Date(a + 'T00:00')) / 864e5);
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00'); d.setDate(d.getDate() + n); return isoDate(d); };
async function refreshBadge() {
  const open = (await api.select('notifications', { eq: { owner_id: me() } })).filter(n => n.status === 'open');
  S.openAlerts = open.length;
  $$('[data-badge]').forEach(el => { el.textContent = open.length || ''; el.classList.toggle('hidden', !open.length); });
}

// ------------------------------------------------------------------ STATEMENTS FOLDER (read locally, never uploaded)

const myAccounts = () => S.accounts.filter(a => a.owner_id === me() && a.type !== 'cash' && a.is_active !== false);
const idKey = id => `${id.institution}|${id.kind}|${id.last4}`;
const idLabel = id => `${id.institution} ${id.kind === 'credit_card' ? 'card' : 'account'} ··${id.last4}`;
async function createAccountFor(id) {
  const row = { name: accountNameFor(id), institution: id.institution, type: id.kind, last4: id.last4, household_id: S.householdId, owner_id: me() };
  const a = (await api.insert('accounts', [row]))[0]; S.accounts.push(a); return a;
}

// Loads ONE statement: identify → reader → account → read → prove (file gate) → save.
// Used by folder sync and by the test run on the Agents screen (dryRun: nothing is saved).
async function processFile({ file, name, where, res, askBy, after = null, dryRun = false, prefer = null }) {
  const F = where;
  aEmit('loader', 'Found a file', { detail: where, file: F, stage: 'found' });
  if (/\.pdf$/i.test(name)) return processPdf({ file, name, where, res, askBy, after, dryRun, F, prefer });
  const rows = await aStep('loader', 'Read the file', async () => { const r = await readRows(file); return aRep(r, 'pass', `${r.length} lines read on this device`); }, { file: F, stage: 'read' });
  const h = detectHeader(rows);
  const id = identifyStatement(rows, name, h);
  if (id.conflict) { res.errors.push(`${where}: ${id.conflict} Not imported.`); aEmit('loader', 'File name and statement disagree', { level: 'fail', detail: id.conflict, file: F, stage: 'identify' }); return; }
  if (!id.institution || !id.kind || !id.last4) {
    const missing = [!id.institution && 'bank name', !id.kind && 'account or card', !id.last4 && 'last 4 digits'].filter(Boolean);
    res.unknown.push({ where, missing });
    aEmit('loader', "Couldn't tell which account", { level: 'question', detail: `Missing: ${missing.join(', ')}. Nothing guessed.`, file: F, stage: 'identify' });
    return;
  }
  const both = id.source?.statement?.last4 && id.source?.fileName?.last4;
  aEmit('loader', `Identified ${idLabel(id)}`, { level: 'pass', detail: both ? 'file name and statement agree' : id.source?.statement?.last4 ? 'from the statement' : 'from the file name', file: F, stage: 'identify' });
  const rd = readerFor(id);
  if (rd && id.kind === 'ssy') { aEmit('reader', `Reader ${rd.id}`, { level: 'pass', detail: `verified ${rd.verified.on} · proof: ${rd.proof}`, file: F, stage: 'reader' }); return importSsy({ id, rows, h, name, where, res, after, dryRun, F }); }
  if (!rd) { res.unverified.push({ where, label: idLabel(id) }); aEmit('reader', `No verified reader yet for ${idLabel(id)}`, { level: 'question', detail: 'The file waits. Send a sample to build one.', file: F, stage: 'reader' }); return; }
  aEmit('reader', `Reader ${rd.id}`, { level: 'pass', detail: `verified ${rd.verified.on} · proof: ${rd.proof}`, file: F, stage: 'reader' });
  let account;
  if (dryRun) account = { id: 'test-run', type: id.kind, name: `Test ${idLabel(id)}`, default_upi_mode: 'gpay' };
  else {
    const m = matchAccount(id, myAccounts()); account = m.account;
    if (!account) {
      if (m.candidates.length) { (askBy[idKey(id)] ||= { id, candidates: m.candidates, files: [] }).files.push(where); aEmit('loader', `Which account is ${idLabel(id)}?`, { level: 'question', detail: 'Asked once, then automatic', file: F, stage: 'account' }); return; }
      account = await createAccountFor(id); res.created.push(account.name);
      aEmit('loader', `New account ${account.name}`, { level: 'pass', detail: 'named from the statement', file: F, stage: 'account' });
    } else aEmit('loader', `Matched to ${account.name}`, { level: 'pass', file: F, stage: 'account' });
  }
  if (h < 0) { res.errors.push(`${where}: couldn't find the column headings`); aEmit('loader', 'No column headings found', { level: 'fail', file: F, stage: 'parse' }); return; }
  const sig = rows[h].map(c => String(c).trim().toLowerCase()).join('|');
  let map = account.import_mapping?.signature === sig ? account.import_mapping : null, auto = false;
  if (!map) {
    const g = guessMapping(rows[h]);
    const bankOk = id.kind === 'bank' && g.date >= 0 && g.description >= 0 && g.mode === 'split' && g.balance >= 0;
    const cardOk = id.kind === 'credit_card' && g.date >= 0 && g.description >= 0 && g.amount >= 0 && g.drcr >= 0;
    if (bankOk || cardOk) { map = { ...g, signature: sig, visibility: 'private' }; auto = true; }
    else { res.needsSetup.push({ folder: where.split(' / ')[0], name, file, account, after }); aEmit('loader', 'New column layout — set up once', { level: 'question', file: F, stage: 'parse' }); return; }
  }
  const built = await aStep('loader', 'Turn rows into transactions', async () => {
    const b = await buildTransactions(rows, h, map, { account, rules: S.rules, categories: S.categories, members: S.familyMembers, visibility: map.visibility || 'private', householdId: S.householdId });
    markOwnTransfers(b.txns, account);
    const rv = b.txns.filter(t => t.needs_review).length;
    return aRep(b, 'pass', `${b.txns.length} transactions · ${b.txns.length - rv} categorised · ${rv} to ask you`);
  }, { file: F, stage: 'parse' });
  const done = aStart('reconciler', `File gate · ${name}`);
  const check = dryRun ? checkStatement({ rows, headerIdx: h, built, existing: [], stored: [], kind: account.type }) : await prepareChecks(account, rows, h, built);
  for (const c of check.checks) { aEmit('reconciler', c.label, { level: c.status, detail: c.detail, file: F, stage: 'prove' }); aCount('reconciler', c.status); }
  // Columns read automatically are only trusted when the bank's own numbers prove them right.
  const proof = check.checks.find(c => c.id === (id.kind === 'credit_card' ? 'summary' : 'chain'));
  if (check.status === 'fail' || (auto && proof?.status === 'fail')) {
    const why = check.checks.filter(c => c.status === 'fail' || (auto && c === proof)).map(c => `${c.label}: ${c.detail}`).join(' · ');
    res.errors.push(`${where}: BLOCKED — ${why}`);
    done(`Blocked ${name} — nothing saved`, 'fail');
    if (!dryRun) await notify([{ kind: 'import', severity: 'fail', title: `${name} was not imported`, body: why, fingerprint: `blocked:${account.id}:${name}` }]);
    return;
  }
  done(`${name} passed the gate`, check.status === 'warn' ? 'warn' : 'done');
  if (dryRun) { res.tested = (res.tested || 0) + 1; aEmit('loader', 'Test run — nothing saved', { level: 'pass', detail: `${built.txns.length} transactions would be saved`, file: F, stage: 'save' }); return; }
  const { n } = await aStep('loader', 'Save to your database', async () => { const r = await commitImport({ account, fileName: name, built, check, map: auto ? map : undefined, vis: map.visibility }); return aRep(r, 'pass', `${r.n} new · ${built.txns.length - r.n} already saved, skipped`); }, { file: F, stage: 'save' });
  res.imported += n; res.dupes += built.txns.length - n; res.files++; if (check.status === 'warn') res.warned++;
  aCount('loader', 'rows', n); aCount('loader', 'files');
  if (after) { await after(); aEmit('loader', 'Moved to Processed', { level: 'pass', file: F, stage: 'save' }); }
}

// ------------------------------------------------------------------ PDF statements and investment statements
// PDFs (Axis card, EPF passbook, NSDL CAS) are read on this device with pdf.js; SSY statements are bank-style sheets.
// Same rule as bank files: the document's own totals must prove the reading, or nothing is saved.
const invLabel = id => `${id.institution} ${kindLabel(id.kind)}${id.last4 ? ' ··' + id.last4 : ''}`;
async function processPdf({ file, name, where, res, askBy, after, dryRun, F, prefer }) {
  let doc;
  try { doc = await aStep('loader', 'Read the PDF', async () => { const r = await pdfLines(await file.arrayBuffer()); return aRep(r, 'pass', `${r.pages} page(s) read on this device`); }, { file: F, stage: 'read' }); }
  catch (e) { res.errors.push(`${where}: ${e.message}`); aEmit('loader', "Couldn't read the PDF", { level: 'fail', detail: e.message, file: F, stage: 'read' }); return; }
  const id = identifyPdf(doc.lines, name);
  if (!id) { res.unknown.push({ where, missing: ['what kind of statement this is'] }); aEmit('loader', "Couldn't tell what this PDF is", { level: 'question', detail: 'Not an Axis card statement, EPF passbook or NSDL CAS. Nothing guessed.', file: F, stage: 'identify' }); return; }
  const fn = fromFileName(name);
  if (fn.last4 && id.last4 && fn.last4 !== id.last4 && id.kind === 'credit_card') { res.errors.push(`${where}: the file name says ··${fn.last4} but the statement says ··${id.last4}. Not imported.`); aEmit('loader', 'File name and statement disagree', { level: 'fail', file: F, stage: 'identify' }); return; }
  aEmit('loader', `Identified ${invLabel(id)}`, { level: 'pass', detail: 'from the statement itself', file: F, stage: 'identify' });
  const rd = readerFor(id);
  if (!rd) { res.unverified.push({ where, label: invLabel(id) }); aEmit('reader', `No verified reader yet for ${invLabel(id)}`, { level: 'question', file: F, stage: 'reader' }); return; }
  aEmit('reader', `Reader ${rd.id}`, { level: 'pass', detail: `verified ${rd.verified.on} · proof: ${rd.proof}`, file: F, stage: 'reader' });
  if (id.kind === 'credit_card') return importPdfCard({ id, doc, name, where, res, askBy, after, dryRun, F, prefer });
  const parsed = id.kind === 'epf' ? parseEpfPassbook(doc.lines) : parseNsdlCas(doc.lines);
  if (!gate(parsed, { name, where, res, dryRun, F, key: `${id.kind}:${id.last4}` })) return;
  if (dryRun) { res.tested = (res.tested || 0) + 1; aEmit('loader', 'Test run — nothing saved', { level: 'pass', file: F, stage: 'save' }); return; }
  const r = await aStep('loader', 'Save to Investments', async () => {
    const out = id.kind === 'epf' ? await saveEpf(parsed, name) : await saveCas(parsed, name);
    return aRep(out, 'pass', out.summary);
  }, { file: F, stage: 'save' });
  res.investments = [...(res.investments || []), `${where}: ${r.summary}`]; res.files++;
  if (after) { await after(); aEmit('loader', 'Moved to Processed', { level: 'pass', file: F, stage: 'save' }); }
}

/** The reconciler's file gate for a parsed document: any failed check blocks it and raises a question. */
function gate(parsed, { name, where, res, dryRun, F, key }) {
  const done = aStart('reconciler', `File gate · ${name}`);
  for (const c of parsed.checks) { aEmit('reconciler', c.label, { level: c.status, detail: c.detail, file: F, stage: 'prove' }); aCount('reconciler', c.status); }
  if (parsed.status === 'fail') {
    const why = parsed.checks.filter(c => c.status === 'fail').map(c => `${c.label}: ${c.detail}`).join(' · ');
    res.errors.push(`${where}: BLOCKED — ${why}`);
    done(`Blocked ${name} — nothing saved`, 'fail');
    if (!dryRun) notify([{ kind: 'import', severity: 'fail', title: `${name} was not imported`, body: why, fingerprint: `blocked:${key}:${name}` }]);
    return false;
  }
  done(`${name} passed the gate`, parsed.status === 'warn' ? 'warn' : 'done');
  return true;
}

async function importPdfCard({ id, doc, name, where, res, askBy, after, dryRun, F, prefer }) {
  const p = parseAxisCard(doc.lines);
  let account;
  if (dryRun) account = { id: 'test-run', type: 'credit_card', name: `Test ${invLabel(id)}` };
  else {
    const m = matchAccount(id, myAccounts()); account = m.account;
    // uploaded by hand with an account chosen: that choice answers "which account?"
    if (!account && prefer && m.candidates.some(a => a.id === prefer.id)) { account = prefer; if (!prefer.last4) { const u = await api.update('accounts', prefer.id, { last4: id.last4 }); Object.assign(acct(prefer.id) || {}, u || { last4: id.last4 }); } }
    if (!account) {
      if (m.candidates.length) { (askBy[idKey(id)] ||= { id, candidates: m.candidates, files: [] }).files.push(where); aEmit('loader', `Which account is ${idLabel(id)}?`, { level: 'question', file: F, stage: 'account' }); return; }
      account = await createAccountFor(id); res.created.push(account.name);
    }
  }
  // the statement's rows, laid out like a card sheet, so categories, learning rules and duplicate fingerprints work the same way
  const dd = iso => iso.split('-').reverse().join('/');
  const rows = [['Date', 'Description', 'Amount', 'Debit / Credit'], ...p.txns.map(t => [dd(t.date), t.description, t.amount, t.direction === 'credit' ? 'Cr' : 'Dr'])];
  const map = { ...guessMapping(rows[0]), positiveIs: 'debit' };
  const built = await buildTransactions(rows, 0, map, { account, rules: S.rules, categories: S.categories, members: S.familyMembers, visibility: 'private', householdId: S.householdId });
  // the card's own summary is the proof; add continuity with earlier statements of this card
  const checks = [...p.checks];
  const stored = dryRun ? [] : await api.select('account_balances', { eq: { account_id: account.id } });
  const sd = p.facts.statementDate, same = stored.find(s => s.balance_date === sd);
  if (same && Math.abs(same.balance - p.facts.total) >= 0.005) checks.push({ id: 'continuity', label: 'Agrees with earlier statements', status: 'fail', detail: `A statement dated ${sd} was imported before with ${fmt(same.balance)} owed; this one says ${fmt(p.facts.total)}.` });
  else { const before = stored.filter(s => s.balance_date < sd).sort((a, b) => a.balance_date < b.balance_date ? 1 : -1)[0]; if (before && Math.abs(before.balance - p.facts.previous) >= 0.005) checks.push({ id: 'continuity', label: 'Agrees with earlier statements', status: 'warn', detail: `Gap: the statement of ${before.balance_date} ended at ${fmt(before.balance)} owed, but this one starts at ${fmt(p.facts.previous)}. A statement in between is missing.` }); }
  const parsed = { checks, status: checks.some(c => c.status === 'fail') ? 'fail' : checks.some(c => c.status === 'warn') ? 'warn' : 'pass' };
  if (!gate(parsed, { name, where, res, dryRun, F, key: account.id })) return;
  if (dryRun) { res.tested = (res.tested || 0) + 1; aEmit('loader', 'Test run — nothing saved', { level: 'pass', detail: `${built.txns.length} transactions would be saved`, file: F, stage: 'save' }); return; }
  const check = { status: parsed.status, checks, from: p.facts.from, to: sd, opening: p.facts.previous, closing: p.facts.total, eod: sd ? { [sd]: p.facts.total } : {} };
  const { n } = await aStep('loader', 'Save to your database', async () => { const r = await commitImport({ account, fileName: name, built, check }); return aRep(r, 'pass', `${r.n} new · ${built.txns.length - r.n} already saved, skipped`); }, { file: F, stage: 'save' });
  res.imported += n; res.dupes += built.txns.length - n; res.files++; if (parsed.status === 'warn') res.warned++;
  if (after) { await after(); aEmit('loader', 'Moved to Processed', { level: 'pass', file: F, stage: 'save' }); }
}

/** Finds the holding a statement belongs to: by its number first, then by the person's name; never picks between two. */
async function holdingFor({ asset, last4, nameHint, newName, platform }) {
  const hs = await api.select('holdings', { eq: { household_id: S.householdId } });
  const same = hs.filter(h => h.asset_type === asset);
  const byNum = same.filter(h => last4 && String(h.identifier || '').endsWith(last4));
  if (byNum.length === 1) return { holding: byNum[0] };
  if (byNum.length > 1) return { ask: `${byNum.length} ${asset.toUpperCase()} holdings end in ··${last4}` };
  const open = same.filter(h => !h.identifier);
  const hint = String(nameHint || '').toLowerCase();
  const byName = hint ? open.filter(h => `${h.name} ${h.holder_label}`.toLowerCase().includes(hint)) : [];
  if (byName.length === 1) { const upd = await api.update('holdings', byName[0].id, { identifier: `··${last4}` }); return { holding: upd || { ...byName[0], identifier: `··${last4}` } }; }
  const member = (S.familyMembers || []).find(m => hint && [m.name, ...(m.nicknames || [])].some(x => String(x).toLowerCase() === hint));
  const exists = (await api.select('holdings', { eq: { household_id: S.householdId, identifier: `··${last4}`, source: 'import' } }))[0];
  if (exists) return { holding: exists };
  const [h] = await api.insert('holdings', [{ household_id: S.householdId, asset_type: asset, name: newName, identifier: `··${last4}`, holder_label: member?.name || nameHint || 'Me', member_id: member?.id || null, platform, source: 'import', current_value: 0, invested_amount: null }]);
  // a holding typed in by hand for the same thing would now be counted twice: ask, don't merge on a guess
  if (open.length) await notify([{ kind: 'newhold', severity: 'question', title: `New ${asset.toUpperCase()} holding: ${newName} ··${last4}`, body: `Tesoro added it from the statement. You also have ${open.map(x => `“${x.name}”`).join(', ')} without an account number. If one of them is the same account, delete it in Investments so it isn't counted twice.`, fingerprint: `newhold:${asset}:${last4}` }]);
  return { holding: h, created: true };
}

/** Writes ledger entries for a holding. Entries already saved are skipped by their fingerprint; an older "opening" entry
 *  is replaced when a statement from before it arrives, so balances are never counted twice. */
async function saveLedger(holding, entries, { fileName, from }) {
  const existing = await api.select('holding_txns', { eq: { holding_id: holding.id } });
  const superseded = existing.filter(e => e.kind === 'opening' && from && e.txn_date >= from);
  for (const e of superseded) await api.remove('holding_txns', e.id);
  const keep = existing.filter(e => !superseded.includes(e));
  const hasEarlier = keep.some(e => e.txn_date < from);
  const rows = entries.filter(e => !(e.kind === 'opening' && hasEarlier)).map(e => ({ holding_id: holding.id, household_id: S.householdId, txn_date: e.date, kind: e.kind, amount: e.amount, description: e.description, source: 'import', dedupe_hash: e.key }));
  const inserted = rows.length ? await api.insertIgnore('holding_txns', rows, 'holding_id,dedupe_hash') : [];
  const all = await api.select('holding_txns', { eq: { holding_id: holding.id } });
  const balance = Math.round(all.reduce((a, e) => a + Number(e.amount), 0) * 100) / 100;
  const asOf = all.map(e => e.txn_date).sort().at(-1);
  await api.update('holdings', holding.id, { current_value: balance, as_of_date: asOf, invested_amount: Math.round(all.filter(e => ['opening', 'deposit', 'withdrawal'].includes(e.kind)).reduce((a, e) => a + Number(e.amount), 0) * 100) / 100 });
  return { inserted: inserted.length, balance, hasEarlier };
}

async function importSsy({ id, rows, h, name, where, res, after, dryRun, F }) {
  const map = guessMapping(rows[h]);
  if (!(map.date >= 0 && map.mode === 'split' && map.balance >= 0)) { res.errors.push(`${where}: the SSY statement's columns were not recognised.`); return; }
  const built = await buildTransactions(rows, h, map, { account: { id: null, type: 'bank' }, rules: [], categories: S.categories, householdId: S.householdId, visibility: 'private' });
  const check = checkStatement({ rows, headerIdx: h, built, existing: [], stored: [], kind: 'bank' });
  if (!gate(check, { name, where, res, dryRun, F, key: `ssy:${id.last4}` })) return;
  if (dryRun) { res.tested = (res.tested || 0) + 1; return; }
  // the account holder's first name is printed above the table ("NAME SURNAME U/G …"); it only helps find or name the holding
  const title = rows.slice(0, h).map(r => r.filter(Boolean).join(' ')).find(l => /\bU\/G\b/i.test(l)) || '';
  const first = title.split(/\s+/)[0] || '';
  const nice = first ? first[0] + first.slice(1).toLowerCase() : '';
  const opened = rows.slice(0, h).map(r => r.join(' ')).join(' ').match(/Open Date\s*:\s*(\d{2}\/\d{2}\/\d{4})/i);
  const found = await holdingFor({ asset: 'ssy', last4: id.last4, nameHint: nice, newName: `Sukanya Samriddhi${nice ? ' – ' + nice : ''}`, platform: 'HDFC Bank' });
  if (found.ask) { res.errors.push(`${where}: waits — ${found.ask}. Open Investments and keep the number on one of them only.`); return; }
  const hold = found.holding;
  if (opened && !hold.opened_on) await api.update('holdings', hold.id, { opened_on: opened[1].split('/').reverse().join('-') }).catch(() => {});
  const first0 = built.txns.map(t => t.txn_date).sort()[0];
  const entries = [];
  if (check.opening != null) entries.push({ date: addDays(first0, -1), kind: 'opening', amount: check.opening, description: 'Opening balance (from statement)', key: `ssy|${id.last4}|ob|${first0}` });
  for (const t of built.txns) entries.push({ date: t.txn_date, kind: t.direction === 'debit' ? 'withdrawal' : /interest/i.test(t.description || '') ? 'interest' : 'deposit', amount: t.direction === 'debit' ? -t.amount : t.amount, description: t.description, key: t.dedupe_hash });
  const r = await saveLedger(hold, entries, { fileName: name, from: first0 });
  // continuity: if earlier entries exist, the ledger must reach exactly this statement's closing balance
  if (r.hasEarlier && check.closing != null && Math.abs(r.balance - check.closing) >= 0.005) await notify([{ kind: 'import', severity: 'warn', title: `${hold.name}: balance doesn't join up`, body: `After ${name}, Tesoro's record is ${fmt(r.balance)} but the statement closes at ${fmt(check.closing)}. A statement in between may be missing.`, fingerprint: `ssy-join:${hold.id}:${check.to}` }]);
  res.investments = [...(res.investments || []), `${where}: ${hold.name} — ${r.inserted} new entries, balance ${fmt(r.balance)}${found.created ? ' (new holding)' : ''}`]; res.files++;
  if (after) { await after(); aEmit('loader', 'Moved to Processed', { level: 'pass', file: F, stage: 'save' }); }
}

async function saveEpf(p, fileName) {
  const found = await holdingFor({ asset: 'epf', last4: p.memberId.slice(-4), nameHint: '', newName: `EPF – ${p.establishment?.name || 'employer'}`, platform: 'EPFO' });
  if (found.ask) throw new Error(`Which EPF holding? ${found.ask}`);
  const entries = epfLedger(p);
  const from = entries.map(e => e.date).sort()[0];
  const r = await saveLedger(found.holding, entries, { fileName, from });
  return { summary: `${found.holding.name} — ${r.inserted} new entries, balance ${fmt(r.balance)} (pension kept aside)` };
}

async function saveCas(p, fileName) {
  const hs = await api.select('holdings', { eq: { household_id: S.householdId } });
  let created = 0, updated = 0, closed = 0;
  const seen = new Set();
  for (const a of p.accounts) {
    const platform = a.type === 'MF' ? 'Mutual fund (direct)' : `${(a.dp || '').replace(/\s+(LIMITED|LTD\.?|PRIVATE)\b.*$/i, '').replace(/\b\w+/g, w => w[0] + w.slice(1).toLowerCase())} demat ··${String(a.clientId || '').slice(-4)}`;
    for (const x of a.holdings) {
      const identifier = a.type === 'MF' ? `${x.isin} · folio ${x.folio}` : `${x.isin} · ${a.dpId}-${String(a.clientId).slice(-4)}`;
      seen.add(identifier);
      const row = { asset_type: x.asset, name: x.name, identifier, platform, quantity: x.qty, current_value: x.value, as_of_date: p.to, source: 'import',
        ...(x.cost != null ? { invested_amount: x.cost, avg_cost: x.avgCost } : {}), notes: a.group === 'joint' ? 'Joint folio — counted as yours' : null };
      const old = hs.find(h => h.identifier === identifier) || hs.find(h => h.source === 'manual' && !h.identifier && h.asset_type === x.asset && h.name.toLowerCase() === x.name.toLowerCase());
      if (old) { if (!old.as_of_date || old.as_of_date <= p.to) { await api.update('holdings', old.id, row); updated++; } }
      else if (x.qty > 0) {
        try { await api.insert('holdings', [{ ...row, household_id: S.householdId, holder_label: 'Me' }]); created++; }
        catch (e) {   // saved meanwhile (the database allows one imported holding per identifier): update that one instead
          const again = (await api.select('holdings', { eq: { household_id: S.householdId, identifier } }))[0];
          if (!again) throw e;
          await api.update('holdings', again.id, row); updated++;
        }
      }   // a 0-quantity line is something already sold
    }
  }
  // holdings an earlier CAS brought in that are no longer there were sold or moved: value 0, kept for history
  for (const h of hs.filter(h => h.source === 'import' && ['stock', 'mutual_fund'].includes(h.asset_type) && h.identifier && / · /.test(h.identifier) && !seen.has(h.identifier) && (h.as_of_date || '') < p.to)) {
    await api.update('holdings', h.id, { quantity: 0, current_value: 0, as_of_date: p.to, notes: `Not in the CAS of ${p.to}` }); closed++;
  }
  return { summary: `${created} new · ${updated} updated${closed ? ` · ${closed} no longer held` : ''} — value ${fmt(p.grandTotal)} as on ${p.to}` };
}

// Reads every statement under the master folder (any subfolder, any name). The account is worked out from the
// file name and the statement itself — never from the folder name. When that is not certain, the file waits and Tesoro asks.
// One sync at a time: the automatic sync when the app opens and the Sync button share the same run,
// so a statement can never be saved twice by two runs racing each other.
function syncFolder(opts = {}) {
  if (S.syncRun) return S.syncRun;
  S.syncRun = syncFolderOnce(opts).finally(() => { S.syncRun = null; });
  return S.syncRun;
}
async function syncFolderOnce({ interactive = false } = {}) {
  if (!folderSupported()) { if (interactive) toast('Open Tesoro in Chrome or Edge on your laptop to use the folder.', true); return null; }
  const root = await getHandle();
  if (!root) { if (interactive) toast('Connect your TESORO folder in Settings first.', true); return null; }
  if (!(await hasPermission(root, interactive))) { S.folderNeedsPermission = true; if (interactive) toast('Tesoro needs permission to read the folder.', true); return null; }
  S.folderNeedsPermission = false;
  try { await ensureLayout(root); } catch { /* read-only or moved */ }
  const res = { imported: 0, dupes: 0, files: 0, warned: 0, created: [], ask: [], needsSetup: [], unknown: [], unverified: [], pdf: [], errors: [] };
  const askBy = {};
  const ym = ymOf(new Date());
  const done = aStart('loader', `Scanning ${root.name}`);
  const found = await scan(root);
  const all = found.flatMap(x => x.files.filter(f => f.readable || f.pdf).map(f => ({ ...f, folder: x.folder, dir: x.dir })));
  aEmit('loader', `${all.length} file${all.length === 1 ? '' : 's'} waiting`, { level: all.length ? 'info' : 'pass', detail: found.filter(x => x.folder).map(x => x.folder).join(' · ') || 'no subfolders' });
  for (const f of all) {
    const where = f.folder ? `${f.folder} / ${f.name}` : f.name;
    try {
      const file = await f.handle.getFile();
      await processFile({ file, name: f.name, where, res, askBy, after: () => moveToProcessed(root, f.folder || 'Other', f.dir, f.name, file, ym) });
    } catch (e) { console.error(e); res.errors.push(`${where}: ${e.message || e}`); aEmit('loader', 'Error', { level: 'fail', detail: `${where}: ${e.message || e}`, file: where }); }
  }
  res.ask = Object.values(askBy);
  done(res.files ? `${res.imported} new transactions from ${res.files} file${res.files > 1 ? 's' : ''}` : 'Nothing new imported', res.errors.length ? 'fail' : res.ask.length || res.unknown.length || res.unverified.length ? 'question' : 'done');
  store('folderLast', new Date().toISOString());
  if (res.imported || res.created.length) invalidate();
  if (res.files) await runReconciliation();
  S.folderResult = res;
  return res;
}
const folderTodo = r => r ? r.ask.length + r.needsSetup.length + r.unknown.length + r.pdf.length + r.errors.length : 0;

function folderResultSheet(r) {
  const item = (ic, col, t, p, btn = '') => `<div class="row" style="cursor:default">${tile(ic, col, 'sm')}<div class="mid"><span class="t1" style="white-space:normal">${t}</span>${p ? `<span class="t2" style="white-space:normal">${p}</span>` : ''}</div>${btn}</div>`;
  const rows = [];
  if (!(r.investments || []).length || r.imported || r.dupes) rows.push(r.files ? item('circle-check', '--c-mint', `${r.imported} new transaction${r.imported === 1 ? '' : 's'} from ${r.files} file${r.files === 1 ? '' : 's'}`, `${r.dupes ? `${r.dupes} already in Tesoro were skipped · ` : ''}${r.warned ? `Reconciled with warnings — see Inbox` : 'Every check passed'}${r.oneOff ? '' : ' · files moved to Processed'}`)
    : item('circle-check', '--c-gray', (r.ask.length || r.needsSetup.length || r.unknown.length || r.unverified.length || r.pdf.length || r.errors.length) ? 'Nothing imported yet' : 'All caught up — no new statements', ''));
  (r.investments || []).forEach(x => rows.push(item('chart-pie-2', '--c-mint', esc(x.split(': ')[0]), `Saved to Investments — ${esc(x.split(': ').slice(1).join(': '))}`)));
  r.created.forEach(n => rows.push(item('building-bank', '--c-teal', `New account added: ${esc(n)}`, 'Found on the statement. Rename it in Settings → Accounts if you like.')));
  r.ask.forEach((x, i) => rows.push(`<div class="row" style="cursor:default;flex-wrap:wrap">${tile('help-circle', '--c-amber', 'sm')}<div class="mid"><span class="t1" style="white-space:normal">Which account is ${esc(idLabel(x.id))}?</span><span class="t2" style="white-space:normal">${x.files.length} file${x.files.length > 1 ? 's' : ''} · asked once, then automatic</span>
      <select data-ask="${i}" style="margin-top:8px;width:100%"><option value="">Choose…</option>${x.candidates.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}<option value="new">A new account (${esc(accountNameFor(x.id))})</option></select></div></div>`));
  r.needsSetup.forEach((x, i) => rows.push(item('adjustments-horizontal', '--c-amber', esc(x.name), `First time for this format — check the columns once and it's automatic after that.`, `<button class="btn sm primary" data-setup="${i}">Set up</button>`)));
  r.unverified.forEach(x => rows.push(item('clock-hour-4', '--c-gray', `${esc(x.where)}`, `${esc(x.label)} — this reader isn't verified yet, so the file waits. Send me a masked sample and I'll add it.`)));
  r.unknown.forEach(x => rows.push(item('help-circle', '--c-gray', esc(x.where), `Neither the file name nor the statement says the ${esc(x.missing.join(', '))}, so it waits. Nothing was guessed. Rename the file to include them, e.g. HDFC_Savings_XXXX1234.xls.`)));
  r.pdf.forEach(x => rows.push(item('file-text', '--c-gray', esc(x), 'PDF reader comes next. For now, download the CSV/Excel version into the same folder.')));
  r.errors.forEach(x => rows.push(item('alert-triangle', '--c-rose', esc(x), '')));
  openSheet(r.oneOff ? 'Statement upload' : 'Statements folder', `<div class="list">${rows.join('')}</div>
    <p class="tiny muted" style="margin-top:12px">${icon('lock', 12)} Files were read on this computer only. Just the transactions were saved to Tesoro.</p>
    <div class="sheet-foot">${r.ask.length ? '<button class="btn primary" id="askgo">Save & import</button>' : '<button class="btn primary" data-close>Close</button>'}</div>`, sheet => {
    $$('[data-setup]', sheet).forEach(b => b.onclick = () => { S.importPreload = r.needsSetup[+b.dataset.setup]; closeSheet(); go('import'); });
    const g = $('#askgo', sheet);
    if (g) g.onclick = async () => {
      const picks = $$('[data-ask]', sheet).map(sel => [r.ask[+sel.dataset.ask], sel.value]);
      if (picks.some(([, v]) => !v)) return toast('Choose an account for each one first.', true);
      g.disabled = true;
      const ok = await guard(async () => {
        for (const [x, v] of picks) {
          if (v === 'new') await createAccountFor(x.id);
          else { const upd = await api.update('accounts', v, { last4: x.id.last4 }); Object.assign(acct(v), upd); }
        }
        return true;
      });
      if (!ok) { g.disabled = false; return; }
      closeSheet();
      const again = await guard(() => syncFolder({ interactive: true }));
      if (again && again !== true) folderResultSheet(again);
    };
  });
}

async function autoSync() {
  if (S.autoSynced || !folderSupported()) return;
  S.autoSynced = true;
  const r = await syncFolder();
  if (!r) { if (S.folderNeedsPermission && route() === 'home') render(); return; }
  if (r.imported) toast(`Imported ${r.imported} transaction${r.imported === 1 ? '' : 's'} from your folder`);
  if (r.imported || folderTodo(r)) render();
}

async function loadFolderCard(main) {
  const box = $('#folder-card', main);
  if (!box) return;
  if (!folderSupported()) { box.innerHTML = `<p class="small muted">${icon('info-circle', 14)} Open Tesoro in <b>Chrome or Edge on your laptop</b> to connect your statements folder. (Phones and this preview can't read folders.)</p>`; return; }
  const root = await getHandle();
  if (!root) {
    box.innerHTML = `<p class="small" style="margin-bottom:12px">Connect the folder where you keep your statements, once. Organise it any way you like — Tesoro works out which account each file belongs to, checks it, and imports new statements each time you open it on this laptop.</p>
      <button class="btn primary block" id="connect">${icon('folder', 18)}Connect TESORO folder</button>
      <p class="tiny muted" style="margin-top:10px">${icon('lock', 12)} Files are read on this computer only — never uploaded. Only the transactions are saved.</p>`;
    $('#connect', box).onclick = async () => { const h = await guard(() => pickFolder()); if (h && h !== true) { toast('Folder connected'); loadFolderCard(main); } };
    return;
  }
  const ok = await hasPermission(root);
  const last = store('folderLast');
  box.innerHTML = `<div class="row" style="cursor:default;padding:0 0 12px">${tile('folder', '--c-teal', 'sm')}<div class="mid"><span class="t1">${esc(root.name)}</span><span class="t2">${ok ? `Ready${last ? ' · last synced ' + esc(new Date(last).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })) : ''}` : 'Needs permission — tap Sync now'}</span></div></div>
    <div class="field-label" style="margin-top:0">Readers</div>
    <div class="tags" style="margin:4px 0 10px">${READERS.map(r => `<span class="tag" title="${esc(r.verified ? 'Verified ' + r.verified.on + ' on ' + r.verified.sample : r.status || 'not built yet')}">${r.verified ? '✓' : '…'} ${esc(r.institution)} ${esc(kindLabel(r.kind))}${r.formats.includes('pdf') && r.formats.length === 1 ? ' (PDF)' : ''}</span>`).join('')}</div>
    <p class="tiny muted" style="margin:0">Drop statements in any subfolder, with any names. Tesoro reads each file name and the statement itself — bank, savings/current/card and last 4 digits — to know which account it is, and asks you once if it can't be sure.</p>
    <div style="display:flex;gap:8px;margin-top:14px"><button class="btn primary" style="flex:1" id="sync">${icon('refresh', 17)}Sync now</button><button class="btn" id="disc">Disconnect</button></div>`;
  $('#sync', box).onclick = async e => { e.currentTarget.disabled = true; const r = await guard(() => syncFolder({ interactive: true })); if (r && r !== true) folderResultSheet(r); loadFolderCard(main); };
  $('#disc', box).onclick = async () => { await clearHandle(); toast('Folder disconnected — your files are untouched'); loadFolderCard(main); };
}

// ------------------------------------------------------------------ INVESTMENTS
async function screenInvest(main) {
  killCharts();
  const header = head('Investments', 'Family portfolio', `<button class="icon-btn" data-go="search" aria-label="Search everything">${icon('search', 20)}</button><button class="icon-btn" data-addh aria-label="Add investment">${icon('plus', 20)}</button>`);
  main.innerHTML = header + skeleton();
  const all = await guard(() => api.select('holdings', { eq: { household_id: S.householdId } }));
  if (!all || all === true) return;
  S.holdings = all;
  const holders = ['All', ...new Set(all.map(h => h.holder_label))];
  if (!holders.includes(S.holder)) S.holder = 'All';
  const mineOrAll = all.filter(h => S.holder === 'All' || h.holder_label === S.holder);
  const policies = mineOrAll.filter(h => h.asset_type === 'insurance');
  const list = mineOrAll.filter(hasValue);
  const val = h => Number(h.current_value ?? h.invested_amount ?? 0);
  const dueSoon = policies.filter(p => p.next_premium_due && (new Date(p.next_premium_due) - Date.now()) / 864e5 <= 30);
  const cur = sum(list, val), inv = sum(list, h => h.invested_amount ?? h.current_value), gain = cur - inv;
  const byType = {};
  list.forEach(h => { byType[h.asset_type] = (byType[h.asset_type] || 0) + val(h); });
  const typeRows = Object.entries(byType).sort((a, b) => b[1] - a[1]);
  const byHolder = {};
  all.filter(hasValue).forEach(h => { byHolder[h.holder_label] = (byHolder[h.holder_label] || 0) + val(h); });
  const stale = list.filter(h => h.as_of_date && (Date.now() - new Date(h.as_of_date)) / 864e5 > 90).length;

  main.innerHTML = header + `
    <div class="chips">${holders.map(h => `<button class="chip ${S.holder === h ? 'on' : ''}" data-h="${esc(h)}">${h === 'All' ? icon('users', 15) : `<span class="avatar sm" style="width:20px;height:20px;font-size:.6rem">${esc(initials(h))}</span>`}${esc(h === 'All' ? 'Everyone' : h)}</button>`).join('')}</div>
    ${mineOrAll.length ? `
    <div class="cols"><div>
      <div class="card hero">
        <div class="label">${icon('pig-money', 15)}Current value · ${esc(S.holder === 'All' ? 'whole family' : S.holder)}</div>
        <div class="big">${fmtShort(cur)}</div>
        <span class="delta ${gain >= 0 ? 'down' : 'up'}">${icon(gain >= 0 ? 'trending-up' : 'trending-down', 14)}${gain >= 0 ? '+' : '−'}${fmtShort(Math.abs(gain))} · ${inv ? (gain / inv * 100).toFixed(1) : 0}%</span>
        <div class="hero-stats"><div><span>Invested</span><b>${fmtShort(inv)}</b></div><div><span>Gain</span><b>${fmtShort(gain)}</b></div><div><span>Holdings</span><b>${list.length}</b></div></div>
      </div>
      ${dueSoon.map(p => `<div class="insight k-alert" style="max-width:none;margin-top:14px;width:100%"><span class="ib">${icon('calendar-due', 19)}</span><div><b>${esc(p.name)} premium due ${esc(dLabel(p.next_premium_due))}</b><p>${p.premium_amount ? fmt(p.premium_amount) : 'Premium'} · ${esc(p.holder_label)}</p></div></div>`).join('')}
      ${stale ? `<div class="insight k-warn" style="max-width:none;margin-top:14px;width:100%"><span class="ib">${icon('clock-hour-4', 19)}</span><div><b>${stale} value${stale > 1 ? 's' : ''} out of date</b><p>Not updated in 3+ months — tap a holding to refresh it.</p></div></div>` : ''}
      <div class="card"><div class="card-head"><h2>Allocation</h2></div>
        <div class="stack-bar">${typeRows.map(([k, v]) => `<i style="flex:${v};background:var(${assetOf(k).c})"></i>`).join('')}</div>
        <div class="list">${typeRows.map(([k, v]) => `<div class="brk">${tile(assetOf(k).i, assetOf(k).c, 'sm')}<div class="mid"><div class="top"><span>${esc(assetOf(k).l)}</span><span>${fmtShort(v)}</span></div><div class="meter"><i style="width:${typeRows[0][1] ? v / typeRows[0][1] * 100 : 0}%;background:var(${assetOf(k).c})"></i></div></div><span class="tiny muted num" style="width:34px;text-align:right">${cur ? Math.round(v / cur * 100) : 0}%</span></div>`).join('')}</div>
      </div>
      ${policies.length ? `<div class="card"><div class="card-head"><h2>Insurance & protection</h2><span class="tiny muted">not counted in value</span></div>
        <div class="kpis" style="margin-top:0"><div class="kpi"><span>Life cover</span><b>${fmtShort(sum(policies.filter(p => ['term', 'life', 'ulip'].includes(p.policy_type)), p => p.cover_amount))}</b></div><div class="kpi"><span>Health cover</span><b>${fmtShort(sum(policies.filter(p => p.policy_type === 'health'), p => p.cover_amount))}</b></div></div>
        <div class="list">${policies.map(p => `<div class="row" data-id="${p.id}">${tile('shield-check', '--c-coral', 'sm')}<div class="mid"><span class="t1">${esc(p.name)}</span><span class="t2">${esc(POLICY_TYPES.find(x => x[0] === p.policy_type)?.[1] || 'Policy')} · ${esc(p.holder_label)}${p.next_premium_due ? ' · due ' + esc(dLabel(p.next_premium_due)) : ''}</span></div><div class="amt">${p.cover_amount ? fmtShort(p.cover_amount) : '—'}<small class="muted">${p.premium_amount ? fmtShort(p.premium_amount) + '/' + ({ yearly: 'yr', half_yearly: '6mo', quarterly: 'qtr', monthly: 'mo', single: 'once' }[p.premium_frequency] || 'yr') : ''}</small></div></div>`).join('')}</div></div>` : ''}
      ${S.holder === 'All' && Object.keys(byHolder).length > 1 ? `<div class="card"><div class="card-head"><h2>By family member</h2></div><div class="list">${Object.entries(byHolder).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div class="row" data-h="${esc(k)}"><span class="avatar sm">${esc(initials(k))}</span><div class="mid"><span class="t1">${esc(k)}</span></div><div class="amt">${fmtShort(v)}</div></div>`).join('')}</div></div>` : ''}
    </div><div>
      ${typeRows.map(([type]) => {
        const hs = list.filter(h => h.asset_type === type).sort((a, b) => val(b) - val(a));
        return `<div class="section-title"><h2>${esc(assetOf(type).l)}</h2><span class="small muted num">${fmtShort(sum(hs, val))}</span></div>
          <div class="list">${hs.map(h => {
            const c = val(h), i = Number(h.invested_amount ?? c), g = i ? ((c - i) / i) * 100 : 0;
            return `<div class="row" data-id="${h.id}">${tile(assetOf(h.asset_type).i, assetOf(h.asset_type).c)}<div class="mid"><span class="t1">${esc(h.name)}</span><span class="t2">${esc(h.holder_label)}${h.platform ? ' · ' + esc(h.platform) : ''}${h.as_of_date ? ' · ' + esc(dLabel(h.as_of_date)) : ''}</span>${tagsOf(h).length ? `<span class="tags">${tagChips(tagsOf(h))}</span>` : ''}</div>
              <div class="amt">${fmt(c)}<small class="${g >= 0 ? 'good' : 'bad'}">${g >= 0 ? '+' : ''}${g.toFixed(1)}%</small></div></div>`;
          }).join('')}</div>`;
      }).join('')}
    </div></div>` : `<div class="card empty"><span class="tile">${icon('chart-pie-2', 26)}</span><h2>Start your portfolio</h2><p class="small" style="margin-bottom:14px">Add stocks, mutual funds, FDs, PPF, EPF, NPS, Sukanya Samriddhi, gold, property, bank & cash balances or insurance like a term plan.</p><button class="btn primary" data-addh>${icon('plus', 18)}Add investment</button></div>`}
    <div class="note">${icon('sparkles', 18)}<span>SSY statements, EPF passbooks and the NSDL CAS update these holdings when you put them in your TESORO folder. Coming next: Zerodha, Religare and Rupeezy holdings and ledgers.</span></div>`;
  $$('[data-h]', main).forEach(b => b.onclick = () => { S.holder = b.dataset.h; screenInvest(main); });
  $$('[data-addh]', main).forEach(b => b.onclick = () => holdingSheet());
  $$('[data-go]', main).forEach(b => b.onclick = () => go(b.dataset.go));
  $$('.row[data-id]', main).forEach(el => el.onclick = () => holdingSheet(all.find(h => h.id === el.dataset.id)));
}

function holdingSheet(h) {
  const isNew = !h;
  const d = h || { asset_type: 'stock', holder_label: S.holder !== 'All' ? S.holder : (S.displayName || 'Me'), as_of_date: today(), policy_type: 'term', premium_frequency: 'yearly' };
  const holderSuggestions = [...new Set([...S.members.map(m => m.display_name), ...(S.holdings || []).map(x => x.holder_label), 'Daughter 1', 'Daughter 2'])];
  const n = v => (v ?? '') === '' ? '' : v;
  openSheet(isNew ? 'Add investment' : 'Edit investment', `
    <div class="field-label" style="margin-top:4px">Type</div>
    <div class="cat-grid">${ASSETS.map(a => `<button type="button" data-type="${a.v}" class="${a.v === d.asset_type ? 'on' : ''}">${tile(a.i, a.c, 'sm')}<span>${a.l.replace('Sukanya Samriddhi', 'Sukanya')}</span></button>`).join('')}</div>
    <label class="field"><span id="name-l">Name</span><input id="name" value="${esc(d.name || '')}"></label>
    <div class="row2">
      <label class="field"><span>Belongs to</span><input id="holder" list="holders" value="${esc(d.holder_label)}"><datalist id="holders">${holderSuggestions.map(x => `<option value="${esc(x)}">`).join('')}</datalist></label>
      <label class="field"><span id="plat-l">Held with</span><input id="platform" list="platforms" value="${esc(d.platform || '')}"><datalist id="platforms">${PLATFORMS.map(x => `<option value="${x}">`).join('')}</datalist></label>
    </div>
    <div data-show="ins">
      <div class="field-label">Policy type</div>
      <div class="chips" style="flex-wrap:wrap;margin:0;padding:0">${POLICY_TYPES.map(([v, l]) => `<button type="button" class="chip ${d.policy_type === v ? 'on' : ''}" data-pt="${v}">${l}</button>`).join('')}</div>
      <div class="row2">
        <label class="field"><span>Cover / sum assured (₹)</span><input id="cover" type="number" step="any" inputmode="decimal" value="${n(d.cover_amount)}"></label>
        <label class="field"><span>Premium (₹)</span><input id="prem" type="number" step="any" inputmode="decimal" value="${n(d.premium_amount)}"></label>
      </div>
      <div class="row2">
        <label class="field"><span>Paid</span><select id="freq">${FREQS.map(([v, l]) => `<option value="${v}" ${d.premium_frequency === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="field"><span>Next premium due</span><input id="due" type="date" value="${d.next_premium_due || ''}"></label>
      </div>
    </div>
    <div class="row2" data-show="qty">
      <label class="field"><span>Quantity / units</span><input id="qty" type="number" step="any" inputmode="decimal" value="${n(d.quantity)}"></label>
      <label class="field"><span>Average cost (₹)</span><input id="avg" type="number" step="any" inputmode="decimal" value="${n(d.avg_cost)}"></label>
    </div>
    <div class="row2" data-show="val">
      <label class="field" data-show="inv"><span>Invested (₹)</span><input id="inv" type="number" step="any" inputmode="decimal" value="${n(d.invested_amount)}"></label>
      <label class="field"><span id="cur-l">Current value (₹)</span><input id="cur" type="number" step="any" inputmode="decimal" value="${n(d.current_value)}"></label>
    </div>
    <div class="row2">
      <label class="field" data-show="val"><span>Value as of</span><input id="asof" type="date" value="${d.as_of_date || today()}"></label>
      <label class="field" data-show="mat"><span id="mat-l">Matures on</span><input id="mat" type="date" value="${d.maturity_date || ''}"></label>
    </div>
    <label class="field"><span id="ident-l">ISIN / folio / reference</span><input id="ident" value="${esc(d.identifier || '')}" placeholder="Optional"></label>
    <label class="field"><span>Notes</span><input id="notes" value="${esc(d.notes || '')}" placeholder="Optional"></label>
    ${tagField()}
    <p class="tiny muted" style="margin-top:10px" id="hint"></p>
    <div class="sheet-foot">${!isNew ? `<button class="btn danger" id="del" aria-label="Delete">${icon('trash', 18)}</button>` : ''}<button class="btn primary" id="save">${isNew ? 'Add' : 'Save changes'}</button></div>`, sheet => {
    let type = d.asset_type, pt = d.policy_type || 'term';
    const getTags = tagEditor(sheet, tagsOf(d));
    const show = (k, on) => $$(`[data-show="${k}"]`, sheet).forEach(el => el.classList.toggle('hidden', !on));
    const sync = () => {
      const ins = type === 'insurance', cash = type === 'cash', valued = !ins || ['life', 'ulip'].includes(pt);
      show('ins', ins); show('qty', ['stock', 'mutual_fund', 'gold'].includes(type)); show('val', valued); show('inv', !cash); show('mat', !cash);
      $('#name-l', sheet).textContent = ins ? 'Policy name' : cash ? 'Account or place' : 'Name';
      $('#name', sheet).placeholder = ins ? 'e.g. HDFC Click 2 Protect' : cash ? 'e.g. HDFC Savings, Cash at home' : type === 'real_estate' ? 'e.g. Flat in Charkop' : 'e.g. HDFC Bank, Parag Parikh Flexi Cap, SBI FD';
      $('#plat-l', sheet).textContent = ins ? 'Insurer' : cash ? 'Bank' : 'Held with';
      $('#cur-l', sheet).textContent = cash ? 'Balance (₹)' : ins ? 'Fund / surrender value (₹)' : 'Current value (₹)';
      $('#mat-l', sheet).textContent = ins ? 'Policy ends on' : 'Matures on';
      $('#ident-l', sheet).textContent = ins ? 'Policy number (optional)' : 'ISIN / folio / reference';
      $('#hint', sheet).innerHTML = ins && !valued ? `${icon('info-circle', 12)} Term and health cover protects your family but has no cash value, so it isn't added to your investment total.` : `${icon('users', 12)} Investments are visible to everyone in the household.`;
    };
    $$('[data-type]', sheet).forEach(b => b.onclick = () => { type = b.dataset.type; $$('[data-type]', sheet).forEach(x => x.classList.toggle('on', x === b)); sync(); });
    $$('[data-pt]', sheet).forEach(b => b.onclick = () => { pt = b.dataset.pt; $$('[data-pt]', sheet).forEach(x => x.classList.toggle('on', x === b)); sync(); });
    sync();
    const num = id => { const el = $(id, sheet); if (el.closest('.hidden')) return null; const v = el.value; return v === '' ? null : Number(v); };
    $('#save', sheet).onclick = async () => {
      const ins = type === 'insurance';
      const row = {
        asset_type: type, holder_label: $('#holder', sheet).value.trim(), name: $('#name', sheet).value.trim(), platform: $('#platform', sheet).value.trim() || null,
        identifier: $('#ident', sheet).value.trim() || null, quantity: num('#qty'), avg_cost: num('#avg'), invested_amount: num('#inv'), current_value: num('#cur'),
        as_of_date: $('#asof', sheet).value || today(), maturity_date: $('#mat', sheet).closest('.hidden') ? null : ($('#mat', sheet).value || null), notes: $('#notes', sheet).value.trim() || null,
        policy_type: ins ? pt : null, cover_amount: ins ? num('#cover') : null, premium_amount: ins ? num('#prem') : null,
        premium_frequency: ins ? $('#freq', sheet).value : null, next_premium_due: ins ? ($('#due', sheet).value || null) : null,
        tags: getTags(),
      };
      if (!row.name || !row.holder_label) return toast('Enter a name and who it belongs to', true);
      if (row.invested_amount == null && row.quantity && row.avg_cost) row.invested_amount = Math.round(row.quantity * row.avg_cost * 100) / 100;
      if (ins && row.cover_amount == null && row.current_value == null) return toast('Enter the cover amount', true);
      if (!ins && row.invested_amount == null && row.current_value == null) return toast(type === 'cash' ? 'Enter the balance' : 'Enter the amount invested or current value', true);
      const ok = await guard(async () => {
        const saved = isNew ? (await api.insert('holdings', [{ ...row, household_id: S.householdId, created_by: me() }]))[0] : await api.update('holdings', h.id, row);
        const v = row.current_value ?? row.invested_amount;
        if (v != null) await api.upsert('holding_valuations', [{ holding_id: saved.id, as_of_date: row.as_of_date, value: v }], 'holding_id,as_of_date');
        return true;
      }, isNew ? 'Added' : 'Saved');
      if (ok) { closeSheet(); render(); }
    };
    if (!isNew) twoTap($('#del', sheet), 'Tap again', async () => {
      if (await guard(() => api.remove('holdings', h.id), 'Deleted') !== undefined) { closeSheet(); render(); }
    });
  });
}

// ------------------------------------------------------------------ MORE / settings
function screenMore(main) {
  const mine = S.accounts.filter(a => a.owner_id === me());
  const theirs = S.accounts.filter(a => a.owner_id !== me());
  const theme = store('theme') || 'system';
  const groups = {};
  S.categories.forEach(c => (groups[c.group_name] ||= []).push(c));
  const accIcon = a => a.type === 'credit_card' ? 'credit-card' : a.type === 'cash' ? 'cash' : a.type === 'wallet' ? 'wallet' : 'building-bank';
  main.innerHTML = head('Settings') + `
    <div class="card profile"><span class="avatar">${esc(initials(S.displayName))}</span><div class="grow" style="flex:1"><h2>${esc(S.displayName)}</h2><div class="small muted">${esc(S.session?.email || '')}</div><div class="tiny muted">${esc(S.household?.name || '')}</div></div></div>
    <div class="cols-2"><div>
      <div class="set-title">Sign-in methods</div>
      <div class="list" id="idents"><div class="row" style="cursor:default"><div class="mid"><span class="t2">Loading…</span></div></div></div>
      <p class="tiny muted" style="margin:8px 6px 0">Link Google or Microsoft so any of them opens this same account.</p>
      <div class="set-title">Statements</div>
      <a class="card agents-link" href="#statements" style="margin:0 0 6px;display:flex;align-items:center;gap:12px;text-decoration:none;color:inherit">${tile('calendar-event', '--c-gray', 'sm')}<div class="grow"><b>Statements folder & uploads</b><div class="tiny muted">Now on the Statements screen</div></div>${icon('chevron-right', 18)}</a>
      <a class="card agents-link" href="#agents" style="margin:0 0 14px;display:flex;align-items:center;gap:12px;text-decoration:none;color:inherit">${tile('sparkles', '--c-gray', 'sm')}<div class="grow"><b>Agent activity log</b><div class="tiny muted">Every step the loader, checks and answers took</div></div>${icon('chevron-right', 18)}</a>
      <div class="set-title">Appearance</div>
      <div class="seg full">${[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => `<button data-theme="${v}" class="${theme === v ? 'on' : ''}">${icon(v === 'dark' ? 'moon' : v === 'light' ? 'sun' : 'layout-dashboard', 15)} ${l}</button>`).join('')}</div>
      ${S.hasFamilyTable ? `<div class="set-title">Family members <button class="btn sm" id="add-fm">${icon('plus', 14)}Add</button></div>
      <div class="list">${S.familyMembers.length ? S.familyMembers.map(m => `<div class="row" data-fmem="${m.id}">${tile('user', '--c-gray', 'sm')}<div class="mid"><span class="t1">${esc(m.name)}</span><span class="t2">${esc((RELATIONS.find(([v]) => v === m.relation) || [, 'Family'])[1])}${m.nicknames?.length ? ' · also “' + esc(m.nicknames.join('”, “')) + '”' : ''}</span></div>${icon('chevron-right', 16)}</div>`).join('') : '<div class="row" style="cursor:default"><div class="mid"><span class="t2">Add the people in your family so gifts and school fees are filed under the right person.</span></div></div>'}</div>` : ''}
      <div class="set-title">Household</div>
      <div class="set-group"><div class="list" style="border:0;box-shadow:none">${S.members.map(m => `<div class="row" style="cursor:default"><span class="avatar sm">${esc(initials(m.display_name))}</span><div class="mid"><span class="t1">${esc(m.display_name)}${m.user_id === me() ? ' (you)' : ''}</span><span class="t2">${m.role === 'owner' ? 'Owner' : 'Member'}</span></div></div>`).join('')}</div>
        <div style="padding:0 16px 16px"><div class="code-box"><div><div class="tiny muted">Invite code</div><code>${esc(S.household?.invite_code || '')}</code></div><button class="btn sm" id="copy">${icon('copy', 15)}Copy</button></div>
        <p class="tiny muted" style="margin-top:8px">Anyone you add creates their own account, taps “Join household” and enters this code.</p></div></div>
      <div class="set-title">Accounts & cards <button class="btn sm" id="add-acc">${icon('plus', 14)}Add</button></div>
      <div class="list">${mine.map(a => `<div class="row" data-acc="${a.id}">${tile(accIcon(a), a.type === 'credit_card' ? '--c-indigo' : a.type === 'cash' ? '--c-mint' : '--c-teal', 'sm')}<div class="mid"><span class="t1">${esc(a.name)}</span><span class="t2">${esc(a.institution)}${a.last4 ? ' ··' + esc(a.last4) : ''}${a.import_mapping ? ' · import ready' : ''}</span></div>${icon('chevron-right', 18)}</div>`).join('')}</div>
      ${theirs.length ? `<p class="tiny muted" style="margin:8px 6px 0">${esc(memberName(theirs[0].owner_id))}'s: ${theirs.map(a => esc(a.name)).join(', ')}</p>` : ''}
      <div class="set-title">Budgets <button class="btn sm" id="add-bud">${icon('plus', 14)}Add</button></div>
      ${S.budgets.length ? `<div class="list">${S.budgets.map(b => `<div class="row" data-bud="${b.id}">${b.category_id ? catTile(cat(b.category_id), 'sm') : tile('target', '--c-indigo', 'sm')}<div class="mid"><span class="t1">${esc(b.category_id ? cat(b.category_id)?.name : 'Overall spending')}</span><span class="t2">${b.owner_id ? 'Only me' : 'Household'} · alert at ${b.alert_pct}%</span></div><div class="amt">${fmt(b.monthly_amount)}</div></div>`).join('')}</div>` : '<p class="small muted" style="margin:0 6px">No budgets yet.</p>'}
    </div><div>
      <div class="set-title">Categories <button class="btn sm" id="add-cat">${icon('plus', 14)}Add</button></div>
      <div class="card" style="margin:0">${Object.entries(groups).map(([g, cs]) => `<div class="tiny muted" style="font-weight:700;margin:10px 0 8px">${esc(g)}</div><div class="chips" style="flex-wrap:wrap;margin:0;padding:0">${cs.map(c => `<button class="chip" data-cat="${c.id}">${esc(c.name)}</button>`).join('')}</div>`).join('')}
        <p class="tiny muted" style="margin-top:12px">“Transfers” (card bill payments, SIPs, own-account moves, ATM withdrawals) are left out of spending totals.</p></div>
      <div class="set-title">Auto-category rules</div>
      ${S.rules.length ? `<div class="list">${S.rules.map(r => `<div class="row" style="cursor:default">${tile('bolt', '--c-amber', 'sm')}<div class="mid"><span class="t1">“${esc(r.match_text)}”</span><span class="t2">${r.direction === 'credit' ? 'money in' : r.direction === 'debit' ? 'payments' : 'all'} → ${esc(cat(r.category_id)?.name || '—')}${(r.tags || []).length ? ' · ' + r.tags.map(x => '#' + esc(x)).join(' ') : ''}</span></div><button class="btn sm danger" data-rule="${r.id}">Remove</button></div>`).join('')}</div>` : '<p class="small muted" style="margin:0 6px">Every category or tag you set is remembered for that payee. Rules appear here.</p>'}
      <div class="set-title">Data</div>
      <div class="list"><div class="row" id="export">${tile('download', '--c-sky', 'sm')}<div class="mid"><span class="t1">Export to CSV</span><span class="t2">Last 12 months you can see</span></div>${icon('chevron-right', 18)}</div></div>
      ${isDemo ? `<div class="set-title">Demo tools</div><div class="list">
        <div class="row" data-sw="me@demo">${tile('user', '--c-indigo', 'sm')}<div class="mid"><span class="t1">View as “Me”</span></div></div>
        <div class="row" data-sw="wife@demo">${tile('user', '--c-rose', 'sm')}<div class="mid"><span class="t1">View as “Wife”</span><span class="t2">Check what's private vs shared</span></div></div>
        <div class="row" id="reset">${tile('refresh', '--c-gray', 'sm')}<div class="mid"><span class="t1">Reset demo data</span></div></div></div>` : ''}
      <button class="btn danger block" id="out" style="margin-top:22px">${icon('logout', 18)}Sign out</button>
      <p class="tiny muted" style="text-align:center;margin-top:12px">${APP_NAME} v2.6 · ${isDemo ? 'demo mode' : 'connected'}</p>
    </div></div>`;
  loadIdentities(main);
  if ($('#folder-card', main)) loadFolderCard(main);
  $$('[data-theme]', main).forEach(b => b.onclick = () => { store('theme', b.dataset.theme === 'system' ? null : b.dataset.theme); applyTheme(); render(); });
  $('#copy', main).onclick = () => navigator.clipboard?.writeText(S.household?.invite_code || '').then(() => toast('Invite code copied'), () => toast('Copy failed — note it down', true));
  $('#add-acc', main).onclick = () => accountSheet(null, () => screenMore(main));
  $('#add-fm', main)?.addEventListener('click', () => memberSheet(null));
  $$('[data-fmem]', main).forEach(el => el.onclick = () => memberSheet(S.familyMembers.find(m => m.id === el.dataset.fmem)));
  $$('[data-acc]', main).forEach(el => el.onclick = () => accountSheet(acct(el.dataset.acc), () => screenMore(main)));
  $('#add-bud', main).onclick = () => budgetSheet(null, () => screenMore(main));
  $$('[data-bud]', main).forEach(el => el.onclick = () => budgetSheet(S.budgets.find(b => b.id === el.dataset.bud), () => screenMore(main)));
  $('#add-cat', main).onclick = () => categorySheet(null, () => screenMore(main));
  $$('[data-cat]', main).forEach(el => el.onclick = () => categorySheet(cat(el.dataset.cat), () => screenMore(main)));
  $$('[data-rule]', main).forEach(b => b.onclick = async () => { if (await guard(() => api.remove('category_rules', b.dataset.rule), 'Rule removed') !== undefined) { S.rules = S.rules.filter(r => r.id !== b.dataset.rule); screenMore(main); } });
  $('#export', main).onclick = exportCsv;
  $('#out', main).onclick = () => api.signOut();
  $$('[data-sw]', main).forEach(b => b.onclick = () => api.switchUser(b.dataset.sw));
  $('#reset', main)?.addEventListener('click', () => { api.reset(false); location.reload(); });
}

async function loadIdentities(main) {
  const box = $('#idents', main);
  const ids = await guard(() => api.identities());
  if (!box || !ids || ids === true) return;
  const have = new Set(ids.map(i => i.provider));
  const rows = ids.map(i => `<div class="row" style="cursor:default">${i.provider === 'email' ? tile('mail', '--c-gray', 'sm') : `<span class="tile sm" style="background:var(--surface-2)">${PROVIDERS[i.provider]?.logo || ''}</span>`}
    <div class="mid"><span class="t1">${i.provider === 'email' ? 'Email & password' : esc(PROVIDERS[i.provider]?.l || i.provider)}</span><span class="t2">${esc(i.identity_data?.email || '')}</span></div>
    ${ids.length > 1 && i.provider !== 'email' ? `<button class="btn sm" data-unlink="${esc(i.identity_id)}">Unlink</button>` : `<span class="badge">${icon('check', 12)}Linked</span>`}</div>`);
  AUTH_PROVIDERS.filter(p => PROVIDERS[p] && !have.has(p)).forEach(p => rows.push(`<div class="row" data-link="${p}"><span class="tile sm" style="background:var(--surface-2)">${PROVIDERS[p].logo}</span><div class="mid"><span class="t1">Link ${PROVIDERS[p].l}</span><span class="t2">${PROVIDERS[p].sub || 'Sign in with one tap next time'}</span></div>${icon('plus', 18)}</div>`));
  box.innerHTML = rows.join('');
  $$('[data-link]', box).forEach(el => el.onclick = () => guard(() => api.linkIdentity(el.dataset.link)));
  $$('[data-unlink]', box).forEach(b => b.onclick = async () => {
    const idn = ids.find(i => i.identity_id === b.dataset.unlink);
    if (await guard(() => api.unlinkIdentity(idn), 'Unlinked') !== undefined) loadIdentities(main);
  });
}

function accountSheet(a, done) {
  const isNew = !a;
  const d = a || { type: 'bank', institution: '', default_upi_mode: 'gpay' };
  openSheet(isNew ? 'Add account or card' : 'Edit account', `
    <div class="seg full">${[['bank', 'Bank'], ['credit_card', 'Credit card'], ['wallet', 'Wallet'], ['cash', 'Cash']].map(([v, l]) => `<button type="button" data-type="${v}" class="${d.type === v ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="field-label">Bank</div>
    <div class="chips" style="flex-wrap:wrap;margin:0;padding:0">${[...INSTITUTIONS, 'Cash'].map(x => `<button type="button" class="chip ${x === d.institution ? 'on' : ''}" data-inst="${x}">${x}</button>`).join('')}</div>
    <label class="field"><span>Name</span><input id="name" value="${esc(d.name || '')}" placeholder="e.g. HDFC Savings, Axis Credit Card"></label>
    <div class="row2">
      <label class="field"><span>Last 4 digits</span><input id="l4" inputmode="numeric" maxlength="4" value="${esc(d.last4 || '')}" placeholder="Optional"></label>
      <label class="field"><span>UPI app used</span><select id="upi"><option value="gpay" ${d.default_upi_mode === 'gpay' ? 'selected' : ''}>GPay</option><option value="other_upi" ${d.default_upi_mode === 'other_upi' ? 'selected' : ''}>Other UPI</option></select></label>
    </div>
    <p class="tiny muted" style="margin-top:10px">${icon('lock', 12)} Only the last 4 digits are stored — never the full number.</p>
    <div class="sheet-foot">${!isNew ? `<button class="btn danger" id="del" aria-label="Delete">${icon('trash', 18)}</button>` : ''}<button class="btn primary" id="save">${isNew ? 'Add account' : 'Save changes'}</button></div>`, sheet => {
    let type = d.type, inst = d.institution;
    $$('[data-type]', sheet).forEach(b => b.onclick = () => { type = b.dataset.type; $$('[data-type]', sheet).forEach(x => x.classList.toggle('on', x === b)); });
    $$('[data-inst]', sheet).forEach(b => b.onclick = () => { inst = b.dataset.inst; $$('[data-inst]', sheet).forEach(x => x.classList.toggle('on', x === b)); });
    $('#save', sheet).onclick = async () => {
      const l4 = $('#l4', sheet).value.trim();
      if (l4 && !/^\d{4}$/.test(l4)) return toast('Last 4 digits must be 4 numbers', true);
      const row = { type, institution: inst, name: $('#name', sheet).value.trim(), last4: l4 || null, default_upi_mode: $('#upi', sheet).value };
      if (!row.name) return toast('Give the account a name', true);
      const ok = await guard(async () => {
        if (isNew) S.accounts.push((await api.insert('accounts', [{ ...row, household_id: S.householdId, owner_id: me() }]))[0]);
        else Object.assign(acct(a.id), await api.update('accounts', a.id, row));
        return true;
      }, 'Saved');
      if (ok) { closeSheet(); done(); }
    };
    if (!isNew) twoTap($('#del', sheet), 'Tap again', async () => {
      if (await guard(() => api.remove('accounts', a.id), 'Account removed') !== undefined) { S.accounts = S.accounts.filter(x => x.id !== a.id); closeSheet(); done(); }
    });
  });
}

function budgetSheet(b, done) {
  const isNew = !b;
  const d = b || { alert_pct: 80, owner_id: null };
  const catOpts = () => {
    const g = {};
    S.categories.filter(c => kindOf(c) === 'expense').forEach(c => (g[c.group_name] ||= []).push(c));
    return Object.entries(g).map(([n, cs]) => `<optgroup label="${esc(n)}">${cs.map(c => `<option value="${c.id}" ${c.id === d.category_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</optgroup>`).join('');
  };
  openSheet(isNew ? 'New budget' : 'Edit budget', `
    <div class="amount-wrap"><span>₹</span><input id="amt" type="number" inputmode="numeric" placeholder="0" value="${d.monthly_amount ?? ''}" aria-label="Monthly limit"></div>
    <p class="small muted" style="text-align:center">per month</p>
    <label class="field"><span>For</span><select id="cat"><option value="">Overall spending</option>${catOpts()}</select></label>
    <div class="field-label">Warn me at</div>
    <div class="seg full" id="pct">${[50, 70, 80, 90, 100].map(p => `<button type="button" data-p="${p}" class="${+d.alert_pct === p ? 'on' : ''}">${p}%</button>`).join('')}</div>
    <div class="field-label">Counts</div>
    <div class="seg full"><button type="button" data-who="h" class="${!d.owner_id ? 'on' : ''}">Household (shared)</button><button type="button" data-who="me" class="${d.owner_id ? 'on' : ''}">Only my spending</button></div>
    <div class="sheet-foot">${!isNew ? `<button class="btn danger" id="del" aria-label="Delete">${icon('trash', 18)}</button>` : ''}<button class="btn primary" id="save">Save budget</button></div>`, sheet => {
    let pct = +d.alert_pct, who = d.owner_id ? 'me' : 'h';
    $$('[data-p]', sheet).forEach(x => x.onclick = () => { pct = +x.dataset.p; $$('[data-p]', sheet).forEach(y => y.classList.toggle('on', y === x)); });
    $$('[data-who]', sheet).forEach(x => x.onclick = () => { who = x.dataset.who; $$('[data-who]', sheet).forEach(y => y.classList.toggle('on', y === x)); });
    setTimeout(() => $('#amt', sheet).focus(), 60);
    $('#save', sheet).onclick = async () => {
      const amt = Number($('#amt', sheet).value);
      if (!(amt > 0)) return toast('Enter a monthly limit', true);
      const row = { category_id: $('#cat', sheet).value || null, monthly_amount: amt, alert_pct: pct, owner_id: who === 'me' ? me() : null };
      const ok = await guard(async () => {
        if (isNew) await api.insert('budgets', [{ ...row, household_id: S.householdId }]); else await api.update('budgets', b.id, row);
        S.budgets = await api.select('budgets', { eq: { household_id: S.householdId } });
        return true;
      }, 'Budget saved');
      if (ok) { closeSheet(); done(); }
    };
    if (!isNew) twoTap($('#del', sheet), 'Tap again', async () => {
      if (await guard(() => api.remove('budgets', b.id), 'Deleted') !== undefined) { S.budgets = S.budgets.filter(x => x.id !== b.id); closeSheet(); done(); }
    });
  });
}

function categorySheet(c, done) {
  const isNew = !c;
  const d = c || { group_name: 'Other', icon: '🏷️', is_transfer: false };
  const groups = [...new Set(S.categories.map(x => x.group_name))];
  openSheet(isNew ? 'New category' : 'Edit category', `
    <label class="field"><span>Name</span><input id="name" value="${esc(d.name || '')}"></label>
    <div class="row2">
      <label class="field"><span>Group</span><input id="grp" list="grps" value="${esc(d.group_name)}"><datalist id="grps">${groups.map(g => `<option value="${esc(g)}">`).join('')}</datalist></label>
      <label class="field"><span>Emoji (for custom ones)</span><input id="icon" value="${esc(d.icon || '')}" maxlength="4"></label>
    </div>
    <div class="switch-row">${icon('transfer', 20)}<div class="grow"><b>It's a transfer</b><small>Leave out of spending totals</small></div><label class="switch"><input type="checkbox" id="tr" ${d.is_transfer ? 'checked' : ''}><i></i></label></div>
    <div class="sheet-foot">${!isNew ? `<button class="btn danger" id="del" aria-label="Delete">${icon('trash', 18)}</button>` : ''}<button class="btn primary" id="save">Save category</button></div>`, sheet => {
    $('#save', sheet).onclick = async () => {
      const row = { name: $('#name', sheet).value.trim(), group_name: $('#grp', sheet).value.trim() || 'Other', icon: $('#icon', sheet).value.trim() || null, is_transfer: $('#tr', sheet).checked };
      // kind decides how totals treat it: a transfer is never spending; the Income group is money in
      const sibling = S.categories.find(x => x.group_name === row.group_name && x.id !== c?.id && x.kind);
      row.kind = row.is_transfer ? (['investment', 'demat'].includes(c?.kind) ? c.kind : 'transfer') : row.group_name === 'Income' ? 'income' : (c?.kind && !['transfer', 'income'].includes(c.kind) ? c.kind : sibling && sibling.kind !== 'transfer' ? sibling.kind : 'expense');
      if (!row.name) return toast('Enter a name', true);
      const ok = await guard(async () => {
        if (isNew) await api.insert('categories', [{ ...row, household_id: S.householdId, sort_order: 80 }]); else await api.update('categories', c.id, row);
        S.categories = await api.select('categories', { eq: { household_id: S.householdId }, order: ['sort_order', true] });
        return true;
      }, 'Saved');
      if (ok) { closeSheet(); done(); }
    };
    if (!isNew) twoTap($('#del', sheet), 'Tap again', async () => {
      if (await guard(() => api.remove('categories', c.id), 'Deleted') !== undefined) { S.categories = S.categories.filter(x => x.id !== c.id); invalidate(); closeSheet(); done(); }
    });
  });
}

async function exportCsv() {
  const from = mStart(addM(ymOf(new Date()), -11));
  let rows = await guard(() => api.select('transactions', { gte: { txn_date: from }, order: ['txn_date', false] }));
  if (!rows || rows === true) return;
  rows = countable(rows);
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['Date', 'Description', 'Category', 'Group', 'Amount', 'Direction', 'Payment mode', 'Account', 'Added by', 'Visibility', 'Notes'].join(',')];
  rows.forEach(t => lines.push([t.txn_date, t.merchant || t.description, cat(t.category_id)?.name, cat(t.category_id)?.group_name, t.amount, t.direction, modeOf(t.payment_mode).l, acct(t.account_id)?.name, memberName(t.owner_id), t.visibility, t.notes].map(q).join(',')));
  const url = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `expenses-${today()}.csv` });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast(`Exported ${rows.length} transactions`);
}

boot();
