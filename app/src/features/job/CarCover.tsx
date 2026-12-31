import { ActionIcon, Button, Group, Modal, Stack } from '@mantine/core';
import { useAiWorking } from '../ai/Ai';
import { IconCamera, IconCameraPlus, IconCar, IconChevronRight, IconId, IconPhoto, IconScan, IconTrash } from '@tabler/icons-react';
import { useRef, useState, type ReactNode } from 'react';
import { db } from '../../db/db';
import { useTranslation } from 'react-i18next';
import { carOwned, coverIndex, coverOf, visitCovers, MULKIYA_SIDES, mulkiyaOf, removeCarPhoto, restoreCarPhoto, rotateCarPhoto, setCover, setMulkiya, setVinPhoto, vinPhotoOf, type CarSlot, type MulkiyaSide, type Visit } from '../../services/cover';
import { carPhotoLater } from '../../services/carPhoto';
import { MediaImage, undoToast } from '../../ui/components';
import { StockCar, stockCarSrc } from '../../ui/StockCar';
import { LazySheet } from '../../ui/lazy';
import { AheadPill } from '../../ui/DateFields';
import { dubaiDate, formatDate } from '../../domain/dates';
import { expiryState } from '../../domain/mulkiya';
import { hasPlate } from '../../domain/plates';
import { forgetMulkiyaName, readMulkiya, setMulkiyaExpiry } from '../../services/mulkiya';
import { batched, useBatched } from '../../ui/batched';
import { useAction, usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { PhotoViewer } from '../../ui/PhotoViewer';
import { usePhotoPick } from '../../ui/photoPick';
import { CarSpot, type SpotAt } from './CarStage';
import { readPlateOff } from './PlateRead';
import { readVin, TypeVinButton, useVinState, VinButton, VinCheckSheet, VinTypeIn } from './VinRead';

/**
 * design/calm (the owner's calibration «VIN и Mulkiya — строками как в Настройках»): a paper of the car as a row of the
 * iPhone's Settings — its square of colour with its symbol (the photo itself once there is one), its name, what it says in
 * grey, a chevron. The row is the button the chip was: a tap and a hold do what they did.
 */
export function PaperFace({ color, icon, photo, label, value, due }: { color: string; icon: ReactNode; photo?: ReactNode; label: ReactNode; value?: ReactNode; /** The value is a date running out: orange within a month, red when past. */ due?: string }) {
  return (
    <>
      {photo ? (
        <span className="paper-square" data-photo>
          {photo}
        </span>
      ) : (
        <span className="paper-square" style={{ '--c': `var(--mantine-color-${color}-6)` } as React.CSSProperties}>
          {icon}
        </span>
      )}
      <span className="paper-label">{label}</span>
      {value != null && value !== false && value !== '' && (
        <span className="paper-value tnum" data-due={due}>
          {value}
        </span>
      )}
      <IconChevronRight size={18} stroke={2.2} className="paper-chev" aria-hidden />
    </>
  );
}

/**
 * In the photo's full-screen view: take it again, choose another one from the phone's photos, or take a wrong
 * one off (the car's own photo; a check-in act's photo stays as the act has it). `first` — the car has none yet: take it.
 */
function ReplaceButtons({ camera, gallery, onDelete, first }: { camera: () => void; gallery: () => void; onDelete?: () => void; first?: boolean }): ReactNode {
  const { t } = useTranslation();
  return (
    <Group gap="sm" justify="center" wrap="nowrap">
      <Button radius="xl" size="md" variant="white" color="dark" leftSection={<IconCamera size={18} />} onClick={camera}>
        {t(first ? 'job.takePhoto' : 'job.retakePhoto')}
      </Button>
      <Button radius="xl" size="md" variant="white" color="dark" leftSection={<IconPhoto size={18} />} onClick={gallery}>
        {t('job.fromPhotos')}
      </Button>
      {onDelete && (
        <ActionIcon size={44} radius="xl" variant="white" color="red" aria-label={t('common.delete')} onClick={onDelete}>
          <IconTrash size={20} />
        </ActionIcon>
      )}
    </Group>
  );
}

/**
 * The full-screen view's two edits of a car's photo: turn it (a quarter to the left — the turned copy takes its
 * place) and take it off (with Undo).
 */
function useCarPhotoEdits(vehicleId: string, visit?: string) {
  const { t } = useTranslation();
  const { run } = useAction();
  return {
    rotate: async (slot: CarSlot, mediaId: string) => {
      if (!(await run(() => rotateCarPhoto(vehicleId, slot, mediaId, -90, visit)))) throw new Error('not turned');
    },
    remove: (mediaId: string) =>
      run(async () => {
        const removed = await removeCarPhoto(mediaId);
        undoToast(t('photos.removed'), t('common.undo'), () => void restoreCarPhoto(removed));
      }),
  };
}

/**
 * The car's main photo across the top of the job's card. Without one, a tap on the tile opens the camera
 * (one shot becomes the car's photo) and a long press the phone's photos; with one, a tap shows it full
 * screen (retake it or choose another), a long press chooses another from the photos. Without one, its model's
 * reference photo (v1.23, domain/stockCars.ts) in the photo's place: a tap shows it full screen too (v1.115, the owner's note №129:
 * «не могу открыть на полный экран пример фото авто, нажимаю — открывается камера»), the camera is the button in its corner.
 * v1.107: the photo is this visit's — taken here, the car's other jobs keep theirs.
 */
export function CarCover({ order, make, model, hideEmpty, thumb }: { order: Visit; make: string; model: string; hideEmpty?: boolean; /** design/calm (the owner's calibration): an 88×60 photo at the start of the car's row, not a band across the card. */ thumb?: boolean }) {
  const { t } = useTranslation();
  const { run } = useAction();
  const vehicleId = order.vehicleId;
  // The photo, and whether it is the car's own (one taken from a check-in act is not taken off here).
  const cover = useScreenLiveQuery(async () => {
    const id = await coverOf(vehicleId, order);
    return { id, own: !!id && (await carOwned([id])).has(id) };
  }, [vehicleId, order.id, order.arrivedAt]);
  const [viewing, setViewing] = useState(false);
  // A car with no make or model yet: the AI looks at the photo (v0.89, services/carPhoto.ts — once, a small picture).
  const pick = usePhotoPick(([file]) =>
    void run(async () => {
      const cover = await setCover(vehicleId, file, order.id);
      // (v1.38: its colour too, for the job card's 3D car.)
      carPhotoLater(vehicleId, file, cover.id);
      // v1.115 (№130): a car taken in without a plate — its plate off this photo, as «Новый заказ» reads it.
      // (Taken from the photo's full screen: that closes — the plate opens on the job, not behind the photo.)
      const car = await db.vehicles.get(vehicleId);
      if (!car || hasPlate(car.plate)) return;
      setViewing(false);
      readPlateOff(order, { id: cover.id, file });
    }),
  );
  const edits = useCarPhotoEdits(vehicleId, order.id);
  if (!cover) return <div className="action-tile job-cover" data-empty="true" data-thumb={thumb || undefined} aria-hidden="true" />;
  const stockSrc = cover.id ? undefined : stockCarSrc(make, model);
  const stock = !!stockSrc;
  // A closed job shows the photo if the car has one (or its model's) — not a tile asking for it.
  if (hideEmpty && !cover.id && !stock) return thumb ? <span className="action-tile job-cover" data-empty="true" data-thumb aria-hidden="true"><IconCar size={26} stroke={1.6} /></span> : null;
  return (
    <>
      {cover.id ? (
        <button type="button" className="action-tile job-cover" data-thumb={thumb || undefined} aria-label={t('job.carPhoto')} {...pick.handlers} onClick={() => !pick.consumeClick() && setViewing(true)}>
          <MediaImage id={cover.id} card h="100%" w="100%" radius="0" />
        </button>
      ) : stock ? (
        <div className="action-tile job-cover" data-stock="true" data-thumb={thumb || undefined}>
          <button type="button" className="job-cover-view" aria-label={t('job.stockPhoto')} {...(hideEmpty ? {} : pick.handlers)} onClick={() => (hideEmpty || !pick.consumeClick()) && setViewing(true)}>
            <StockCar make={make} model={model} />
          </button>
          {!hideEmpty && (
            <button type="button" className="job-cover-take" aria-label={t('job.carPhoto')} {...pick.handlers} onClick={() => !pick.consumeClick() && pick.camera()}>
              <span>
                <IconCameraPlus size={16} stroke={2.2} aria-hidden />
                {!thumb && t('job.carPhoto')}
              </span>
            </button>
          )}
        </div>
      ) : (
        <button type="button" className="action-tile job-cover" data-empty="true" data-thumb={thumb || undefined} aria-label={t('job.carPhoto')} {...pick.handlers} onClick={() => !pick.consumeClick() && pick.camera()}>
          <IconCameraPlus size={26} stroke={1.7} aria-hidden />
          {!thumb && <span>{t('job.carPhoto')}</span>}
        </button>
      )}
      {pick.inputs}
      {viewing && (cover.id || stockSrc) && (
        <PhotoViewer
          items={[cover.id ? { id: cover.id } : { id: `stock:${stockSrc}`, src: stockSrc, example: true, title: [make, model].filter(Boolean).join(' '), caption: t('job.stockPhoto') }]}
          index={0}
          onIndex={() => undefined}
          onClose={() => setViewing(false)}
          onRotate={cover.id ? (it) => edits.rotate('cover', it.id) : undefined}
          actions={!cover.id && hideEmpty ? undefined : (it) => (
            <ReplaceButtons
              first={!cover.id}
              camera={pick.camera}
              gallery={pick.gallery}
              onDelete={
                cover.id && cover.own
                  ? () => {
                      setViewing(false);
                      void edits.remove(it.id);
                    }
                  : undefined
              }
            />
          )}
        />
      )}
    </>
  );
}

/** The photos of the rows on the screen, read together (v1.108, ui/batched.ts) — by the car, or by the car and the job's visit. */
const thumbs = batched<{ id?: string; make: string; model: string }>(['media', 'orders', 'inspections', 'vehicles'], async (keys) => {
  const asks = keys.map((key) => {
    const [vehicleId, id, arrivedAt, createdAt] = JSON.parse(key) as string[];
    return { key, vehicleId, visit: id ? { id, vehicleId, arrivedAt: arrivedAt || undefined, createdAt } : undefined };
  });
  const [byVisit, byCar, cars] = await Promise.all([
    visitCovers(asks.flatMap((a) => (a.visit ? [a.visit] : []))),
    coverIndex(asks.flatMap((a) => (a.visit ? [] : [a.vehicleId]))),
    db.vehicles.bulkGet([...new Set(asks.map((a) => a.vehicleId))]),
  ]);
  const carBy = new Map(cars.flatMap((v) => (v ? [[v.id, v] as const] : [])));
  return new Map(
    asks.map((a) => {
      const v = carBy.get(a.vehicleId);
      return [a.key, { id: a.visit ? byVisit.get(a.visit.id) : byCar.get(a.vehicleId), make: v?.make ?? '', model: v?.model ?? '' }] as const;
    }),
  );
});

/** The car's main photo as a small square (a known car at check-in; `visit` — a job's own); its model's (v1.23), else a car symbol, while there is none. */
export function CarThumb({ vehicleId, visit, size = 56, w, h }: { vehicleId: string; visit?: Visit; size?: number; w?: number; h?: number }) {
  // A square by default; the board's 88×60 in the search's rows (Д5).
  const W = w ?? size;
  const H = h ?? size;
  const cover = useBatched(thumbs, JSON.stringify(visit ? [vehicleId, visit.id, visit.arrivedAt ?? '', visit.createdAt] : [vehicleId]));
  return (
    <span className="car-thumb" style={{ width: W, height: H }}>
      {cover?.id ? (
        <MediaImage id={cover.id} h={H} w={W} radius="0" />
      ) : (
        <>
          <IconCar size={Math.round(Math.min(W, H) * 0.46)} stroke={1.6} aria-hidden />
          {cover && <StockCar make={cover.make} model={cover.model} />}
        </>
      )}
    </span>
  );
}

/** Under a VIN or Mulkiya photo: read the VIN off it, or (v0.73) type it by hand looking at it. */
/**
 * The Mulkiya's expiry (audit 27/11): read off its front on the phone, or picked here by hand — «Сегодня» reminds the
 * customer two weeks before it. Orange within a month, red when past.
 */
function MulkiyaExpiry({ vehicleId, expires }: { vehicleId: string; expires?: string }) {
  const { t } = useTranslation();
  const { run } = useAction();
  return (
    <AheadPill
      value={expires}
      state={expiryState(expires, dubaiDate())}
      label={t('mulkiya.until')}
      placeholder={t('mulkiya.expires')}
      onChange={(day) => void run(() => setMulkiyaExpiry(vehicleId, day))}
    />
  );
}

function VinCaption({ vehicleId, onLook, onType }: { vehicleId: string; onLook: () => void; onType: () => void }) {
  return (
    <Group gap="sm" justify="center" wrap="nowrap">
      <VinButton vehicleId={vehicleId} onLook={onLook} />
      <TypeVinButton onOpen={onType} />
    </Group>
  );
}

/**
 * The car's VIN photo as a small tile in the job's card: without one, a tap opens the camera and a long
 * press the phone's photos; with one, the thumbnail — a tap shows it full screen (the VIN typed on the car
 * as its title: retake, choose another, share, read the VIN off it), a long press chooses another from the
 * photos. A photo taken is read at once (./VinRead.tsx): the chip scans while it reads; a read VIN waiting to be
 * looked at puts an orange dot on it, and its full view has "Check VIN" (v0.21: the tap still shows the photo;
 * with no VIN photo the dot is on the Mulkiya the VIN was read off).
 * v1.148 (`spot`, the phone's «Машина» tab): the mark on the car itself — while there is nothing, its tap is the camera at once, as every
 * empty mark's (the owner's №15: «одно слово — одно действие: камера»); closed without a photo — the sheet, where the VIN is typed.
 */
export function VinTile({ vehicleId, vin, year, hideEmpty, full, spot }: { vehicleId: string; vin?: string; year?: number; hideEmpty?: boolean; /** The VIN itself in the row (the PC's side of the job beside the board). */ full?: boolean; spot?: SpotAt }) {
  const { t } = useTranslation();
  // v1.70 (PC audit Г7): a PC adds a photo from a file — «Добавить», not «Снять».
  const phone = usePhone();
  const { run } = useAction();
  const photo = useScreenLiveQuery(async () => ({ id: await vinPhotoOf(vehicleId) }), [vehicleId]);
  const [viewing, setViewing] = useState(false);
  // The VIN typed by hand right in the photo's view (v0.73).
  const [typing, setTyping] = useState(false);
  // No photo yet (v0.99, audit П24): a sheet — the camera, the photos or the VIN typed; it was only the camera.
  const [start, setStart] = useState(false);
  const pick = usePhotoPick(
    ([file]) =>
      void run(async () => {
        await setVinPhoto(vehicleId, file);
        return true;
      }).then((ok) => ok && readVin(vehicleId, t)),
    { onClosed: () => spot && !photo?.id && setStart(true) },
  );
  const edits = useCarPhotoEdits(vehicleId);
  const vinState = useVinState(vehicleId);
  // The garage's AI reading the VIN (v0.48.1): a ring of its colours breathes round the chip.
  const aiReading = useAiWorking(`car:${vehicleId}`);
  const sheet = <VinCheckSheet vehicleId={vehicleId} current={{ vin, year }} />;
  // A closed job shows the VIN photo if there is one — not an empty tile asking for it.
  if (hideEmpty && !photo?.id && !((full || spot) && vin)) return sheet;
  // (On the car a mark comes as it is — not empty for a moment and then full.)
  if (spot && !photo) return sheet;
  const button = {
    'data-ai-busy': aiReading || undefined,
    'data-empty': !photo?.id || undefined,
    'data-reading': vinState.reading || undefined,
    'data-check': (vinState.check && !vinState.reading && !!photo?.id) || undefined,
    'aria-busy': vinState.reading || undefined,
    'aria-label': photo?.id ? t('job.vinPhoto') : t(phone ? 'job.vinTake' : 'job.vinAdd'),
    ...pick.handlers,
    onClick: () => {
      if (pick.consumeClick()) return;
      // Not read yet whether there is a photo: no camera over one there may be.
      if (!photo) return;
      if (photo.id) setViewing(true);
      else if (spot && !vin) pick.camera();
      else setStart(true);
    },
  };
  return (
    <>
      {/* A chip among the card's chips: a camera while there is no photo, its round thumbnail once there is. */}
      {spot ? (
        <CarSpot
          spot={spot}
          button={{ ...button, className: 'ai-ring' }}
          icon={IconScan}
          // Its end is what tells one car from another (the whole of it is in the job's head, with its copy).
          label={vin ? `VIN ${vin.slice(-6)}` : 'VIN'}
          done={!!vin || !!photo?.id}
          look={!vin}
          busy={vinState.reading}
          photo={photo?.id && <MediaImage id={photo.id} h="100%" w="100%" radius="0" />}
        />
      ) : (
        <button type="button" className="chip vin-chip paper-row ai-ring" {...button}>
          <PaperFace
            color="indigo"
            icon={<IconScan size={18} stroke={2} aria-hidden />}
            photo={
              photo?.id && (
                <span className="vin-thumb">
                  <MediaImage id={photo.id} h={30} w={30} radius="0" />
                </span>
              )
            }
            label="VIN"
            // The whole VIN is under the car's name already (with its copy button): here only what a tap does while there is none.
            value={full && vin ? vin : !vin && !photo?.id ? t(phone ? 'job.paperTake' : 'job.paperAdd') : undefined}
          />
        </button>
      )}
      {pick.inputs}
      {sheet}
      <LazySheet opened={start}>
        {(o) => (
          <Modal opened={o} onClose={() => setStart(false)} title="VIN">
            <Stack gap="md" className="vin-start" data-vin-start>
              <Group grow gap="sm">
                <Button
                  size="lg"
                  leftSection={<IconCamera size={20} />}
                  onClick={() => {
                    setStart(false);
                    pick.camera();
                  }}
                  data-vin-camera
                >
                  {t('job.vinCamera')}
                </Button>
                <Button
                  size="lg"
                  variant="default"
                  leftSection={<IconPhoto size={20} />}
                  onClick={() => {
                    setStart(false);
                    pick.gallery();
                  }}
                >
                  {t('job.vinGallery')}
                </Button>
              </Group>
              <VinTypeIn vehicleId={vehicleId} current={{ vin, year }} onDone={() => setStart(false)} />
            </Stack>
          </Modal>
        )}
      </LazySheet>
      {viewing && photo?.id && (
        <PhotoViewer
          items={[
            {
              id: photo.id,
              title: vin ? `VIN ${vin}` : 'VIN',
              caption: typing ? (
                <VinTypeIn vehicleId={vehicleId} current={{ vin, year }} onDone={() => setTyping(false)} />
              ) : (
                <VinCaption vehicleId={vehicleId} onLook={() => setViewing(false)} onType={() => setTyping(true)} />
              ),
            },
          ]}
          index={0}
          onIndex={() => undefined}
          onClose={() => {
            setTyping(false);
            setViewing(false);
          }}
          typing={typing}
          onRotate={(it) => edits.rotate('vin', it.id)}
          actions={(it) => typing ? null : (
            <ReplaceButtons
              camera={pick.camera}
              gallery={pick.gallery}
              onDelete={() => {
                setViewing(false);
                void edits.remove(it.id);
              }}
            />
          )}
        />
      )}
    </>
  );
}

/**
 * In a Mulkiya's full view while one of its sides is still missing: that side — a tap takes it with the camera, a
 * long press picks it from the phone's photos, as on the chip.
 */
function AddSide({ side, onFiles }: { side: MulkiyaSide; onFiles: (files: File[]) => void }) {
  const { t } = useTranslation();
  const pick = usePhotoPick(onFiles);
  return (
    <>
      <Button radius="xl" size="md" variant="white" color="dark" className="add-side" leftSection={<IconCameraPlus size={18} />} {...pick.handlers} onClick={() => !pick.consumeClick() && pick.camera()}>
        {t(`slot.${side}`)}
      </Button>
      {pick.inputs}
    </>
  );
}

/**
 * The car's Mulkiya (the registration card), both sides, as a chip beside VIN: empty, a tap takes the front with the
 * camera, a long press picks from the phone's photos — two at once go in as front and back. With a side or both
 * ("1/2" while one is there), a tap shows them full screen (v0.21: the saved photo first, as the VIN's): swipe between
 * the sides — retake or choose another for the one shown — and, while a side is missing, take or pick it right there;
 * a long press chooses again from the photos (the missing side first). A read VIN waiting to be looked at puts an
 * orange dot here when the VIN has no photo of its own (the full view has "Check VIN").
 */
export function MulkiyaTile({ vehicleId, hideEmpty, spot }: { vehicleId: string; hideEmpty?: boolean; /** v1.148: the mark on the car itself (the phone's «Машина» tab). */ spot?: SpotAt }) {
  const { t } = useTranslation();
  const phone = usePhone();
  const { run } = useAction();
  const found = useScreenLiveQuery(async () => {
    const sides = await mulkiyaOf(vehicleId);
    return { sides, own: await carOwned(Object.values(sides)), vin: !!(await vinPhotoOf(vehicleId)), expires: (await db.vehicles.get(vehicleId))?.regExpires };
  }, [vehicleId]);
  const photos = found?.sides;
  const edits = useCarPhotoEdits(vehicleId);
  const [viewing, setViewing] = useState<number | null>(null);
  // The VIN typed by hand right in the Mulkiya's view (v0.73): the card's VIN and year to start from — read as the view
  // opens, so the field comes in the tap itself (an iPhone gives the keyboard only to a field focused in the tap).
  const [typing, setTyping] = useState(false);
  const car = useScreenLiveQuery(async () => (viewing !== null ? { v: await db.vehicles.get(vehicleId) } : undefined), [viewing !== null, vehicleId]);
  const present = MULKIYA_SIDES.filter((s) => photos?.[s]);
  const missing = MULKIYA_SIDES.filter((s) => !photos?.[s]);
  /** Photos into the sides in this order (several picked at once: one side each). */
  const store = (order: MulkiyaSide[]) => (files: File[]) =>
    void run(async () => {
      for (let i = 0; i < files.length && i < order.length; i++) await setMulkiya(vehicleId, order[i], files[i]);
      return true;
    }).then((ok) => {
      if (!ok) return;
      // v0.99 (audit П27): the front alone — its back offered right away (it took a chip, the view and a side to find it).
      if (files.length === 1 && order[0] === MULKIYA_SIDES[0] && !photos?.[MULKIYA_SIDES[1]])
        undoToast(t('job.mulkiyaFrontTaken'), t(phone ? 'job.mulkiyaBack' : 'job.mulkiyaBackAdd'), () => ((shown.current = MULKIYA_SIDES[1]), sidePick.camera()), { undo: false });
      readVin(vehicleId, t);
      // Audit 27/11: the front's expiry, read on the phone after the VIN (one reader at a time) — each photo once. v1.22: and the
      // owner's name for a customer with none — said, with «Отменить».
      void readMulkiya(vehicleId)
        .then(({ named }) => named && undoToast(t('mulkiya.named', { name: named.name }), t('common.undo'), () => void forgetMulkiyaName(named.customerId, named.name), { replace: false }))
        .catch(() => undefined);
    });
  // The chip: one photo goes to the side still missing (the front first); several are front and back, in that order.
  const pick = usePhotoPick((files) => store(files.length > 1 ? MULKIYA_SIDES : [...missing, ...present])(files), { multiple: true });
  // The full view's "retake" / "from photos": the side shown — set right as either is opened.
  const shown = useRef<MulkiyaSide>('mulkiya');
  const sidePick = usePhotoPick((files) => store([shown.current])(files));
  const vinState = useVinState(vehicleId);
  if (hideEmpty && !present.length) return null;
  if (spot && !found) return null;
  const caption = typing ? (
    <VinTypeIn vehicleId={vehicleId} current={{ vin: car?.v?.vin, year: car?.v?.year }} onDone={() => setTyping(false)} />
  ) : (
    <VinCaption vehicleId={vehicleId} onLook={() => setViewing(null)} onType={() => car && setTyping(true)} />
  );
  const withExpiry = typing ? (
    caption
  ) : (
    <Stack gap="xs" align="center">
      <MulkiyaExpiry vehicleId={vehicleId} expires={found?.expires} />
      {caption}
    </Stack>
  );
  const items = present.map((s) => ({ id: photos![s]!, title: t(`slot.${s}`), side: s, caption: withExpiry }));
  const due = expiryState(found?.expires, dubaiDate());
  const button = {
    'data-empty': !present.length || undefined,
    'data-reading': (vinState.reading && present.length > 0) || undefined,
    'data-check': (vinState.check && !vinState.reading && present.length > 0 && found && !found.vin) || undefined,
    'aria-busy': vinState.reading || undefined,
    'aria-label': present.length ? t('intake.mulkiya') : t(phone ? 'job.mulkiyaTake' : 'job.mulkiyaAdd'),
    ...pick.handlers,
    onClick: () => {
      if (pick.consumeClick()) return;
      // Not read yet what is there: no camera over a side there may be.
      if (!found) return;
      if (present.length) setViewing(0);
      else pick.camera();
    },
  };
  const dueSaid = due === 'soon' || due === 'past' ? due : undefined;
  // Audit 27/11: the registration runs out within a month (orange) or has (red); one side of two — «1/2».
  const until = found?.expires && dueSaid ? <span data-mulkiya-due>{formatDate(found.expires)}</span> : present.length === 1 ? '1/2' : found?.expires ? formatDate(found.expires) : undefined;
  return (
    <>
      {spot ? (
        <CarSpot
          spot={spot}
          button={button}
          icon={IconId}
          label={!present.length || !until ? t('intake.mulkiya') : until === '1/2' ? `${t('intake.mulkiya')} 1/2` : until}
          done={present.length > 0}
          // (Its date alone: the paper's own symbol says whose.)
          look={!!dueSaid || until === '1/2'}
          due={dueSaid}
          busy={vinState.reading && present.length > 0 && !found?.vin}
          photo={present.length > 0 && <MediaImage id={photos![present[0]]!} h="100%" w="100%" radius="0" />}
        />
      ) : (
        <button type="button" className="chip vin-chip paper-row" {...button}>
          <PaperFace
            color="green"
            icon={<IconId size={18} stroke={2} aria-hidden />}
            photo={
              // Both sides: the back tucked in the front's corner (it was two round thumbnails on the chip).
              present.length > 0 && (
                <span className="mulkiya-thumbs">
                  {items.map((x) => (
                    <span key={x.side} className="vin-thumb">
                      <MediaImage id={x.id} h={30} w={30} radius="0" />
                    </span>
                  ))}
                </span>
              )
            }
            label={t('intake.mulkiya')}
            value={present.length ? until : t(phone ? 'job.paperTake' : 'job.paperAdd')}
            due={dueSaid}
          />
        </button>
      )}
      {pick.inputs}
      {sidePick.inputs}
      {viewing !== null && items.length > 0 && (
        <PhotoViewer
          items={items}
          index={Math.min(viewing, items.length - 1)}
          onIndex={setViewing}
          onClose={() => {
            setTyping(false);
            setViewing(null);
          }}
          typing={typing}
          onRotate={(item) => edits.rotate(items.find((x) => x.id === item.id)?.side ?? 'mulkiya', item.id)}
          actions={(item) => {
            // Typing the VIN: the field alone at the foot, the photo above it.
            if (typing) return null;
            const side = items.find((x) => x.id === item.id)?.side ?? 'mulkiya';
            const replace = (
              <ReplaceButtons
                camera={() => {
                  shown.current = side;
                  sidePick.camera();
                }}
                gallery={() => {
                  shown.current = side;
                  sidePick.gallery();
                }}
                // The other side stays on screen; with the last one the view closes (and does not open by itself
                // when a new one is taken).
                onDelete={
                  found?.own.has(item.id)
                    ? () => {
                        if (items.length === 1) setViewing(null);
                        void edits.remove(item.id);
                      }
                    : undefined
                }
              />
            );
            // A side still missing: taken or picked from here, as on the chip.
            return missing.length ? (
              <Stack gap="sm" align="center">
                <AddSide
                  side={missing[0]}
                  onFiles={(files) => {
                    store([missing[0]])(files);
                    // The side just added is the one shown (the sides go front, back).
                    setViewing(MULKIYA_SIDES.indexOf(missing[0]));
                  }}
                />
                {replace}
              </Stack>
            ) : (
              replace
            );
          }}
        />
      )}
    </>
  );
}
