import { api, isDemo } from './backend.js';
import { readRows, detectHeader, guessMapping, buildTransactions } from './import.js';
import { icon } from './icons.js';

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
  { v: 'real_estate', l: 'Real estate', i: 'building-estate', c: '--c-mint' }, { v: 'other', l: 'Other', i: 'coins', c: '--c-gray' },
];
const PLATFORMS = ['Zerodha', 'HDFC Sec', 'ICICI Direct', 'Religare', 'AMC direct', 'EPFO', 'Bank', 'Post office', 'Physical', 'Other'];
const INSTITUTIONS = ['HDFC Bank', 'ICICI Bank', 'SBI', 'Axis Bank', 'Other'];
const CAT_ICON = {
  'Groceries': 'shopping-cart', 'Rent / Society maintenance': 'home-2', 'Domestic help': 'users', 'Household items': 'home',
  'Electricity & Gas': 'bulb', 'Mobile & Internet': 'wifi', 'DTH & OTT subscriptions': 'device-tv', 'Dining & food delivery': 'tools-kitchen-2',
  'Shopping & clothing': 'shopping-bag', 'Personal care': 'scissors', 'Entertainment': 'movie', 'Travel & holidays': 'plane', 'Gifts & festivals': 'gift',
  'Donations': 'heart-handshake', 'Fuel': 'gas-station', 'Cab / Auto / Metro': 'car', 'Vehicle service': 'tool', 'School fees & education': 'school',
  'School bus & activities': 'bus', 'Kids essentials': 'mood-kid', 'Doctor & pharmacy': 'pill', 'Insurance premiums': 'shield-check', 'Loan EMIs': 'building-bank',
  'Taxes': 'receipt-tax', 'Credit card bill payment': 'credit-card-pay', 'Investment / SIP transfer': 'chart-line', 'Self transfer': 'transfer',
  'Cash withdrawal': 'cash-banknote', 'Salary & income': 'moneybag', 'Refunds & cashback': 'receipt-refund', 'Uncategorised': 'help-circle',
};
const GROUP_COLOR = { Home: '--c-indigo', Bills: '--c-sky', Lifestyle: '--c-rose', Transport: '--c-amber', Kids: '--c-violet', Health: '--c-coral', Finance: '--c-teal', Transfers: '--c-gray', Income: '--c-mint', Other: '--c-gray' };
const CHART_VARS = ['--c-indigo', '--c-teal', '--c-amber', '--c-rose', '--c-violet', '--c-sky', '--c-orange', '--c-gray'];
const NAV = [
  { id: 'home', i: 'home', l: 'Home' }, { id: 'txns', i: 'receipt-2', l: 'Expenses' }, { id: 'import', i: 'file-upload', l: 'Import' },
  { id: 'invest', i: 'chart-pie-2', l: 'Invest' }, { id: 'more', i: 'settings', l: 'More' },
];

// ------------------------------------------------------------------ state & helpers
const ymOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
function store(k, v) { try { if (v === undefined) return localStorage.getItem('ft_' + k); if (v === null) localStorage.removeItem('ft_' + k); else localStorage.setItem('ft_' + k, v); } catch { return null; } }
const S = {
  session: null, householdId: null, displayName: '', household: null, members: [], categories: [], accounts: [], rules: [], budgets: [], holdings: null,
  month: ymOf(new Date()), scope: store('scope') || 'all', txCache: null, charts: [], txFilter: { q: '', cat: '', mode: '' }, holder: 'All',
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
const isSpend = t => t.direction === 'debit' && !cat(t.category_id)?.is_transfer;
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
  S.displayName = members.find(m => m.user_id === me())?.display_name || '';
}
async function txWindow() {
  const from = mStart(addM(S.month, -5)), to = mEnd(S.month), key = from + '|' + to;
  if (S.txCache?.key === key) return S.txCache.rows;
  const rows = await api.select('transactions', { gte: { txn_date: from }, lte: { txn_date: to }, order: ['txn_date', false] });
  S.txCache = { key, rows };
  return rows;
}
const invalidate = () => { S.txCache = null; };
function scoped(rows) {
  if (S.scope === 'mine') return rows.filter(t => t.owner_id === me());
  if (S.scope === 'shared') return rows.filter(t => t.visibility === 'shared');
  return rows;
}

// ------------------------------------------------------------------ boot & routing
async function boot() {
  applyTheme();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
  S.session = await api.session();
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
}
function route() { const r = location.hash.replace(/^#\/?/, '').split('?')[0]; return NAV.some(n => n.id === r) ? r : 'home'; }
const go = r => { if (route() === r) render(); else location.hash = '#' + r; };

function render() {
  killCharts(); closeSheet();
  const r = route();
  const addLabel = r === 'invest' ? 'Add investment' : 'Add expense';
  const navItem = n => `<a href="#${n.id}" class="${r === n.id ? 'active' : ''}" aria-label="${n.l}">${icon(n.i, 22)}<span>${n.l}</span></a>`;
  $('#app').innerHTML = `
    <div class="shell">
      <aside class="side">
        <div class="brand"><span class="brand-mark">₹</span>${APP_NAME}</div>
        ${NAV.map(n => `<a href="#${n.id}" class="${r === n.id ? 'active' : ''}">${icon(n.i, 20)}${n.l}</a>`).join('')}
        <button class="btn primary" data-add>${icon('plus', 18)}${addLabel}</button>
        <div class="foot"><span class="avatar sm">${esc(initials(S.displayName))}</span><div><b>${esc(S.displayName)}</b><div class="tiny muted">${esc(S.household?.name || '')}</div></div></div>
      </aside>
      <div><main class="content" id="main"></main></div>
    </div>
    <nav class="nav" aria-label="Main">
      ${navItem(NAV[0])}${navItem(NAV[1])}
      <button class="add" data-add aria-label="${addLabel}">${icon('plus', 26)}</button>
      ${navItem(NAV[3])}${navItem(NAV[4])}
    </nav>`;
  $$('[data-add]').forEach(b => b.onclick = () => { haptic(); r === 'invest' ? holdingSheet() : txnSheet(); });
  const main = $('#main');
  ({ home: screenHome, txns: screenTxns, import: screenImport, invest: screenInvest, more: screenMore })[r](main);
}
const demoBanner = () => isDemo ? `<div class="demo-banner">${icon('info-circle', 16)}Demo mode — sample data, saved only in this browser.</div>` : '';
const head = (title, sub = '', right = '') => `${demoBanner()}<div class="page-head"><div class="grow">${sub ? `<div class="sub">${sub}</div>` : ''}<h1>${title}</h1></div>${right}</div>`;
const skeleton = () => `<div class="sk" style="height:220px;border-radius:22px"></div><div class="sk" style="height:70px;margin-top:16px"></div><div class="sk" style="height:260px;margin-top:16px;border-radius:22px"></div>`;

// ------------------------------------------------------------------ auth & onboarding
function renderAuth() {
  applyTheme();
  $('#app').innerHTML = `<div class="auth"><span class="brand-mark">₹</span><h1>${APP_NAME}</h1><p class="muted">Your family's money, in one calm place.</p>
    <div class="card">
      ${isDemo ? `<div class="note" style="margin:0 0 6px">${icon('info-circle', 18)}<span>Demo: sign in as <b>me@demo</b> or <b>wife@demo</b> with any password.</span></div>` : ''}
      <label class="field"><span>Email</span><input id="em" type="email" autocomplete="email" value="${isDemo ? 'me@demo' : ''}"></label>
      <label class="field"><span>Password</span><input id="pw" type="password" autocomplete="current-password" minlength="8" placeholder="At least 8 characters"></label>
      <button class="btn primary block" id="in" style="margin-top:18px">Sign in</button>
      <div class="or">New here?</div>
      <button class="btn block" id="up">Create account</button>
      <p class="small muted" id="msg" style="margin-top:10px"></p>
    </div></div>`;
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
function controls({ scope = true } = {}) {
  return `<div class="toolbar">
    <div class="month"><button data-m="-1" aria-label="Previous month">${icon('chevron-left', 18)}</button><span>${mLabel(S.month, true)} ${S.month.slice(0, 4)}</span><button data-m="1" aria-label="Next month">${icon('chevron-right', 18)}</button></div>
    ${scope ? `<div class="seg">${[['all', 'All'], ['mine', 'Mine'], ['shared', 'Shared']].map(([v, l]) => `<button data-scope="${v}" class="${S.scope === v ? 'on' : ''}">${l}</button>`).join('')}</div>` : ''}
  </div>`;
}
function wireControls(main, rerender) {
  $$('[data-m]', main).forEach(b => b.onclick = () => { S.month = addM(S.month, +b.dataset.m); rerender(); });
  $$('[data-scope]', main).forEach(b => b.onclick = () => { S.scope = b.dataset.scope; store('scope', S.scope); rerender(); });
}

// ------------------------------------------------------------------ HOME
async function screenHome(main) {
  killCharts();
  const header = head(esc(S.displayName || 'Hello'), greeting(), `<button class="avatar" aria-label="Settings" data-go="more">${esc(initials(S.displayName))}</button>`);
  main.innerHTML = header + controls() + skeleton();
  wireControls(main, () => screenHome(main));
  const rows = await guard(txWindow);
  if (!rows) return;
  const all = scoped(rows);
  const prevM = addM(S.month, -1);
  const inMonth = all.filter(t => t.txn_date.startsWith(S.month));
  const spend = inMonth.filter(isSpend);
  const total = sum(spend);
  const isCurrent = S.month === ymOf(new Date());
  const daysInMonth = +mEnd(S.month).slice(8);
  const daysGone = isCurrent ? new Date().getDate() : daysInMonth;
  const perDay = total / Math.max(daysGone, 1);
  const prevSpend = all.filter(t => t.txn_date.startsWith(prevM) && isSpend(t));
  const prevSame = sum(prevSpend.filter(t => +t.txn_date.slice(8) <= daysGone));
  const delta = prevSame ? ((total - prevSame) / prevSame) * 100 : null;
  const received = sum(inMonth.filter(t => t.direction === 'credit' && !cat(t.category_id)?.is_transfer));

  // cumulative curves
  const cum = (list, days) => { let run = 0; return Array.from({ length: days }, (_, i) => (run += sum(list.filter(t => +t.txn_date.slice(8) === i + 1)))); };
  const curThis = cum(spend, daysGone);
  const curPrev = cum(prevSpend, Math.min(daysInMonth, +mEnd(prevM).slice(8)));

  // category breakdown
  const byCat = {};
  spend.forEach(t => { const k = t.category_id || 'none'; byCat[k] = (byCat[k] || 0) + Number(t.amount); });
  const catRows = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const top = catRows.slice(0, 6), rest = catRows.slice(6);
  if (rest.length) top.push(['other', sum(rest, r => r[1])]);
  const colorFor = i => cssVar(CHART_VARS[i % CHART_VARS.length]);

  // payment modes
  const byMode = {};
  spend.forEach(t => { byMode[t.payment_mode] = (byMode[t.payment_mode] || 0) + Number(t.amount); });
  const modeRows = Object.entries(byMode).sort((a, b) => b[1] - a[1]);

  // trend
  const months = Array.from({ length: 6 }, (_, i) => addM(S.month, i - 5));
  const trend = months.map(m => sum(all.filter(t => t.txn_date.startsWith(m) && isSpend(t))));
  const avg6 = sum(trend.slice(0, 5).map(v => ({ amount: v }))) / Math.max(trend.slice(0, 5).filter(Boolean).length, 1);

  // budgets
  const monthVisible = rows.filter(t => t.txn_date.startsWith(S.month) && isSpend(t));
  const budgets = S.budgets.map(b => {
    const spent = sum(monthVisible.filter(t => (b.owner_id ? t.owner_id === me() : t.visibility === 'shared') && (!b.category_id || t.category_id === b.category_id)));
    const pct = (spent / b.monthly_amount) * 100;
    return { ...b, spent, pct, c: cat(b.category_id), label: b.category_id ? cat(b.category_id)?.name || '—' : 'Overall', who: b.owner_id ? 'Only me' : 'Household' };
  }).sort((a, b) => b.pct - a.pct);

  // insights
  const recurring = findRecurring(all.filter(isSpend));
  const uncId = S.categories.find(c => c.name === 'Uncategorised')?.id;
  const unc = inMonth.filter(t => !t.category_id || t.category_id === uncId).length;
  const insights = [];
  budgets.filter(b => b.pct >= b.alert_pct).forEach(b => insights.push({ kind: b.pct >= 100 ? 'alert' : 'warn', i: 'target', t: `${b.label} budget ${b.pct >= 100 ? 'exceeded' : 'almost used'}`, p: `${fmt(b.spent)} of ${fmt(b.monthly_amount)} (${Math.round(b.pct)}%) · ${b.who}`, go: 'more' }));
  if (unc) insights.push({ kind: 'warn', i: 'tag', t: `${unc} to categorise`, p: 'Tag them once — the app learns for future imports.', go: 'txns', unc: true });
  const prevByCat = {};
  prevSpend.filter(t => +t.txn_date.slice(8) <= daysGone).forEach(t => { prevByCat[t.category_id] = (prevByCat[t.category_id] || 0) + Number(t.amount); });
  const jumps = Object.entries(byCat).filter(([k, v]) => prevByCat[k] && v - prevByCat[k] > 500).map(([k, v]) => [k, (v - prevByCat[k]) / prevByCat[k] * 100, v - prevByCat[k]]).filter(x => x[1] >= 20).sort((a, b) => b[2] - a[2]);
  if (jumps[0]) insights.push({ kind: 'info', i: 'trending-up', t: `${cat(jumps[0][0])?.name || 'A category'} up ${Math.round(jumps[0][1])}%`, p: `${fmt(jumps[0][2])} more than this point last month.`, go: 'txns', cat: jumps[0][0] });
  if (recurring.length) insights.push({ kind: 'info', i: 'repeat', t: `${fmt(sum(recurring))}/month recurring`, p: `${recurring.length} repeating payments, like ${recurring.slice(0, 2).map(r => r.name).join(' and ')}.` });
  if (!insights.length) insights.push({ kind: 'info', i: 'sparkles', t: 'All calm this month', p: 'No budget alerts and nothing unusual so far.' });

  const recent = inMonth.slice(0, 5);

  main.innerHTML = header + controls() + `
  <div class="cols"><div>
    <div class="card hero">
      <div class="label">${icon('wallet', 15)}Spent in ${mLabel(S.month, true)} · ${{ all: 'all you can see', mine: 'just you', shared: 'household' }[S.scope]}</div>
      <div class="big">${bigNum(total)}</div>
      ${delta === null ? '' : `<span class="delta ${delta > 0 ? 'up' : 'down'}">${icon(delta > 0 ? 'arrow-up-right' : 'arrow-down-left', 14)}${Math.abs(delta).toFixed(0)}% vs ${mLabel(prevM, true)}</span>`}
      <div class="spark"><canvas id="c-spark" aria-label="Cumulative spending this month versus last month"></canvas></div>
      <div class="hero-stats">
        <div><span>Per day</span><b>${fmt(perDay)}</b></div>
        <div><span>${isCurrent ? 'Projected' : '6-mo avg'}</span><b>${fmt(isCurrent ? perDay * daysInMonth : avg6)}</b></div>
        <div><span>Money in</span><b>${fmt(received)}</b></div>
      </div>
    </div>
    <div class="quick">
      <button data-q="add"><span class="q">${icon('plus', 22)}</span>Add</button>
      <button data-q="import"><span class="q">${icon('file-upload', 22)}</span>Import</button>
      <button data-q="budget"><span class="q">${icon('target', 22)}</span>Budget</button>
      <button data-q="invest"><span class="q">${icon('chart-pie-2', 22)}</span>Invest</button>
    </div>
    <div class="section-title"><h2>Insights</h2></div>
    <div class="insights">${insights.map((x, i) => `<button class="insight k-${x.kind}" data-ins="${i}"><span class="ib">${icon(x.i, 19)}</span><div><b>${esc(x.t)}</b><p>${esc(x.p)}</p></div></button>`).join('')}</div>
    <div class="card"><div class="card-head"><h2>Where it went</h2><button class="link" data-go="txns">All ${icon('chevron-right', 15)}</button></div>
      ${total ? `<div class="donut-wrap"><canvas id="c-cat"></canvas><div class="donut-center"><div><b>${fmtShort(total)}</b><span>${spend.length} payments</span></div></div></div>
        ${top.map(([k, v], i) => { const c = k === 'other' ? null : cat(k); return `<div class="brk">${k === 'other' ? tile('category', '--c-gray', 'sm') : catTile(c, 'sm')}<div class="mid"><div class="top"><span>${esc(k === 'other' ? 'Everything else' : c?.name || 'Uncategorised')}</span><span>${fmt(v)}</span></div><div class="meter"><i style="width:${(v / top[0][1]) * 100}%;background:${colorFor(i)}"></i></div></div><span class="tiny muted num" style="width:34px;text-align:right">${Math.round(v / total * 100)}%</span></div>`; }).join('')}`
      : `<div class="empty"><span class="tile">${icon('receipt-2', 26)}</span><h2>No spending yet</h2><p class="small">Tap + to add an expense or import a statement.</p></div>`}
    </div>
    <div class="card"><div class="card-head"><h2>6-month trend</h2><span class="tiny muted">avg ${fmtShort(avg6)}</span></div><div class="chart-box"><canvas id="c-trend"></canvas></div></div>
  </div><div>
    <div class="card"><div class="card-head"><h2>Budgets</h2><button class="link" data-q="budget">${icon('plus', 15)} Add</button></div>
      ${budgets.length ? `<div class="rings">${budgets.map(b => { const col = b.pct >= 100 ? '--bad' : b.pct >= b.alert_pct ? '--warn' : '--accent'; return `<div class="ring-card" data-bud="${b.id}"><div class="ring" style="--p:${Math.min(b.pct, 100)};--c:var(${col})"><span>${Math.round(b.pct)}%</span></div><div><b>${esc(b.label)}</b><small>${fmtShort(b.spent)} of ${fmtShort(b.monthly_amount)}</small></div></div>`; }).join('')}</div>
        <p class="tiny muted" style="margin-top:10px">Household budgets count shared expenses; personal ones count only yours.</p>`
      : `<p class="small muted">Set a monthly limit for groceries, dining or overall spending — you'll get a heads-up at 80%.</p>`}
    </div>
    <div class="card"><div class="card-head"><h2>Recent</h2><button class="link" data-go="txns">See all ${icon('chevron-right', 15)}</button></div>
      ${recent.length ? `<div class="list">${recent.map(txRow).join('')}</div>` : '<p class="small muted">Nothing this month yet.</p>'}
    </div>
    ${total ? `<div class="card"><div class="card-head"><h2>How you paid</h2></div>
      <div class="stack-bar">${modeRows.map(([k, v]) => `<i style="flex:${v};background:var(${MODE_COLOR[k] || '--c-gray'})" title="${esc(modeOf(k).l)}"></i>`).join('')}</div>
      <div class="legend">${modeRows.map(([k, v]) => `<div><span class="dot" style="background:var(${MODE_COLOR[k] || '--c-gray'})"></span><span class="nm">${esc(modeOf(k).l)}</span><b>${fmtShort(v)}</b></div>`).join('')}</div></div>` : ''}
    <div class="card"><div class="card-head"><h2>Recurring</h2><span class="tiny muted">3+ of last 6 months</span></div>
      ${recurring.length ? `<div class="list">${recurring.map(r => `<div class="row" style="cursor:default">${tile(modeOf(r.mode).i, MODE_COLOR[r.mode] || '--c-gray', 'sm')}<div class="mid"><span class="t1">${esc(r.name)}</span><span class="t2">${r.months} months · ${esc(modeOf(r.mode).l)}</span></div><div class="amt">${fmt(r.amount)}<small class="muted">/month</small></div></div>`).join('')}</div>`
      : '<p class="small muted">Subscriptions and repeating bills show up here once a few months are in.</p>'}
    </div>
  </div></div>`;
  wireControls(main, () => screenHome(main));
  wireTxRows(main, rows);
  $$('[data-go]', main).forEach(b => b.onclick = () => go(b.dataset.go));
  $$('[data-q]', main).forEach(b => b.onclick = () => ({ add: () => txnSheet(), import: () => go('import'), budget: () => budgetSheet(null, () => render()), invest: () => go('invest') })[b.dataset.q]());
  $$('[data-bud]', main).forEach(el => el.onclick = () => budgetSheet(S.budgets.find(b => b.id === el.dataset.bud), () => render()));
  $$('[data-ins]', main).forEach(b => b.onclick = () => {
    const x = insights[+b.dataset.ins];
    if (x.unc) S.txFilter = { q: '', cat: uncId || '', mode: '' };
    if (x.cat) S.txFilter = { q: '', cat: x.cat, mode: '' };
    if (x.go) go(x.go);
  });

  const accent = cssVar('--accent');
  chart('c-spark', {
    type: 'line',
    data: { labels: Array.from({ length: Math.max(curPrev.length, curThis.length) }, (_, i) => i + 1), datasets: [
      { data: curThis, borderColor: accent, borderWidth: 2.5, tension: .35, pointRadius: 0, fill: true,
        backgroundColor: ctx => { const { chart: c } = ctx; if (!c.chartArea) return 'transparent'; const g = c.ctx.createLinearGradient(0, c.chartArea.top, 0, c.chartArea.bottom); g.addColorStop(0, accent + '55'); g.addColorStop(1, accent + '00'); return g; } },
      { data: curPrev, borderColor: 'rgba(154,164,189,.55)', borderWidth: 1.5, borderDash: [4, 4], tension: .35, pointRadius: 0, fill: false },
    ] },
    options: { maintainAspectRatio: false, interaction: { intersect: false, mode: 'index' }, scales: { x: { display: false }, y: { display: false, beginAtZero: true } },
      plugins: { legend: { display: false }, tooltip: { callbacks: { title: c => `Day ${c[0].label}`, label: c => `${c.datasetIndex ? mLabel(prevM, true) : mLabel(S.month, true)}: ${fmt(c.raw)}` } } } },
  });
  chart('c-trend', { type: 'bar', data: { labels: months.map(m => mLabel(m, true)), datasets: [{ data: trend, backgroundColor: months.map(m => m === S.month ? accent : cssVar('--line')), borderRadius: 10, borderSkipped: false, maxBarThickness: 36 }] },
    options: { maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => fmt(c.raw) } } }, scales: { y: { ticks: { callback: v => fmtShort(v), maxTicksLimit: 5 }, grid: { drawTicks: false }, border: { display: false } }, x: { grid: { display: false }, border: { display: false } } } } });
  if (total) chart('c-cat', { type: 'doughnut', data: { labels: top.map(([k]) => k === 'other' ? 'Everything else' : cat(k)?.name || 'Uncategorised'), datasets: [{ data: top.map(r => r[1]), backgroundColor: top.map((_, i) => colorFor(i)), borderWidth: 0, borderRadius: 6, spacing: 3 }] },
    options: { maintainAspectRatio: false, cutout: '76%', plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `${c.label}: ${fmt(c.raw)}` } } } } });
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
  return `<div class="row" data-tx="${t.id}">${catTile(c)}
    <div class="mid"><span class="t1">${esc(t.merchant || t.description || c?.name || 'Expense')}</span>
    <span class="t2">${icon(modeOf(t.payment_mode).i, 13)}${esc(modeOf(t.payment_mode).l)} · ${esc(c?.name || 'Uncategorised')} ${who}${icon(t.visibility === 'shared' ? 'users' : 'lock', 12)}</span></div>
    <div class="amt ${t.direction === 'credit' ? 'credit' : ''}">${t.direction === 'credit' ? '+' : '−'}${fmt(t.amount)}</div></div>`;
}
function wireTxRows(root, rows) { $$('[data-tx]', root).forEach(el => el.onclick = () => txnSheet(rows.find(t => t.id === el.dataset.tx))); }

// ------------------------------------------------------------------ EXPENSES
async function screenTxns(main) {
  const header = head('Expenses', mLabel(S.month), `<button class="icon-btn" data-go="import" aria-label="Import statement">${icon('file-upload', 20)}</button>`);
  main.innerHTML = header + controls() + skeleton();
  wireControls(main, () => screenTxns(main));
  const rows = await guard(txWindow);
  if (!rows) return;
  const f = S.txFilter;
  const monthRows = scoped(rows).filter(t => t.txn_date.startsWith(S.month));
  const uncId = S.categories.find(c => c.name === 'Uncategorised')?.id;
  const catCounts = {};
  monthRows.forEach(t => { const k = t.category_id || uncId; catCounts[k] = (catCounts[k] || 0) + 1; });
  const catChips = Object.entries(catCounts).sort((a, b) => b[1] - a[1]);
  const modeCounts = {};
  monthRows.forEach(t => { modeCounts[t.payment_mode] = (modeCounts[t.payment_mode] || 0) + 1; });

  main.innerHTML = header + controls() + `
    <div class="search" style="margin-top:6px">${icon('search', 18)}<input id="q" type="search" placeholder="Search merchant, note or amount" value="${esc(f.q)}"></div>
    <div class="chips" style="margin-top:12px">
      <button class="chip ${!f.cat ? 'on' : ''}" data-fc="">All <span class="count">${monthRows.length}</span></button>
      ${catChips.map(([k, n]) => `<button class="chip ${f.cat === k ? 'on' : ''}" data-fc="${k}">${esc(cat(k)?.name || 'Uncategorised')} <span class="count">${n}</span></button>`).join('')}
    </div>
    <div class="chips">
      <button class="chip ${!f.mode ? 'on' : ''}" data-fm="">Any payment</button>
      ${Object.keys(modeCounts).map(k => `<button class="chip ${f.mode === k ? 'on' : ''}" data-fm="${k}">${icon(modeOf(k).i, 14)}${esc(modeOf(k).l)}</button>`).join('')}
    </div>
    <div id="tx-list"></div>`;
  wireControls(main, () => screenTxns(main));
  $$('[data-go]', main).forEach(b => b.onclick = () => go(b.dataset.go));
  const draw = () => {
    const q = f.q.toLowerCase();
    const list = monthRows
      .filter(t => !f.cat || (t.category_id || uncId) === f.cat)
      .filter(t => !f.mode || t.payment_mode === f.mode)
      .filter(t => !q || [t.merchant, t.description, t.notes, cat(t.category_id)?.name, String(t.amount)].some(x => String(x || '').toLowerCase().includes(q)));
    const byDay = {};
    list.forEach(t => (byDay[t.txn_date] ||= []).push(t));
    const days = Object.keys(byDay).sort().reverse();
    $('#tx-list').innerHTML = `<div class="summary-strip"><div><span>Spent</span><b>${fmtShort(sum(list.filter(isSpend)))}</b></div><div><span>Money in</span><b class="good">${fmtShort(sum(list.filter(t => t.direction === 'credit')))}</b></div><div><span>Entries</span><b>${list.length}</b></div></div>` +
      (list.length ? days.map(d => `<div class="day-head"><span>${dLabel(d)}</span><span class="num">${fmt(sum(byDay[d].filter(isSpend)))}</span></div><div class="list">${byDay[d].map(txRow).join('')}</div>`).join('')
        : `<div class="card empty"><span class="tile">${icon('search', 26)}</span><h2>Nothing here</h2><p class="small">No transactions match these filters.</p></div>`);
    wireTxRows($('#tx-list'), rows);
  };
  $('#q').oninput = e => { f.q = e.target.value; draw(); };
  $$('[data-fc]', main).forEach(b => b.onclick = () => { f.cat = b.dataset.fc; $$('[data-fc]', main).forEach(x => x.classList.toggle('on', x === b)); draw(); });
  $$('[data-fm]', main).forEach(b => b.onclick = () => { f.mode = b.dataset.fm; $$('[data-fm]', main).forEach(x => x.classList.toggle('on', x === b)); draw(); });
  draw();
}

// ------------------------------------------------------------------ add / edit expense
function txnSheet(t) {
  const isNew = !t;
  const owner = isNew || t.owner_id === me();
  const uncId = S.categories.find(c => c.name === 'Uncategorised')?.id;
  const d = t || { txn_date: today(), direction: 'debit', payment_mode: store('lastMode') || 'cash', visibility: store('lastVis') || 'private', category_id: null, account_id: S.accounts.find(a => a.owner_id === me() && a.type === 'cash')?.id };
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
  openSheet(isNew ? 'New expense' : 'Edit transaction', `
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
    <label class="field"><span>Notes</span><input id="notes" value="${esc(d.notes || '')}" placeholder="Optional"></label>
    ${t?.source === 'import' && t.description ? `<p class="tiny muted" style="margin-top:8px">Statement text: ${esc(t.description)}</p>` : ''}
    <label class="check"><input type="checkbox" id="remember"><span>Always file “<b id="rem-name">${esc(d.merchant || '…')}</b>” under this category on imports</span></label>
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
    $$('[data-dir]', sheet).forEach(b => b.onclick = () => { dir = b.dataset.dir; $$('[data-dir]', sheet).forEach(x => x.classList.toggle('on', x === b)); });
    $$('[data-mode]', sheet).forEach(b => b.onclick = () => { mode = b.dataset.mode; $$('[data-mode]', sheet).forEach(x => x.classList.toggle('on', x === b)); });
    $$('[data-day]', sheet).forEach(b => b.onclick = () => { $('#dt', sheet).value = b.dataset.day; syncDays(); });
    $('#dt', sheet).onchange = syncDays;
    $('#mer', sheet).oninput = e => { $('#rem-name', sheet).textContent = e.target.value || '…'; };
    $('#acc', sheet).onchange = e => { const a = acct(e.target.value); if (a?.type === 'credit_card') { mode = 'credit_card'; $$('[data-mode]', sheet).forEach(x => x.classList.toggle('on', x.dataset.mode === mode)); } };
    if (isNew) setTimeout(() => $('#amt', sheet).focus(), 60);
    $('#save', sheet).onclick = async () => {
      const amount = parseFloat($('#amt', sheet).value);
      const merchant = $('#mer', sheet).value.trim();
      if (!(amount > 0)) return toast('Enter an amount', true);
      if (!$('#dt', sheet).value) return toast('Pick a date', true);
      const categoryId = selCat || uncId || null;
      const row = { amount: Math.round(amount * 100) / 100, direction: dir, merchant, txn_date: $('#dt', sheet).value, category_id: categoryId, payment_mode: mode, account_id: $('#acc', sheet).value || null, notes: $('#notes', sheet).value.trim() || null };
      if (owner) row.visibility = $('#vis', sheet).checked ? 'shared' : 'private';
      if (isNew) row.description = merchant;
      const ok = await guard(async () => {
        if (isNew) await api.insert('transactions', [{ ...row, household_id: S.householdId, owner_id: me(), source: 'manual' }]);
        else await api.update('transactions', t.id, row);
        if ($('#remember', sheet).checked && merchant) await saveRule(merchant, categoryId);
        return true;
      }, isNew ? 'Expense added' : 'Saved');
      if (!ok) return;
      if (owner) store('lastVis', row.visibility);
      store('lastMode', mode);
      invalidate(); closeSheet(); render();
    };
    if (!isNew && owner) twoTap($('#del', sheet), 'Tap again', async () => {
      if (await guard(() => api.remove('transactions', t.id), 'Deleted') !== undefined) { invalidate(); closeSheet(); render(); }
    });
  });
}
async function saveRule(text, categoryId) {
  const match = text.toLowerCase().trim();
  await api.upsert('category_rules', [{ household_id: S.householdId, match_text: match, category_id: categoryId }], 'household_id,match_text');
  S.rules = await api.select('category_rules', { eq: { household_id: S.householdId } });
  const unc = S.categories.find(c => c.name === 'Uncategorised')?.id;
  const rows = (S.txCache?.rows || []).filter(r => r.owner_id === me() && (r.category_id === unc || !r.category_id) && (r.merchant || r.description || '').toLowerCase().includes(match));
  for (const r of rows.slice(0, 200)) await api.update('transactions', r.id, { category_id: categoryId });
  if (rows.length) toast(`Rule saved · ${rows.length} similar updated`);
}

// ------------------------------------------------------------------ IMPORT
function screenImport(main) {
  const mine = S.accounts.filter(a => a.owner_id === me() && a.type !== 'cash' && a.is_active !== false);
  const st = { account: mine.find(a => a.id === store('lastAcc')) || mine[0], rows: null, header: -1, map: null, built: null, vis: 'private', file: null };
  const steps = n => `<div class="steps">${[1, 2, 3].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</div>`;
  const header = head('Import statement', 'Bank & card statements');

  const step1 = () => {
    main.innerHTML = header + steps(1) + (mine.length ? `
      <div class="card"><h2>Which account is this for?</h2>
        <div class="chips" style="margin:12px 0 0;flex-wrap:wrap">${mine.map(a => `<button class="chip ${a.id === st.account?.id ? 'on' : ''}" data-acc="${a.id}">${icon(a.type === 'credit_card' ? 'credit-card' : 'building-bank', 15)}${esc(a.name)}</button>`).join('')}
          <button class="chip" id="add-acc">${icon('plus', 15)}Add</button></div>
        <div class="field-label">Statement file</div>
        <label class="drop" id="drop"><span class="tile">${icon('file-spreadsheet', 24)}</span><b>Tap to choose, or drop a file here</b><span class="small muted">CSV or Excel (.xls, .xlsx) from net banking</span><input type="file" id="file" accept=".csv,.xls,.xlsx,.txt,.pdf"></label>
        <div class="note">${icon('checks', 18)}<span>Uploading the same statement twice is safe — duplicates are skipped automatically.</span></div>
        <p class="tiny muted" style="margin-top:12px">PDF and password-protected PDF statements, broker holdings, CAS and EPF passbook imports are coming next.</p>
      </div>` : `<div class="card empty"><span class="tile">${icon('building-bank', 26)}</span><h2>Add an account first</h2><p class="small" style="margin-bottom:14px">Add your bank accounts and credit cards, then import their statements.</p><button class="btn primary" id="add-acc">${icon('plus', 18)}Add account</button></div>`);
    $('#add-acc', main)?.addEventListener('click', () => accountSheet(null, () => screenImport(main)));
    $$('[data-acc]', main).forEach(b => b.onclick = () => { st.account = acct(b.dataset.acc); store('lastAcc', st.account.id); $$('[data-acc]', main).forEach(x => x.classList.toggle('on', x === b)); });
    const drop = $('#drop', main);
    if (drop) ['dragenter', 'dragover'].forEach(e => drop.addEventListener(e, () => drop.classList.add('over')));
    if (drop) ['dragleave', 'drop'].forEach(e => drop.addEventListener(e, () => drop.classList.remove('over')));
    $('#file', main)?.addEventListener('change', async e => {
      const file = e.target.files[0]; if (!file) return;
      st.file = file;
      const rows = await guard(() => readRows(file));
      if (!rows || rows === true) { e.target.value = ''; return; }
      st.rows = rows; st.header = detectHeader(rows);
      if (st.header < 0) { e.target.value = ''; return toast("Couldn't find the column headings. Is this a transaction statement?", true); }
      const sig = rows[st.header].map(c => String(c).trim().toLowerCase()).join('|');
      const saved = st.account.import_mapping;
      st.map = saved && saved.signature === sig ? { ...saved } : { ...guessMapping(rows[st.header]), signature: sig };
      step2();
    });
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
        <div class="switch-row">${icon('users', 20)}<div class="grow"><b>Share these with family</b><small>Off = only you can see them</small></div><label class="switch"><input type="checkbox" id="vis"><i></i></label></div>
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
      st.built = await guard(() => buildTransactions(st.rows, st.header, m, { account: st.account, rules: S.rules, categories: S.categories, visibility: st.vis, householdId: S.householdId }));
      if (!st.built || st.built === true) return;
      if (!st.built.txns.length) return toast('No transactions found with these columns. Check Date and Amount.', true);
      step3();
    };
  };

  const step3 = () => {
    const { txns, skipped } = st.built;
    const out = txns.filter(t => t.direction === 'debit'), inn = txns.filter(t => t.direction === 'credit');
    const unc = txns.filter(t => cat(t.category_id)?.name === 'Uncategorised').length;
    const dates = txns.map(t => t.txn_date).sort();
    main.innerHTML = header + steps(3) + `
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
        <div class="sheet-foot"><button class="btn" id="back">Back</button><button class="btn accent" id="go">${icon('check', 18)}Import ${txns.length}</button></div>
      </div>`;
    $('#back', main).onclick = step2;
    $('#go', main).onclick = async e => {
      const btn = e.currentTarget; btn.disabled = true; btn.textContent = 'Importing…';
      const res = await guard(async () => {
        const [batch] = await api.insert('import_batches', [{ household_id: S.householdId, owner_id: me(), account_id: st.account.id, file_name: st.file.name, file_type: st.file.name.split('.').pop().toLowerCase(), row_count: 0 }]);
        const inserted = await api.insertIgnore('transactions', txns.map(t => ({ ...t, owner_id: me(), import_batch_id: batch.id })), 'owner_id,dedupe_hash');
        await api.update('import_batches', batch.id, { row_count: inserted.length });
        const upd = await api.update('accounts', st.account.id, { import_mapping: st.map, default_upi_mode: st.account.default_upi_mode || null });
        Object.assign(acct(st.account.id), upd);
        return { n: inserted.length };
      });
      if (!res || res === true) { btn.disabled = false; btn.textContent = `Import ${txns.length}`; return; }
      haptic(); invalidate();
      const lastMonth = dates.at(-1).slice(0, 7);
      main.innerHTML = header + `<div class="card empty"><span class="tile" style="background:var(--accent-soft);color:var(--accent-ink)">${icon('circle-check', 28)}</span>
        <h2>${res.n} new transaction${res.n === 1 ? '' : 's'} imported</h2>
        <p class="small">${txns.length - res.n ? `${txns.length - res.n} were already in the app and skipped.` : 'Everything was new.'}</p>
        <div class="sheet-foot" style="position:static;background:none"><button class="btn" id="again">Import another</button><button class="btn primary" id="view">View ${mLabel(lastMonth, true)}</button></div></div>`;
      $('#again', main).onclick = () => screenImport(main);
      $('#view', main).onclick = () => { S.month = lastMonth; S.txFilter = { q: '', cat: '', mode: '' }; go('txns'); };
    };
  };
  step1();
}

// ------------------------------------------------------------------ INVESTMENTS
async function screenInvest(main) {
  killCharts();
  const header = head('Investments', 'Family portfolio', `<button class="icon-btn" data-addh aria-label="Add investment">${icon('plus', 20)}</button>`);
  main.innerHTML = header + skeleton();
  const all = await guard(() => api.select('holdings', { eq: { household_id: S.householdId } }));
  if (!all || all === true) return;
  S.holdings = all;
  const holders = ['All', ...new Set(all.map(h => h.holder_label))];
  if (!holders.includes(S.holder)) S.holder = 'All';
  const list = all.filter(h => S.holder === 'All' || h.holder_label === S.holder);
  const val = h => Number(h.current_value ?? h.invested_amount ?? 0);
  const cur = sum(list, val), inv = sum(list, h => h.invested_amount ?? h.current_value), gain = cur - inv;
  const byType = {};
  list.forEach(h => { byType[h.asset_type] = (byType[h.asset_type] || 0) + val(h); });
  const typeRows = Object.entries(byType).sort((a, b) => b[1] - a[1]);
  const byHolder = {};
  all.forEach(h => { byHolder[h.holder_label] = (byHolder[h.holder_label] || 0) + val(h); });
  const stale = list.filter(h => h.as_of_date && (Date.now() - new Date(h.as_of_date)) / 864e5 > 90).length;

  main.innerHTML = header + `
    <div class="chips">${holders.map(h => `<button class="chip ${S.holder === h ? 'on' : ''}" data-h="${esc(h)}">${h === 'All' ? icon('users', 15) : `<span class="avatar sm" style="width:20px;height:20px;font-size:.6rem">${esc(initials(h))}</span>`}${esc(h === 'All' ? 'Everyone' : h)}</button>`).join('')}</div>
    ${list.length ? `
    <div class="cols"><div>
      <div class="card hero">
        <div class="label">${icon('pig-money', 15)}Current value · ${esc(S.holder === 'All' ? 'whole family' : S.holder)}</div>
        <div class="big">${fmtShort(cur)}</div>
        <span class="delta ${gain >= 0 ? 'down' : 'up'}">${icon(gain >= 0 ? 'trending-up' : 'trending-down', 14)}${gain >= 0 ? '+' : '−'}${fmtShort(Math.abs(gain))} · ${inv ? (gain / inv * 100).toFixed(1) : 0}%</span>
        <div class="hero-stats"><div><span>Invested</span><b>${fmtShort(inv)}</b></div><div><span>Gain</span><b>${fmtShort(gain)}</b></div><div><span>Holdings</span><b>${list.length}</b></div></div>
      </div>
      ${stale ? `<div class="insight k-warn" style="max-width:none;margin-top:14px;width:100%"><span class="ib">${icon('clock-hour-4', 19)}</span><div><b>${stale} value${stale > 1 ? 's' : ''} out of date</b><p>Not updated in 3+ months — tap a holding to refresh it.</p></div></div>` : ''}
      <div class="card"><div class="card-head"><h2>Allocation</h2></div>
        <div class="stack-bar">${typeRows.map(([k, v]) => `<i style="flex:${v};background:var(${assetOf(k).c})"></i>`).join('')}</div>
        <div class="list">${typeRows.map(([k, v]) => `<div class="brk">${tile(assetOf(k).i, assetOf(k).c, 'sm')}<div class="mid"><div class="top"><span>${esc(assetOf(k).l)}</span><span>${fmtShort(v)}</span></div><div class="meter"><i style="width:${v / typeRows[0][1] * 100}%;background:var(${assetOf(k).c})"></i></div></div><span class="tiny muted num" style="width:34px;text-align:right">${Math.round(v / cur * 100)}%</span></div>`).join('')}</div>
      </div>
      ${S.holder === 'All' && Object.keys(byHolder).length > 1 ? `<div class="card"><div class="card-head"><h2>By family member</h2></div><div class="list">${Object.entries(byHolder).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div class="row" data-h="${esc(k)}"><span class="avatar sm">${esc(initials(k))}</span><div class="mid"><span class="t1">${esc(k)}</span></div><div class="amt">${fmtShort(v)}</div></div>`).join('')}</div></div>` : ''}
    </div><div>
      ${typeRows.map(([type]) => {
        const hs = list.filter(h => h.asset_type === type).sort((a, b) => val(b) - val(a));
        return `<div class="section-title"><h2>${esc(assetOf(type).l)}</h2><span class="small muted num">${fmtShort(sum(hs, val))}</span></div>
          <div class="list">${hs.map(h => {
            const c = val(h), i = Number(h.invested_amount ?? c), g = i ? ((c - i) / i) * 100 : 0;
            return `<div class="row" data-id="${h.id}">${tile(assetOf(h.asset_type).i, assetOf(h.asset_type).c)}<div class="mid"><span class="t1">${esc(h.name)}</span><span class="t2">${esc(h.holder_label)}${h.platform ? ' · ' + esc(h.platform) : ''}${h.as_of_date ? ' · ' + esc(dLabel(h.as_of_date)) : ''}</span></div>
              <div class="amt">${fmt(c)}<small class="${g >= 0 ? 'good' : 'bad'}">${g >= 0 ? '+' : ''}${g.toFixed(1)}%</small></div></div>`;
          }).join('')}</div>`;
      }).join('')}
    </div></div>` : `<div class="card empty"><span class="tile">${icon('chart-pie-2', 26)}</span><h2>Start your portfolio</h2><p class="small" style="margin-bottom:14px">Add stocks, mutual funds, FDs, PPF, EPF, NPS, Sukanya Samriddhi, gold or property.</p><button class="btn primary" data-addh>${icon('plus', 18)}Add investment</button></div>`}
    <div class="note">${icon('sparkles', 18)}<span>Coming next: import holdings from Zerodha, HDFC Sec, ICICI Direct and Religare, your mutual fund CAS, and the EPF passbook.</span></div>`;
  $$('[data-h]', main).forEach(b => b.onclick = () => { S.holder = b.dataset.h; screenInvest(main); });
  $$('[data-addh]', main).forEach(b => b.onclick = () => holdingSheet());
  $$('.row[data-id]', main).forEach(el => el.onclick = () => holdingSheet(all.find(h => h.id === el.dataset.id)));
}

function holdingSheet(h) {
  const isNew = !h;
  const d = h || { asset_type: 'stock', holder_label: S.holder !== 'All' ? S.holder : (S.displayName || 'Me'), as_of_date: today() };
  const holderSuggestions = [...new Set([...S.members.map(m => m.display_name), ...(S.holdings || []).map(x => x.holder_label), 'Daughter 1', 'Daughter 2'])];
  const n = v => (v ?? '') === '' ? '' : v;
  openSheet(isNew ? 'Add investment' : 'Edit investment', `
    <div class="field-label" style="margin-top:4px">Type</div>
    <div class="cat-grid">${ASSETS.map(a => `<button type="button" data-type="${a.v}" class="${a.v === d.asset_type ? 'on' : ''}">${tile(a.i, a.c, 'sm')}<span>${a.l.replace('Sukanya Samriddhi', 'Sukanya')}</span></button>`).join('')}</div>
    <label class="field"><span>Name</span><input id="name" value="${esc(d.name || '')}" placeholder="e.g. HDFC Bank, Parag Parikh Flexi Cap, SBI FD"></label>
    <div class="row2">
      <label class="field"><span>Belongs to</span><input id="holder" list="holders" value="${esc(d.holder_label)}"><datalist id="holders">${holderSuggestions.map(x => `<option value="${esc(x)}">`).join('')}</datalist></label>
      <label class="field"><span>Held with</span><input id="platform" list="platforms" value="${esc(d.platform || '')}"><datalist id="platforms">${PLATFORMS.map(x => `<option value="${x}">`).join('')}</datalist></label>
    </div>
    <div class="row2" id="qty-row">
      <label class="field"><span>Quantity / units</span><input id="qty" type="number" step="any" inputmode="decimal" value="${n(d.quantity)}"></label>
      <label class="field"><span>Average cost (₹)</span><input id="avg" type="number" step="any" inputmode="decimal" value="${n(d.avg_cost)}"></label>
    </div>
    <div class="row2">
      <label class="field"><span>Invested (₹)</span><input id="inv" type="number" step="any" inputmode="decimal" value="${n(d.invested_amount)}"></label>
      <label class="field"><span>Current value (₹)</span><input id="cur" type="number" step="any" inputmode="decimal" value="${n(d.current_value)}"></label>
    </div>
    <div class="row2">
      <label class="field"><span>Value as of</span><input id="asof" type="date" value="${d.as_of_date || today()}"></label>
      <label class="field"><span>Matures on</span><input id="mat" type="date" value="${d.maturity_date || ''}"></label>
    </div>
    <label class="field"><span>ISIN / folio / reference</span><input id="ident" value="${esc(d.identifier || '')}" placeholder="Optional"></label>
    <label class="field"><span>Notes</span><input id="notes" value="${esc(d.notes || '')}" placeholder="Optional"></label>
    <p class="tiny muted" style="margin-top:10px">${icon('users', 12)} Investments are visible to everyone in the household.</p>
    <div class="sheet-foot">${!isNew ? `<button class="btn danger" id="del" aria-label="Delete">${icon('trash', 18)}</button>` : ''}<button class="btn primary" id="save">${isNew ? 'Add investment' : 'Save changes'}</button></div>`, sheet => {
    let type = d.asset_type;
    const syncQty = () => $('#qty-row', sheet).classList.toggle('hidden', !['stock', 'mutual_fund', 'gold'].includes(type));
    $$('[data-type]', sheet).forEach(b => b.onclick = () => { type = b.dataset.type; $$('[data-type]', sheet).forEach(x => x.classList.toggle('on', x === b)); syncQty(); });
    syncQty();
    const num = id => { const v = $(id, sheet).value; return v === '' ? null : Number(v); };
    $('#save', sheet).onclick = async () => {
      const row = {
        asset_type: type, holder_label: $('#holder', sheet).value.trim(), name: $('#name', sheet).value.trim(), platform: $('#platform', sheet).value.trim() || null,
        identifier: $('#ident', sheet).value.trim() || null, quantity: num('#qty'), avg_cost: num('#avg'), invested_amount: num('#inv'), current_value: num('#cur'),
        as_of_date: $('#asof', sheet).value || today(), maturity_date: $('#mat', sheet).value || null, notes: $('#notes', sheet).value.trim() || null,
      };
      if (!row.name || !row.holder_label) return toast('Enter a name and who it belongs to', true);
      if (row.invested_amount == null && row.quantity && row.avg_cost) row.invested_amount = Math.round(row.quantity * row.avg_cost * 100) / 100;
      if (row.invested_amount == null && row.current_value == null) return toast('Enter the amount invested or current value', true);
      const ok = await guard(async () => {
        const saved = isNew ? (await api.insert('holdings', [{ ...row, household_id: S.householdId, created_by: me() }]))[0] : await api.update('holdings', h.id, row);
        const v = row.current_value ?? row.invested_amount;
        if (v != null) await api.upsert('holding_valuations', [{ holding_id: saved.id, as_of_date: row.as_of_date, value: v }], 'holding_id,as_of_date');
        return true;
      }, isNew ? 'Investment added' : 'Saved');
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
      <div class="set-title">Appearance</div>
      <div class="seg full">${[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => `<button data-theme="${v}" class="${theme === v ? 'on' : ''}">${icon(v === 'dark' ? 'moon' : v === 'light' ? 'sun' : 'layout-dashboard', 15)} ${l}</button>`).join('')}</div>
      <div class="set-title">Household</div>
      <div class="set-group"><div class="list" style="border:0;box-shadow:none">${S.members.map(m => `<div class="row" style="cursor:default"><span class="avatar sm">${esc(initials(m.display_name))}</span><div class="mid"><span class="t1">${esc(m.display_name)}${m.user_id === me() ? ' (you)' : ''}</span><span class="t2">${m.role === 'owner' ? 'Owner' : 'Member'}</span></div></div>`).join('')}</div>
        <div style="padding:0 16px 16px"><div class="code-box"><div><div class="tiny muted">Invite code</div><code>${esc(S.household?.invite_code || '')}</code></div><button class="btn sm" id="copy">${icon('copy', 15)}Copy</button></div>
        <p class="tiny muted" style="margin-top:8px">Your wife creates her own account, taps “Join household” and enters this code.</p></div></div>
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
      ${S.rules.length ? `<div class="list">${S.rules.map(r => `<div class="row" style="cursor:default">${tile('bolt', '--c-amber', 'sm')}<div class="mid"><span class="t1">“${esc(r.match_text)}”</span><span class="t2">→ ${esc(cat(r.category_id)?.name || '—')}</span></div><button class="btn sm danger" data-rule="${r.id}">Remove</button></div>`).join('')}</div>` : '<p class="small muted" style="margin:0 6px">Fix a category and tick “Always file…” to teach the app.</p>'}
      <div class="set-title">Data</div>
      <div class="list"><div class="row" id="export">${tile('download', '--c-sky', 'sm')}<div class="mid"><span class="t1">Export to CSV</span><span class="t2">Last 12 months you can see</span></div>${icon('chevron-right', 18)}</div></div>
      ${isDemo ? `<div class="set-title">Demo tools</div><div class="list">
        <div class="row" data-sw="me@demo">${tile('user', '--c-indigo', 'sm')}<div class="mid"><span class="t1">View as “Me”</span></div></div>
        <div class="row" data-sw="wife@demo">${tile('user', '--c-rose', 'sm')}<div class="mid"><span class="t1">View as “Wife”</span><span class="t2">Check what's private vs shared</span></div></div>
        <div class="row" id="reset">${tile('refresh', '--c-gray', 'sm')}<div class="mid"><span class="t1">Reset demo data</span></div></div></div>` : ''}
      <button class="btn danger block" id="out" style="margin-top:22px">${icon('logout', 18)}Sign out</button>
      <p class="tiny muted" style="text-align:center;margin-top:12px">${APP_NAME} v1.1 · ${isDemo ? 'demo mode' : 'connected'}</p>
    </div></div>`;
  $$('[data-theme]', main).forEach(b => b.onclick = () => { store('theme', b.dataset.theme === 'system' ? null : b.dataset.theme); applyTheme(); render(); });
  $('#copy', main).onclick = () => navigator.clipboard?.writeText(S.household?.invite_code || '').then(() => toast('Invite code copied'), () => toast('Copy failed — note it down', true));
  $('#add-acc', main).onclick = () => accountSheet(null, () => screenMore(main));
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

function accountSheet(a, done) {
  const isNew = !a;
  const d = a || { type: 'bank', institution: 'HDFC Bank', default_upi_mode: 'gpay' };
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
    S.categories.filter(c => !c.is_transfer).forEach(c => (g[c.group_name] ||= []).push(c));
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
  const rows = await guard(() => api.select('transactions', { gte: { txn_date: from }, order: ['txn_date', false] }));
  if (!rows || rows === true) return;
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
