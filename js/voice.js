// Turns a spoken or typed sentence into an expense draft.
// e.g. "Cash transaction paid 500 to Ramesh for vegetables yesterday"
import { categorize } from './categorize.js';
import { findMembersIn } from './members.js';

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MON_RX = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const ONES = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const SCALE = { hundred: 100, thousand: 1000, k: 1000, lakh: 100000, lakhs: 100000, lac: 100000, lacs: 100000, crore: 10000000, crores: 10000000 };

const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** "five hundred" → "500", "2 thousand 5 hundred" → "2500", "1.5 lakh" → "150000" */
function wordsToNumbers(s) {
  const toks = s.split(/\s+/);
  const out = [];
  let total = null, cur = 0;
  const flush = () => { if (total !== null || cur) { out.push(String((total || 0) + cur)); } total = null; cur = 0; };
  for (const raw of toks) {
    const t = raw.replace(/[,]/g, '');
    const num = /^\d+(\.\d+)?$/.test(t) ? parseFloat(t) : null;
    if (num !== null) { if (cur) flush(); cur = num; continue; }
    if (t in ONES) { cur += ONES[t]; continue; }
    if (t in TENS) { cur += TENS[t]; continue; }
    if (t === 'and' && (cur || total !== null)) continue;
    if (t in SCALE) {
      const sc = SCALE[t];
      if (sc === 100) cur = (cur || 1) * 100;
      else { total = (total || 0) + (cur || 1) * sc; cur = 0; }
      continue;
    }
    flush(); out.push(raw);
  }
  flush();
  return out.join(' ');
}

function parseDate(s, now) {
  const d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const shift = n => { const d = new Date(d0); d.setDate(d.getDate() + n); return d; };
  let m;
  if (/\bday before yesterday\b/.test(s)) return { date: shift(-2), rx: /\bday before yesterday\b/ };
  if (/\bday after tomorrow\b/.test(s)) return { date: shift(2), rx: /\bday after tomorrow\b/ };
  if (/\byesterday\b/.test(s)) return { date: shift(-1), rx: /\byesterday\b/ };
  if (/\btomorrow\b/.test(s)) return { date: shift(1), rx: /\btomorrow\b/ };
  if (/\btoday\b/.test(s)) return { date: d0, rx: /\btoday\b/ };
  const mk = (y, mo, day) => { const d = new Date(y, mo, day); return d.getMonth() === mo ? d : null; };
  // "25 december", "25th of dec", "on 3rd december 2026"
  let rx = new RegExp(`\\b(?:on\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MON_RX}(?:\\s+(\\d{4}))?\\b`);
  if ((m = s.match(rx))) {
    const mo = MONTHS.findIndex(x => x.startsWith(m[2].slice(0, 3)));
    let y = m[3] ? +m[3] : now.getFullYear();
    let d = mk(y, mo, +m[1]);
    if (d && !m[3] && d > shift(31)) d = mk(y - 1, mo, +m[1]); // "25 December" said in January means last year
    if (d) return { date: d, rx };
  }
  // "december 25", "dec 3rd"
  rx = new RegExp(`\\b(?:on\\s+)?${MON_RX}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+(\\d{4}))?\\b`);
  if ((m = s.match(rx))) {
    const mo = MONTHS.findIndex(x => x.startsWith(m[1].slice(0, 3)));
    let y = m[3] ? +m[3] : now.getFullYear();
    let d = mk(y, mo, +m[2]);
    if (d && !m[3] && d > shift(31)) d = mk(y - 1, mo, +m[2]);
    if (d) return { date: d, rx };
  }
  // "on 3rd", "on the 15th" → this month (or last month if that day hasn't come yet)
  rx = /\bon\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\b/;
  if ((m = s.match(rx))) {
    let d = mk(now.getFullYear(), now.getMonth(), +m[1]);
    if (d && d > d0) d = mk(now.getFullYear(), now.getMonth() - 1, +m[1]) || d;
    if (d) return { date: d, rx };
  }
  // "last monday" / "on monday" → most recent past one
  rx = /\b(?:last|on|this|past)\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/;
  if ((m = s.match(rx))) {
    const target = DAYS.indexOf(m[1]);
    let diff = (d0.getDay() - target + 7) % 7;
    if (diff === 0) diff = 7;
    return { date: shift(-diff), rx };
  }
  // dd/mm or dd/mm/yyyy
  rx = /\b(\d{1,2})[\/\-.](\d{1,2})(?:[\/\-.](\d{2,4}))?\b/;
  if ((m = s.match(rx))) {
    const y = m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : now.getFullYear();
    const d = mk(y, +m[2] - 1, +m[1]);
    if (d) return { date: d, rx };
  }
  return { date: d0, rx: null, defaulted: true };
}

const MODE_WORDS = [
  ['gpay', /\b(g ?pay|google pay)\b/],
  ['other_upi', /\b(phone ?pe|paytm|bhim|upi|cred)\b/],
  ['debit_card', /\bdebit card\b/],
  ['credit_card', /\b(credit card|card)\b/],
  ['netbanking', /\b(net ?banking|neft|imps|rtgs|bank transfer)\b/],
  ['auto_debit', /\b(auto ?debit|autopay|standing instruction)\b/],
  ['emi', /\bemi\b/],
  ['cash', /\b(cash|in hand)\b/],
];
const STOP = '(?=\\s+(?:for|to|on|via|by|using|with|through|in|at|from|towards|yesterday|today|tomorrow|day|last|this|past|rs|rupees|cash|gpay|g pay|google pay|upi|card|credit|debit|paid|spent|of)\\b|[,.]|$)';

/**
 * parse("paid 500 cash to ramesh for vegetables yesterday", { now, rules, categories, defaultMode })
 * → { amount, direction, payment_mode, merchant, notes, txn_date, category_id, understood: [...], missing: [...] }
 */
export function parseSpoken(input, ctx = {}) {
  const now = ctx.now || new Date();
  let s = ' ' + String(input || '').toLowerCase().replace(/₹/g, ' rs ').replace(/[^a-z0-9.,\/\- ]+/g, ' ').replace(/\s+/g, ' ') + ' ';
  s = s.replace(/(\d),(?=\d)/g, '$1');            // 1,500 → 1500
  s = s.replace(/(\d)\s*k\b/g, '$1 thousand');      // 2k → 2 thousand
  s = ' ' + wordsToNumbers(s.trim()) + ' ';
  const understood = [], missing = [];

  // direction
  const paidWords = /\b(paid|pay|spent|gave|bought|purchased|to)\b/.test(s);
  const credit = /\b(received|got|credited|income|refund|cashback|returned|gave me|deposited)\b/.test(s) || (/\bsalary\b/.test(s) && !paidWords);
  const direction = credit ? 'credit' : 'debit';

  // date first (so its numbers aren't taken as the amount)
  const dt = parseDate(s, now);
  if (dt.rx) s = s.replace(dt.rx, ' ');
  const txn_date = iso(dt.date);
  understood.push(dt.defaulted ? 'date: today (not said)' : 'date');

  // payment mode
  let payment_mode = null;
  for (const [mode, rx] of MODE_WORDS) if (rx.test(s)) { payment_mode = mode; break; }
  if (!payment_mode) { payment_mode = ctx.defaultMode || 'cash'; missing.push('payment mode'); }

  // amount: prefer a number next to rs/rupees, else the largest number left
  let amount = null, m;
  if ((m = s.match(/\b(?:rs\.?|rupees?|inr)\s*(\d+(?:\.\d+)?)/)) || (m = s.match(/(\d+(?:\.\d+)?)\s*(?:rs|rupees?|inr|bucks)\b/))) amount = parseFloat(m[1]);
  else {
    const nums = [...s.matchAll(/\b\d+(?:\.\d+)?\b/g)].map(x => parseFloat(x[0])).filter(n => n > 0);
    if (nums.length) amount = Math.max(...nums);
  }
  if (!amount) missing.push('amount');

  // payee ("to X" / "from X") and purpose ("for X")
  const grab = word => { const r = new RegExp(`\\b${word}\\s+(?:the\\s+|my\\s+)?([a-z][a-z .'-]*?)${STOP}`); const x = s.match(r); return x ? x[1].trim() : ''; };
  let payee = direction === 'credit' ? grab('from') : grab('to');
  let purpose = grab('for') || grab('towards') || grab('on') || grab('at');
  if (!payee && !purpose) {
    // nothing after to/for/on/at: use the leftover words, e.g. "auto 80 cash", "school tuition 3k via phonepe"
    const filler = /\b(cash|transaction|payment|expense|amount|rs|rupees|inr|paid|pay|spent|via|by|using|through|with|in|hand|g ?pay|google|phone ?pe|paytm|bhim|upi|credit|debit|card|net ?banking|neft|imps|rtgs|bank|transfer|auto ?debit|emi|received|got|from|the|my|a|an|of|and|i|we|for|to|on|at)\b/g;
    purpose = s.replace(/\b\d+(?:\.\d+)?\b/g, ' ').replace(filler, ' ').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
    if (/^(auto|rickshaw|taxi|cab)$/.test(purpose)) purpose = purpose + ' fare';
  }
  const strip = t => t.replace(/\b(cash|transaction|payment|expense|amount|rs|rupees|paid|spent)\b/g, '').replace(/\s+/g, ' ').trim();
  payee = strip(payee); purpose = strip(purpose);
  const title = x => x.replace(/\b[a-z]/g, c => c.toUpperCase());
  const merchant = title(payee || purpose || '');
  const notes = payee && purpose ? title(purpose) : null;
  if (!merchant) missing.push('who or what for');

  // category from purpose/payee using the same rules as imports + a few spoken words
  let category_id = null;
  if (ctx.categories) {
    const extra = { vegetable: 'Groceries & food supplies', vegetables: 'Groceries & food supplies', sabzi: 'Groceries & food supplies', milk: 'Groceries & food supplies', fruits: 'Groceries & food supplies', grocery: 'Groceries & food supplies', groceries: 'Groceries & food supplies', kirana: 'Groceries & food supplies',
      maid: 'Household help', bai: 'Household help', cook: 'Household help', driver: 'Household help', watchman: 'Household help',
      auto: 'Fuel & local transport', rickshaw: 'Fuel & local transport', taxi: 'Fuel & local transport', cab: 'Fuel & local transport', train: 'Fuel & local transport',
      petrol: 'Fuel & local transport', diesel: 'Fuel & local transport', cng: 'Fuel & local transport', medicine: 'Health & medical', medicines: 'Health & medical', doctor: 'Health & medical', chemist: 'Health & medical',
      tuition: 'Classes & activities', books: 'Books & supplies', stationery: 'Books & supplies', toys: 'Classes & activities',
      lunch: 'Dining out & delivery', dinner: 'Dining out & delivery', breakfast: 'Dining out & delivery', snacks: 'Dining out & delivery', tea: 'Dining out & delivery', chai: 'Dining out & delivery',
      haircut: 'Personal care', salon: 'Personal care', gift: 'Gifts given', donation: 'Donations', temple: 'Donations', electricity: 'Electricity & gas', gas: 'Electricity & gas',
      recharge: 'Mobile & internet', iron: 'Home & furniture', ironing: 'Home & furniture', laundry: 'Home & furniture', plumber: 'Home & furniture', electrician: 'Home & furniture', repair: 'Home & furniture',
      salary: 'Salary', refund: 'Refunds & cashback' };
    const phrases = { 'car service': 'Fuel & local transport', 'bike service': 'Fuel & local transport', 'servicing': 'Fuel & local transport', 'school fees': 'School fees', 'school bus': 'Classes & activities' };
    const text = ` ${purpose} ${payee} `;
    const incomeCats = ['Salary', 'Refunds & cashback'];
    const hit = Object.entries(phrases).find(([k]) => text.includes(` ${k} `))?.[1]
      || text.split(/\s+/).map(w => extra[w]).filter(h => h && !(direction === 'debit' && incomeCats.includes(h)))[0]
      || Object.entries(phrases).find(([k]) => ` ${s} `.includes(` ${k} `))?.[1];   // "school fees for Asha": the phrase sits outside the purpose
    if (hit) category_id = ctx.categories.find(c => c.name === hit)?.id || null;
    if (!category_id) {
      const r = categorize(`${purpose} ${payee}`, { rules: ctx.rules || [], categories: ctx.categories });
      if (r.via !== 'none' && !(direction === 'debit' && incomeCats.includes(ctx.categories.find(c => c.id === r.category_id)?.name))) category_id = r.category_id;
    }
    if (!category_id) missing.push('category');
  }
  // "school fees for Asha" → that family member (ctx.members, optional)
  let member_id = null;
  if (category_id && ctx.categories?.find(c => c.id === category_id)?.name === 'School fees') {
    const who = findMembersIn(String(input || ""), ctx.members || []);
    if (who.length === 1) member_id = who[0].id ?? null;
  }
  return { amount, direction, payment_mode, merchant, notes, txn_date, category_id, member_id, missing };
}

/** Browser speech recognition, if available. */
export function speechSupported() { return !!(window.SpeechRecognition || window.webkitSpeechRecognition); }
export function listen({ onText, onEnd, onError, lang = 'en-IN' }) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const rec = new SR();
  rec.lang = lang; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
  let finalText = '';
  rec.onresult = e => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (e.results[i].isFinal) finalText += e.results[i][0].transcript; else interim += e.results[i][0].transcript;
    }
    onText?.(finalText + interim, !!finalText && !interim);
  };
  rec.onerror = e => onError?.(e.error === 'not-allowed' ? 'Microphone permission was blocked. Allow it in the browser settings, or type instead.' : e.error === 'no-speech' ? "Didn't catch that — try again or type it." : 'Voice input failed: ' + e.error);
  rec.onend = () => onEnd?.(finalText);
  rec.start();
  return rec;
}
