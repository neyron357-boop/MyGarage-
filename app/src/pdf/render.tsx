import { Document, Font, pdf } from '@react-pdf/renderer';
import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import arabicBold from './fonts/MarkaziText-Bold.ttf?url';
import arabicRegular from './fonts/MarkaziText-Regular.ttf?url';
import tinosBold from './fonts/Tinos-Bold.ttf?url';
import tinosRegular from './fonts/Tinos-Regular.ttf?url';
import { PRODUCT } from '../product';
import { SheetRunContext, type Fit, type SheetRun } from './garage';

/*
 * A document of pages → its PDF, on the device (its own file since v1.112: the owner's app draws an invoice with it too — without the
 * manager's database and his other papers, pdf/documents.tsx).
 */

Font.registerHyphenationCallback((w) => [w]);

/** The file's own notes say what program made it; on the paper the product is never named. */
const madeBy = (doc: ReactNode) => (isValidElement(doc) && doc.type === Document ? cloneElement(doc as ReactElement<{ producer?: string; creator?: string }>, { producer: PRODUCT.name, creator: PRODUCT.name }) : doc);

let queue: Promise<unknown> = Promise.resolve();
let fontSeq = 0;

/** The face a document is set in: Times like the garage's own papers, or a sans for the owner's reports (v1.90, the day report). */
export type DocFace = 'serif' | 'sans';
/** Each face's files; the sans is put in by who draws in it (pdf/documents.tsx). */
export const FACES: Partial<Record<DocFace, { regular: string; bold: string }>> = { serif: { regular: tinosRegular, bold: tinosBold } };

/**
 * Each document gets its own freshly registered font family: reusing one font object between
 * documents makes react-pdf drop glyphs that an earlier document already used ("AED" became "ED").
 * Rendering is serialized so documents never share a font object.
 */
function draw(build: (fontFamily: string) => ReactNode, sheets: SheetRun, face: DocFace = 'serif'): Promise<Blob> {
  fontSeq += 1;
  // Times-like text (Tinos) with Arabic (Markazi Text) as the fallback for Arabic letters.
  const latin = `${face === 'sans' ? 'Sans' : 'Tinos'}${fontSeq}`;
  const arabic = `Arabic${fontSeq}`;
  const files = FACES[face] ?? FACES.serif!;
  Font.register({ family: latin, fonts: [{ src: files.regular }, { src: files.bold, fontWeight: 'bold' }] });
  Font.register({ family: arabic, fonts: [{ src: arabicRegular }, { src: arabicBold, fontWeight: 'bold' }] });
  return pdf((<SheetRunContext.Provider value={sheets}>{madeBy(build([latin, arabic] as unknown as string))}</SheetRunContext.Provider>) as React.ReactElement).toBlob();
}

/**
 * Lines a sheet holds, measured with the full letterhead and a company's every detail (short lines · with a description under each):
 * as designed 8 · 8, at fit 1 14 · 12, at fit 2 21 · 17. More than `FIT1_MOST` — fit 1 is not tried; more than `NEVER_ONE_SHEET` —
 * not tried at all (a shorter head leaves room for a few more).
 */
const FIT1_MOST = 16;
const NEVER_ONE_SHEET = 26;

/** The one-sheet page (garage.tsx `Sheet` id) an element of a document is, if it is one: its component says it (`sheet`). */
function sheetOf(el: ReactNode): string | undefined {
  if (!isValidElement(el) || typeof el.type === 'string') return undefined;
  return (el.type as { sheet?: (props: unknown) => string }).sheet?.(el.props);
}

/** The document with only its page `id` (a statement's other invoices and its summary are not drawn); `whole` — it has no other. */
function pageOnly(doc: ReactNode, id: string): { doc: ReactNode; whole: boolean } | undefined {
  if (!isValidElement(doc)) return undefined;
  const pages = Children.toArray((doc.props as { children?: ReactNode }).children);
  const page = pages.find((p) => sheetOf(p) === id);
  return page ? { doc: cloneElement(doc, undefined, page), whole: pages.length === 1 } : undefined;
}

/**
 * v1.58.5 (garage.tsx `Sheet`): the document is drawn as designed — most are one sheet a page, and that is all. A one-sheet page
 * that took two is drawn alone with less air (fit 1, then 2; a long one — 2 at once) until it is one sheet, then the document once
 * more with it so (a document of that page alone — the page as drawn alone); one that
 * is not one sheet even at fit 2, took three sheets or has more lines than ever fit stays as designed (its sheets, broken well).
 */
export function render(build: (fontFamily: string) => ReactNode, face: DocFace = 'serif'): Promise<Blob> {
  const run = queue.then(async () => {
    const took = new Map<string, { sheets: number; lines: number }>();
    const first = await draw(build, { fit: () => 0, took: (id, sheets, lines) => took.set(id, { sheets, lines }) }, face);
    const fits = new Map<string, Fit>();
    let last: { blob: Blob; whole: boolean } | undefined;
    for (const [id, { sheets, lines }] of took) {
      if (sheets !== 2 || lines > NEVER_ONE_SHEET) continue;
      for (const fit of lines > FIT1_MOST ? ([2] as const) : ([1, 2] as const)) {
        let whole = false;
        let n = 0;
        const blob = await draw(
          (fam) => {
            const only = pageOnly(build(fam), id);
            whole = !only || only.whole;
            return only ? only.doc : build(fam);
          },
          { fit: (k) => (k === id ? fit : 0), took: (k, s) => k === id && (n = s) },
          face,
        );
        if (n === 1) {
          fits.set(id, fit);
          last = { blob, whole };
          break;
        }
      }
    }
    if (!fits.size) return first;
    // A document of that one page only is the page as just drawn.
    if (fits.size === 1 && last?.whole) return last.blob;
    return draw(build, { fit: (id) => fits.get(id) ?? 0, took: () => undefined }, face);
  });
  queue = run.catch(() => undefined);
  return run;
}
