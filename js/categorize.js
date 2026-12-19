// Category list (mirrors seed_categories in schema.sql) and auto-categorisation helpers.

export const DEFAULT_CATEGORIES = [
  ['Groceries', 'Home', '🛒', false, 10],
  ['Rent / Society maintenance', 'Home', '🏠', false, 11],
  ['Domestic help', 'Home', '🧹', false, 12],
  ['Household items', 'Home', '🧺', false, 13],
  ['Electricity & Gas', 'Bills', '💡', false, 20],
  ['Mobile & Internet', 'Bills', '📶', false, 21],
  ['DTH & OTT subscriptions', 'Bills', '📺', false, 22],
  ['Dining & food delivery', 'Lifestyle', '🍽️', false, 30],
  ['Shopping & clothing', 'Lifestyle', '🛍️', false, 31],
  ['Personal care', 'Lifestyle', '💇', false, 32],
  ['Entertainment', 'Lifestyle', '🎬', false, 33],
  ['Travel & holidays', 'Lifestyle', '✈️', false, 34],
  ['Gifts & festivals', 'Lifestyle', '🎁', false, 35],
  ['Donations', 'Lifestyle', '🙏', false, 36],
  ['Fuel', 'Transport', '⛽', false, 40],
  ['Cab / Auto / Metro', 'Transport', '🚕', false, 41],
  ['Vehicle service', 'Transport', '🔧', false, 42],
  ['School fees & education', 'Kids', '🎓', false, 50],
  ['School bus & activities', 'Kids', '🚌', false, 51],
  ['Kids essentials', 'Kids', '🧸', false, 52],
  ['Doctor & pharmacy', 'Health', '💊', false, 60],
  ['Insurance premiums', 'Finance', '🛡️', false, 70],
  ['Loan EMIs', 'Finance', '🏦', false, 71],
  ['Taxes', 'Finance', '🧾', false, 72],
  ['Credit card bill payment', 'Transfers', '💳', true, 90],
  ['Investment / SIP transfer', 'Transfers', '📈', true, 91],
  ['Self transfer', 'Transfers', '🔁', true, 92],
  ['Cash withdrawal', 'Transfers', '🏧', true, 93],
  ['Salary & income', 'Income', '💰', false, 95],
  ['Refunds & cashback', 'Income', '↩️', false, 96],
  ['Uncategorised', 'Other', '❓', false, 99],
].map(([name, group_name, icon, is_transfer, sort_order]) => ({ name, group_name, icon, is_transfer, sort_order }));

// Built-in keyword → category name. User rules (category_rules) always win over these.
const KEYWORDS = [
  ['Groceries', ['bigbasket', 'blinkit', 'zepto', 'dmart', 'd mart', 'avenue supermarts', 'jiomart', 'instamart', 'grofers', 'reliance fresh', 'reliance smart', 'more retail', 'natures basket', 'star bazaar', 'swiggy instamart', 'kirana', 'supermarket']],
  ['Dining & food delivery', ['swiggy', 'zomato', 'eatsure', 'dominos', 'domino', 'mcdonald', 'kfc', 'starbucks', 'burger king', 'pizza', 'restaurant', 'cafe', 'hotel ', 'chaayos', 'haldiram']],
  ['Fuel', ['petrol', 'fuel', 'hpcl', 'bpcl', 'iocl', 'indian oil', 'hindustan petroleum', 'bharat petroleum', 'filling station', 'service station']],
  ['Cab / Auto / Metro', ['uber', 'olacabs', 'ola ', 'rapido', 'metro', 'mmrda', 'best ', 'fastag', 'toll']],
  ['Travel & holidays', ['irctc', 'makemytrip', 'goibibo', 'indigo', 'interglobe', 'air india', 'akasa', 'spicejet', 'cleartrip', 'yatra', 'oyo', 'booking.com', 'airbnb', 'agoda', 'redbus']],
  ['Shopping & clothing', ['amazon', 'amzn', 'flipkart', 'myntra', 'ajio', 'meesho', 'tata cliq', 'decathlon', 'lifestyle', 'westside', 'pantaloons', 'max fashion', 'shoppers stop', 'croma', 'reliance digital']],
  ['Personal care', ['nykaa', 'salon', 'spa', 'urban company', 'urbanclap', 'lakme']],
  ['Electricity & Gas', ['adani electricity', 'tata power', 'bses', 'msedcl', 'mahavitaran', 'best electricity', 'mahanagar gas', 'mgl', 'electricity', 'indane', 'hp gas', 'bharat gas']],
  ['Mobile & Internet', ['jio', 'airtel', 'vodafone', 'vodafone idea', 'bsnl', 'act fibernet', 'hathway', 'broadband', 'recharge']],
  ['DTH & OTT subscriptions', ['netflix', 'hotstar', 'disney', 'prime video', 'amazon prime', 'spotify', 'youtube', 'google play', 'sonyliv', 'zee5', 'tata play', 'tatasky', 'dish tv', 'apple.com', 'jiocinema']],
  ['Doctor & pharmacy', ['pharmacy', 'chemist', 'apollo', '1mg', 'pharmeasy', 'netmeds', 'hospital', 'clinic', 'medplus', 'diagnostic', 'pathology', 'lal path', 'thyrocare']],
  ['Insurance premiums', ['insurance', 'lic of india', 'licindia', 'policybazaar', 'hdfc life', 'hdfclife', 'icici pru', 'icicipru', 'star health', 'max life', 'tata aig', 'bajaj allianz', 'niva bupa', 'care health']],
  ['Loan EMIs', ['emi', 'loan', 'home loan', 'bajaj finance']],
  ['Investment / SIP transfer', ['zerodha', 'groww', 'kuvera', 'coin by', 'mutual fund', ' mf ', 'sip', 'nse clearing', 'indian clearing', 'icici securities', 'hdfc securities', 'religare', 'ppf', 'sukanya', 'nps trust', 'camsonline', 'kfintech', 'bse star']],
  ['Credit card bill payment', ['credit card', 'creditcard', ' cc ', 'si tad', 'card bill', 'cc payment', 'card payment', 'payment received', 'thank you for your payment', 'autopay credit', 'cred club', 'cred.club']],
  ['Cash withdrawal', ['atm', 'cash wdl', 'nwd', 'atw', 'cash withdrawal']],
  ['Entertainment', ['bookmyshow', 'pvr', 'inox', 'cinepolis', 'paytm insider', 'district']],
  ['Rent / Society maintenance', ['society', 'maintenance', 'rent', 'nobroker', 'mygate', 'nobrokerhood']],
  ['Taxes', ['income tax', 'incometax', 'tin-nsdl', 'gst', 'property tax', 'mcgm', 'bmc ']],
  ['School fees & education', ['school', 'fees', 'tuition', 'byju', 'vedantu', 'udemy', 'coursera']],
  ['Donations', ['donation', 'temple', 'charity', 'giveindia']],
  ['Salary & income', ['salary', 'sal cr', 'payroll']],
  ['Refunds & cashback', ['refund', 'cashback', 'reversal', 'rev-']],
];

export function normalize(s) {
  return ' ' + String(s || '').toLowerCase().replace(/[^a-z0-9@.&]+/g, ' ').trim() + ' ';
}

/** Returns category id. Order: user rules (longest match first) → built-in keywords → Uncategorised. */
export function categorize(text, { rules, categories }) {
  const n = normalize(text);
  const sorted = [...(rules || [])].sort((a, b) => b.match_text.length - a.match_text.length);
  for (const r of sorted) {
    if (n.includes(r.match_text.toLowerCase())) return { category_id: r.category_id, payment_mode: r.payment_mode || null, via: 'rule' };
  }
  const byName = Object.fromEntries(categories.map(c => [c.name, c.id]));
  for (const [cat, words] of KEYWORDS) {
    if (!byName[cat]) continue;
    if (words.some(w => n.includes(w))) return { category_id: byName[cat], payment_mode: null, via: 'keyword' };
  }
  return { category_id: byName['Uncategorised'] || null, payment_mode: null, via: 'none' };
}

/** Infers payment mode from a statement narration. */
export function inferMode(text, account) {
  if (account?.type === 'credit_card') return 'credit_card';
  if (account?.type === 'cash') return 'cash';
  const t = String(text || '').toUpperCase();
  if (/\bUPI\b|UPI[-\/]/.test(t)) return account?.default_upi_mode || 'other_upi';
  if (/\bEMI\b/.test(t)) return 'emi';
  if (/NACH|\bACH\b|\bECS\b|AUTOPAY|AUTO DEBIT|\bSI[-\/ ]|STANDING INSTR/.test(t)) return 'auto_debit';
  if (/\bATM\b|CASH WDL|\bNWD\b|\bATW\b/.test(t)) return 'debit_card';
  if (/\bPOS\b|DEBIT CARD|\bDC\b|VISA|MASTERCARD|RUPAY|ECOM/.test(t)) return 'debit_card';
  return 'netbanking';
}

/** Pulls a readable merchant name out of a bank narration. */
export function cleanMerchant(text) {
  const raw = String(text || '').trim();
  if (!raw) return '';
  const noise = new Set(['UPI', 'IMPS', 'NEFT', 'RTGS', 'POS', 'ACH', 'NACH', 'ECS', 'MB', 'IB', 'BIL', 'ONL', 'INB', 'DR', 'CR', 'D', 'C', 'TO', 'BY', 'FROM',
    'TRANSFER', 'PAYMENT', 'P2A', 'P2M', 'SENT', 'RECEIVED', 'REF', 'VPS', 'IPS', 'MMT', 'NWD', 'ATW', 'EMI', 'ECOM', 'PUR', 'PURCHASE', 'ME', 'DC', 'CC',
    'INR', 'TP', 'SI', 'TAD', 'AUTOPAY', 'BILLPAY', 'FT', 'TRF', 'OTHER', 'ATM', 'CASH', 'WDL']);
  const tokens = raw.split(/[\/\-|:*]+/).map(s => s.trim()).filter(Boolean);
  for (const tok of tokens) {
    if (tok.includes('@')) continue;                         // UPI handle
    if (/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(tok)) continue;       // IFSC
    if (/x{3,}|\d{6,}/i.test(tok)) continue;                // masked card / reference numbers
    const words = tok.split(/\s+/).filter(w => !noise.has(w.toUpperCase()) && !/^\d+$/.test(w));
    if (!words.length || !words.join(' ').match(/[a-z]{3,}/i)) continue;
    return words.join(' ').replace(/\b\w/g, c => c.toUpperCase()).replace(/\B\w+/g, w => w.toLowerCase()).slice(0, 40);
  }
  return raw.slice(0, 40);
}
