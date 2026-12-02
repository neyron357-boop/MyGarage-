import { Document, Image, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { bodyShapeOf, orderMarks, partLabelKey, partOfMark } from '../domain/carBody';
import { paintOf } from '../domain/carColor';
import { formatDate } from '../domain/dates';
import { formatPhone } from '../domain/phone';
import { formatPlate } from '../domain/plates';
import type { DamageMark, Lang } from '../domain/types';
import { tFor } from '../i18n';
import { markPhotos } from '../services/inspections';
import { blobToDataUrl, cardBlob } from '../services/media';
import { mileageOfJob } from '../services/mileage';
import { loadOrderBundle } from '../services/orders';
import { DAMAGE_COLORS } from '../ui/DamageDiagram';
import type { CarLook, CarPicture, CarShot } from '../ui/car3d/scene';
import { renderDoc } from './documents';
import { Ar, BlockLabel, COLOR, GarageFooter, GarageHeader, Signatures, TitleBar } from './garage';

/*
 * The job card for the customer (v1.31, the owner: «кнопку PDF Job card для клиента — все отметки и изображения из 3D с
 * фотографиями, профессионально и качественно, с подписями каждой детали и какой дефект: капот — вмятина, крыло —
 * царапина»). In the garage's own design (pdf/garage.tsx): the letterhead and «JOB CARD بطاقة العمل», the customer and
 * the car; the car drawn from seven sides by the job card's own 3D car (ui/car3d/scene.ts `carPictures`) — its body as
 * the car's type has it, the damaged parts tinted in their damage's colour, each point a numbered pin; the damage as a
 * table — number, part, damage, its photo; then every photo large with its words; signatures. In the job's document
 * language (English by default). A device without WebGL: the same without the pictures of the car.
 */

const s = StyleSheet.create({
  page: { fontSize: 9, paddingTop: 34, paddingHorizontal: 34.5, paddingBottom: 46, color: COLOR.ink },
  between: { flexDirection: 'row', justifyContent: 'space-between' },
  box: { flex: 1, borderWidth: 0.75, borderColor: COLOR.boxBorder, borderRadius: 4, padding: 8 },
  label: { fontSize: 7.5, color: COLOR.label, marginBottom: 2 },
  strong: { fontSize: 10.5, fontWeight: 'bold', color: COLOR.strong },
  line: { fontSize: 9, marginTop: 1.5 },
  section: { marginTop: 14 },
  views: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 6 },
  caption: { fontSize: 7.5, color: COLOR.label, textAlign: 'center', marginTop: 2 },
  th: { fontSize: 7.8, fontWeight: 'bold', color: COLOR.label, paddingVertical: 4 },
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 0.6, borderColor: COLOR.rowRule, paddingVertical: 5 },
  footer: { position: 'absolute', bottom: 18, left: 34.5, right: 34.5, fontSize: 6.8, color: COLOR.footer, flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 0.75, borderColor: COLOR.rowRule, paddingTop: 3 },
});

const AR = {
  title: 'بطاقة العمل',
  condition: 'حالة المركبة',
  damage: 'الأضرار',
  photos: 'صور الأضرار',
  customer: 'العميل',
  vehicle: 'المركبة',
};

const VIEWS: CarShot[] = ['front3', 'rear3', 'left', 'right', 'front', 'rear', 'top'];

/** A numbered point in its damage's colour, as on the car's pictures. */
function Dot({ n, type, size = 14 }: { n: number; type: DamageMark['type']; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: DAMAGE_COLORS[type], alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#ffffff', fontSize: size * 0.58, fontWeight: 'bold' }}>{n}</Text>
    </View>
  );
}

/** The car drawn from its sides (off the screen, by the job card's own 3D car); none where 3D cannot be drawn. */
async function pictures(shape: ReturnType<typeof bodyShapeOf>, marks: DamageMark[], look: CarLook): Promise<Partial<Record<CarShot, CarPicture>>> {
  try {
    const scene = await import('../ui/car3d/scene');
    if (!scene.webglOk()) return {};
    return await scene.carPictures(shape, marks, VIEWS, look);
  } catch (e) {
    console.warn('job card pictures:', e);
    return {};
  }
}

export async function renderJobCard(orderId: string): Promise<Blob> {
  const b = await loadOrderBundle(orderId);
  if (!b) throw new Error('not found');
  const lang: Lang = b.order.docLanguage ?? 'en';
  const t = tFor(lang);
  const shape = bodyShapeOf(b.vehicle);
  const marks = orderMarks(b.intake ? b.marks.filter((m) => m.inspectionId === b.intake!.id) : []);
  const words = (m: DamageMark) => ({ part: t(partLabelKey(partOfMark(shape, m))), kind: t(`damage.type.${m.type}`) });
  const [shots, photos] = await Promise.all([
    // In the car's own colour, with its own number (v1.38), as on the screen.
    pictures(shape, marks, { paint: paintOf(b.vehicle?.color), plate: b.vehicle?.plate }),
    Promise.all(
      marks.map(async (m) =>
        (
          await Promise.all(
            markPhotos(m).map(async (id) => {
              const blob = await cardBlob(id).catch(() => undefined);
              return blob ? blobToDataUrl(blob) : undefined;
            }),
          )
        ).filter((u): u is string => !!u),
      ),
    ),
  ]);
  const car = b.vehicle;
  const carName = [car.make, car.model, car.year].filter(Boolean).join(' ');
  const km = mileageOfJob(b.order, [b.intake, b.handover].filter((x): x is NonNullable<typeof x> => !!x));
  const customer = b.customer.type === 'company' && b.customer.companyName ? b.customer.companyName : b.customer.name || '—';
  const parts = new Set(marks.map((m) => partOfMark(shape, m)));
  const anyShot = VIEWS.some((v) => shots[v]);
  const full = 526;
  /** A view in its box: the picture as large as the box lets it, its name under it. */
  const shot = (v: CarShot, w: number, h: number) => {
    const pic = shots[v];
    if (!pic) return null;
    const k = Math.min(w / pic.w, h / pic.h);
    return (
      <View key={v} style={{ width: w, alignItems: 'center' }} wrap={false}>
        <View style={{ width: w, height: h, alignItems: 'center', justifyContent: 'center' }}>
          <Image src={pic.url} style={{ width: pic.w * k, height: pic.h * k }} />
        </View>
        <Text style={s.caption}>{t(`pdf.jobCard.views.${v}`)}</Text>
      </View>
    );
  };
  const withPhotos = photos.some((p) => p.length);
  return renderDoc((fam) => (
    <Document title={`Job card ${b.order.number}`}>
      <Page size="A4" style={[s.page, { fontFamily: fam }]}>
        <GarageHeader s={b.settings} />
        <TitleBar en="JOB CARD" ar={AR.title} />
        <View style={[s.between, { marginTop: 6 }]}>
          <Text>{b.settings.trn ? `TRN: ${b.settings.trn}` : ''}</Text>
          <Text>
            {t('pdf.jobCard.arrived')}: {formatDate(b.order.arrivedAt ?? b.order.createdAt)} · №{b.order.number}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }} wrap={false}>
          <View style={s.box}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
              <Text style={s.label}>{t('pdf.customer').toUpperCase()}  </Text>
              <Ar size={7.5} color={COLOR.label}>
                {AR.customer}
              </Ar>
            </View>
            <Text style={s.strong}>{customer}</Text>
            {b.customer.phone ? <Text style={s.line}>{formatPhone(b.customer.phone)}</Text> : null}
            {b.customer.trn ? <Text style={s.line}>TRN: {b.customer.trn}</Text> : null}
          </View>
          <View style={s.box}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
              <Text style={s.label}>{t('pdf.vehicle').toUpperCase()}  </Text>
              <Ar size={7.5} color={COLOR.label}>
                {AR.vehicle}
              </Ar>
            </View>
            <Text style={s.strong}>{carName || '—'}</Text>
            <Text style={s.line}>
              {formatPlate(car.plate, lang) || '—'}
              {car.vin ? `   VIN: ${car.vin}` : ''}
            </Text>
            <Text style={s.line}>
              {t('pdf.jobCard.body')}: {t(`vehicle.bodyTypes.${shape}`)}
              {car.color ? ` · ${t('pdf.jobCard.colour')}: ${car.color}` : ''}
              {km !== undefined ? ` · ${t('pdf.jobCard.mileage')}: ${km.toLocaleString('en-US')} ${t('unit.km')}` : ''}
            </Text>
          </View>
        </View>

        {anyShot && (
          <View style={s.section}>
            <BlockLabel en={t('pdf.jobCard.condition').toUpperCase()} ar={AR.condition} />
            <View style={s.views}>
              {shot('front3', (full - 12) / 2, 150)}
              {shot('rear3', (full - 12) / 2, 150)}
              {shot('left', (full - 12) / 2, 92)}
              {shot('right', (full - 12) / 2, 92)}
              {shot('front', (full - 24) / 3, 96)}
              {shot('rear', (full - 24) / 3, 96)}
              {shot('top', (full - 24) / 3, 96)}
            </View>
          </View>
        )}

        {/* With the car's pictures, the damage starts its own page: its table and its photos together. */}
        <View style={s.section} minPresenceAhead={90} break={anyShot}>
          <BlockLabel en={t('pdf.jobCard.damage').toUpperCase()} ar={AR.damage} />
          {marks.length ? (
            <>
              <Text style={{ fontSize: 9, marginBottom: 4 }}>{t('pdf.jobCard.count', { n: marks.length, p: parts.size })}</Text>
              <View style={[s.row, { borderColor: COLOR.boxRule, paddingVertical: 0 }]} minPresenceAhead={40}>
                <Text style={[s.th, { width: 34 }]}>{t('pdf.jobCard.no')}</Text>
                <Text style={[s.th, { flex: 1 }]}>{t('pdf.jobCard.part')}</Text>
                <Text style={[s.th, { width: 130 }]}>{t('pdf.jobCard.defect')}</Text>
                {withPhotos && <Text style={[s.th, { width: 84, textAlign: 'right' }]}>{t('pdf.jobCard.photo')}</Text>}
              </View>
              {marks.map((m, i) => {
                const w = words(m);
                const first = photos[i][0];
                return (
                  <View key={m.id} style={s.row} wrap={false}>
                    <View style={{ width: 34 }}>
                      <Dot n={i + 1} type={m.type} size={16} />
                    </View>
                    <Text style={{ flex: 1, fontSize: 10, fontWeight: 'bold', color: COLOR.strong }}>{w.part}</Text>
                    <View style={{ width: 130, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <View style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: DAMAGE_COLORS[m.type] }} />
                      <Text style={{ fontSize: 9.5 }}>{w.kind}</Text>
                    </View>
                    {withPhotos && (
                      <View style={{ width: 84, alignItems: 'flex-end' }}>
                        {first ? <Image src={first} style={{ width: 72, height: 54, objectFit: 'cover', borderRadius: 2 }} /> : <Text style={{ color: COLOR.label }}>—</Text>}
                      </View>
                    )}
                  </View>
                );
              })}
            </>
          ) : (
            <Text style={{ fontSize: 10 }}>{t('pdf.jobCard.none')}</Text>
          )}
          <Text style={{ fontSize: 8, color: COLOR.label, marginTop: 6 }}>{t('pdf.jobCard.statement')}</Text>
        </View>

        {withPhotos && (
          <View style={s.section}>
            <BlockLabel en={t('pdf.jobCard.photos').toUpperCase()} ar={AR.photos} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 }}>
              {marks.flatMap((m, i) =>
                photos[i].map((src, k) => {
                  const w = words(m);
                  return (
                    <View key={`${m.id}${k}`} style={{ width: (full - 10) / 2 }} wrap={false}>
                      <Image src={src} style={{ width: (full - 10) / 2, height: ((full - 10) / 2) * 0.75, objectFit: 'cover', borderRadius: 3 }} />
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 }}>
                        <Dot n={i + 1} type={m.type} size={13} />
                        <Text style={{ fontSize: 9.5, fontWeight: 'bold', color: COLOR.strong }}>{w.part}</Text>
                        <Text style={{ fontSize: 9.5 }}>— {w.kind.toLowerCase()}</Text>
                        {photos[i].length > 1 ? <Text style={{ fontSize: 8, color: COLOR.label }}>({k + 1}/{photos[i].length})</Text> : null}
                      </View>
                    </View>
                  );
                }),
              )}
            </View>
          </View>
        )}

        <Signatures company={b.settings.name} customer={customer} />
        <GarageFooter s={b.settings} />
        <View style={s.footer} fixed>
          <Text>
            Job card · №{b.order.number} · {carName} {formatPlate(car.plate, lang)}
          </Text>
          <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
        </View>
      </Page>
    </Document>
  ));
}
