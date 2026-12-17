import { Button } from '@mantine/core';
import { IconCrop, IconPrinter } from '@tabler/icons-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { scansPdf, viewPdf } from '../services/documents';
import { cachedPaperLook, findScanAgain, keepScan, onScanChoice, paperLook, scansOf, type PaperKind, type PaperLook } from '../services/paperScan';
import { useScreenLiveQuery } from './hooks';
import { PaperCorners } from './PaperCorners';
import { PhotoViewer, type ViewerItem } from './PhotoViewer';

/*
 * Photos of paper and their scans (v1.67, note №51 — services/paperScan.ts). Shown — always the photo itself (v1.91, the owner's
 * note №77: «отсканированный инвойс должен быть только для печати, также тут должно стоять оригинальное фото»): the scan is what
 * «Печать» prints (and what the PDF files of an expense carry — v1.68); «Края» set its corners. A photo that is not a paper (or
 * «Фото» picked for it on this device before v1.91) has neither.
 */

/** A photo with what kind of paper it may be (none — never a scan). */
export interface PaperPhoto {
  id: string;
  kind?: PaperKind;
}

/** Re-read when «Скан» / «Фото» is picked for a photo on this device. */
function useChoiceTick(): number {
  const [n, setN] = useState(0);
  useEffect(() => onScanChoice(() => setN((x) => x + 1)), []);
  return n;
}

/**
 * What each photo is (a paper and its small scan, or not): its kept PDF (v1.67.1 — read live: made here or on another device, it
 * shows at once); else known — at once; else found (in the background) and kept on this device.
 */
export function usePaperLooks(photos: PaperPhoto[]): Record<string, PaperLook | undefined> {
  const tick = useChoiceTick();
  const ids = photos.map((p) => p.id).join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const recs = useScreenLiveQuery(() => scansOf(photos.map((p) => p.id)), [ids]);
  const made = recs ? photos.map((p) => recs.get(p.id)?.id ?? '').join(',') : '?';
  const key = `${photos.map((p) => `${p.id}:${p.kind ?? ''}`).join('|')}#${made}`;
  const [found, setFound] = useState<Record<string, PaperLook>>({});
  useEffect(() => {
    let alive = true;
    if (!recs) return;
    for (const p of photos) {
      const rec = recs.get(p.id) ?? null;
      void paperLook(p.id, p.kind, rec).then((look) => alive && setFound((f) => ({ ...f, [`${p.id}:${tick}:${rec?.id ?? ''}`]: look })));
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tick]);
  const out: Record<string, PaperLook | undefined> = {};
  for (const p of photos) out[p.id] = (recs ? found[`${p.id}:${tick}:${recs.get(p.id)?.id ?? ''}`] : undefined) ?? cachedPaperLook(p.id, p.kind);
  return out;
}

/**
 * The full-screen view of photos some of which are papers: each as it was taken (v1.91, note №77); a paper's own «Края» (its
 * scan's corners) and «Печать» — its scan as an A4 PDF, seen in the PDF viewer before it is printed.
 */
export function PaperViewer({
  photos,
  index,
  onIndex,
  onClose,
  title,
  actions,
}: {
  photos: (PaperPhoto & { src?: string; title?: string })[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  /** The printed file's name ("Scan …"). */
  title: string;
  actions?: (item: ViewerItem) => ReactNode;
}) {
  const { t } = useTranslation();
  const looks = usePaperLooks(photos);
  const [cornersOf, setCornersOf] = useState<string>();
  const items: ViewerItem[] = photos.map((p) => ({ id: p.id, ...(p.title ? { title: p.title } : {}), ...(p.src ? { src: p.src } : {}) }));
  const print = (ids: PaperPhoto[]) => viewPdf(scansPdf(ids, title), title);
  const editing = cornersOf ? looks[cornersOf] : undefined;
  return (
    <>
    <PhotoViewer
      items={items}
      index={Math.min(index, photos.length - 1)}
      onIndex={onIndex}
      onClose={onClose}
      actions={(it) => {
        const p = photos.find((x) => x.id === it.id);
        const scan = !!looks[it.id]?.paper;
        const own = actions?.(it);
        return (
          <>
            {p && scan && (
              <Button radius="xl" size="md" variant="default" className="viewer-pill" data-scan-corners leftSection={<IconCrop size={18} />} onClick={() => setCornersOf(it.id)}>
                {t('photos.corners')}
              </Button>
            )}
            {p && scan && (
              <Button radius="xl" size="md" variant="default" className="viewer-pill" data-scan-print leftSection={<IconPrinter size={18} />} onClick={() => print([p])}>
                {t('photos.print')}
              </Button>
            )}
            {own}
          </>
        );
      }}
    />
    {cornersOf && (
      <PaperCorners
        photoId={cornersOf}
        quad={editing?.quad}
        onClose={() => setCornersOf(undefined)}
        onDone={(q) => made(keepScan(cornersOf, { quad: q }))}
        onAgain={editing?.hand ? () => made(findScanAgain(cornersOf)) : undefined}
      />
    )}
    </>
  );
}

/** A scan made again (by the corners set, or found again): kept — true. */
const made = async (job: ReturnType<typeof keepScan>): Promise<boolean> => {
  const r = await job.catch(() => undefined);
  return !!r && r !== 'not';
};

/** «Печать» of all the scans of a row (a tile beside them — `scans`, the row's papers): one PDF, a page each. */
export function PrintScansTile({ scans, title }: { scans: PaperPhoto[]; title: string }) {
  const { t } = useTranslation();
  if (!scans.length) return null;
  return (
    <button type="button" className="action-tile strip-tile" data-scan-print-all={scans.length} aria-label={t('photos.print')} onClick={() => viewPdf(scansPdf(scans, title), title)}>
      <IconPrinter size={24} stroke={1.7} aria-hidden />
      <span>{t('photos.print')}</span>
    </button>
  );
}
