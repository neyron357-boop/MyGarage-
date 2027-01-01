import { ActionIcon, Button, Loader, SegmentedControl, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconCameraPlus, IconCarCrash, IconCheck, IconChevronDown, IconCopy, IconFileTypePdf, IconLock, IconTrash, IconX } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { db } from '../../db/db';
import { BODY_SHAPES, bodyShapeOf, damagedParts, orderMarks, partLabelKey, partOfMark, type BodyShape } from '../../domain/carBody';
import { PAINT_KEYS, PAINTS, type PaintKey } from '../../domain/carColor';
import { marksOnStill } from '../../domain/carStill';
import { nextKind, partsNear } from '../../domain/damage3d';
import { formatPlate } from '../../domain/plates';
import type { DamageMark, DamageType, DamageView, Inspection, Order, Vehicle } from '../../domain/types';
import { tFor } from '../../i18n';
import { AppError } from '../../services/errors';
import { carPaint, colorFromCoverLater, setCarColor } from '../../services/carPhoto';
import { updateVehicle } from '../../services/customers';
import { jobCardPdf, openPdf, viewPdf } from '../../services/documents';
import { addDamageMark, addMarkPhoto, getOrCreateInspection, markPhotos, putMarkBack, restoreDamageMark, restoreMarkPhoto, setMarkPart, takeDamageMark, takeMarkPhoto, updateDamageMark } from '../../services/inspections';
import { Car3D, type Car3DHandle, type CarTap, type CarView } from '../../ui/Car3D';
import { copyText } from '../../ui/clipboard';
import { haptic } from '../../ui/haptics';
import { ListRow, MediaImage, undoToast } from '../../ui/components';
import { DAMAGE_COLORS, DamageDiagram } from '../../ui/DamageDiagram';
import { useHistoryLayer, useLockScroll } from '../../ui/historyLayer';
import { useAction, useLang, usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { PhotoViewer } from '../../ui/PhotoViewer';
import { usePhotoPick } from '../../ui/photoPick';
import { PaperFace } from './CarCover';
import { CarSpot, type SpotAt } from './CarStage';

/*
 * The job card (v0.17.3; v1.31 — the owner: «при нажатии на Job card она должна раскрываться на полный экран, отделять
 * части деталей авто чётко, и при отметке к какой-либо части авто приложение должно понимать это и вписывать в Job
 * card… добавь кнопку PDF Job card для клиента»): the whole screen — the car in 3D as its body is (a sedan, an SUV, a
 * pickup… — the car's type; a pill over the car changes it), turned by the finger or straight to a side; a tap where it
 * is damaged puts a numbered point on the part under the finger, and the card writes it: «Капот — вмятина» — a row of the
 * list (v1.148): its kind, its part if the car guessed wrong, its photos (sharp, as many as needed) with the camera (a hold:
 * from the phone's photos); swiped off with «Отменить». The points are the check-in act's damage marks (the act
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

/** A tap on a thing inside a row is that thing's, not the row's. */
const own = (fn: () => void) => (e: ReactMouseEvent) => {
  e.stopPropagation();
  fn();
};

/**
 * A point's photos at the end of its row (v1.148): its photo as it is — a tap, all of them at full size with «Убрать фото»; none — the
 * camera (a hold — the phone's photos). The picked point with a photo keeps the camera beside it: one more.
 */
function MarkShots({ mark, n, words, locked, picked }: { mark: DamageMark; n: number; words: { part: string; kind: string }; locked: boolean; picked: boolean }) {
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
    <span className="jc-shots" onClick={(e) => e.stopPropagation()}>
      {photos[0] && (
        <button type="button" className="jc-shot" aria-label={`${t('damage.closeup')} · ${photos.length}`} onClick={() => setViewing(0)}>
          <MediaImage id={photos[0]} h={44} w={44} radius="0" />
          {photos.length > 1 && <span className="jc-shot-n tnum">{photos.length}</span>}
        </button>
      )}
      {!locked && (busy > 0 || !photos.length || picked) && (
        <button type="button" className="jc-cam" data-ink={(picked && !photos.length) || undefined} data-busy={busy > 0 || undefined} aria-busy={busy > 0 || undefined} aria-label={t(busy > 0 ? 'jobCard.saving' : 'damage.closeup')} {...pick.handlers} onClick={() => !pick.consumeClick() && pick.camera()}>
          {busy > 0 ? <Loader size={18} color="currentColor" /> : <IconCameraPlus size={22} stroke={1.8} aria-hidden />}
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
    </span>
  );
}

/**
 * A point is a row (v1.148, the owner's №21 option 4 «Одной строкой»: «карточки нет вовсе. Точка — это строка списка: деталь, вид,
 * камера. Убрать точку — смахнуть строку»): its number, its part (the picked row's name — a tap, another part: the neighbours first), its
 * kind (a tap — the six), its photo or the camera. Swiped to the left (a PC: the button under the mouse) it is off, with «Отменить».
 */
function MarkRow({ mark, n, shape, locked, picked, onPick, onKind, onMoved, onGone }: { mark: DamageMark; n: number; shape: BodyShape; locked: boolean; picked: boolean; onPick: () => void; onKind: (kind: DamageType) => void; onMoved: (at: DamageMark) => void; onGone: () => void }) {
  const { t } = useTranslation();
  const { run } = useAction();
  const phone = usePhone();
  const row = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<'part' | 'kind' | null>(null);
  const shown = picked && !locked ? open : null;
  const words = useMarkWords(shape)(mark);
  const part = partOfMark(shape, mark);
  const parts = useMemo(() => (shown === 'part' ? partsNear(shape, mark) : []), [shown === 'part', shape, mark.view, mark.x, mark.y, mark.part]);
  // The row picked — on the car, or put just now — and what it opened is on the screen.
  useEffect(() => {
    if (picked) row.current?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    else setOpen(null);
  }, [picked, shown]);
  const toggle = (what: 'part' | 'kind') => {
    if (!picked) onPick();
    setOpen((v) => (picked && v === what ? null : what));
  };
  const toPart = (k: string) => {
    setOpen(null);
    if (k === part) return;
    void run(async () => {
      const was = await setMarkPart(mark.id, k, shape);
      const now = await db.damageMarks.get(mark.id);
      if (!was || !now) return;
      onMoved(now);
      undoToast(`${n} · ${t(partLabelKey(k))}`, t('common.undo'), () => void run(async () => (await putMarkBack(mark.id, was), onMoved({ ...now, ...was }))));
    });
  };
  const remove = () =>
    void run(async () => {
      const gone = await takeDamageMark(mark.id);
      onGone();
      if (gone) undoToast(t('jobCard.removed'), t('common.undo'), () => void run(() => restoreDamageMark(gone)));
    });
  return (
    <div ref={row} className="jc-row" data-mark={mark.id} data-active={picked || undefined} role="listitem">
      <ListRow
        left={
          <span className="jc-dot" style={{ background: DAMAGE_COLORS[mark.type] }}>
            {n}
          </span>
        }
        title={
          locked || !picked ? (
            <span className="jc-part" data-part={part}>
              {words.part}
            </span>
          ) : (
            <button type="button" className="jc-part" data-part={part} aria-expanded={shown === 'part'} aria-label={`${t('jobCard.part')}: ${words.part}`} onClick={own(() => toggle('part'))}>
              {words.part}
            </button>
          )
        }
        subtitle={
          locked ? (
            words.kind
          ) : (
            <button type="button" className="jc-kind" aria-expanded={shown === 'kind'} aria-label={`${t('damage.mark')}: ${words.kind}`} onClick={own(() => toggle('kind'))}>
              {words.kind}
              <IconChevronDown size={16} stroke={2.2} aria-hidden />
            </button>
          )
        }
        right={<MarkShots mark={mark} n={n} words={words} locked={locked} picked={picked} />}
        onClick={onPick}
        trailing={locked ? undefined : { label: t('common.delete'), icon: IconTrash, color: 'red', onCommit: remove, full: phone }}
        below={
          shown && (
            <div className="chip-row wrap jc-choose fade-enter" data-choose={shown} aria-label={t(shown === 'part' ? 'jobCard.part' : 'damage.mark')} onClick={(e) => e.stopPropagation()}>
              {shown === 'part'
                ? parts.map((k) => (
                    <button key={k} type="button" className="chip" data-active={k === part} onClick={() => toPart(k)}>
                      {t(partLabelKey(k))}
                    </button>
                  ))
                : TYPES.map((d) => (
                    <button key={d} type="button" className="chip" data-active={mark.type === d} onClick={() => (setOpen(null), onKind(d))}>
                      {t(`damage.type.${d}`)}
                    </button>
                  ))}
            </div>
          )
        }
      />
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
  // The kind chosen last on this card: the next point comes with it (v1.148).
  const [kind, setKind] = useState<DamageType>();
  const next = nextKind(marks, kind);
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
  // A tap on the car: the point on the part under the finger, of the kind chosen last — its row under the car.
  const add = (at: { view: DamageView; x: number; y: number; part?: string }) =>
    void run(async () => {
      const insp = card.insp ?? (await getOrCreateInspection(orderId, 'intake'));
      const m = await addDamageMark(insp.id, { view: at.view, x: at.x, y: at.y, type: next, ...(at.part ? { part: at.part } : {}) });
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
  // (v1.154.1: on a phone the plate first — «Скопировать места» and «PDF» beside leave the line no room for its end)
  const number = card.order ? `№${card.order.number}` : '';
  return createPortal(
    <div className="jc-full" role="dialog" aria-modal="true" aria-label={t('jobCard.title')} data-phone={phone || undefined}>
      <header className="jc-top">
        <ActionIcon size={40} radius="xl" variant="subtle" color="gray" className="jc-close" aria-label={t('common.close')} onClick={close} data-sheet-close>
          <IconX size={22} stroke={2} />
        </ActionIcon>
        <div className="jc-title">
          <div className="jc-title-main">{t('jobCard.title')}</div>
          <div className="jc-title-sub">{(phone ? [plate, carName, number] : [number, carName, plate]).filter(Boolean).join(' · ')}</div>
        </div>
        {marks.length > 0 && (
          <ActionIcon size={40} radius="xl" variant="subtle" color="gray" className="jc-copy" aria-label={t('jobCard.copyPlaces')} onClick={() => void copyPlaces()} data-copy-places>
            <IconCopy size={20} stroke={1.9} />
          </ActionIcon>
        )}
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
          {/* Every point at once (all sides): a tap picks it, its side comes up. The last row says what the next one will be. */}
          <div className="jc-list" role="list" aria-label={t('jobCard.marks')}>
            {marks.map((m, i) => (
              <MarkRow
                key={m.id}
                mark={m}
                n={i + 1}
                shape={shape}
                locked={locked}
                picked={m.id === picked}
                onPick={() => pickMark(m)}
                onKind={(d) => {
                  setKind(d);
                  if (d !== m.type) void run(() => updateDamageMark(m.id, { type: d }));
                }}
                onMoved={(at) => {
                  setView(at.view);
                  car.current?.face(at);
                }}
                onGone={() => setPicked((p) => (p === m.id ? null : p))}
              />
            ))}
            {!locked ? (
              <div className="jc-next" role="listitem" data-next={next}>
                <span className="jc-dot">{marks.length + 1}</span>
                <span>
                  {/* v1.70 (PC audit Г7): a PC clicks — its own word. */}
                  <span className="jc-next-do">{t(phone ? 'jobCard.next' : 'jobCard.nextDesk')}</span>
                  <span className="jc-next-kind">{marks.length ? t('jobCard.same', { kind: t(`damage.type.${next}`).toLowerCase() }) : t(`damage.type.${next}`)}</span>
                </span>
              </div>
            ) : (
              !marks.length && <div className="jc-empty">{t('jobCard.empty')}</div>
            )}
          </div>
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
 * The job card on the job's card, a row beside the Mulkiya: "Job card" — with the number of points once there are some. On the
 * «Машина» tab (`spot`, v1.148) — «Кузов» on the car itself: the points of the side seen are where they are, with a photo of one.
 * A closed job shows it only when it has points.
 */
export function JobCardChip({ orderId, open, spot }: { orderId: string; open: boolean; spot?: SpotAt }) {
  const { t } = useTranslation();
  const card = useScreenLiveQuery(() => jobCardOf(orderId), [orderId]);
  const [shown, setShown] = useState(false);
  const n = card?.marks.length ?? 0;
  const seen = useMemo(() => (spot && card ? marksOnStill(bodyShapeOf(card.vehicle), card.marks) : []), [!!spot, card]);
  if (!card || (!open && !n)) return null;
  const button = { 'data-empty': !n || undefined, 'aria-label': t('jobCard.title'), onClick: () => setShown(true) };
  // The one with a photo (where it has room), else the nearest to its mark (the picture's left foot) — the line goes to it.
  const shot = seen.find((s) => markPhotos(s.mark)[0] && spot?.clear(s.at));
  const main = shot ?? [...seen].sort((a, b) => a.at.x - a.at.y - (b.at.x - b.at.y))[0];
  return (
    <>
      {spot ? (
        <>
          {seen.map((s) => (
            <span key={s.mark.id} className="car-spot-hurt" style={{ ...spot.on(s.at), background: DAMAGE_COLORS[s.mark.type] }} data-hurt={s.mark.id} aria-hidden />
          ))}
          <CarSpot
            spot={main ? { ...spot, at: main.at } : spot}
            button={button}
            icon={IconCarCrash}
            label={n ? `${t('jobCard.body')} · ${n}` : t('jobCard.body')}
            done={n > 0}
            photo={shot ? <MediaImage id={markPhotos(shot.mark)[0]} h="100%" w="100%" radius="0" /> : undefined}
            bare={!!main}
          />
        </>
      ) : (
        <button type="button" className="chip vin-chip paper-row" {...button}>
          <PaperFace color="orange" icon={<IconCarCrash size={18} stroke={2} aria-hidden />} label={t('jobCard.title')} value={n > 0 ? n : undefined} />
        </button>
      )}
      {shown && <JobCardScreen orderId={orderId} card={card} onClose={() => setShown(false)} />}
    </>
  );
}
