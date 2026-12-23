import { Document } from '@react-pdf/renderer';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { AdvicePage } from '../../pdf/advice';
import { InvoicePage } from '../../pdf/invoicePage';
import { render } from '../../pdf/render';
import type { InvoicePaper } from '../feed';

/*
 * An invoice as the very paper the customer has (v1.112): the PDF is drawn on this phone by the same code the manager's app draws it with
 * (src/pdf) — from what the garage's server says of it. Heavy, so it is a file of its own: brought when the first invoice is opened,
 * kept from then on (owner/sw.js). The pages are shown as pictures (pdf.js: an app on the Home Screen has no way back from a PDF).
 */

pdfjs.GlobalWorkerOptions.workerSrc = worker;

export async function drawPdf(p: InvoicePaper): Promise<File> {
  const blob = await render((fam) => (
    <Document title={p.view.number}>
      <InvoicePage fam={fam} v={p.view} />
      {p.advice ? <AdvicePage fam={fam} settings={p.view.head} car={p.advice.car} number={p.advice.job} rows={p.advice.rows} /> : null}
    </Document>
  ));
  return new File([blob], p.name, { type: 'application/pdf' });
}

/** How wide a page is drawn, px: its small print is sharp two fingers closer. */
const WIDE = 2200;
/** Its pages as pictures. */
export async function drawPages(file: Blob): Promise<string[]> {
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  try {
    const out: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const one = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: WIDE / one.width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport }).promise;
      const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/png'));
      // (an iPhone keeps a canvas's memory until it is emptied)
      canvas.width = canvas.height = 0;
      if (blob) out.push(URL.createObjectURL(blob));
    }
    return out;
  } finally {
    void task.destroy();
  }
}
