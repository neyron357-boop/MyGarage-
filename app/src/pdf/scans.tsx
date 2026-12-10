import { Document, Image, Page, View } from '@react-pdf/renderer';
import { renderDoc } from './documents';

/*
 * Scans of photographed papers to print (v1.67, note №51: «чтобы мог потом напечатать копии»): a page each, A4 — upright, or turned
 * for a sheet wider than tall — the scan as large as the page holds it within a printer's margin, nothing else on it (a copy is the
 * paper itself).
 */

export interface ScanPage {
  /** The scan as a picture's address (a data URL). */
  src: string;
  w: number;
  h: number;
}

const A4 = { w: 595.28, h: 841.89 };
/** A printer cannot print to the edge. */
const MARGIN = 20;

export function renderScans(pages: ScanPage[], title: string): Promise<Blob> {
  return renderDoc(() => (
    <Document title={title}>
      {pages.map((p, i) => {
        const wide = p.w > p.h * 1.1;
        const pw = wide ? A4.h : A4.w;
        const ph = wide ? A4.w : A4.h;
        const k = Math.min((pw - MARGIN * 2) / p.w, (ph - MARGIN * 2) / p.h);
        return (
          <Page key={i} size="A4" orientation={wide ? 'landscape' : 'portrait'} style={{ padding: MARGIN, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: p.w * k, height: p.h * k }}>
              <Image src={p.src} style={{ width: p.w * k, height: p.h * k }} />
            </View>
          </Page>
        );
      })}
    </Document>
  ));
}
