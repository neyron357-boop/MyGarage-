import { Document, Image, Page, Text, View } from '@react-pdf/renderer';
import { dubaiTime, formatDate } from '../domain/dates';
import { galleryDays, gallerySide, galleryWords, photoRows, type PhotoRow } from '../domain/galleryPages';
import type { GalleryItem } from '../domain/jobGallery';
import { formatPlate } from '../domain/plates';
import type { Order, Settings, Vehicle } from '../domain/types';
import { AppError } from '../services/errors';
import { blobToDataUrl, cardBlob, compressImage, mediaBlob, mediaHere } from '../services/media';
import { renderDoc } from './documents';
import { COLOR, GarageHeader, TitleBar } from './garage';

/*
 * A job's photos in one file (v1.135, the owner's note №161: «чтобы мог скачать пдф галерею истории фото в один файл»), on the garage's
 * own paper: the car, then its photos by the day they were taken, each whole, its time under it. What is written — domain/galleryPages.ts
 * (no note's words). A photo that could not be had says so in its place: the file never comes out quietly shorter than the gallery.
 */

const FULL = 526;
const HIGH = 210;
const GAP = 8;
/** At once: a dozen full photos are more than a phone holds. */
const AT_ONCE = 3;

export interface GalleryPhoto {
  /** A JPEG as a data address; none — it could not be had. */
  src?: string;
  /** Its width to its height. */
  ratio: number;
}

/** How long one photo is waited for from the server: a connection that hangs must not hold the photos already here. */
const WAIT_MS = 20_000;
/** A card's long side (services/media.ts): enough for a file of many photos. */
const CARD_ENOUGH = 1200;

/** What the server no longer answers in time: not asked again for this file. */
interface Slow {
  photo?: boolean;
  card?: boolean;
}

async function inTime(slow: Slow, what: keyof Slow, get: () => Promise<Blob | undefined>): Promise<Blob | undefined> {
  if (slow[what]) return undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((ok) => {
    timer = setTimeout(() => {
      slow[what] = true;
      ok(undefined);
    }, WAIT_MS);
  });
  try {
    return await Promise.race([get(), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** The photo upright, as a JPEG no larger than `side` (a PDF holds no WebP or HEIC); none — not on the device and the server is out of reach. */
async function photoOf(id: string, side: number, slow: Slow): Promise<GalleryPhoto> {
  const here = await mediaHere(id).catch((): Awaited<ReturnType<typeof mediaHere>> => ({}));
  const ways: (() => Promise<Blob | undefined> | Blob | undefined)[] = [
    () => here.blob,
    () => (side <= CARD_ENOUGH ? here.card : undefined),
    () => inTime(slow, 'photo', () => mediaBlob(id)),
    () => here.card,
    () => inTime(slow, 'card', () => cardBlob(id)),
  ];
  for (const get of ways) {
    try {
      const file = await get();
      if (!file) continue;
      const { blob, thumb } = await compressImage(file, side, 0.82);
      const bmp = await createImageBitmap(thumb);
      const ratio = bmp.width / bmp.height;
      bmp.close();
      return { src: await blobToDataUrl(blob), ratio };
    } catch {
      // the next way, then — without it
    }
  }
  return { ratio: 4 / 3 };
}

export async function photosOf(ids: string[]): Promise<Map<string, GalleryPhoto>> {
  const side = gallerySide(ids.length);
  const out = new Map<string, GalleryPhoto>();
  const queue = [...ids];
  const slow: Slow = {};
  const worker = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) out.set(id, await photoOf(id, side, slow));
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return out;
}

export interface GalleryJob {
  order: Pick<Order, 'number'>;
  vehicle: Pick<Vehicle, 'make' | 'model' | 'year' | 'plate' | 'vin'>;
  settings: Settings;
}

export async function renderGallery(job: GalleryJob, items: GalleryItem[]): Promise<Blob> {
  const photos = await photosOf(galleryDays(items).flatMap((d) => d.items.map((x) => x.id)));
  // Nothing but empty places is no gallery: said as what it is.
  if (![...photos.values()].some((p) => p.src)) throw new AppError(photos.size ? 'err.photosAway' : 'err.notFound');
  return galleryDoc(job, items, photos);
}

function Row({ row, items, photos }: { row: PhotoRow; items: GalleryItem[]; photos: Map<string, GalleryPhoto> }) {
  return (
    <View style={{ flexDirection: 'row', gap: GAP, marginBottom: 7 }} wrap={false}>
      {row.cells.map((c) => {
        const x = items[c.i];
        const src = photos.get(x.id)?.src;
        const size = { width: c.w, height: row.h, borderRadius: 3 };
        return (
          <View key={x.id} style={{ width: c.w }}>
            {src ? (
              <Image src={src} style={size} />
            ) : (
              <View style={{ ...size, borderWidth: 0.6, borderColor: COLOR.boxRule, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontSize: 8.5, color: COLOR.label }}>Image unavailable</Text>
              </View>
            )}
            <Text style={{ fontSize: 7.5, color: COLOR.label, marginTop: 2, maxLines: 1, textOverflow: 'ellipsis' }}>{[dubaiTime(x.at), galleryWords(x)].filter(Boolean).join(' · ')}</Text>
          </View>
        );
      })}
    </View>
  );
}

/** The pages (apart from the photos' reading: a test has no browser to read them with). */
export function galleryDoc({ order, vehicle: v, settings }: GalleryJob, items: GalleryItem[], photos: Map<string, GalleryPhoto>): Promise<Blob> {
  const days = galleryDays(items);
  const n = days.reduce((s, d) => s + d.items.length, 0);
  const car = [v.make, v.model, v.year].filter(Boolean).join(' ');
  const plate = formatPlate(v.plate, 'en');
  const first = days[0]?.day;
  const last = days[days.length - 1]?.day;
  return renderDoc((fam) => (
    <Document title={`Photos ${order.number}`}>
      <Page size="A4" style={{ fontFamily: fam, fontSize: 9, color: COLOR.ink, paddingTop: 34, paddingHorizontal: 34.5, paddingBottom: 46 }}>
        <GarageHeader s={settings} />
        <TitleBar en="PHOTOS" ar="الصور" />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 }}>
          <View style={{ width: 350 }}>
            <Text style={{ fontSize: 12, fontWeight: 'bold', color: COLOR.strong }}>{car || '—'}</Text>
            <Text style={{ marginTop: 2 }}>{[plate, v.vin ? `VIN: ${v.vin}` : ''].filter(Boolean).join('   ')}</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontWeight: 'bold' }}>Job №{order.number}</Text>
            <Text style={{ marginTop: 2 }}>{[first, last].filter((d, i, a) => d && a.indexOf(d) === i).map((d) => formatDate(d!)).join(' – ')}</Text>
            <Text style={{ marginTop: 2, color: COLOR.label }}>Photos: {n}</Text>
          </View>
        </View>
        {days.map((d) => {
          const [head, ...rest] = photoRows(d.items.map((x) => photos.get(x.id)?.ratio ?? 4 / 3), FULL, HIGH, GAP).map((r, i) => <Row key={i} row={r} items={d.items} photos={photos} />);
          return (
            <View key={d.day} style={{ marginTop: 12 }}>
              {/* The day's head goes with its first row: alone at the foot of a sheet it says nothing. */}
              <View wrap={false}>
                <Text style={{ fontSize: 10, fontWeight: 'bold', color: COLOR.strong, borderBottomWidth: 0.6, borderColor: COLOR.boxRule, paddingBottom: 3, marginBottom: 6 }}>{formatDate(d.day)}</Text>
                {head}
              </View>
              {rest}
            </View>
          );
        })}
        <View style={{ position: 'absolute', bottom: 18, left: 34.5, right: 34.5, fontSize: 6.8, color: COLOR.footer, flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 0.75, borderColor: COLOR.rowRule, paddingTop: 3 }} fixed>
          <Text>{['Photos', `№${order.number}`, car, plate].filter(Boolean).join(' · ')}</Text>
          <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
        </View>
      </Page>
    </Document>
  ));
}
