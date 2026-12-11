import { Button } from '@mantine/core';
import { IconCrop, IconPhoto, IconPrinter, IconScan } from '@tabler/icons-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { scansPdf, viewPdf } from '../services/documents';
import {
  cachedPaperLook,
  cachedPaperPage,
  findScanAgain,
  keepScan,
  onScanChoice,
  paperLook,
  paperPage,
  scanChoice,
  scansOf,
  setScanChoice,
  type PaperKind,
  type PaperLook,
} from '../services/paperScan';
import { MediaImage } from './components';
import { useScreenLiveQuery } from './hooks';
import { PaperCorners } from './PaperCorners';
import { PhotoViewer, type ViewerItem } from './PhotoViewer';

/*
 * Photos of paper shown as scans (v1.67, note №51 — services/paperScan.ts): a tile, a card, the full-screen view with «Фото · Скан»
 * and «Печать». A photo that is not a paper (or «Фото» picked for it) is shown as before.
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
 * A stored photo in a frame: its scan when it is a paper, else the photo (`MediaImage`). `card` — the screen's size (a paper's
 * page in a sheet), else the tile.
 */
export function PaperImage({ id, kind, card, h = 90, w, radius = 'md', onClick }: { id: string; kind?: PaperKind; card?: boolean; h?: number | string; w?: number | string; radius?: string; onClick?: () => void }) {
  const look = usePaperLooks(useMemo(() => [{ id, kind }], [id, kind]))[id];
  const [page, setPage] = useState<string | undefined>(() => (card ? cachedPaperPage(id, kind, 'card') : undefined));
  useEffect(() => {
    let alive = true;
    if (!card || !look?.paper) return;
    void paperPage(id, kind, 'card').then((u) => alive && u && setPage(u));
    return () => {
      alive = false;
    };
  }, [card, look?.paper, look?.scan, id, kind]);
  if (!look?.paper || !look.tile) return <MediaImage id={id} card={card} h={h} w={w} radius={radius} onClick={onClick} />;
  return (
    <span
      className="paper-scan"
      data-scan="paper"
      data-card={card ? '' : undefined}
      onClick={onClick}
      style={{ height: h, width: w ?? (card ? 'auto' : h), maxWidth: card ? '100%' : undefined, borderRadius: radius === '0' ? 0 : `var(--mantine-radius-${radius})`, cursor: onClick ? 'zoom-in' : undefined }}
    >
      <img src={(card && page) || look.tile} alt="" draggable={false} decoding="async" />
    </span>
  );
}

/**
 * The full-screen view of photos some of which are papers: a paper as its scan (small at once, the screen's size, then the page
 * from the original), «Фото» / «Скан» to look at it either way (kept on this device), «Печать» — its scan as an A4 PDF.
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
  const tick = useChoiceTick();
  const [pages, setPages] = useState<Record<string, string>>({});
  const at = photos[Math.min(index, photos.length - 1)];
  const atPaper = !!at && !!looks[at.id]?.paper;
  const atId = at?.id;
  const atKind = at?.kind;
  const atScan = at ? (looks[at.id]?.scan ?? '') : '';
  const [cornersOf, setCornersOf] = useState<string>();
  useEffect(() => {
    let alive = true;
    if (!atId || !atPaper) return;
    const k = `${atId}:${tick}:${atScan}`;
    // A picture is put in only once decoded (v1.67.2, «при открытии файла скана приложение сильно зависает»: a page of a few
    // million pixels put in as it came was decoded by the iPhone on the page, at the next frame).
    const put = (key: string, u: string) =>
      decoded(u).then((ok) => alive && ok && setPages((p) => (p[key] === u ? p : { ...p, [key]: u })));
    // The screen's size, then — a moment after it shows — the page: only ever sharper, never both at once.
    let later: number | undefined;
    const sharp = () => {
      if (alive) void paperPage(atId, atKind, 'full').then((u) => void (u && put(`${k}:full`, u)));
    };
    void paperPage(atId, atKind, 'card').then(async (u) => {
      if (u) await put(`${k}:card`, u);
      if (alive) later = window.setTimeout(sharp, u ? SHARP_AFTER_MS : 0);
    });
    return () => {
      alive = false;
      window.clearTimeout(later);
    };
  }, [atId, atKind, atPaper, atScan, tick]);
  const items: ViewerItem[] = photos.map((p) => {
    const look = looks[p.id];
    const head = p.title ? { title: p.title } : {};
    if (!look?.paper) return { id: p.id, ...head, ...(p.src ? { src: p.src } : {}) };
    const k = `${p.id}:${tick}:${look.scan ?? ''}`;
    const src = pages[`${k}:full`] ?? cachedPaperPage(p.id, p.kind, 'full') ?? pages[`${k}:card`] ?? cachedPaperPage(p.id, p.kind, 'card') ?? look.tile;
    // Shown from its address: the view's file to share is the scan.
    return { id: p.id, ...head, ...(src ? { src } : {}) };
  });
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
            {p && (p.kind || scanChoice(p.id)) && (
              <Button
                radius="xl"
                size="md"
                variant="default"
                className="viewer-pill"
                data-scan-toggle={scan ? 'photo' : 'scan'}
                leftSection={scan ? <IconPhoto size={18} /> : <IconScan size={18} />}
                onClick={() => setScanChoice(it.id, scan ? 'photo' : 'scan')}
              >
                {scan ? t('photos.asPhoto') : t('photos.scan')}
              </Button>
            )}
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

/** The page from the original comes this long after the screen's one shows (the view opens first). */
const SHARP_AFTER_MS = 400;

/** A picture decoded off the page (`decode()`), ready to be shown without a pause: false — it did not come. */
function decoded(src: string): Promise<boolean> {
  const im = new Image();
  im.decoding = 'async';
  im.src = src;
  return im.decode().then(
    () => true,
    () => im.naturalWidth > 0,
  );
}

/** A scan made again (by the corners set, or found again): kept — true. */
const made = async (job: ReturnType<typeof keepScan>): Promise<boolean> => {
  const r = await job.catch(() => undefined);
  return !!r && r !== 'not';
};

/** «Печать» of all the scans of a row (a tile beside them): one PDF, a page each. */
export function PrintScansTile({ photos, title }: { photos: PaperPhoto[]; title: string }) {
  const { t } = useTranslation();
  const looks = usePaperLooks(photos);
  const scans = photos.filter((p) => looks[p.id]?.paper);
  if (!scans.length) return null;
  return (
    <button type="button" className="action-tile strip-tile" data-scan-print-all={scans.length} aria-label={t('photos.print')} onClick={() => viewPdf(scansPdf(scans, title), title)}>
      <IconPrinter size={24} stroke={1.7} aria-hidden />
      <span>{t('photos.print')}</span>
    </button>
  );
}
