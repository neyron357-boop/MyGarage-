import { Button, Loader, Modal, Stack, Text, UnstyledButton } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconChevronRight } from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { db } from '../../db/db';
import { customerTitle } from '../../domain/finance';
import { formatPlate, hasPlate } from '../../domain/plates';
import type { Order, Plate, Vehicle } from '../../domain/types';
import i18n from '../../i18n';
import { aiOn } from '../../services/ai';
import { aiTrust } from '../../services/aiTrust';
import { coverOf } from '../../services/cover';
import { findVehicleByPlate, plateHabits, updateVehicle } from '../../services/customers';
import { cardBlob, mediaBlob } from '../../services/media';
import type { PlateFound } from '../../services/plateReader';
import { PlateText, undoToast } from '../../ui/components';
import { sheetOpen } from '../../ui/desk';
import { DeskTabContext, deskTabs } from '../../ui/deskTabs';
import { haptic } from '../../ui/haptics';
import { useAction, useScreenLiveQuery } from '../../ui/hooks';
import { LazySheet } from '../../ui/lazy';
import { openRoute } from '../../ui/openRoute';
import { useScreen } from '../../ui/stack';
import { CarShot, lastEmirate, PlateBlock, plateState, type ShotState } from '../orders/PlateBlock';

/*
 * The plate off a photo added to a job already made (v1.115, the owner's note №130: «при создании заказа не добавил фото авто, добавил
 * после, но автоопределение номера авто не работает»): only a car with no plate. The phone reads the photo by itself, as «Новый заказ»
 * does (services/plateAi.ts — no AI), and the plate opens beside the photo, filled in: one look, «Сохранить». It is never written unseen:
 * measured on the garage's own photos (19/12, e2e/platelive.cjs), the phone was sure and wrong on one whole-car photo in five — as on «Новый
 * заказ», a person sees it first. Something else open meanwhile, or another screen — «Открыть» in the message (it goes to the job) and the
 * plate ringed in place of «Без номера».
 * The garage's AI looks only by its button (v1.99.1).
 */

type JobRef = Pick<Order, 'id' | 'vehicleId' | 'arrivedAt' | 'createdAt'>;

interface Read {
  /** The photo read (its media id) — a newer one is read anew. */
  photo: string;
  file: Blob;
  found?: PlateFound;
  /** `found` as the car's plate would be. */
  plate?: Plate;
}
/** Car → its photo being read now: whoever asks for the same photo waits for the same reading. */
const running = new Map<string, { photo: string; file: Blob; done: Promise<Read> }>();
/** Car → its photo as read. */
const reads = new Map<string, Read>();
const subs = new Set<() => void>();
let version = 0;
const emit = () => {
  version++;
  subs.forEach((f) => f());
};
const useStore = () =>
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => void subs.delete(f);
    },
    () => version,
  );

/** The plate as read; its emirate not seen — the garage's usual one, as «Новый заказ» takes it. */
const plateOf = async (found: PlateFound): Promise<Plate> => ({ emirate: found.emirate ?? (await plateHabits().catch(() => undefined))?.emirate ?? lastEmirate(), code: found.code, number: found.number });

/** The photo read by the phone — once: read already, or being read now, it is that reading. */
function readOf(vehicleId: string, photo: string, file: Blob): Promise<Read> {
  const had = reads.get(vehicleId);
  if (had?.photo === photo) return Promise.resolve(had);
  const now = running.get(vehicleId);
  if (now?.photo === photo) return now.done;
  reads.delete(vehicleId);
  const done = (async (): Promise<Read> => {
    const { readPhonePlate } = await import('../../services/plateAi');
    const found = await readPhonePlate(file);
    return { photo, file, found, plate: found && (await plateOf(found)) };
  })();
  running.set(vehicleId, { photo, file, done });
  emit();
  const over = (read?: Read) => {
    // (a newer photo is being read: this reading is of the old one)
    if (running.get(vehicleId)?.done !== done) return;
    running.delete(vehicleId);
    if (read) reads.set(vehicleId, read);
    emit();
  };
  void done.then(over, () => over());
  return done;
}

/** A job on a screen of the app (its `PlateSheet`): several of one car can be there at once — under one another, in tabs, in halves. */
interface Host {
  vehicleId: string;
  orderId: string;
  /** The screen in front (a phone), the tab in front (a PC). */
  front: () => boolean;
  isOpen: () => boolean;
  open: () => void;
}
const hosts = new Set<Host>();
/** A job being gone to for its plate: opened there once its screen is up. */
let wanted: { orderId: string; at: number } | undefined;
const takeWanted = (orderId: string) => {
  if (wanted?.orderId !== orderId) return false;
  const fresh = Date.now() - wanted.at < 10_000;
  wanted = undefined;
  return fresh;
};
const hostInFront = (orderId: string) => [...hosts].find((h) => h.orderId === orderId && h.front());

/** The plate's sheet of this job — on its screen in front, else the job is opened first. */
function openPlateSheet(orderId: string) {
  const host = hostInFront(orderId);
  if (host) return host.open();
  wanted = { orderId, at: Date.now() };
  openRoute(`/orders/${orderId}`);
  // (its screen was there already, in another tab: nothing mounts, it only comes to the front)
  setTimeout(() => {
    const there = hostInFront(orderId);
    if (there && takeWanted(orderId)) there.open();
  }, 900);
}

/** Written into the car's card — and off it again by «Отменить», while it is still the one written. */
async function putPlate(vehicleId: string, plate: Plate) {
  const was = (await db.vehicles.get(vehicleId))!.plate;
  await updateVehicle(vehicleId, { plate });
  haptic('success');
  undoToast(
    i18n.t('newOrder.plateSaved', { plate: formatPlate(plate) }),
    i18n.t('common.undo'),
    () =>
      void (async () => {
        const now = await db.vehicles.get(vehicleId);
        if (!now || formatPlate(now.plate) !== formatPlate(plate)) return;
        await updateVehicle(vehicleId, { plate: was });
      })(),
  );
}

/** A photo of the car just taken on its job: its plate, if the car has none — not waited for. */
export function readPlateOff(order: Pick<Order, 'id' | 'vehicleId'>, photo: { id: string; file: Blob }) {
  const { vehicleId } = order;
  void (async () => {
    const v = await db.vehicles.get(vehicleId);
    if (!v || hasPlate(v.plate)) return;
    const read = await readOf(vehicleId, photo.id, photo.file);
    // Nothing read — a car that has none, or one hard to see: nothing is said, the photo and the AI wait under «Без номера».
    if (!read.found || !read.plate) return;
    const now = await db.vehicles.get(vehicleId);
    // A newer photo is being read, or the plate was typed meanwhile.
    if (reads.get(vehicleId) !== read || !now || hasPlate(now.plate)) return;
    // Its sheet is open already: filled there by itself.
    if ([...hosts].some((h) => h.vehicleId === vehicleId && h.isOpen())) return;
    haptic(read.found.sure && read.found.codeSure ? 'success' : 'warning');
    const host = hostInFront(order.id);
    // Nothing over the job, and nobody typing on it — it opens by itself.
    if (host && !sheetOpen() && !document.activeElement?.matches('input, textarea, [contenteditable="true"]')) return host.open();
    undoToast(i18n.t('newOrder.plateLook', { plate: formatPlate(read.plate) }), i18n.t('vinRead.look'), () => openPlateSheet(order.id), { replace: false, undo: false });
    // (the reader not loaded — no network for its part of the app: «Без номера» stays, a tap on it reads again)
  })().catch((e) => console.warn(e));
}

/**
 * «Без номера» on the job of a car without a plate: a tap — the plate beside the car's photo, or (no photo) the car's card, as before.
 * While the photo is read — a wheel; read but not sure — the plate as read, ringed orange.
 */
export function NoPlateButton({ order, onType }: { order: JobRef; onType: () => void }) {
  const { t } = useTranslation();
  useStore();
  const id = order.vehicleId;
  const photo = useScreenLiveQuery(() => coverOf(id, order), [id, order.id, order.arrivedAt]);
  const read = reads.get(id);
  const found = read && read.photo === photo ? read.plate : undefined;
  const plate = found ?? { emirate: 'DXB' as const, code: '', number: '' };
  return (
    <UnstyledButton
      className="no-plate-tap"
      onClick={() => (photo ? openPlateSheet(order.id) : onType())}
      aria-label={found ? `${t('newOrder.plateCheck')}: ${formatPlate(plate)}` : t('vehicle.addPlate')}
      data-add-plate
      data-plate-read={running.has(id) ? 'reading' : found ? 'check' : undefined}
    >
      <PlateText plate={plate} size="xs" />
      {running.has(id) && <Loader size={14} color="gray" />}
    </UnstyledButton>
  );
}

/** The sheet of the car's plate on its job — opened by `openPlateSheet`, never for a car that has one. */
export function PlateSheet({ vehicle, order }: { vehicle: Vehicle; order: JobRef }) {
  const screen = useScreen();
  const tab = useContext(DeskTabContext);
  const [open, setOpen] = useState(false);
  const isOpen = useRef(open);
  isOpen.current = open;
  const bare = !hasPlate(vehicle.plate);
  useEffect(() => {
    const host: Host = {
      vehicleId: vehicle.id,
      orderId: order.id,
      front: () => (screen ? screen.front() : tab === deskTabs().active),
      isOpen: () => isOpen.current,
      open: () => setOpen(true),
    };
    hosts.add(host);
    // Gone to for its plate: once the screen has come in.
    const timer = wanted?.orderId === order.id ? setTimeout(() => takeWanted(order.id) && setOpen(true), 450) : undefined;
    return () => {
      hosts.delete(host);
      clearTimeout(timer);
    };
  }, [vehicle.id, order.id, screen, tab]);
  // Its plate written — here, on its card, on another device: nothing to ask.
  useEffect(() => {
    if (!bare) setOpen(false);
  }, [bare]);
  return <LazySheet opened={open && bare}>{(o) => <PlateForm opened={o} onClose={() => setOpen(false)} vehicle={vehicle} order={order} />}</LazySheet>;
}

function PlateForm({ opened: open, onClose, vehicle, order }: { opened: boolean; onClose: () => void; vehicle: Vehicle; order: JobRef }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { run, busy } = useAction({ exclusive: true });
  // The photo shown (the card of it, the first here from another device) — and the one read.
  const [file, setFile] = useState<Blob>();
  const whole = useRef<Blob>();
  const [plate, setPlate] = useState<Plate>(() => ({ emirate: lastEmirate(), code: '', number: '' }));
  // What is in the fields now — «Сохранить» right after a digit reads this, not the last drawing (ui/typedValue.ts).
  const plateNow = useRef(plate);
  const write = (p: Plate) => {
    plateNow.current = p;
    setPlate(p);
  };
  const [read, setRead] = useState<{ state: ShotState; found?: PlateFound }>();
  const [ai, setAi] = useState<'idle' | 'busy' | 'done'>('idle');
  const typed = useRef(false);
  const phone = useRef<PlateFound>();
  const habits = useLiveQuery(plateHabits, []);
  const put = async (found: PlateFound | undefined) => {
    const off = found && (await plateOf(found));
    setRead({ state: !found ? 'none' : plateState(found), found });
    if (off && !typed.current) write(off);
  };

  // Opened: what this device read off the photo already — else the car's photo is read now (taken before, or on another device).
  useEffect(() => {
    if (!open) return;
    let alive = true;
    typed.current = false;
    phone.current = undefined;
    whole.current = undefined;
    setFile(undefined);
    setAi('idle');
    write({ emirate: lastEmirate(), code: '', number: '' });
    setRead({ state: 'reading' });
    void (async () => {
      const id = await coverOf(vehicle.id, order);
      const has = [reads.get(vehicle.id), running.get(vehicle.id)].find((r) => r && r.photo === id);
      // (Not on this device: its card comes first and is looked at, the original after it is read.)
      const card = has ? has.file : id ? await cardBlob(id).catch(() => undefined) : undefined;
      if (!alive) return;
      if (card) setFile(card);
      const blob = has ? has.file : id ? ((await mediaBlob(id).catch(() => undefined)) ?? card) : undefined;
      if (!alive) return;
      whole.current = blob;
      if (!blob) return setRead(undefined);
      if (!card) setFile(blob);
      const { found } = await readOf(vehicle.id, id!, blob);
      if (!alive) return;
      phone.current = found;
      await put(found);
    })().catch(() => alive && setRead((r) => (r?.found ? r : { state: 'none' })));
    return () => {
      alive = false;
    };
    // (read once at each opening: the car and its job do not change under an open sheet)
  }, [open, vehicle.id]);

  const askAi = async () => {
    const photo = whole.current ?? file;
    if (!photo || ai === 'busy') return;
    haptic('light');
    const before = read;
    typed.current = false;
    setAi('busy');
    setRead((r) => ({ state: 'reading', found: r?.found }));
    const { checkPlateByAi } = await import('../../services/plateAi');
    const said = await checkPlateByAi(photo, phone.current).catch(() => undefined);
    if (!said) {
      setAi('idle');
      setRead(before);
      notifications.show({ message: t('newOrder.plateAiNone'), autoClose: 2500 });
      return;
    }
    setAi('done');
    await put(said.found);
    if (said.found) haptic(said.found.sure && said.found.codeSure ? 'success' : 'warning');
  };

  const number = plate.number.trim();
  const taken = useLiveQuery(async () => {
    const f = number ? await findVehicleByPlate({ emirate: plate.emirate, code: plate.code, number }) : undefined;
    return f && f.vehicle.id !== vehicle.id ? f : undefined;
  }, [plate.emirate, plate.code, number, vehicle.id]);
  const save = () =>
    run(async () => {
      const plate = { ...plateNow.current, number: plateNow.current.number.trim() };
      if (!plate.number) return;
      const other = await findVehicleByPlate(plate);
      if (other && other.vehicle.id !== vehicle.id) return;
      const found = read?.found;
      await putPlate(vehicle.id, plate);
      // The AI's plate kept as read, or typed over — counted (services/aiTrust.ts), as «Принять» counts it.
      if (found?.by && found.by !== 'phone') aiTrust('plate', found.number === plate.number && found.code === plate.code.trim().toUpperCase() ? 'taken' : 'edited');
      reads.delete(vehicle.id);
      onClose();
    });
  const found = read?.found;
  const pending = read?.state === 'reading';
  const unsure = found ? { code: (pending || !found.codeSure) && plate.code === found.code, number: (pending || !found.sure) && plate.number === found.number } : undefined;
  return (
    <Modal opened={open} onClose={onClose} title={t('vehicle.addPlate')} classNames={{ content: 'sheet-grouped' }}>
      <Stack gap="md" data-plate-sheet>
        {/* The photo's place is held while it comes: the fields and «Сохранить» do not move under the finger. */}
        {!file && read?.state === 'reading' && (
          <div className="car-shot" data-state="reading">
            <div className="car-shot-img car-shot-wait" data-still>
              <Loader size={22} color="gray" aria-label={t('newOrder.plateReading')} />
            </div>
          </div>
        )}
        {file && read && (
          <CarShot file={file} state={read.state} box={found?.box} ai={aiOn() && ai !== 'done' && (ai === 'busy' || read.state !== 'reading') ? { busy: ai === 'busy', onAsk: () => void askAi() } : undefined} />
        )}
        <PlateBlock
          plate={plate}
          onChange={(p) => {
            typed.current = true;
            write(p);
          }}
          unsure={unsure}
          focus={false}
          codes={habits?.codes[plate.emirate]}
          usual={habits?.emirate}
          onEnter={() => void save()}
        />
        {taken && (
          <button type="button" className="plate-taken tap" onClick={() => (onClose(), navigate(`/vehicles/${taken.vehicle.id}`))} data-route={`/vehicles/${taken.vehicle.id}`} data-plate-taken>
            <span>
              <Text span size="sm" fw={600} c="orange.7">
                {t('newOrder.plateOther')}
              </Text>
              <Text span size="sm" c="dimmed">
                {[[taken.vehicle.make, taken.vehicle.model].filter(Boolean).join(' '), customerTitle(taken.owner)].filter(Boolean).join(' · ')}
              </Text>
            </span>
            <IconChevronRight size={18} aria-hidden />
          </button>
        )}
        <Button size="lg" onClick={() => void save()} loading={busy} disabled={!number || !!taken} data-plate-save>
          {t('common.save')}
        </Button>
      </Stack>
    </Modal>
  );
}
