import { ActionIcon, Button, Loader, SegmentedControl, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconCameraPlus, IconCarCrash, IconCheck, IconChevronDown, IconCopy, IconFileTypePdf, IconLock, IconTrash, IconX } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { db } from '../../db/db';
import { BODY_SHAPES, bodyShapeOf, damagedParts, orderMarks, partLabelKey, partOfMark, partsOf, type BodyShape } from '../../domain/carBody';
import { PAINT_KEYS, PAINTS, type PaintKey } from '../../domain/carColor';
import { formatPlate } from '../../domain/plates';
import type { DamageMark, DamageType, DamageView, Inspection, Order, Vehicle } from '../../domain/types';
import { tFor } from '../../i18n';
import { AppError } from '../../services/errors';
import { carPaint, colorFromCoverLater, setCarColor } from '../../services/carPhoto';
import { updateVehicle } from '../../services/customers';
import { jobCardPdf, openPdf, viewPdf } from '../../services/documents';
import { addDamageMark, addMarkPhoto, getOrCreateInspection, markPhotos, restoreDamageMark, restoreMarkPhoto, setMarkPart, takeDamageMark, takeMarkPhoto, updateDamageMark } from '../../services/inspections';
import { Car3D, type Car3DHandle, type CarTap, type CarView } from '../../ui/Car3D';
import { copyText } from '../../ui/clipboard';
import { haptic } from '../../ui/haptics';
import { MediaImage, undoToast } from '../../ui/components';
import { DAMAGE_COLORS, DamageDiagram } from '../../ui/DamageDiagram';
import { useHistoryLayer, useLockScroll } from '../../ui/historyLayer';
import { useAction, useLang, usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { PhotoViewer } from '../../ui/PhotoViewer';
import { usePhotoPick } from '../../ui/photoPick';
import { PaperFace } from './CarCover';

/*
 * The job card (v0.17.3; v1.31 — the owner: «при нажатии на Job card она должна раскрываться на полный экран, отделять
 * части деталей авто чётко, и при отметке к какой-либо части авто приложение должно понимать это и вписывать в Job
 * card… добавь кнопку PDF Job card для клиента»): the whole screen — the car in 3D as its body is (a sedan, an SUV, a
 * pickup… — the car's type; a pill over the car changes it), turned by the finger or straight to a side; a tap where it
 * is damaged puts a numbered point on the part under the finger, and the card writes it: «Капот — вмятина». The point's
 * kind in one tap, its part chosen again if the car guessed wrong, its photos (sharp, as many as needed) with the camera
 * (a hold: from the phone's photos); taken off with «Отменить». The points are the check-in act's damage marks (the act
 * is made on the first point): its PDF shows them as they are; a signed act's card is only looked at. «PDF» — the job
 * card for the customer (pdf/jobCard.tsx): the car from its sides with the points, each part and its damage, the photos.
 */

const VIEWS: CarView[] = ['3d', 'top', 'left', 'right', 'front', 'rear'];

const TYPES: DamageType[] = ['scratch', 'dent', 'chip', 'crack', 'rust', 'other'];

interface Card {
  order?: Order;
  vehicle?: Vehicle;
  insp?: Inspection;
  marks: DamageMark[];
}

/** The check-in act's points (none yet — no act: opening the card writes nothing), with the car they are on. */
async function jobCardOf(orderId: string): Promise<Card> {
  const order = await db.orders.get(orderId);
  const vehicle = order ? await db.vehicles.get(order.vehicleId) : undefined;
  const insp = await db.inspections.where('orderId').equals(orderId).filter((i) => i.kind === 'intake').first();
  const marks = insp ? orderMarks(await db.damageMarks.where('inspectionId').equals(insp.id).toArray()) : [];
  return { order, vehicle, insp, marks };
}

/** «Капот — вмятина»: what the card writes of a point. */
function useMarkWords(shape: BodyShape) {
  const { t } = useTranslation();
  return (m: DamageMark) => ({ part: t(partLabelKey(partOfMark(shape, m))), kind: t(`damage.type.${m.type}`) });
}

/** A point's photos: each a tile (a tap — the photos at full size, with «Убрать фото»), and one more by the camera. */
function MarkPhotos({ mark, n, words, locked }: { mark: DamageMark; n: number; words: { part: string; kind: string }; locked: boolean }) {
  const { t } = useTranslation();
  const { run } = useAction();
  const [busy, setBusy] = useState(0);
  const [viewing, setViewing] = useState<number | null>(null);
  const photos = markPhotos(mark);
  const pick = usePhotoPick(
    (files) => {
      setBusy((b) => b + files.length);
      for (const file of files)
        void run(() => addMarkPhoto(mark.id, file)).finally(() => setBusy((b) => b - 1));
    },
    { multiple: true },
  );
  const takeOff = (id: string) =>
    void run(async () => {
      const gone = await takeMarkPhoto(mark.id, id);
      if (!gone) return;
      if (photos.length <= 1) setViewing(null);
      else setViewing((i) => (i === null ? null : Math.min(i, photos.length - 2)));
      undoToast(t('jobCard.photoRemoved'), t('common.undo'), () => void run(() => restoreMarkPhoto(mark.id, id, gone.index)));
    });
  return (
    <div className="jc-photos">
      {photos.map((id, i) => (
        <button key={id} type="button" className="action-tile strip-tile jc-photo" aria-label={`${t('damage.closeup')} ${i + 1}`} onClick={() => setViewing(i)}>
          <MediaImage id={id} h="100%" w="100%" radius="0" />
        </button>
      ))}
      {Array.from({ length: busy }, (_, i) => (
        <div key={`busy${i}`} className="action-tile strip-tile jc-photo" data-busy aria-label={t('jobCard.saving')}>
          <Loader size="sm" color="gray" />
        </div>
      ))}
      {!locked && (
        <button type="button" className="action-tile strip-tile" data-empty="true" aria-label={t('damage.closeup')} {...pick.handlers} onClick={() => !pick.consumeClick() && pick.camera()}>
          <IconCameraPlus size={24} stroke={1.7} aria-hidden />
          <span>{t('jobCard.photo')}</span>
        </button>
      )}
      {pick.inputs}
      {viewing !== null && photos[viewing] && (
        <PhotoViewer
          items={photos.map((id) => ({ id, title: `${n} · ${words.part} — ${words.kind.toLowerCase()}` }))}
          index={viewing}
          onIndex={setViewing}
          onClose={() => setViewing(null)}
          actions={
            locked
              ? undefined
              : (it) => (
                  <Button radius="xl" size="md" variant="white" color="red" leftSection={<IconTrash size={18} />} onClick={() => takeOff(it.id)}>
                    {t('jobCard.removePhoto')}
                  </Button>
                )
          }
        />
      )}
    </div>
  );
}

/** The point picked: its number and part (another part — a tap), its kind as chips, its photos, off the card. */
function MarkEditor({ mark, n, shape, locked, onGone }: { mark: DamageMark; n: number; shape: BodyShape; locked: boolean; onGone: () => void }) {
  const { t } = useTranslation();
  const { run } = useAction();
  const [choosing, setChoosing] = useState(false);
  const words = useMarkWords(shape)(mark);
  const part = partOfMark(shape, mark);
  const parts = useMemo(() => partsOf(shape), [shape]);
  return (
    <div className="jc-mark rise-enter" data-mark={mark.id}>
      <div className="jc-mark-head">
        <span className="jc-dot" style={{ background: DAMAGE_COLORS[mark.type] }}>
          {n}
        </span>
        <div className="jc-mark-name">
          <div className="jc-part" data-part={part}>
            {words.part}
          </div>
          <div className="jc-kind">{words.kind}</div>
        </div>
        {!locked && (
          <button type="button" className="jc-other" data-open={choosing || undefined} onClick={() => setChoosing((v) => !v)}>
            {t('jobCard.otherPart')}
            <IconChevronDown size={16} stroke={2.2} aria-hidden />
          </button>
        )}
      </div>
      {choosing && !locked && (
        <div className="chip-row wrap jc-parts fade-enter" aria-label={t('jobCard.part')}>
          {parts.map((k) => (
            <button
              key={k}
              type="button"
              className="chip"
              data-active={k === part}
              onClick={() => {
                setChoosing(false);
                if (k !== part) void run(() => setMarkPart(mark.id, k));
              }}
            >
              {t(partLabelKey(k))}
            </button>
          ))}
        </div>
      )}
      {!locked && (
        <div className="chip-row wrap" aria-label={t('damage.mark')}>
          {TYPES.map((d) => (
            <button key={d} type="button" className="chip" data-active={mark.type === d} onClick={() => void run(() => updateDamageMark(mark.id, { type: d }))}>
              {t(`damage.type.${d}`)}
            </button>
          ))}
        </div>
      )}
      <div className="jc-mark-foot">
        <MarkPhotos mark={mark} n={n} words={words} locked={locked} />
        {!locked && (
          <ActionIcon
            size={44}
            radius="xl"
            variant="light"
            color="red"
            className="jc-remove"
            aria-label={t('common.delete')}
            onClick={() =>
              void run(async () => {
                const gone = await takeDamageMark(mark.id);
                onGone();
                if (gone) undoToast(t('jobCard.removed'), t('common.undo'), () => void run(() => restoreDamageMark(gone)));
              })
            }
          >
            <IconTrash size={20} />
          </ActionIcon>
        )}
      </div>
    </div>
  );
}

/** A paint's little round (its colour is the data — the car's paint, not a colour of the app). */
function Swatch({ paint }: { paint?: PaintKey }) {
  return <span className="jc-swatch" style={paint ? { background: PAINTS[paint].hex } : undefined} data-none={!paint || undefined} aria-hidden />;
}

/**
 * The car's body and colour over the 3D car (v1.31; the colour v1.38): two pills — their names; a tap — all to choose from
 * under them. The colour chosen here (or seen by the AI on the car's photo) is the 3D car's and its PDF's; «Отменить» gets the
 * words it had back.
 */
function LookPills({ shape, vehicle }: { shape: BodyShape; vehicle?: Vehicle }) {
  const { t } = useTranslation();
  const { run } = useAction();
  const [open, setOpen] = useState<'body' | 'color' | null>(null);
  const vehicleId = vehicle?.id;
  const paint = carPaint(vehicle);
  // A colour the palette does not know (a wrap, two colours): its words as they are, the car the app's grey.
  const colorName = paint ? t(`carColor.${paint}`) : vehicle?.color?.trim() || t('jobCard.color');
  const toggle = (what: 'body' | 'color') => setOpen((v) => (v === what ? null : what));
  const pickColor = (key: PaintKey) => {
    setOpen(null);
    if (!vehicleId || key === paint) return;
    void run(async () => {
      const was = await setCarColor(vehicleId, key);
      undoToast(t('jobCard.colorSet', { color: t(`carColor.${key}`) }), t('common.undo'), () => void run(() => setCarColor(vehicleId, { was })));
    });
  };
  return (
    <div className="jc-body-pick" data-open={open || undefined}>
      <div className="jc-look-pills">
        <button type="button" className="jc-body-pill glass" aria-expanded={open === 'body'} aria-label={`${t('jobCard.body')}: ${t(`vehicle.bodyTypes.${shape}`)}`} disabled={!vehicleId} onClick={() => toggle('body')}>
          {t(`vehicle.bodyTypes.${shape}`)}
          <IconChevronDown size={15} stroke={2.2} aria-hidden />
        </button>
        <button type="button" className="jc-body-pill jc-color-pill glass" data-color={paint} aria-expanded={open === 'color'} aria-label={`${t('jobCard.color')}: ${colorName}`} disabled={!vehicleId} onClick={() => toggle('color')}>
          <Swatch paint={paint} />
          <span className="jc-color-name">{colorName}</span>
          <IconChevronDown size={15} stroke={2.2} aria-hidden />
        </button>
      </div>
      {open === 'body' && vehicleId && (
        <div className="chip-row jc-bodies fade-row fade-enter" aria-label={t('jobCard.body')}>
          {BODY_SHAPES.map((b) => (
            <button
              key={b}
              type="button"
              className="chip"
              data-active={b === shape}
              onClick={() => {
                setOpen(null);
                if (b !== shape) void run(() => updateVehicle(vehicleId, { type: b }));
              }}
            >
              {t(`vehicle.bodyTypes.${b}`)}
            </button>
          ))}
        </div>
      )}
      {open === 'color' && vehicleId && (
        <div className="chip-row jc-bodies jc-colors fade-row fade-enter" aria-label={t('jobCard.color')}>
          {PAINT_KEYS.map((k) => (
            <button key={k} type="button" className="chip jc-color-chip" data-paint={k} data-active={k === paint} onClick={() => pickColor(k)}>
              <Swatch paint={k} />
              {t(`carColor.${k}`)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The job card on the whole screen (a layer over the job: Back and Escape close it). */
function JobCardScreen({ orderId, card, onClose }: { orderId: string; card: Card; onClose: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const phone = usePhone();
  const { run } = useAction();
  // The side picked above the car ('3d' — three-quarters, or turned by the finger).
  const [view, setView] = useState<CarView>('3d');
  const car = useRef<Car3DHandle>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const locked = !!card.insp?.locked;
  const marks = card.marks;
  const shape = bodyShapeOf(card.vehicle);
  // The car in its own colour, with its own number (v1.38); an unknown colour — asked of the AI off its main photo, not waited for.
  const paint = carPaint(card.vehicle);
  const vehicleId = card.vehicle?.id;
  useEffect(() => {
    if (vehicleId) colorFromCoverLater(vehicleId);
  }, [vehicleId]);
  const words = useMarkWords(shape);
  const mark = marks.find((m) => m.id === picked);
  useLockScroll();
  const release = useHistoryLayer('mgJobCard', onClose);
  const close = () => {
    release();
    onClose();
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  // Escape closes the card — not while a photo or the PDF is open over it (they close first).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('.viewer, .mantine-Modal-content')) return;
      closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // A tap on the car: the point on the part under the finger, then its kind and photos right under it.
  const add = (at: { view: DamageView; x: number; y: number; part?: string }) =>
    void run(async () => {
      const insp = card.insp ?? (await getOrCreateInspection(orderId, 'intake'));
      const m = await addDamageMark(insp.id, { view: at.view, x: at.x, y: at.y, type: 'scratch', ...(at.part ? { part: at.part } : {}) });
      setPicked(m.id);
    });
  const pickMark = (m: DamageMark) => {
    setView(m.view);
    car.current?.face(m);
    setPicked(m.id);
  };
  const pdf = async () => {
    setMaking(true);
    try {
      const made = jobCardPdf(orderId);
      if (!viewPdf(made, t('jobCard.title'))) await openPdf(await made);
      await made;
    } finally {
      setMaking(false);
    }
  };
  // The places alone, one tap (v1.33, the owner: «одной кнопкой скопировать текст мест, где дефект, только мест и всё»): a part a
  // line, each once, in the points' order — no numbers, no kinds; in the job's documents' language, as the PDF for the customer.
  const copyPlaces = () =>
    run(async () => {
      const said = tFor(card.order?.docLanguage ?? 'en');
      const places = damagedParts(shape, marks).map((k) => said(partLabelKey(k)));
      if (!places.length || !(await copyText(places.join('\n')))) throw new AppError('err.copy');
      haptic('light');
      notifications.show({ color: 'green', message: `${t('jobCard.placesCopied')}: ${places.join(', ')}`, icon: <IconCheck size={18} stroke={2.6} /> });
    });
  // Without 3D (no WebGL): the drawings, a side at a time.
  const flat: DamageView = view === '3d' ? 'top' : view;
  const carName = [card.vehicle?.make, card.vehicle?.model].filter(Boolean).join(' ');
  const plate = card.vehicle ? formatPlate(card.vehicle.plate, lang) : '';
  return createPortal(
    <div className="jc-full" role="dialog" aria-modal="true" aria-label={t('jobCard.title')} data-phone={phone || undefined}>
      <header className="jc-top">
        <ActionIcon size={40} radius="xl" variant="subtle" color="gray" className="jc-close" aria-label={t('common.close')} onClick={close} data-sheet-close>
          <IconX size={22} stroke={2} />
        </ActionIcon>
        <div className="jc-title">
          <div className="jc-title-main">{t('jobCard.title')}</div>
          <div className="jc-title-sub">{[card.order ? `№${card.order.number}` : '', carName, plate].filter(Boolean).join(' · ')}</div>
        </div>
        <Button size="sm" radius="xl" variant="default" className="jc-pdf" leftSection={<IconFileTypePdf size={18} stroke={1.8} />} loading={making} onClick={() => void run(pdf)}>
          {phone ? 'PDF' : t('jobCard.pdf')}
        </Button>
      </header>
      <div className="jc-main">
        <div className="jc-stage">
          <Car3D
            ref={car}
            shape={shape}
            paint={paint}
            plate={card.vehicle?.plate}
            marks={marks}
            picked={picked}
            locked={locked}
            onAdd={(at: CarTap) => add(at)}
            onPick={(id) => setPicked(id)}
            onTurn={() => setView('3d')}
            fallback={
              <div className="jc-diagram">
                <DamageDiagram view={flat} marks={marks} height={250} onAdd={locked ? undefined : (x, y) => add({ view: flat, x, y })} onSelect={(m) => setPicked(m.id)} />
              </div>
            }
          />
          <LookPills shape={shape} vehicle={card.vehicle} />
          <SegmentedControl
            fullWidth
            size="xs"
            className="jc-views"
            value={view}
            onChange={(v) => {
              setView(v as CarView);
              car.current?.turnTo(v as CarView);
            }}
            data={VIEWS.map((v) => ({ value: v, label: v === '3d' ? t('jobCard.view3d') : t(`damage.view.${v}`) }))}
          />
        </div>
        <div className="jc-panel">
          {locked && (
            // The check-in act is signed: its points are only looked at.
            <Text c="dimmed" ta="center" fz={15} className="jc-signed">
              <IconLock size={15} stroke={2} aria-hidden />
              {t('jobCard.signed')}
            </Text>
          )}
          {mark ? (
            <MarkEditor key={mark.id} mark={mark} n={marks.indexOf(mark) + 1} shape={shape} locked={locked} onGone={() => setPicked(null)} />
          ) : (
            !locked && (
              <Text c="dimmed" ta="center" fz={15} className="jc-hint">
                {/* v1.70 (PC audit Г7): a PC clicks, drags and scrolls — its own words. */}
                {marks.length ? t(phone ? 'jobCard.tapCar' : 'jobCard.tapCarDesk') : t(phone ? 'jobCard.hint' : 'jobCard.hintDesk')}
              </Text>
            )
          )}
          {/* Every point at once (all sides): a tap picks it, its side comes up. */}
          <div className="jc-list-head">
            <span>{t('jobCard.marks')}</span>
            {marks.length > 0 && <span className="count">{marks.length}</span>}
            {marks.length > 0 && (
              <Button size="compact-sm" radius="xl" variant="light" color="gray" className="jc-copy" leftSection={<IconCopy size={16} stroke={2} />} aria-label={t('jobCard.copyPlaces')} onClick={() => void copyPlaces()} data-copy-places>
                {t('common.copy')}
              </Button>
            )}
          </div>
          {marks.length ? (
            <div className="jc-list" role="list" aria-label={t('jobCard.marks')}>
              {marks.map((m, i) => {
                const w = words(m);
                const photo = markPhotos(m)[0];
                return (
                  <button key={m.id} type="button" role="listitem" className="jc-row jc-chip" data-active={m.id === picked || undefined} onClick={() => pickMark(m)}>
                    <span className="jc-dot sm" style={{ background: DAMAGE_COLORS[m.type] }}>
                      {i + 1}
                    </span>
                    <span className="jc-row-words">
                      <span className="jc-row-part">{w.part}</span>
                      <span className="jc-row-kind">
                        {w.kind}
                        {markPhotos(m).length > 1 ? ` · ${markPhotos(m).length} ${t('jobCard.photo').toLowerCase()}` : ''}
                      </span>
                    </span>
                    {photo && (
                      <span className="jc-row-photo">
                        <MediaImage id={photo} h={44} w={44} radius="0" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="jc-empty">{t('jobCard.empty')}</div>
          )}
        </div>
      </div>
      <footer className="jc-foot">
        <Button size="lg" fullWidth={phone} onClick={close}>
          {t('common.done')}
        </Button>
      </footer>
    </div>,
    document.body,
  );
}

/**
 * The job card on the job's card, a chip beside the Mulkiya: "Job card" — with the number of points once there
 * are some. A closed job shows it only when it has points.
 */
export function JobCardChip({ orderId, open }: { orderId: string; open: boolean }) {
  const { t } = useTranslation();
  const card = useScreenLiveQuery(() => jobCardOf(orderId), [orderId]);
  const [shown, setShown] = useState(false);
  const n = card?.marks.length ?? 0;
  if (!card || (!open && !n)) return null;
  return (
    <>
      <button type="button" className="chip vin-chip paper-row" data-empty={!n || undefined} aria-label={t('jobCard.title')} onClick={() => setShown(true)}>
        <PaperFace color="orange" icon={<IconCarCrash size={18} stroke={2} aria-hidden />} label={t('jobCard.title')} value={n > 0 ? n : undefined} />
      </button>
      {shown && <JobCardScreen orderId={orderId} card={card} onClose={() => setShown(false)} />}
    </>
  );
}
