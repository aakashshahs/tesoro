// Categories, statement-narration parsing and auto-categorisation (v2).
// kind: expense | income | investment | demat | transfer
// Only 'expense' counts as household spending. Demat and investments are shown separately.
// Nothing about a particular family lives here: who is in the family comes in as ctx.members (see members.js).
import { findMembersIn } from './members.js';

export const DEFAULT_CATEGORIES = [
  // Household
  ['Household help', 'Household', 'expense', 10], ['Electricity & gas', 'Household', 'expense', 11], ['Mobile & internet', 'Household', 'expense', 12],
  ['Building & society', 'Household', 'expense', 13], ['Home & furniture', 'Household', 'expense', 14], ['Household supplies', 'Household', 'expense', 15],
  // Food
  ['Groceries & food supplies', 'Food', 'expense', 20], ['Dining out & delivery', 'Food', 'expense', 21],
  // Education
  ['School fees', 'Education', 'expense', 30], ['Classes & activities', 'Education', 'expense', 32], ['Books & supplies', 'Education', 'expense', 33],
  // Lifestyle
  ['Clothes & accessories', 'Lifestyle', 'expense', 40], ['Personal care', 'Lifestyle', 'expense', 41], ['Entertainment', 'Lifestyle', 'expense', 42],
  ['Gifts given', 'Lifestyle', 'expense', 43], ['Donations', 'Lifestyle', 'expense', 44], ['Subscriptions', 'Lifestyle', 'expense', 45],
  // Travel
  ['Travel', 'Travel', 'expense', 50], ['Fuel & local transport', 'Travel', 'expense', 51],
  // Health & finance
  ['Health & medical', 'Health', 'expense', 60],
  ['Insurance premiums', 'Finance', 'expense', 70], ['Taxes', 'Finance', 'expense', 71], ['Loan EMIs', 'Finance', 'expense', 72], ['Bank & demat charges', 'Finance', 'expense', 73],
  ['Miscellaneous', 'Other', 'expense', 90], ['Uncategorised', 'Other', 'expense', 99],
  // Income
  ['Salary', 'Income', 'income', 100], ['Reimbursements', 'Income', 'income', 101], ['Dividends', 'Income', 'income', 102], ['Interest', 'Income', 'income', 103],
  ['Refunds & cashback', 'Income', 'income', 104], ['Gifts received', 'Income', 'income', 105], ['Other income', 'Income', 'income', 107],
  // Investments
  ['Sukanya Samriddhi', 'Investments', 'investment', 110], ['Mutual fund SIP', 'Investments', 'investment', 111], ['Gold', 'Investments', 'investment', 112], ['Other investments', 'Investments', 'investment', 113],
  // Demat (kept separate)
  ['Demat – Zerodha', 'Demat', 'demat', 120], ['Demat – HDFC Securities', 'Demat', 'demat', 121], ['Demat – other brokers', 'Demat', 'demat', 122],
  // Transfers (not spending)
  ['Credit card bill', 'Transfers', 'transfer', 130], ['Self transfer', 'Transfers', 'transfer', 131], ['Cash withdrawal', 'Transfers', 'transfer', 132], ['Family transfer', 'Transfers', 'transfer', 133],
].map(([name, group_name, kind, sort_order]) => ({ name, group_name, kind, is_transfer: kind !== 'expense' && kind !== 'income', sort_order, icon: null }));

export function normalize(s) {
  return ' ' + String(s || '').toLowerCase().replace(/[^a-z0-9@.&]+/g, ' ').trim() + ' ';
}
const words = s => ' ' + String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
const has = (text, w) => words(text).includes(' ' + String(w).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ');

/** Splits an Indian bank narration into channel / payee / handle / remark. */
export function parseNarration(raw) {
  const n = String(raw || '').replace(/\s+/g, ' ').trim();
  const U = n.toUpperCase();
  let m;
  if (U.startsWith('UPI-')) {
    const p = n.slice(4).split('-');
    let i = 0, autopay = false;
    if (p[0]?.toUpperCase() === 'AUTOPAY') { autopay = true; i = 1; }
    return { channel: autopay ? 'UPI AUTOPAY' : 'UPI', payee: (p[i] || '').trim(), handle: (p[i + 1] || '').trim(), remark: p.slice(i + 4).join(' ').trim() };
  }
  if ((m = U.match(/^(NEFT|RTGS) (CR|DR)-[A-Z0-9]+-([^-]+)/))) return { channel: m[1], payee: n.split('-')[2]?.trim() || '', handle: '', remark: n.split('-').slice(3).join(' ') };
  if (U.startsWith('IMPS-')) { const p = n.split('-'); return { channel: 'IMPS', payee: (p[2] || '').trim(), handle: '', remark: p.slice(3).join(' ') }; }
  if ((m = n.match(/^IB FUNDS TRANSFER (DR|CR)-(\d+)-(.*)$/i))) return { channel: 'TRANSFER', account: m[2], payee: m[3].trim(), handle: '', remark: '' };
  if ((m = n.match(/^(\d{11,})\s+(.*)$/))) return { channel: 'ACCOUNT', account: m[1], payee: m[2].trim(), handle: '', remark: '' };
  if ((m = n.match(/^(\d{11,})-TPT-(.*?)-(.*)$/i))) return { channel: 'TRANSFER', account: m[1], payee: m[3].trim(), handle: '', remark: m[2].trim() };
  if (/^(NWD|ATW|EAW)-/i.test(n)) return { channel: 'ATM', payee: 'ATM withdrawal', handle: '', remark: '' };
  if ((m = n.match(/^ACH (C|D)-\s*(.*?)-/i))) return { channel: 'ACH', payee: m[2].trim(), handle: '', remark: '' };
  if ((m = n.match(/^POS \S+ \S+ \S+ \S+ (.*)$/i))) return { channel: 'CARD', payee: m[1].trim(), handle: '', remark: '' };
  return { channel: 'OTHER', payee: n, handle: '', remark: '' };
}

// Built-in rules: [category, [whole words or phrases], { dir, review }]
const SYSTEM_RULES = [
  ['Demat – Zerodha', ['zerodha']], ['Demat – HDFC Securities', ['hdfc securities']], ['Demat – other brokers', ['indstocks', 'groww', 'upstox', 'angel one', 'icici securities', 'religare']],
  ['Mutual fund SIP', ['indian clearing corp', 'iccl', 'bse star', 'camsonline', 'kfintech']],
  ['Credit card bill', ['ib billpay', 'cc payment', 'credit card payment', 'cred club'], { review: 'CRED can be a card bill or a utility bill — which was this?' }],
  ['Cash withdrawal', ['nwd', 'atw', 'atm withdrawal', 'cash withdrawal']],
  ['Taxes', ['cbdt', 'income tax', 'tin nsdl', 'gst payment', 'property tax']],
  ['Insurance premiums', ['hlic', 'hdfc life', 'cttataaial', 'tata aia', 'bharti axa', 'new india assura', 'tata aig', 'lic of india', 'licindia', 'star health', 'niva bupa', 'care health', 'icici pru', 'max life', 'policybazaar']],
  ['Electricity & gas', ['adani electricity', 'tatapower', 'tata power', 'billdktatapowercompa', 'mahanagar gas', 'bses', 'msedcl']],
  ['Mobile & internet', ['jio', 'jio prepaid recharge', 'jio postpaid', 'vodafoneidea', 'vodafone idea', 'airtel', 'act fibernet', 'hathway']],
  ['Subscriptions', ['google play', 'deeplearning ai', 'stockedge', 'kredent infoedge', 'netflix', 'spotify', 'youtube', 'hotstar', 'prime video', 'e eighteen com', 'apple com']],
  ['Household help', ['snabbit']],
  ['Groceries & food supplies', ['blinkit', 'zepto', 'bigbasket', 'dmart', 'jiomart', 'instamart', 'provision', 'super market', 'supermarket', 'egg centre', 'kirana']],
  ['Dining out & delivery', ['zomato', 'swiggy', 'district dining', 'eatsure', 'dominos', 'starbucks', 'restaurant', 'vegetarian', 'farsan', 'foods', 'food']],
  ['Health & medical', ['pharmeasy', 'apollo', '1mg', 'netmeds', 'hospital', 'clinic', 'medplus', 'diagnostic', 'chemist', 'pharmacy']],
  ['Clothes & accessories', ['lenskart', 'myntra', 'ajio', 'meesho', 'westside', 'zara', 'h m']],
  ['Personal care', ['zoom for men', 'salon', 'nykaa', 'urban company']],
  ['Home & furniture', ['furniture', 'foam', 'hardware', 'art gallary', 'art gallery']],
  ['Entertainment', ['funcity', 'bookmyshow', 'pvr', 'inox']],
  ['Fuel & local transport', ['uber', 'ola', 'rapido', 'petrol', 'hpcl', 'bpcl', 'iocl', 'fastag']],
  ['Travel', ['makemytrip', 'irctc', 'indigo', 'air india', 'goibibo', 'cleartrip', 'akasa']],
  ['Bank & demat charges', ['depository charges', 'sms charges', 'annual fee', 'gst on charges']],
  ['Dividends', [' div ', 'div', 'dividend', 'findiv', 'fnldiv', 'intdiv', 'final div', 'interim div'], { dir: 'credit' }],
  ['Interest', ['interest paid till', 'int paid', 'interest credit'], { dir: 'credit' }],
  ['Refunds & cashback', ['refund', 'cashback', 'upiret', 'reversal', 'bavrefund', 'one97 communications'], { dir: 'credit' }],
  ['Miscellaneous', ['unique identificatio', 'uidai']],
];
// UPI notes typed by you or the payee (e.g. "COOKING MAR 2026")
const REMARK_RULES = [
  ['Household help', ['cooking', 'cook', 'maid', 'household', 'driver']],
  ['Groceries & food supplies', ['grocery', 'groceries', 'vegetables', 'milk']],
  ['Classes & activities', ['football', 'coaching', 'class', 'classes']],
  ['Health & medical', ['medicine', 'doctor']],
];

const compact = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
// whole-word match; longer names (7+ letters) also match when the bank squashes words together, e.g. ZERODHABROKINGLIMITED
const firstHit = (text, list) => list.find(w => has(text, w.trim()) || (compact(w).length >= 7 && compact(text).includes(compact(w))));

/**
 * categorize(narration, { rules, categories, direction, amount, members })
 * members: the household's family members [{ id, name, nicknames }] (optional).
 * → { category_id, via: 'rule'|'system'|'remark'|'none', needs_review, reason, payee, member_id }
 * member_id is set for a gift received for one family member, or school fees naming one member; null otherwise.
 */
export function categorize(text, ctx = {}) {
  const r = categorizeInner(text, ctx);
  if (r.member_id === undefined) {
    r.member_id = null;
    // school fees that name one family member belong to that member
    const sf = (ctx.categories || []).find(c => c.name === 'School fees')?.id;
    if (sf && r.category_id === sf && (ctx.direction || 'debit') === 'debit') {
      const who = findMembersIn(text, ctx.members || []);
      if (who.length === 1) r.member_id = who[0].id ?? null;
    }
  }
  return r;
}

function categorizeInner(text, ctx) {
  const { rules = [], categories = [], direction = 'debit', members = [] } = ctx;
  const byName = Object.fromEntries(categories.map(c => [c.name, c.id]));
  const id = name => byName[name] ?? null;
  const p = parseNarration(text);
  const full = `${text} ${p.account || ''}`;
  const unc = { category_id: id('Uncategorised'), via: 'none', needs_review: true, payee: p.payee };

  // 0) money received as a gift for a family member: a credit whose note names them (e.g. "RAKHI ASHA", "ROHAN BDAY").
  //    The sender being that member (they moved their own money) does not count.
  if (direction === 'credit' && p.remark && members.length && id('Gifts received')) {
    const payeeIs = new Set(findMembersIn(p.payee, members));
    const named = findMembersIn(p.remark, members).filter(m => !payeeIs.has(m));
    if (named.length === 1) return { category_id: id('Gifts received'), via: 'system', needs_review: false, reason: null, payee: p.payee, member_id: named[0].id ?? null };
    if (named.length > 1) return { category_id: id('Gifts received'), via: 'system', needs_review: true, reason: 'Gift for more than one person — split it?', payee: p.payee, member_id: null };
  }
  // 1) your own rules (payee names, UPI ids, account numbers) win — account numbers first, then longest name
  const isNum = t => /^\d{8,}$/.test(t.trim());
  const sorted = [...rules].sort((a, b) => (isNum(b.match_text) - isNum(a.match_text)) || (b.match_text.length - a.match_text.length));
  for (const r of sorted) {
    if (r.direction && r.direction !== direction) continue;   // a rule learnt from a payment never files a refund, and vice versa
    // exact payee, or the rule's words appearing as whole words — never part of another word ("jio" ≠ "jiomart")
    if (payeeKey(text) === r.match_text.toLowerCase() || has(full, r.match_text) || normalize(full).includes(` ${r.match_text.toLowerCase()} `)) {
      return { category_id: r.category_id, payment_mode: r.payment_mode || null, tags: Array.isArray(r.tags) ? r.tags : [], via: 'rule', rule_id: r.id || null, needs_review: false, reason: null, payee: p.payee, ...(r.member_id ? { member_id: r.member_id } : {}) };
    }
  }
  // 2) built-in rules on the payee first, then the whole narration
  if (direction === 'credit' && id('Refunds & cashback') && /refund|reversal|upiret|cashback/i.test(text)) return { category_id: id('Refunds & cashback'), via: 'system', needs_review: false, reason: null, payee: p.payee };
  if (direction === 'credit' && id('Dividends') && (p.channel === 'ACH' || /(\bdiv\d*\b|\bdiv\s?\d{2}|findiv|fnldiv|intdiv|dividend)/i.test(text))) return { category_id: id('Dividends'), via: 'system', needs_review: false, reason: null, payee: p.payee };
  for (const target of [p.payee, full]) {
    for (const [cat, list, opt = {}] of SYSTEM_RULES) {
      if (!id(cat)) continue;
      if (opt.dir && opt.dir !== direction) continue;
      if (firstHit(target, list)) {
        if (cat === 'Credit card bill' && has(full, 'cred') && !has(full, 'cred club')) continue;
        return { category_id: id(cat), via: 'system', needs_review: !!(opt.review && has(full, 'cred')), reason: has(full, 'cred') ? opt.review : null, payee: p.payee };
      }
    }
  }
  if (/amazon/i.test(compact(full))) return { ...unc, reason: 'Amazon order — what was it?' };
  // CRED utility payments: some bill paid through CRED — ask which
  if (has(full, 'cred utility') || has(full, 'cred')) return { ...unc, reason: 'Paid through CRED — which bill was this?' };
  // 3) the UPI note
  if (p.remark) for (const [cat, list] of REMARK_RULES) if (id(cat) && firstHit(p.remark, list)) return { category_id: id(cat), via: 'remark', needs_review: true, reason: `Guessed from the note “${p.remark.slice(0, 30)}” — confirm once and it becomes a rule`, payee: p.payee };
  // 4) can't tell
  const person = ['UPI', 'IMPS', 'TRANSFER', 'NEFT'].includes(p.channel);
  return { ...unc, reason: direction === 'credit' ? 'Money received — what was it?' : person ? `Payment to ${p.payee || 'someone'} — what was it for?` : "Couldn't recognise this payee" };
}

/** Infers payment mode from a statement narration. */
export function inferMode(text, account) {
  if (account?.type === 'credit_card') return 'credit_card';
  if (account?.type === 'cash') return 'cash';
  const t = String(text || '').toUpperCase();
  if (/^UPI-AUTOPAY|\bAUTOPAY\b|\bACH D\b|NACH|\bECS\b|\bNET BANKING SI\b|\bSI\b/.test(t)) return 'auto_debit';
  if (/\bUPI\b|UPI[-\/]/.test(t)) return account?.default_upi_mode || 'other_upi';
  if (/\bEMI\b/.test(t)) return 'emi';
  if (/^(NWD|ATW|EAW)-|\bATM\b/.test(t)) return 'debit_card';
  if (/^POS\b|DEBIT CARD|VISA|MASTERCARD|RUPAY|ECOM/.test(t)) return 'debit_card';
  return 'netbanking';
}

/** Readable payee name from a narration. */
export function cleanMerchant(text) {
  const p = parseNarration(text);
  let name = p.payee || String(text || '');
  if (p.channel === 'ACCOUNT' || p.channel === 'OTHER') name = name.replace(/\b\d{6,}\b/g, '').replace(/[\/]+/g, ' ');
  name = name.replace(/\s{2,}/g, ' ').trim();
  if (!/[a-z]{3,}/i.test(name)) name = String(text || '').slice(0, 40);
  return name.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()).slice(0, 40);
}

/**
 * The key that says "same payee" for learning: an account number when the narration has one, else the payee's
 * name from the narration (UPI / NEFT / IMPS / card), without reference numbers. Typed entries use the name typed.
 * Built from the statement text, so renaming a transaction in Tesoro does not change what is matched.
 */
export function payeeKey(description, merchant = '') {
  const p = parseNarration(description || '');
  if (description && p.account && /^\d{8,}$/.test(p.account)) return p.account;
  let name = description ? (p.channel === 'OTHER' ? String(description) : p.payee) : merchant;
  name = String(name || merchant || '').toLowerCase().replace(/\b\d{6,}\b/g, ' ').replace(/[^a-z0-9@.& ]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  if (name.length < 3) name = String(merchant || '').toLowerCase().trim();
  return name.slice(0, 60);
}
