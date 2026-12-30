// Family members of a household (children, spouse, parents …) — per-household data, never hard-coded.
// A member is { id, name, nicknames: string[], relation: 'self'|'spouse'|'child'|'parent'|'other'|null }.
// Pure helpers only: no DOM, no network.

export const RELATIONS = [
  ['self', 'Me'], ['spouse', 'Spouse'], ['child', 'Child'], ['parent', 'Parent'], ['other', 'Other'],
];

// lower-case, letters/digits of any script kept, everything else becomes one space, padded for whole-word tests
const words = s => ' ' + String(s ?? '').toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ';

/** Every name a member is known by (name + nicknames), cleaned, 2+ characters. */
export function namesOf(member) {
  const all = [member?.name, ...(Array.isArray(member?.nicknames) ? member.nicknames : [])];
  return [...new Set(all.map(n => words(n).trim()).filter(n => n.length >= 2))];
}

/**
 * Members named in a piece of text (a UPI note, a narration).
 * Whole words only and case-insensitive: "Sia" matches "RAKHI SIA" but not "ASIAN PAINTS".
 * Returns each matching member once, in the order of the members list.
 */
export function findMembersIn(text, members = []) {
  const hay = words(text);
  if (hay.trim() === '' || !Array.isArray(members)) return [];
  return members.filter(m => namesOf(m).some(n => hay.includes(` ${n} `)));
}

/** Display label: "Asha", or "Asha (Child)" with { relation: true }. */
export function memberLabel(member, opts = {}) {
  if (!member) return '';
  const name = String(member.name || '').trim() || 'Someone';
  if (!opts.relation || !member.relation) return name;
  const rel = RELATIONS.find(r => r[0] === member.relation)?.[1] || member.relation;
  return `${name} (${rel})`;
}

/** "Ashu, Ash ; ashu" → ['Ashu', 'Ash'] — comma or semicolon separated, trimmed, no blanks or repeats. */
export function parseNicknames(str) {
  const seen = new Set(), out = [];
  for (const raw of String(str ?? '').split(/[,;]/)) {
    const n = raw.replace(/\s+/g, ' ').trim();
    if (!n || seen.has(n.toLowerCase())) continue;
    seen.add(n.toLowerCase()); out.push(n);
  }
  return out;
}
