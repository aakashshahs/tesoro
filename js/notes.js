// Reads a written note on an Inbox question and works out which answer it means — or says it can't tell.
// Nothing here changes data: the app shows what it understood and asks before acting.

// Phrases per answer value. Longer phrases are matched first and "used up", so "not the same" never also counts as "same".
const PHRASES = {
  upload: ['will add', 'will upload', 'will put', 'add the statement', 'put it in', 'upload', 'download', 'later', 'i will send', "i'll add", "i'll put", "i'll upload"],
  fresh: ['download again', 'fresh copy', 'new copy', 'will download', 're-download', 'redownload'],
  'no-activity': ['no transaction', 'no transactions', 'no activity', 'nothing happened', 'not used', 'dormant', 'no statement exists', 'no spends', 'no spend'],
  'not-available': ["can't get", 'cannot get', 'not available', 'unable to get', 'no access', 'closed account', 'account closed'],
  'not-loaded': ['not loaded', 'not uploaded', 'not added yet', 'my own account', 'my other account', 'own account', 'another card', 'other card', 'my card'],
  outside: ['family', 'wife', 'husband', 'mother', 'mom', 'father', 'dad', 'not in tesoro', 'outside tesoro', 'another account', 'other bank', 'joint'],
  'not-mine': ['not a transfer', 'someone else', 'paid to', 'paid for', 'bought', 'purchase', 'payment for', 'expense'],
  'not-card': ['not a card', 'not card bill', 'not a card bill', 'paid to', 'paid for', 'bought', 'purchase', 'expense'],
  self: ['self transfer', 'my own', 'own account', 'between my', 'moved money', 'moved it', 'self'],
  income: ['income', 'salary', 'real money', 'received from', 'refund', 'interest', 'dividend'],
  same: ['same payment', 'same', 'duplicate', 'twice', 'double', 'remove the one i typed', 'delete the one i typed', 'remove mine'],
  different: ['not the same', 'not same', 'not a duplicate', 'not duplicate', 'different', 'keep both', 'both are', 'separate', 'two payments'],
  checking: ['check with', 'ask the bank', 'will check', 'checking', 'call the bank', 'visit the branch'],
  correct: ['is correct', 'is right', 'bank is right', "bank's figure", 'matches', 'correct', 'right'],
  'no-statement': ["don't have", 'do not have', 'no statement', 'not with me'],
  ignore: ['ignore', 'skip', 'not needed', 'not required', 'leave it', 'delete this file'],
  paid: ['already paid', 'paid', 'done', 'cleared'],
  'not-yet': ['not yet', 'not paid', 'remind', 'pending', 'due'],
  noted: ['ok', 'okay', 'understood', 'noted', 'fine', 'got it'],
};

const clean = s => ' ' + String(s || '').toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9'\s]/g, ' ').replace(/\s+/g, ' ').trim() + ' ';

/** Finds a category named in the note: full name, or its first distinctive word (e.g. "groceries"). */
export function categoryInNote(note, categories = []) {
  const text = clean(note);
  const named = categories.filter(c => c.name && c.name !== 'Uncategorised');
  const full = named.filter(c => text.includes(clean(c.name)));
  if (full.length) return full.sort((a, b) => b.name.length - a.name.length)[0];
  const word = named.filter(c => { const w = clean(c.name).trim().split(' ')[0]; return w.length >= 4 && text.includes(' ' + w + ' '); });
  return word.length === 1 ? word[0] : null;
}

/**
 * interpretNote(options, note, categories) → { v, label, categoryId, why } or null when the note is unclear.
 * options: the question's answer options ({ v, l, cat?, keep? }).
 */
export function interpretNote(options = [], note = '', categories = []) {
  let text = clean(note);
  if (text.trim().length < 2 || !options.length) return null;
  const all = options.flatMap(o => (PHRASES[o.v] || []).map(p => ({ v: o.v, p: clean(p) }))).sort((a, b) => b.p.length - a.p.length);
  const score = {};
  for (const { v, p } of all) {
    if (text.includes(p)) { score[v] = (score[v] || 0) + p.trim().split(' ').length; text = text.split(p).join(' # '); }
  }
  const catOpt = options.find(o => o.cat);
  const cat = catOpt ? categoryInNote(note, categories) : null;
  if (cat) score[catOpt.v] = (score[catOpt.v] || 0) + 3;
  const ranked = Object.entries(score).sort((a, b) => b[1] - a[1]);
  if (!ranked.length || (ranked[1] && ranked[1][1] === ranked[0][1])) return null;   // nothing matched, or a tie: ask, don't guess
  const opt = options.find(o => o.v === ranked[0][0]);
  return { v: opt.v, label: opt.l, categoryId: opt.cat && cat ? cat.id : null, categoryName: opt.cat && cat ? cat.name : null };
}
