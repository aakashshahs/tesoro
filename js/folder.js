// Statement folder on the user's own computer (Chrome / Edge on a laptop).
// Files are read locally in the browser; they are never uploaded anywhere.
// Only the transactions parsed from them are saved to the database.

export const LAYOUT = ['Processed'];   // only the archive folder is created; you name your own statement folders
export const STATEMENT_FOLDERS = ['HDFC Bank', 'HDFC Card'];           // readers ready today
export const PENDING_FOLDERS = ['Zerodha', 'CAS', 'EPF', 'Investments']; // readers built once samples arrive
const READABLE = /\.(csv|xls|xlsx|txt)$/i;

export const folderSupported = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window;

// --- tiny IndexedDB store: folder handles can't go in localStorage
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('tesoro-fs', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('h');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbDo(mode, fn) {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction('h', mode);
    const req = fn(tx.objectStore('h'));
    tx.oncomplete = () => res(req?.result);
    tx.onerror = () => rej(tx.error);
  });
}
// (automated tests set window.__tesoroMemHandles to keep the handle in memory instead)
const mem = () => (typeof window !== 'undefined' && window.__tesoroMemHandles) || null;
export async function getHandle() { if (mem()) return mem().root || null; try { return (await idbDo('readonly', s => s.get('root'))) || null; } catch { return null; } }
export async function saveHandle(h) { if (mem()) { mem().root = h; return; } return idbDo('readwrite', s => s.put(h, 'root')); }
export async function clearHandle() { if (mem()) { delete mem().root; return; } return idbDo('readwrite', s => s.delete('root')); }

/** Opens the folder picker (needs a click). Creates the subfolders if missing. */
export async function pickFolder() {
  const h = await window.showDirectoryPicker({ id: 'tesoro', mode: 'readwrite', startIn: 'desktop' });
  await saveHandle(h);
  await ensureLayout(h);
  return h;
}
export async function ensureLayout(h) { for (const n of LAYOUT) await h.getDirectoryHandle(n, { create: true }); }

/** true if we may read/write the folder. With request=true (inside a click) Chrome may ask the user. */
export async function hasPermission(h, request = false) {
  const opts = { mode: 'readwrite' };
  try {
    if ((await h.queryPermission(opts)) === 'granted') return true;
    if (request && (await h.requestPermission(opts)) === 'granted') return true;
  } catch { /* handle no longer valid (folder moved/deleted) */ }
  return false;
}

/** Lists files waiting in each subfolder (Processed is skipped). */
export async function scan(root) {
  const out = [];
  for await (const [name, dir] of root.entries()) {
    if (dir.kind !== 'directory' || name === 'Processed') continue;
    const files = [];
    for await (const [fname, fh] of dir.entries()) {
      if (fh.kind !== 'file' || fname.startsWith('.') || fname.startsWith('~$')) continue;
      files.push({ name: fname, handle: fh, readable: READABLE.test(fname), pdf: /\.pdf$/i.test(fname) });
    }
    out.push({ folder: name, dir, files });
  }
  return out;
}

/** Moves a finished file to Processed/<YYYY-MM>/<subfolder>/ (copy, then delete the original). */
export async function moveToProcessed(root, folderName, dir, fileName, file, ym) {
  const processed = await root.getDirectoryHandle('Processed', { create: true });
  const month = await processed.getDirectoryHandle(ym, { create: true });
  const sub = await month.getDirectoryHandle(folderName, { create: true });
  let target = fileName;
  try { await sub.getFileHandle(target); target = fileName.replace(/(\.[^.]+)$/, ` (${Date.now()})$1`); } catch { /* name is free */ }
  const fh = await sub.getFileHandle(target, { create: true });
  const w = await fh.createWritable();
  await w.write(file);
  await w.close();
  await dir.removeEntry(fileName);
  return `Processed/${ym}/${folderName}/${target}`;
}
