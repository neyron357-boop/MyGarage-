const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * A PDF's pages as pictures, to look at (pdf.js of the app, in a page of a running dev server):
 *   node e2e/pdfpages.cjs <file.pdf> [base] [scale]  → <file>-p1.png, -p2.png…
 */
const FILE = path.resolve(process.argv[2]);
const BASE = process.argv[3] || 'http://localhost:5173/';
const SCALE = Number(process.argv[4] || 2);

(async () => {
  const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
  const page = await browser.newPage();
  await page.goto(BASE);
  const b64 = fs.readFileSync(FILE).toString('base64');
  const pages = await page.evaluate(
    async ({ b64, scale }) => {
      const { loadPdfjs } = await import('/src/services/pdfText.ts');
      const pdfjs = await loadPdfjs();
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const doc = await pdfjs.getDocument({ data: bytes }).promise;
      const out = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const p = await doc.getPage(i);
        const vp = p.getViewport({ scale });
        const c = document.createElement('canvas');
        c.width = vp.width;
        c.height = vp.height;
        await p.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        out.push(c.toDataURL('image/png'));
      }
      return out;
    },
    { b64, scale: SCALE },
  );
  pages.forEach((u, i) => fs.writeFileSync(FILE.replace(/\.pdf$/, `-p${i + 1}.png`), Buffer.from(u.split(',')[1], 'base64')));
  console.log(pages.length, 'pages');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
