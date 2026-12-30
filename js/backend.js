// Data layer: Supabase when configured, otherwise a local demo backend (browser storage)
// that mimics the same privacy rules so the app can be tried before setup.
import { CONFIG } from './config.js';
import { DEFAULT_CATEGORIES } from './categorize.js';

export const AUTH_PROVIDERS = CONFIG.AUTH_PROVIDERS || [];
export const isDemo = !CONFIG.SUPABASE_URL || !CONFIG.SUPABASE_ANON_KEY;

const friendly = (e) => {
  const m = e?.message || String(e);
  if (/row-level security/i.test(m)) return new Error('You do not have permission to do that.');
  if (/Invalid login/i.test(m)) return new Error('Wrong email or password.');
  if (/Email not confirmed/i.test(m)) return new Error('Please confirm your email first — check your inbox.');
  if (/provider is not enabled|Unsupported provider/i.test(m)) return new Error('That sign-in option is not switched on in Supabase yet.');
  if (/manual linking is disabled/i.test(m)) return new Error('Turn on "Allow manual linking" in Supabase → Authentication → Sign In / Providers.');
  if (/identity is already linked/i.test(m)) return new Error('That Google/Microsoft account is already linked to another Tesoro login.');
  return new Error(m);
};

class SupabaseBackend {
  constructor() {
    this.sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
      auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true },
    });
  }
  get redirectTo() { return location.origin + location.pathname; }
  /** Google / Microsoft (azure) / Apple sign-in. Leaves the page and comes back signed in. */
  async oauth(provider) {
    const { error } = await this.sb.auth.signInWithOAuth({ provider, options: { redirectTo: this.redirectTo, scopes: provider === 'azure' ? 'email' : undefined } });
    if (error) throw friendly(error);
  }
  async identities() {
    const { data, error } = await this.sb.auth.getUserIdentities();
    if (error) throw friendly(error);
    return data?.identities || [];
  }
  /** Attach another sign-in method to the current account (needs "Manual linking" switched on in Supabase). */
  async linkIdentity(provider) {
    const { error } = await this.sb.auth.linkIdentity({ provider, options: { redirectTo: this.redirectTo, scopes: provider === 'azure' ? 'email' : undefined } });
    if (error) throw friendly(error);
  }
  async unlinkIdentity(identity) {
    const { error } = await this.sb.auth.unlinkIdentity(identity);
    if (error) throw friendly(error);
  }
  async session() {
    const { data } = await this.sb.auth.getSession();
    const u = data.session?.user;
    return u ? { userId: u.id, email: u.email } : null;
  }
  onAuth(cb) { this.sb.auth.onAuthStateChange((_e, s) => cb(s?.user ? { userId: s.user.id, email: s.user.email } : null)); }
  async signUp(email, password) {
    const { data, error } = await this.sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
    if (error) throw friendly(error);
    return { needsConfirm: !data.session };
  }
  async signIn(email, password) {
    const { error } = await this.sb.auth.signInWithPassword({ email, password });
    if (error) throw friendly(error);
  }
  async signOut() { await this.sb.auth.signOut(); }
  async rpc(fn, args) {
    const { data, error } = await this.sb.rpc(fn, args);
    if (error) throw friendly(error);
    return data;
  }
  async select(table, q = {}) {
    const page = 1000;
    let from = 0, out = [];
    for (;;) {
      let r = this.sb.from(table).select(q.select || '*');
      for (const [k, v] of Object.entries(q.eq || {})) r = r.eq(k, v);
      if (q.notNull) r = r.not(q.notNull, 'is', null);
      for (const [k, v] of Object.entries(q.gte || {})) r = r.gte(k, v);
      for (const [k, v] of Object.entries(q.lte || {})) r = r.lte(k, v);
      if (q.order) r = r.order(q.order[0], { ascending: !!q.order[1] });
      const { data, error } = await r.range(from, from + page - 1);
      if (error) throw friendly(error);
      out = out.concat(data);
      if (data.length < page) break;
      from += page;
    }
    return out;
  }
  async insert(table, rows) {
    const { data, error } = await this.sb.from(table).insert(rows).select();
    if (error) throw friendly(error);
    return data;
  }
  /** Insert, silently skipping rows that hit the unique key (used for statement re-imports). */
  async insertIgnore(table, rows, onConflict) {
    let inserted = [];
    for (let i = 0; i < rows.length; i += 500) {
      const { data, error } = await this.sb.from(table).upsert(rows.slice(i, i + 500), { onConflict, ignoreDuplicates: true }).select();
      if (error) throw friendly(error);
      inserted = inserted.concat(data);
    }
    return inserted;
  }
  async upsert(table, rows, onConflict) {
    const { data, error } = await this.sb.from(table).upsert(rows, { onConflict }).select();
    if (error) throw friendly(error);
    return data;
  }
  async update(table, id, patch) {
    const { data, error } = await this.sb.from(table).update(patch).eq('id', id).select();
    if (error) throw friendly(error);
    if (!data.length) throw new Error('You do not have permission to change this.');
    return data[0];
  }
  async remove(table, id) {
    const { data, error } = await this.sb.from(table).delete().eq('id', id).select();
    if (error) throw friendly(error);
    if (!data.length) throw new Error('Only the person who added this can delete it.');
  }
}

// ---------------------------------------------------------------- demo backend
const KEY = 'ft_demo_v3';   // v2: generic categories + family members (older demo data is reseeded)
const uid = () => crypto.randomUUID();

class DemoBackend {
  constructor() {
    this.listeners = [];
    try { this.db = JSON.parse(localStorage.getItem(KEY)); } catch { this.db = null; }
    if (!this.db) this.reset(false);
  }
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.db)); } catch { /* storage full or blocked */ } }
  get me() { return this.db.current; }
  reset(notify = true) {
    this.db = { users: [], current: null, t: {} };
    seedDemo(this.db);
    this.save();
    if (notify) this.emit();
  }
  emit() { const s = this.sessionSync(); this.listeners.forEach(cb => cb(s)); }
  sessionSync() { const u = this.db.users.find(x => x.id === this.db.current); return u ? { userId: u.id, email: u.email } : null; }
  async session() { return this.sessionSync(); }
  onAuth(cb) { this.listeners.push(cb); }
  async signUp(email, password) { return this.signIn(email, password, true); }
  async signIn(email, _pw, create = false) {
    let u = this.db.users.find(x => x.email === email.toLowerCase());
    if (!u) { if (!create) throw new Error('No demo account with that email. Tap "Create account".'); u = { id: uid(), email: email.toLowerCase() }; this.db.users.push(u); }
    this.db.current = u.id; this.save(); this.emit();
    return { needsConfirm: false };
  }
  async signOut() { this.db.current = null; this.save(); this.emit(); }
  async oauth(provider) { return this.signIn('me@demo', '', true); }
  async identities() { const u = this.db.users.find(x => x.id === this.db.current); return [{ provider: 'email', identity_id: 'demo', identity_data: { email: u?.email } }]; }
  async linkIdentity() { throw new Error('Linking Google/Microsoft works once the app is connected to Supabase.'); }
  async unlinkIdentity() { throw new Error('Not available in demo mode.'); }
  switchUser(email) { const u = this.db.users.find(x => x.email === email); if (u) { this.db.current = u.id; this.save(); this.emit(); } }

  tbl(n) { return (this.db.t[n] ||= []); }
  isMember(hid) { return this.tbl('household_members').some(m => m.household_id === hid && m.user_id === this.me); }
  canRead(table, r) {
    if (table === 'household_members') return this.isMember(r.household_id);
    if (table === 'households') return this.isMember(r.id);
    if (table === 'transactions') return r.owner_id === this.me || (r.visibility === 'shared' && this.isMember(r.household_id));
    if (table === 'import_batches' || table === 'notifications') return r.owner_id === this.me;
    if (table === 'budgets') return this.isMember(r.household_id) && (!r.owner_id || r.owner_id === this.me);
    if (table === 'holding_valuations') { const h = this.tbl('holdings').find(x => x.id === r.holding_id); return h && this.isMember(h.household_id); }
    if (table === 'household_members' || r.household_id) return this.isMember(r.household_id);
    return true;
  }
  canWrite(table, r) {
    if (table === 'transactions') return r.owner_id === this.me || (r.visibility === 'shared' && this.isMember(r.household_id));
    if (['accounts', 'import_batches', 'notifications', 'account_balances'].includes(table)) return r.owner_id === this.me;
    return this.canRead(table, r);
  }
  async select(table, q = {}) {
    let rows = this.tbl(table).filter(r => this.canRead(table, r));
    for (const [k, v] of Object.entries(q.eq || {})) rows = rows.filter(r => r[k] === v);
    if (q.notNull) rows = rows.filter(r => r[q.notNull] != null);
    for (const [k, v] of Object.entries(q.gte || {})) rows = rows.filter(r => r[k] >= v);
    for (const [k, v] of Object.entries(q.lte || {})) rows = rows.filter(r => r[k] <= v);
    if (q.order) { const [c, asc] = q.order; rows = [...rows].sort((a, b) => (a[c] > b[c] ? 1 : a[c] < b[c] ? -1 : 0) * (asc ? 1 : -1)); }
    return structuredClone(rows);
  }
  defaults(table, r) {
    const now = new Date().toISOString();
    const base = { id: uid(), created_at: now, ...r };
    if (['transactions', 'accounts', 'import_batches', 'notifications', 'account_balances'].includes(table)) base.owner_id ??= this.me;
    if (table === 'notifications') { base.status ??= 'open'; }
    if (table === 'transactions') { base.visibility ??= 'private'; base.direction ??= 'debit'; base.source ??= 'manual'; base.updated_at = now; }
    if (table === 'holdings') { base.created_by ??= this.me; base.updated_at = now; base.source ??= 'manual'; }
    return base;
  }
  async insert(table, rows) {
    const arr = (Array.isArray(rows) ? rows : [rows]).map(r => this.defaults(table, r));
    for (const r of arr) if (!this.canWrite(table, r) || (table === 'transactions' && r.owner_id !== this.me)) throw new Error('You do not have permission to do that.');
    this.tbl(table).push(...arr); this.save();
    return structuredClone(arr);
  }
  async insertIgnore(table, rows, onConflict) {
    const keys = onConflict.split(',');
    const existing = new Set(this.tbl(table).map(r => keys.map(k => r[k]).join('|')));
    const fresh = rows.map(r => this.defaults(table, r)).filter(r => !existing.has(keys.map(k => r[k]).join('|')));
    this.tbl(table).push(...fresh); this.save();
    return structuredClone(fresh);
  }
  async upsert(table, rows, onConflict) {
    const keys = onConflict.split(',');
    const out = [];
    for (const r of (Array.isArray(rows) ? rows : [rows])) {
      const i = this.tbl(table).findIndex(x => keys.every(k => (x[k] ?? null) === (r[k] ?? null)));
      if (i >= 0) { Object.assign(this.tbl(table)[i], r); out.push(this.tbl(table)[i]); }
      else { const n = this.defaults(table, r); this.tbl(table).push(n); out.push(n); }
    }
    this.save();
    return structuredClone(out);
  }
  async update(table, id, patch) {
    const r = this.tbl(table).find(x => x.id === id);
    if (!r || !this.canWrite(table, r)) throw new Error('You do not have permission to change this.');
    const next = { ...r, ...patch };
    if (table === 'transactions') {
      if (next.owner_id !== r.owner_id) throw new Error('Owner cannot be changed.');
      if (!this.canWrite(table, next)) throw new Error('You do not have permission to do that.');
      next.updated_at = new Date().toISOString();
    }
    Object.assign(r, next); this.save();
    return structuredClone(r);
  }
  async remove(table, id) {
    const list = this.tbl(table);
    const i = list.findIndex(x => x.id === id);
    if (i < 0) throw new Error('Not found.');
    const r = list[i];
    const ok = table === 'transactions' ? r.owner_id === this.me : this.canWrite(table, r);
    if (!ok) throw new Error('Only the person who added this can delete it.');
    list.splice(i, 1);
    if (table === 'holdings') this.db.t.holding_valuations = this.tbl('holding_valuations').filter(v => v.holding_id !== id);
    if (table === 'categories') this.tbl('transactions').forEach(t => { if (t.category_id === id) t.category_id = null; });
    this.save();
  }
  async rpc(fn, args) {
    if (fn === 'create_household') {
      const hid = uid();
      this.tbl('households').push({ id: hid, name: args.p_name, invite_code: Math.random().toString(36).slice(2, 10), created_at: new Date().toISOString() });
      this.tbl('household_members').push({ household_id: hid, user_id: this.me, display_name: args.p_display_name, role: 'owner' });
      DEFAULT_CATEGORIES.forEach(c => this.tbl('categories').push({ id: uid(), household_id: hid, ...c }));
      this.tbl('accounts').push({ id: uid(), household_id: hid, owner_id: this.me, name: 'Cash', institution: 'Cash', type: 'cash', is_active: true });
      this.save(); return hid;
    }
    if (fn === 'join_household') {
      const h = this.tbl('households').find(x => x.invite_code === args.p_code);
      if (!h) throw new Error('Invalid invite code');
      if (!this.isMember(h.id)) {
        this.tbl('household_members').push({ household_id: h.id, user_id: this.me, display_name: args.p_display_name, role: 'member' });
        this.tbl('accounts').push({ id: uid(), household_id: h.id, owner_id: this.me, name: 'Cash', institution: 'Cash', type: 'cash', is_active: true });
      }
      this.save(); return h.id;
    }
    throw new Error('Unknown function ' + fn);
  }
}

// Sample data so the demo dashboards have something to show.
function seedDemo(db) {
  const me = { id: uid(), email: 'me@demo' }, wife = { id: uid(), email: 'wife@demo' };
  db.users.push(me, wife);
  db.current = me.id;
  const hid = uid();
  const t = db.t;
  t.households = [{ id: hid, name: 'Our home (demo)', invite_code: 'demo1234', created_at: new Date().toISOString() }];
  t.household_members = [
    { household_id: hid, user_id: me.id, display_name: 'Me', role: 'owner' },
    { household_id: hid, user_id: wife.id, display_name: 'Wife', role: 'member' },
  ];
  t.categories = DEFAULT_CATEGORIES.map(c => ({ id: uid(), household_id: hid, ...c }));
  const cat = n => t.categories.find(c => c.name === n).id;
  // made-up family: who the gifts, school fees and SSY accounts belong to
  const fm = (name, nicknames, relation) => ({ id: uid(), household_id: hid, name, nicknames, relation, created_at: new Date().toISOString() });
  t.family_members = [fm('Me', [], 'self'), fm('Partner', [], 'spouse'), fm('Asha', ['Ashu'], 'child'), fm('Rohan', ['Ronu'], 'child')];
  const M = n => t.family_members.find(x => x.name === n).id;
  const acc = (owner, name, institution, type) => ({ id: uid(), household_id: hid, owner_id: owner, name, institution, type, is_active: true, default_upi_mode: type === 'bank' ? 'gpay' : null });
  t.accounts = [
    acc(me.id, 'Cash', 'Cash', 'cash'), acc(me.id, 'HDFC Savings', 'HDFC Bank', 'bank'), acc(me.id, 'ICICI Savings', 'ICICI Bank', 'bank'),
    acc(me.id, 'SBI Savings', 'SBI', 'bank'), acc(me.id, 'HDFC Credit Card', 'HDFC Bank', 'credit_card'), acc(me.id, 'Axis Credit Card', 'Axis Bank', 'credit_card'),
    acc(wife.id, 'Cash', 'Cash', 'cash'), acc(wife.id, 'ICICI Savings', 'ICICI Bank', 'bank'), acc(wife.id, 'SBI Savings', 'SBI', 'bank'),
  ];
  const A = (owner, name) => t.accounts.find(a => a.owner_id === owner && a.name === name).id;
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = a => a[Math.floor(rnd() * a.length)];
  const today = new Date();
  const tx = [];
  const add = (owner, d, amount, category, mode, account, merchant, vis = 'private', extra = {}) => tx.push({
    id: uid(), household_id: hid, owner_id: owner, account_id: account, txn_date: d, amount: Math.round(amount), direction: 'debit',
    description: merchant, merchant, category_id: cat(category), payment_mode: mode, visibility: vis, source: 'manual', created_at: d, updated_at: d, member_id: null, ...extra,
  });
  for (let mOff = 5; mOff >= 0; mOff--) {
    const base = new Date(today.getFullYear(), today.getMonth() - mOff, 1);
    const y = base.getFullYear(), m = base.getMonth();
    const lastDay = mOff === 0 ? today.getDate() : new Date(y, m + 1, 0).getDate();
    const day = dd => `${y}-${String(m + 1).padStart(2, '0')}-${String(Math.min(dd, lastDay)).padStart(2, '0')}`;
    add(me.id, day(1), 240000, 'Salary', 'netbanking', A(me.id, 'HDFC Savings'), 'Salary – Example Pvt Ltd', 'private', { direction: 'credit' });
    add(wife.id, day(1), 95000, 'Salary', 'netbanking', null, 'Salary', 'private', { direction: 'credit' });
    add(me.id, day(1), 12500, 'Building & society', 'netbanking', A(me.id, 'HDFC Savings'), 'Society Maintenance', 'shared');
    add(me.id, day(3), 649, 'Subscriptions', 'credit_card', A(me.id, 'HDFC Credit Card'), 'Netflix', 'shared');
    add(me.id, day(5), 999, 'Mobile & internet', 'auto_debit', A(me.id, 'HDFC Savings'), 'Airtel Broadband', 'shared');
    add(wife.id, day(6), 3500, 'Household help', 'cash', A(wife.id, 'Cash'), 'Maid salary', 'shared');
    add(me.id, day(10), 2800 + rnd() * 900, 'Electricity & gas', 'gpay', A(me.id, 'HDFC Savings'), 'Adani Electricity', 'shared');
    add(me.id, day(7), 21500, 'Loan EMIs', 'emi', A(me.id, 'ICICI Savings'), 'Car loan EMI', 'private');
    add(me.id, day(12), 1800, 'Classes & activities', 'gpay', A(me.id, 'HDFC Savings'), 'School bus', 'shared');
    for (let k = 0; k < 9; k++) add(pick([me.id, wife.id]), day(1 + Math.floor(rnd() * 28)), 300 + rnd() * 2200, 'Groceries & food supplies', pick(['gpay', 'other_upi', 'credit_card']), null, pick(['Blinkit', 'Zepto', 'DMart', 'BigBasket']), 'shared');
    for (let k = 0; k < 6; k++) add(pick([me.id, wife.id]), day(1 + Math.floor(rnd() * 28)), 250 + rnd() * 900, 'Dining out & delivery', pick(['gpay', 'credit_card']), null, pick(['Swiggy', 'Zomato', 'Starbucks']), pick(['shared', 'private']));
    for (let k = 0; k < 3; k++) add(me.id, day(1 + Math.floor(rnd() * 28)), 1500 + rnd() * 1500, 'Fuel & local transport', 'credit_card', A(me.id, 'Axis Credit Card'), 'HPCL Petrol', 'shared');
    for (let k = 0; k < 4; k++) add(pick([me.id, wife.id]), day(1 + Math.floor(rnd() * 28)), 150 + rnd() * 400, 'Fuel & local transport', pick(['cash', 'gpay']), null, pick(['Uber', 'Auto', 'Rapido']));
    add(wife.id, day(15 + Math.floor(rnd() * 10)), 1500 + rnd() * 4000, 'Clothes & accessories', 'credit_card', null, pick(['Myntra', 'Amazon', 'Westside']), 'private');
    add(wife.id, day(18), 600 + rnd() * 1500, 'Health & medical', 'other_upi', A(wife.id, 'ICICI Savings'), 'Apollo Pharmacy', 'shared');
    if (m % 3 === 0) add(me.id, day(20), 42000, 'School fees', 'netbanking', A(me.id, 'HDFC Savings'), 'School fees Q – Asha', 'shared', { member_id: M('Asha') });
    if (m % 3 === 1) add(me.id, day(20), 38000, 'School fees', 'netbanking', A(me.id, 'HDFC Savings'), 'School fees Q – Rohan', 'shared', { member_id: M('Rohan') });
    if (mOff === 2) add(me.id, day(14), 2100, 'Gifts received', 'other_upi', A(me.id, 'HDFC Savings'), 'Birthday gift for Rohan', 'shared', { direction: 'credit', member_id: M('Rohan'), description: 'UPI-SOMEONE KIND-KIND@OKAXIS-UTIB0000001-600000000009-RONU BDAY' });
    add(me.id, day(10), 25000, 'Mutual fund SIP', 'auto_debit', A(me.id, 'HDFC Savings'), 'Indian Clearing Corp');
    add(me.id, day(1), 12500, 'Sukanya Samriddhi', 'auto_debit', A(me.id, 'HDFC Savings'), 'SSY – Asha', 'private', { member_id: M('Asha') });
    add(me.id, day(8), 40000 + Math.round(rnd() * 60000), 'Demat – Zerodha', 'gpay', A(me.id, 'HDFC Savings'), 'Zerodha Broking');
    add(me.id, day(15), 15000, 'Self transfer', 'netbanking', A(me.id, 'HDFC Savings'), 'To HDFC Current');
    add(me.id, day(25), 250 + rnd() * 600, pick(['Entertainment', 'Personal care', 'Classes & activities', 'Uncategorised']), 'cash', A(me.id, 'Cash'), pick(['BookMyShow', 'Salon', 'Toys', 'Unknown POS 4411']));
  }
  // a few items waiting for review, like a real import
  tx.slice(-3).forEach(x => { x.category_id = cat('Uncategorised'); x.needs_review = true; x.review_reason = `Payment to ${x.merchant} — what was it for?`; x.source = 'import'; });
  t.transactions = tx;
  t.budgets = [
    { id: uid(), household_id: hid, owner_id: null, category_id: cat('Groceries & food supplies'), monthly_amount: 12000, alert_pct: 80 },
    { id: uid(), household_id: hid, owner_id: null, category_id: cat('Dining out & delivery'), monthly_amount: 3000, alert_pct: 80 },
    { id: uid(), household_id: hid, owner_id: null, category_id: null, monthly_amount: 60000, alert_pct: 90 },
  ];
  const h = (holder, asset_type, platform, name, invested, current, extra = {}) => ({
    id: uid(), household_id: hid, created_by: me.id, holder_label: holder, asset_type, platform, name, invested_amount: invested, current_value: current,
    as_of_date: today.toISOString().slice(0, 10), source: 'manual', ...extra,
  });
  t.holdings = [
    h('Me', 'stock', 'Zerodha', 'HDFC Bank Ltd', 150000, 171200, { quantity: 100, avg_cost: 1500 }),
    h('Me', 'stock', 'HDFC Sec', 'Infosys Ltd', 90000, 84300, { quantity: 60, avg_cost: 1500 }),
    h('Me', 'stock', 'Religare', 'ITC Ltd', 40000, 46100, { quantity: 100, avg_cost: 400 }),
    h('Wife', 'stock', 'ICICI Direct', 'Tata Motors Ltd', 60000, 58800, { quantity: 80, avg_cost: 750 }),
    h('Me', 'mutual_fund', 'Zerodha', 'Parag Parikh Flexi Cap – Direct (SIP)', 240000, 301500),
    h('Me', 'mutual_fund', 'AMC direct', 'HSBC Midcap – Direct', 120000, 149900),
    h('Me', 'epf', 'EPFO', 'EPF', 820000, 905000),
    h('Asha', 'ssy', 'Bank', 'Sukanya Samriddhi – Asha', 150000, 172000, { member_id: M('Asha') }),
    h('Wife', 'fd', 'SBI', 'SBI FD 7.1%', 200000, 214000, { maturity_date: `${today.getFullYear() + 1}-06-30` }),
    h('Me', 'gold', 'Physical', 'Gold jewellery (approx.)', 300000, 420000),
    h('Me', 'cash', 'HDFC Bank', 'HDFC Savings balance', null, 185000),
    h('Me', 'insurance', 'HDFC Life', 'Click 2 Protect (term)', null, null, { policy_type: 'term', cover_amount: 15000000, premium_amount: 18500, premium_frequency: 'yearly', next_premium_due: new Date(today.getTime() + 12 * 864e5).toISOString().slice(0, 10) }),
    h('Wife', 'insurance', 'Star Health', 'Family floater', null, null, { policy_type: 'health', cover_amount: 1000000, premium_amount: 24000, premium_frequency: 'yearly', next_premium_due: `${today.getFullYear() + 1}-04-15` }),
  ];
  t.holding_valuations = [];
}

export const api = isDemo ? new DemoBackend() : new SupabaseBackend();
