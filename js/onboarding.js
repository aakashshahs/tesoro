// First-run setup: three short steps for any household. Pure: returns data and HTML strings, no DOM access.
//
// state = {
//   householdName: string,
//   members:  [{ name, nicknames /* comma-separated string */, relation /* self|spouse|child|parent|other */ }],
//   accounts: [{ kind /* bank|credit_card */, institution, last4 }],
//   folderSupported: boolean,   // true when the File System Access API exists (laptop, Chrome/Edge)
//   folderName: string|null,    // name of the connected statements folder, if any
//   fileNames: string[],        // statement files picked with "Upload a file"
//   errors: { [key]: string },  // optional messages from validateStep(), shown under the step
// }
//
// Actions — every clickable element carries data-ob-action; the app listens with one delegated handler:
//   data-ob-action="add-member"                      add an empty family row
//   data-ob-action="remove-member"  data-index="i"   remove family row i
//   data-ob-action="add-account"    data-kind="bank|credit_card"  add an account row of that kind
//   data-ob-action="remove-account" data-index="i"   remove account row i
//   data-ob-action="connect-folder"                  pick a statements folder (File System Access API)
//   data-ob-action="upload-file"                     open the file picker (the hidden <input data-ob-file> below)
//   data-ob-action="back" | "next" | "finish"         move between steps / close setup
// Inputs — read values on input/change events:
//   data-ob-field="household-name"
//   data-ob-member="name|nicknames|relation"    data-index="i"
//   data-ob-account="kind|institution|last4"    data-index="i"
//   <input type="file" data-ob-file multiple hidden>   statement file(s) chosen by "Upload a file"
// Root element: <section class="onboarding" data-ob-step="i">.

import { RELATIONS, parseNicknames } from './members.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function onboardingSteps() {
  return [
    { id: 'family', title: 'Your household', intro: 'Give your household a name and tell Tesoro who is in your family. Names help it spot gifts and school fees for each person.' },
    { id: 'money', title: 'Where your money is', intro: 'Add the bank accounts and cards you use, then bring in a statement. You can add more any time.' },
    { id: 'done', title: "You're set", intro: 'Three things worth knowing before you start.' },
  ];
}

export function emptyOnboardingState() {
  return { householdName: '', members: [{ name: '', nicknames: '', relation: 'self' }], accounts: [], folderSupported: false, folderName: null, fileNames: [], errors: {} };
}

/** Problems that stop the user going to the next step: { key: message }. Empty object = fine. */
export function validateStep(stepIndex, state = {}) {
  const err = {};
  if (stepIndex === 0) {
    if (!String(state.householdName || '').trim()) err.householdName = 'Give your household a name, e.g. “Our home”.';
    const names = (state.members || []).map(m => String(m.name || '').trim().toLowerCase()).filter(Boolean);
    if (!names.length) err.members = 'Add at least yourself.';
    else if (new Set(names).size !== names.length) err.members = 'Two people have the same name — add a surname or initial to one.';
  }
  if (stepIndex === 1) {
    (state.accounts || []).forEach((a, i) => { if (a.last4 && !/^\d{4}$/.test(String(a.last4).trim())) err[`last4-${i}`] = 'Last 4 digits should be 4 numbers (or leave it empty).'; });
  }
  return err;
}

/** Rows ready for the family_members table (blank rows dropped). */
export function memberRows(state, householdId) {
  return (state.members || []).filter(m => String(m.name || '').trim()).map(m => ({
    household_id: householdId, name: String(m.name).trim(), nicknames: parseNicknames(m.nicknames), relation: m.relation || null,
  }));
}

const relOptions = sel => RELATIONS.map(([v, l]) => `<option value="${v}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`).join('');
const errLine = msg => (msg ? `<p class="small" role="alert" style="color:var(--c-coral, #c0392b);margin:4px 0 0">${esc(msg)}</p>` : '');

function stepFamily(state) {
  const members = state.members || [];
  const e = state.errors || {};
  return `
    <label class="field"><span>Household name</span><input data-ob-field="household-name" value="${esc(state.householdName)}" placeholder="e.g. Our home" autocomplete="off"></label>
    ${errLine(e.householdName)}
    <h3 style="margin:18px 0 6px">Who is in your family?</h3>
    <p class="small muted" style="margin:0 0 10px">Include the children. Nicknames are optional — add the short names people write in payment notes (e.g. “Ashu”).</p>
    ${members.map((m, i) => `
      <div class="card" data-ob-row="member" data-index="${i}" style="padding:12px;margin:0 0 10px">
        <label class="field"><span>Name</span><input data-ob-member="name" data-index="${i}" value="${esc(m.name)}" placeholder="First name" autocomplete="off"></label>
        <label class="field"><span>Nicknames <small class="muted">(comma-separated)</small></span><input data-ob-member="nicknames" data-index="${i}" value="${esc(m.nicknames)}" placeholder="e.g. Ashu, Ash" autocomplete="off"></label>
        <label class="field"><span>Relation</span><select data-ob-member="relation" data-index="${i}">${relOptions(m.relation || 'other')}</select></label>
        ${members.length > 1 ? `<button type="button" class="btn" data-ob-action="remove-member" data-index="${i}" aria-label="Remove ${esc(m.name || 'this person')}">Remove</button>` : ''}
      </div>`).join('')}
    ${errLine(e.members)}
    <button type="button" class="btn" data-ob-action="add-member">+ Add a person</button>`;
}

function stepMoney(state) {
  const accounts = state.accounts || [];
  const e = state.errors || {};
  const folder = state.folderSupported
    ? `<button type="button" class="btn" data-ob-action="connect-folder">${state.folderName ? `Folder: ${esc(state.folderName)} · change` : 'Connect a statements folder'}</button>
       <p class="small muted" style="margin:6px 0 0">Tesoro reads new statements from this folder each time you open it.</p>`
    : `<div class="note"><span>Connecting a folder works on a laptop in Chrome or Edge. Here, upload a statement file instead.</span></div>`;
  return `
    <h3 style="margin:0 0 6px">Your accounts</h3>
    <div class="chips" style="margin:0 0 10px">
      <button type="button" class="chip" data-ob-action="add-account" data-kind="bank">+ Bank account</button>
      <button type="button" class="chip" data-ob-action="add-account" data-kind="credit_card">+ Credit card</button>
    </div>
    ${accounts.length ? '' : '<p class="small muted">No accounts yet. You can also skip this — Tesoro adds an account when it reads a statement.</p>'}
    ${accounts.map((a, i) => `
      <div class="card" data-ob-row="account" data-index="${i}" style="padding:12px;margin:0 0 10px">
        <label class="field"><span>Type</span><select data-ob-account="kind" data-index="${i}">
          <option value="bank" ${a.kind !== 'credit_card' ? 'selected' : ''}>Bank account</option>
          <option value="credit_card" ${a.kind === 'credit_card' ? 'selected' : ''}>Credit card</option></select></label>
        <label class="field"><span>Bank</span><input data-ob-account="institution" data-index="${i}" value="${esc(a.institution)}" placeholder="e.g. HDFC Bank" autocomplete="off"></label>
        <label class="field"><span>Last 4 digits <small class="muted">(optional)</small></span><input data-ob-account="last4" data-index="${i}" value="${esc(a.last4)}" inputmode="numeric" maxlength="4" placeholder="1234" autocomplete="off"></label>
        ${errLine(e[`last4-${i}`])}
        <button type="button" class="btn" data-ob-action="remove-account" data-index="${i}">Remove</button>
      </div>`).join('')}
    <h3 style="margin:18px 0 6px">Bring in a statement</h3>
    ${folder}
    <div style="margin-top:10px">
      <button type="button" class="btn" data-ob-action="upload-file">Upload a statement file</button>
      <input type="file" data-ob-file multiple hidden accept=".xls,.xlsx,.csv,.pdf">
      ${(state.fileNames || []).length ? `<p class="small" style="margin:6px 0 0">Chosen: ${state.fileNames.map(esc).join(', ')}</p>` : ''}
    </div>
    <div class="note" style="margin-top:14px"><span>Your statement files stay on your device. Tesoro saves only the transactions it reads from them.</span></div>`;
}

function stepDone() {
  return `
    <div class="note" style="margin:0 0 10px"><span><b>Inbox</b> — when Tesoro isn't sure what a payment was for, it asks you there. Answer once per payee and it remembers.</span></div>
    <div class="note" style="margin:0 0 10px"><span><b>The + button</b> — add cash spends or anything not on a statement. You can type or speak it.</span></div>
    <div class="note" style="margin:0"><span><b>Your statements stay on your device</b> — files are read in your browser and never uploaded.</span></div>`;
}

/** HTML for one step (0, 1 or 2). All user text is escaped. */
export function renderOnboarding(stepIndex, state = {}) {
  const steps = onboardingSteps();
  const i = Math.max(0, Math.min(steps.length - 1, Number(stepIndex) || 0));
  const s = steps[i];
  const body = i === 0 ? stepFamily(state) : i === 1 ? stepMoney(state) : stepDone();
  const last = i === steps.length - 1;
  return `<section class="onboarding" data-ob-step="${i}">
  <div class="card">
    <p class="small muted" style="margin:0 0 4px">Step ${i + 1} of ${steps.length}</p>
    <h2 style="margin:0 0 6px">${esc(s.title)}</h2>
    <p class="small" style="margin:0 0 14px">${esc(s.intro)}</p>
    ${body}
  </div>
  <div class="sheet-foot">
    ${i > 0 ? '<button type="button" class="btn" data-ob-action="back">Back</button>' : ''}
    <button type="button" class="btn primary" data-ob-action="${last ? 'finish' : 'next'}">${last ? 'Start using Tesoro' : 'Next'}</button>
  </div>
</section>`;
}
