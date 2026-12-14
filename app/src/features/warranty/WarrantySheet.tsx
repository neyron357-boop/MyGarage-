import { Button, Modal, Stack, TextInput } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconBattery2, IconCameraPlus, IconCheck, IconTrash } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cardFill, WARRANTY_MONTHS, warrantyState, warrantyUntil, type WarrantyState } from '../../domain/batteryWarranty';
import { dubaiDate, formatDate } from '../../domain/dates';
import { itemTitle } from '../../domain/items';
import { hasPlate } from '../../domain/plates';
import type { BatteryWarranty, WarrantyClaim, WarrantyField } from '../../domain/types';
import { db } from '../../db/db';
import { aiOn } from '../../services/ai';
import { aiTrust } from '../../services/aiTrust';
import { addClaim, cardPhotos, keepCard, noCardFor, putWarranty, readCardPhoto, removeWarranty, restoreWarranty, undoKeepCard } from '../../services/warranties';
import { FormRow, PlateText, undoToast } from '../../ui/components';
import { DayPill } from '../../ui/DateFields';
import { haptic } from '../../ui/haptics';
import { useAction, useLang, useScreenLiveQuery } from '../../ui/hooks';
import { SheetFor } from '../../ui/lazy';
import { usePhotoPick } from '../../ui/photoPick';
import { PhotoStrip, type StripPhoto } from '../../ui/PhotoStrip';
import { AiMark } from '../ai/Ai';

/*
 * A battery's warranty card (v1.74, the owner: «гарантийный талон на аккумуляторы… Один образец мы себе оставляем… чтобы не
 * терять эти карточки и быстро находить»): its photo first (a tap — the camera, a hold — the phone's photos; kept as a scan, a copy
 * to print), the garage's AI reads the code, the battery, the term off it into the empty fields only (its mark beside them, with
 * «Отменить»); the car, the customer and the seller are the line's. «Карточки нет» — a battery sold without one. A card kept —
 * its warranty cases (handed to the seller, replaced, charged, refused), each with «Отменить». Nothing goes to the customer.
 */

/** Which card: one kept (`id`), or a job's battery line's (`itemId` — made at «Сохранить» when there is none). */
export interface CardTarget {
  id?: string;
  itemId?: string;
}

type Fields = Partial<Pick<BatteryWarranty, WarrantyField>>;

interface SheetPhoto extends StripPhoto {
  file?: File;
}

const pick = (w: BatteryWarranty | undefined): Fields => (w ? { code: w.code, serial: w.serial, brand: w.brand, size: w.size, months: w.months, from: w.from, plate: w.plate } : {});

/** The card's state in words, its colour (`data-state`). */
export function useWarrantyWords() {
  const { t } = useTranslation();
  /** `short` — where there is little room: a job's line (`line`) and a row of «Гарантии» (`list`, under its group's word). */
  return (w: Pick<BatteryWarranty, 'from' | 'months' | 'none' | 'claims'>, today = dubaiDate(), short?: 'line' | 'list'): { state: WarrantyState; text: string } => {
    const state = warrantyState(w, today);
    const date = formatDate(warrantyUntil(w));
    const text =
      state === 'seller'
        ? t('warranty.seller')
        : state === 'noTerm'
          ? t(short ? 'warranty.noTermShort' : 'warranty.noTerm')
          : state === 'over'
            ? short === 'line'
              ? t('warranty.overShort')
              : t(short ? 'warranty.untilShort' : 'warranty.over', { date })
            : state === 'none'
              ? t('warranty.noCard')
              : t(short ? 'warranty.untilShort' : 'warranty.until', { date });
    return { state, text };
  };
}

export function WarrantySheet({ target, onClose }: { target: CardTarget | null | undefined; onClose: () => void }) {
  return <SheetFor value={target}>{(v, opened) => <CardSheet target={v} opened={opened} onClose={onClose} />}</SheetFor>;
}

function CardSheet({ target, opened, onClose }: { target: CardTarget; opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const { run, busy } = useAction({ exclusive: true });
  const words = useWarrantyWords();
  // What the card is about: the card itself, its line, the car, the customer, the seller.
  const about = useScreenLiveQuery(async () => {
    const w = target.id ? await db.warranties.get(target.id) : target.itemId ? (await db.warranties.where('itemId').equals(target.itemId).toArray()).find((x) => !x.goneAt) : undefined;
    const itemId = w?.itemId ?? target.itemId;
    const item = itemId ? await db.items.get(itemId) : undefined;
    const orderId = w?.orderId ?? item?.orderId;
    const order = orderId ? await db.orders.get(orderId) : undefined;
    const vehicleId = w?.vehicleId ?? order?.vehicleId;
    const [vehicle, customer, supplier, photos] = await Promise.all([
      vehicleId ? db.vehicles.get(vehicleId) : undefined,
      (w?.customerId ?? order?.customerId) ? db.customers.get((w?.customerId ?? order?.customerId)!) : undefined,
      (w?.supplierId ?? item?.supplierId) ? db.suppliers.get((w?.supplierId ?? item?.supplierId)!) : undefined,
      w ? cardPhotos(w.id) : Promise.resolve([] as string[]),
    ]);
    return { w: w && !w.goneAt ? w : undefined, item, order, vehicle, customer, supplier, photos };
  }, [target.id, target.itemId]);
  const w = about?.w;
  const [v, setV] = useState<Fields>({});
  const [photos, setPhotos] = useState<SheetPhoto[]>([]);
  const [dropped, setDropped] = useState<string[]>([]);
  const [byAi, setByAi] = useState<WarrantyField[]>([]);
  const [reading, setReading] = useState(0);
  const now = useRef(v);
  now.current = v;
  const shown = useRef(photos);
  shown.current = photos;
  /** Which opening of the sheet a read belongs to: one that comes back after the sheet closed is dropped. */
  const opening = useRef(0);
  const loaded = useRef(false);
  useEffect(() => {
    if (!opened) {
      opening.current++;
      loaded.current = false;
      return;
    }
    if (!about || loaded.current) return;
    loaded.current = true;
    opening.current++;
    setV({ ...pick(about.w), from: about.w?.from ?? dubaiDate(about.item?.doneAt ?? about.order?.arrivedAt ?? about.order?.createdAt ?? new Date().toISOString()) });
    setPhotos(about.photos.map((id) => ({ id, removable: true, paper: 'sure' as const })));
    setDropped([]);
    setByAi(about.w?.ai?.filled ?? []);
    setReading(0);
  }, [opened, about]);
  useEffect(() => () => shown.current.forEach((p) => p.src && URL.revokeObjectURL(p.src)), []);

  const typed = (k: WarrantyField, value: Fields[WarrantyField]) => {
    setV({ ...now.current, [k]: value });
    if (byAi.includes(k)) setByAi(byAi.filter((x) => x !== k));
  };
  /** A photo's read put into the empty fields — with «Отменить» (only what is still as the AI put it goes back). */
  const fillFrom = (read: Fields) => {
    const { patch, filled } = cardFill({ ...now.current, from: now.current.from ?? dubaiDate(), orderId: about?.order?.id, vehicleId: about?.vehicle?.id }, read);
    if (!filled.length) return;
    const next = { ...now.current, ...patch };
    setV(next);
    setByAi((was) => [...new Set([...was, ...filled])]);
    aiTrust('warranty', 'taken');
    haptic('light');
    undoToast(
      t('warranty.filled'),
      t('common.undo'),
      () => {
        const cur: Fields = { ...now.current };
        for (const k of filled) if (cur[k] === next[k]) delete cur[k];
        if (!cur.from) cur.from = v.from;
        setV(cur);
        setByAi((was) => was.filter((k) => !filled.includes(k)));
        aiTrust('warranty', 'undone');
      },
      { replace: false },
    );
  };
  const addPhotos = (files: File[]) => {
    const fresh: SheetPhoto[] = files.filter((f) => f.type.startsWith('image/')).map((file, i) => ({ id: `new:${Date.now()}:${i}:${file.size}`, src: URL.createObjectURL(file), file, removable: true }));
    if (!fresh.length) return;
    setPhotos((was) => [...was, ...fresh]);
    if (!aiOn()) return;
    const n = opening.current;
    setReading((k) => k + fresh.length);
    for (const p of fresh)
      void readCardPhoto(p.file!).then((read) => {
        if (n !== opening.current) return;
        setReading((k) => Math.max(0, k - 1));
        if (read) fillFrom(read);
        else notifications.show({ message: t('warranty.notRead'), autoClose: 2500 });
      });
  };
  const photoPick = usePhotoPick(addPhotos, { multiple: true });
  const removePhoto = (p: StripPhoto) => {
    const it = photos.find((x) => x.id === p.id);
    if (!it) return;
    if (it.src) URL.revokeObjectURL(it.src);
    else setDropped((was) => [...was, it.id]);
    setPhotos((was) => was.filter((x) => x.id !== it.id));
  };

  const save = () =>
    void run(async () => {
      const done = await keepCard({ id: w?.id, itemId: target.itemId, fields: v, add: photos.flatMap((p) => (p.file ? [p.file] : [])), drop: dropped, aiFilled: byAi });
      haptic('success');
      onClose();
      undoToast(t('warranty.saved'), t('common.undo'), () => void run(() => undoKeepCard(done)));
    });
  const noCard = () =>
    target.itemId &&
    void run(async () => {
      const made = await noCardFor(target.itemId!);
      haptic('light');
      onClose();
      undoToast(t('warranty.noCardDone'), t('common.undo'), () => void run(() => (w ? putWarranty(w) : removeWarranty(made.id))));
    });
  const remove = () =>
    w &&
    void run(async () => {
      await removeWarranty(w.id);
      haptic('light');
      onClose();
      undoToast(t('warranty.removed'), t('common.undo'), () => void run(() => restoreWarranty(w.id)));
    });
  const claim = (result: WarrantyClaim['result']) =>
    w &&
    void run(async () => {
      const before = await addClaim(w.id, result);
      haptic('success');
      undoToast(t('warranty.caseNoted', { what: t(`warranty.result.${result}`) }), t('common.undo'), () => void run(() => putWarranty(before)));
    });

  const aiLabel = (label: string, k: WarrantyField) =>
    byAi.includes(k) ? (
      <span className="stock-ai-label">
        {label}
        <AiMark size={16} label={t('warranty.byAi')} />
      </span>
    ) : (
      label
    );
  const line = about?.item ? itemTitle(about.item, lang) : undefined;
  const car = about?.vehicle;
  const today = dubaiDate();
  const draft: Pick<BatteryWarranty, 'from' | 'months' | 'none' | 'claims'> = { from: v.from ?? today, months: v.months, claims: w?.claims };
  const status = words(draft, today);
  const empty = !w || w.none;
  const months = [...new Set([...WARRANTY_MONTHS, ...(v.months ? [v.months] : [])])].sort((a, b) => a - b);
  return (
    <Modal opened={opened} onClose={onClose} title={t('warranty.sheet')} classNames={{ content: 'sheet-grouped' }}>
      <Stack gap="lg" data-warranty-sheet>
        {/* What it is about: the battery's line, the car, the customer */}
        {(line || car) && (
          <div className="warranty-about" data-warranty-about>
            <span className="warranty-about-icon" aria-hidden>
              <IconBattery2 size={20} stroke={1.9} />
            </span>
            <span className="warranty-about-text">
              {line && <span className="warranty-about-line">{line}</span>}
              <span className="warranty-about-car">
                {car && hasPlate(car.plate) && <PlateText plate={car.plate} size="sm" />}
                {car && <span>{[car.make, car.model].filter(Boolean).join(' ')}</span>}
                {about?.customer?.name && <span className="dim">{about.customer.name}</span>}
              </span>
            </span>
          </div>
        )}
        {photos.length > 0 ? (
          <PhotoStrip photos={photos} onAdd={addPhotos} onRemove={removePhoto} name="warranty" papers="warranty-card" />
        ) : (
          <button
            type="button"
            className="warranty-shoot tap"
            {...photoPick.handlers}
            onClick={() => {
              if (photoPick.consumeClick()) return;
              photoPick.camera();
            }}
            data-warranty-shoot
          >
            <IconCameraPlus size={28} stroke={1.7} aria-hidden />
            <span className="warranty-shoot-title">{t('warranty.shoot')}</span>
            {aiOn() && <span className="warranty-shoot-sub">{t('warranty.shootHint')}</span>}
          </button>
        )}
        <div className="ios-group">
          <FormRow label={aiLabel(t('warranty.code'), 'code')}>
            <TextInput aria-label={t('warranty.code')} value={v.code ?? ''} onChange={(e) => typed('code', e.currentTarget.value)} autoComplete="off" autoCapitalize="characters" className="warranty-code" data-warranty-code />
            {reading > 0 && <AiMark size={18} busy label={t('ai.working')} />}
          </FormRow>
          <FormRow label={aiLabel(t('warranty.brand'), 'brand')}>
            <TextInput aria-label={t('warranty.brand')} value={v.brand ?? ''} onChange={(e) => typed('brand', e.currentTarget.value)} autoComplete="off" autoCapitalize="characters" data-warranty-brand />
          </FormRow>
          <FormRow label={aiLabel(t('warranty.size'), 'size')}>
            <TextInput aria-label={t('warranty.size')} value={v.size ?? ''} onChange={(e) => typed('size', e.currentTarget.value)} autoComplete="off" autoCapitalize="characters" data-warranty-size />
          </FormRow>
          <FormRow label={aiLabel(t('warranty.serial'), 'serial')}>
            <TextInput aria-label={t('warranty.serial')} value={v.serial ?? ''} onChange={(e) => typed('serial', e.currentTarget.value)} autoComplete="off" autoCapitalize="characters" data-warranty-serial />
          </FormRow>
          {/* A card from before with no car of the garage's: the plate written on it — typed, the car is found */}
          {!about?.vehicle && (
            <FormRow label={aiLabel(t('warranty.plate'), 'plate')}>
              <TextInput aria-label={t('warranty.plate')} placeholder={t('warranty.platePh')} value={v.plate ?? ''} onChange={(e) => typed('plate', e.currentTarget.value)} autoComplete="off" autoCapitalize="characters" data-warranty-plate />
            </FormRow>
          )}
        </div>
        <div className="ios-group">
          <FormRow label={aiLabel(t('warranty.from'), 'from')}>
            <DayPill value={v.from ?? today} onChange={(d) => typed('from', d)} max={today} label={t('warranty.from')} />
          </FormRow>
          <div className="ios-row left warranty-months-row">
            <span className="label">{aiLabel(t('warranty.months'), 'months')}</span>
            <div className="chip-row wrap" data-warranty-months>
              {months.map((m) => (
                <button key={m} type="button" className="chip" data-active={v.months === m} onClick={() => typed('months', v.months === m ? undefined : m)} data-months={m}>
                  {t('warranty.monthsN', { n: m })}
                </button>
              ))}
            </div>
          </div>
          {v.months ? (
            <div className="ios-row warranty-status-row">
              <span className="warranty-state" data-state={status.state} data-warranty-state={status.state}>
                {status.text}
              </span>
            </div>
          ) : null}
          {about?.supplier && (
            <FormRow label={t('warranty.seller2')}>
              <span className="dim">{about.supplier.name}</span>
            </FormRow>
          )}
        </div>
        {/* Its warranty cases: when it was handed to the seller and what came back */}
        {w && !w.none && (
          <div data-warranty-cases>
            <div className="group-title">{t('warranty.cases')}</div>
            {!!w.claims?.length && (
              <div className="ios-group warranty-claims">
                {w.claims.map((c) => (
                  <div key={c.id} className="ios-row">
                    <span className="label">{t(`warranty.result.${c.result}`)}</span>
                    <span className="value dim">{formatDate(c.at)}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="chip-row wrap" style={{ marginTop: 8 }}>
              {(['sent', 'replaced', 'charged', 'refused'] as const).map((r) => (
                <button key={r} type="button" className="chip" onClick={() => claim(r)} data-claim={r}>
                  {t(`warranty.result.${r}`)}
                </button>
              ))}
            </div>
          </div>
        )}
        <Button size="lg" loading={busy} onClick={save} leftSection={<IconCheck size={18} />} data-warranty-save>
          {t('warranty.save')}
        </Button>
        {target.itemId && empty && !photos.length && !v.code && (
          <Button variant="subtle" color="gray" onClick={noCard} data-warranty-none>
            {t('warranty.noCard')}
          </Button>
        )}
        {w && !w.none && (
          <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={remove} data-warranty-remove>
            {t('warranty.remove')}
          </Button>
        )}
      </Stack>
      {photoPick.inputs}
    </Modal>
  );
}
