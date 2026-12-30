// Reads the text of a PDF statement on this device (pdf.js, nothing is uploaded) and rebuilds it as lines.
// Text pieces on the same baseline become one line, left to right; a wide gap becomes "  " so columns stay apart.
let lib = null;
async function pdfjs() {
  if (lib) return lib;
  lib = await import('../vendor/pdf.min.mjs');
  lib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.mjs', import.meta.url).href;
  return lib;
}

/** Returns { pages, lines: [{ page, y, text }] } in reading order. Throws { code: 'password' } for a locked PDF. */
export async function pdfLines(data) {
  const pdf = await pdfjs();
  let doc;
  try { doc = await pdf.getDocument({ data: data instanceof ArrayBuffer ? new Uint8Array(data) : data, isEvalSupported: false }).promise; }
  catch (e) { if (e?.name === 'PasswordException') { const err = new Error('This PDF is password-protected. Save an unlocked copy (print to PDF) and put that in the folder.'); err.code = 'password'; throw err; } throw e; }
  const lines = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const rows = [];
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const x = it.transform[4], y = it.transform[5], h = Math.abs(it.transform[3]) || 8;
      let row = rows.find(r => Math.abs(r.y - y) <= Math.max(2, h * 0.35));
      if (!row) rows.push(row = { y, h, items: [] });
      row.items.push({ x, w: it.width || 0, s: it.str });
    }
    rows.sort((a, b) => b.y - a.y);
    for (const r of rows) {
      r.items.sort((a, b) => a.x - b.x);
      let text = '', end = null;
      for (const it of r.items) {
        if (end != null) { const gap = it.x - end; text += gap > r.h * 1.5 ? '  ' : gap > r.h * 0.15 ? ' ' : ''; }
        text += it.s; end = it.x + it.w;
      }
      lines.push({ page: p, y: Math.round(r.y), text: text.replace(/\s+$/, '') });
    }
  }
  return { pages: doc.numPages, lines };
}
