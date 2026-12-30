// Live activity of Tesoro's agents. Every engine reports what it is doing here; the Agents screen shows it.
// Events are real (timings measured with performance.now); nothing is simulated.

export const AGENTS = [
  { id: 'reader', name: 'Reader Builder', n: 1, role: 'Verified readers in the registry', icon: 'file-spreadsheet', color: '--c-indigo' },
  { id: 'loader', name: 'Loader', n: 2, role: 'Reads the folder, identifies, proves', icon: 'file-upload', color: '--c-teal' },
  { id: 'reconciler', name: 'Reconciler', n: 3, role: 'File gate and full sweep', icon: 'shield-check', color: '--c-mint' },
  { id: 'applier', name: 'Answer Applier', n: 4, role: 'Turns answers into changes', icon: 'sparkles', color: '--c-violet' },
];

const MAX = 400;
export const LOG = [];
export const STATE = Object.fromEntries(AGENTS.map(a => [a.id, { status: 'idle', current: '', counts: {}, lastAt: null, lastMs: null }]));
const subs = new Set();
const runs = {};

export const onAgents = fn => { subs.add(fn); return () => subs.delete(fn); };
const tell = ev => subs.forEach(fn => { try { fn(ev); } catch { /* a closed screen */ } });

/** One line of activity. level: info | pass | warn | fail | question | done */
export function emit(agent, title, { detail = '', level = 'info', file = '', stage = '', ms = null } = {}) {
  const ev = { id: Math.random().toString(36).slice(2), at: Date.now(), agent, title, detail, level, file, stage, ms };
  LOG.unshift(ev); if (LOG.length > MAX) LOG.length = MAX;
  const s = STATE[agent];
  if (s) { s.lastAt = ev.at; if (file || stage) s.current = file || s.current; if (level === 'fail') s.status = 'blocked'; }
  tell(ev);
  return ev;
}
export function count(agent, key, n = 1) { const c = STATE[agent].counts; c[key] = (c[key] || 0) + n; }

/** Marks an agent busy; returns a function that marks it done and reports the measured time. */
export function start(agent, label) {
  const t0 = performance.now();
  runs[agent] = (runs[agent] || 0) + 1;
  Object.assign(STATE[agent], { status: 'working', current: label, counts: {} });
  emit(agent, label, { level: 'info', stage: 'start' });
  return (summary = '', level = 'done') => {
    const ms = Math.round(performance.now() - t0);
    runs[agent]--;
    Object.assign(STATE[agent], { status: runs[agent] ? 'working' : (level === 'fail' ? 'blocked' : level === 'question' ? 'waiting' : 'done'), lastMs: ms, current: summary || STATE[agent].current });
    emit(agent, summary || `${label} finished`, { level, stage: 'end', ms });
    return ms;
  };
}

/** Times one step and reports it. */
export async function step(agent, title, fn, { file = '', stage = '' } = {}) {
  const t0 = performance.now();
  const out = await fn();
  const ms = Math.round((performance.now() - t0) * 10) / 10;
  const r = typeof out === 'object' && out && out.__report ? out : { level: 'pass', detail: '' };
  emit(agent, title, { level: r.level, detail: r.detail, file, stage, ms });
  return out?.__report ? out.value : out;
}
export const report = (value, level = 'pass', detail = '') => ({ __report: true, value, level, detail });
