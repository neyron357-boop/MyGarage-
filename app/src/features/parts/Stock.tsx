import { Autocomplete, Button, Modal, Stack, Text, TextInput, ThemeIcon } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconArrowBackUp, IconBox, IconCameraPlus, IconCheck, IconPlus, IconTrash } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { CAR_MAKES, canonicalMake, canonicalModel, modelsFor } from '../../domain/carCatalog';
import { itemTitle } from '../../domain/items';
import { labelFill, type LabelField, type LabelRead } from '../../domain/partLabel';
import { stockCar } from '../../domain/stock';
import type { StockPart } from '../../domain/types';
import { aiOn } from '../../services/ai';
import { readPartLabel } from '../../services/partLabel';
import {
  addStockPart,
  loadStock,
  putStockPart,
  removeStockPart,
  restoreStockPart,
  returnToStock,
  retakeStock,
  saveStockPhotos,
  stockPhotos,
  takeFromStock,
  undoStockPhotos,
  undoTakeFromStock,
  updateStockPart,
  type StockInput,
  type StockJobLine,
  type StockRow,
} from '../../services/stock';
import { FormRow, List, ListRow, MediaImage, Money, MoneyInput, PageSkeleton, PlateText, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { typedOnly, useAction, useLang } from '../../ui/hooks';
import { useCalmQuery } from '../../ui/calmQuery';
import { SheetFor } from '../../ui/lazy';
import { usePhotoPick } from '../../ui/photoPick';
import { PhotoStrip, type StripPhoto } from '../../ui/PhotoStrip';
import { QtyStepper } from '../../ui/QtyStepper';
import { AiMark } from '../ai/Ai';
import { ShelfSection } from './Shelf';

/*
 * «Запчасти → Склад» (v1.24, the owner: «у нас в наличии есть несколько готовых автозапчастей и их нужно продавать… система должна
 * подсказывать»): the parts on the garage's own shelf — how many are left, for which car, where they lie; under each, the open jobs
 * that need it now («Взять» — onto that job's line, with «Отменить») and the jobs that took it («Вернуть»). A tap — its sheet.
 */

/** A car in a few words: «Toyota Camry», or «Любая машина». */
export function useCarWords() {
  const { t } = useTranslation();
  return (p: Pick<StockPart, 'name' | 'make' | 'model'>) => {
    const c = stockCar(p);
    return [c.make, c.model].filter(Boolean).join(' ') || t('stock.anyCar');
  };
}

export function StockTab() {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const { run } = useAction({ exclusive: true });
  // Read by the tables' names (ui/calmQuery.ts): the shelf follows every job's lines, not only those it read last time; v1.47.1 —
  // and the photos (`media`): a photo the sheet kept shows on its row at once.
  const rows = useCalmQuery(['stock', 'items', 'orders', 'vehicles', 'media'], loadStock, [], 800);
  const [open, setOpen] = useState<StockPart | 'new' | null>(null);
  const carWords = useCarWords();
  if (!rows) return <PageSkeleton />;
  const here = rows.filter((r) => r.left > 0);
  const gone = rows.filter((r) => r.left <= 0);

  const take = (r: StockRow, j: StockJobLine) =>
    void run(async () => {
      const { before, took } = await takeFromStock(j.item.id, r.part.id);
      haptic('success');
      undoToast(t('stock.took', { name: r.part.name, n: took }), t('common.undo'), () => void run(() => undoTakeFromStock(j.item.id, before)));
    });
  const giveBack = (r: StockRow, j: StockJobLine) =>
    void run(async () => {
      const before = await returnToStock(j.item.id);
      haptic('light');
      undoToast(t('stock.returned', { name: r.part.name }), t('common.undo'), () => void run(() => retakeStock(j.item.id, before)));
    });
  const jobWords = (j: StockJobLine) => [`№${j.order.number}`, [j.vehicle?.make, j.vehicle?.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ');

  const row = (r: StockRow) => {
    const p = r.part;
    const sub = [carWords(p), p.kind ? t(`stock.kinds.${p.kind}`) : '', p.partNumber ?? '', p.brand ?? '', p.place ?? ''].filter(Boolean);
    return (
      <ListRow
        key={p.id}
        onClick={() => setOpen(p)}
        dim={r.left <= 0}
        left={
          // v1.47.1: its photo, when the sheet kept one
          r.photo ? (
            <span className="stock-pic" data-stock-pic={p.id}>
              <MediaImage id={r.photo} h={40} w={40} radius="md" />
            </span>
          ) : (
            <ThemeIcon variant="light" color={r.fits.length && r.left > 0 ? 'orange' : 'green'} size={40} radius="md">
              <IconBox size={20} />
            </ThemeIcon>
          )
        }
        title={p.name}
        titleClamp={0}
        subtitle={sub.join(' · ')}
        right={
          <div className="stock-right">
            <span className="stock-qty tnum" data-stock-left={r.left}>
              {t('stock.pcs', { n: r.left })}
            </span>
            {p.costFils !== undefined && <Money fils={p.costFils} size="sm" />}
          </div>
        }
        below={
          r.fits.length || r.taken.length ? (
            <div className="stock-jobs" onClick={(e) => e.stopPropagation()} data-stock-jobs={p.id}>
              {r.left > 0 &&
                r.fits.map((j) => (
                  <div key={j.item.id} className="stock-job" data-stock-fit={j.item.id}>
                    <button type="button" className="stock-job-main" data-route={`/orders/${j.order.id}`} onClick={() => navigate(`/orders/${j.order.id}`)}>
                      <span className="stock-job-head">{t('stock.wanted')}</span>
                      <span className="stock-job-who stock-job-wrap">{jobWords(j)}</span>
                      <span className="stock-job-sub">
                        {j.vehicle && <PlateText plate={j.vehicle.plate} size="xs" />}
                        {j.near === 1 && <span className="stock-check">{t('stock.check')}</span>}
                      </span>
                    </button>
                    <Button size="compact-md" color="green" leftSection={<IconCheck size={16} />} onClick={() => take(r, j)} data-stock-take={j.item.id}>
                      {t('stock.take')}
                    </Button>
                  </div>
                ))}
              {r.taken.map((j) => (
                <div key={j.item.id} className="stock-job" data-stock-taken={j.item.id}>
                  <button type="button" className="stock-job-main" data-route={`/orders/${j.order.id}`} onClick={() => navigate(`/orders/${j.order.id}`)}>
                    <span className="stock-job-head stock-job-taken">
                      {t('stock.takenBy')} · {t('stock.pcs', { n: j.item.fromStock!.qty })}
                    </span>
                    <span className="stock-job-who stock-job-wrap">
                      {jobWords(j)} · {itemTitle(j.item, lang)}
                    </span>
                  </button>
                  {!['closed', 'cancelled'].includes(j.order.stage) && !j.item.done && (
                    <Button size="compact-md" variant="default" leftSection={<IconArrowBackUp size={16} />} onClick={() => giveBack(r, j)} data-stock-back={j.item.id}>
                      {t('stock.back')}
                    </Button>
                  )}
                </div>
              ))}
            </div>
          ) : undefined
        }
      />
    );
  };

  return (
    <Stack gap="md" data-stock>
      {/* v1.78: the standing stock — oils, fluids, filters: what is left, how long it lasts, the stocktaking, what came */}
      <ShelfSection />
      <div className="group-title">{t('stock.parts')}</div>
      <Button variant="light" leftSection={<IconPlus size={18} />} onClick={() => setOpen('new')} style={{ alignSelf: 'flex-start' }} data-stock-add>
        {t('stock.add')}
      </Button>
      {/* v1.78: under the shelf's oils and filters — a quiet line, not «Склад пуст» */}
      {!rows.length && (
        <Text size="sm" c="dimmed" px={4} data-stock-empty>
          {t('stock.emptyHint')}
        </Text>
      )}
      {!!here.length && <List animate>{here.map(row)}</List>}
      {!!gone.length && (
        <>
          <div className="group-title">{t('stock.gone')}</div>
          <List animate>{gone.map(row)}</List>
        </>
      )}
      <SheetFor value={open} keyboard={(v) => v === 'new'}>{(v, opened) => <StockSheet part={v === 'new' ? undefined : v} opened={opened} onClose={() => setOpen(null)} />}</SheetFor>
    </Stack>
  );
}

const KINDS: NonNullable<StockPart['kind']>[] = ['oem', 'aftermarket', 'used'];

/** A photo in the sheet: kept already (its media id), or taken now and kept with «Сохранить» (`file`, a local address). */
interface SheetPhoto extends StripPhoto {
  file?: File;
}

/**
 * A part onto the shelf, or one there changed: its name, car, kind, pieces, cost, number, brand, where it lies. v1.47.1 (the
 * owner's note #41: «сфоткать товар с названием товара и номерами деталей и бренд… чтобы автовставились поля, также с фото;
 * использовать ИИ мастерской»): its photos — the camera square beside the name (a tap — the camera, a hold — the phone's photos),
 * then the strip; each new photo the garage's AI reads (services/partLabel.ts) into the empty fields only, with «Отменить»; the
 * photos are kept with the part at «Сохранить».
 */
export function StockSheet({ part, opened, onClose, preset }: { part?: StockPart; opened: boolean; onClose: () => void; preset?: Partial<StockInput> }) {
  const { t } = useTranslation();
  const { run, busy } = useAction({ exclusive: true });
  const [v, setV] = useState<StockInput>(() => ({ name: '', qty: 1, ...preset }));
  const [photos, setPhotos] = useState<SheetPhoto[]>([]);
  /** Kept photos taken off in the sheet (gone at «Сохранить»). */
  const [dropped, setDropped] = useState<string[]>([]);
  /** The fields the AI filled from a photo (its mark beside them, until typed over). */
  const [byAi, setByAi] = useState<LabelField[]>([]);
  /** Photos the AI is reading now (from the moment taken — the picture made smaller first, then asked). */
  const [reading, setReading] = useState(0);
  // What the sheet holds now — a photo's read lands on what is there when it comes, not on what was there when it was taken.
  const now = useRef(v);
  now.current = v;
  const shown = useRef(photos);
  shown.current = photos;
  /** Which opening of the sheet a read belongs to: one that comes back after the sheet closed or turned to another part is dropped. */
  const opening = useRef(0);
  useEffect(() => {
    if (!opened) return;
    const n = ++opening.current;
    setV(
      part
        ? { name: part.name, partNumber: part.partNumber, brand: part.brand, kind: part.kind, make: part.make, model: part.model, qty: part.qty, costFils: part.costFils, place: part.place, supplierId: part.supplierId }
        : { name: '', qty: 1, ...preset },
    );
    setPhotos([]);
    setDropped([]);
    setByAi([]);
    setReading(0);
    if (part) void stockPhotos(part.id).then((ids) => n === opening.current && setPhotos(ids.map((id) => ({ id, removable: true }))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, part?.id]);
  // The local addresses of the photos taken now go with the sheet.
  useEffect(() => () => shown.current.forEach((p) => p.src && URL.revokeObjectURL(p.src)), []);
  useEffect(() => {
    if (!opened) opening.current++;
  }, [opened]);

  const models = useMemo(() => modelsFor(v.make ?? ''), [v.make]);

  /** A photo's read put into the empty fields — with «Отменить» (only what is still as the AI put it goes back). */
  const fillFrom = (read: LabelRead) => {
    const { next, filled } = labelFill(now.current, read);
    if (!filled.length) return;
    setV(next);
    setByAi((was) => [...new Set([...was, ...filled])]);
    haptic('light');
    undoToast(
      t('stock.filled'),
      t('common.undo'),
      () => {
        const cur: StockInput = { ...now.current };
        for (const k of filled) {
          if (cur[k] !== next[k]) continue;
          if (k === 'name') cur.name = '';
          else delete cur[k];
        }
        setV(cur);
        setByAi((was) => was.filter((k) => !filled.includes(k)));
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
      void readPartLabel(p.file!).then((read) => {
        if (n !== opening.current) return;
        setReading((k) => Math.max(0, k - 1));
        if (read) fillFrom(read);
        else notifications.show({ message: t('stock.notRead'), autoClose: 2500 });
      });
  };
  const pick = usePhotoPick(addPhotos, { multiple: true });
  const removePhoto = (p: StripPhoto) => {
    const it = photos.find((x) => x.id === p.id);
    if (!it) return;
    if (it.src) URL.revokeObjectURL(it.src);
    else setDropped((was) => [...was, it.id]);
    setPhotos((was) => was.filter((x) => x.id !== it.id));
  };
  /** A field typed over is the manager's: the AI's mark goes. */
  const typed = (k: LabelField, patch: Partial<StockInput>) => {
    setV({ ...v, ...patch });
    if (byAi.includes(k)) setByAi(byAi.filter((x) => x !== k));
  };
  const aiLabel = (label: string, k: LabelField) =>
    byAi.includes(k) ? (
      <span className="stock-ai-label">
        {label}
        <AiMark size={16} label={t('stock.byAi')} />
      </span>
    ) : (
      label
    );

  const save = () =>
    void run(async () => {
      const input = { ...v, make: v.make ? canonicalMake(v.make) : undefined, model: v.make && v.model ? canonicalModel(v.make, v.model) : undefined };
      const add = photos.flatMap((p) => (p.file ? [p.file] : []));
      if (part) {
        const was = await updateStockPart(part.id, input);
        const done = await saveStockPhotos(part.id, add, dropped);
        haptic('success');
        onClose();
        undoToast(t('common.saved'), t('common.undo'), () =>
          void run(async () => {
            await putStockPart(was);
            await undoStockPhotos(done);
          }),
        );
      } else {
        const p = await addStockPart(input);
        await saveStockPhotos(p.id, add);
        haptic('success');
        onClose();
        undoToast(t('stock.added', { name: p.name }), t('common.undo'), () => void run(() => removeStockPart(p.id)));
      }
    });
  const remove = () =>
    part &&
    void run(async () => {
      await removeStockPart(part.id);
      haptic('light');
      onClose();
      undoToast(t('stock.removed', { name: part.name }), t('common.undo'), () => void run(() => restoreStockPart(part.id)));
    });
  return (
    <Modal opened={opened} onClose={onClose} title={part ? t('stock.editTitle') : t('stock.addTitle')} classNames={{ content: 'sheet-grouped' }}>
      <Stack gap="lg" data-stock-sheet>
        {photos.length > 0 && <PhotoStrip photos={photos} onAdd={addPhotos} onRemove={removePhoto} name="stock" />}
        <div className="ios-group">
          <div className="ios-row left line-name stock-name" data-with-photo={!photos.length || undefined}>
            {!photos.length && (
              <button
                type="button"
                className="line-name-photo"
                aria-label={t('stock.shoot')}
                {...pick.handlers}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  if (pick.consumeClick()) return;
                  pick.camera();
                }}
                data-stock-shoot
              >
                <IconCameraPlus size={22} stroke={1.8} aria-hidden />
              </button>
            )}
            <TextInput aria-label={t('stock.name')} placeholder={t('stock.namePh')} value={v.name} onChange={(e) => typed('name', { name: e.currentTarget.value })} w="100%" data-autofocus={!part || undefined} data-stock-name />
            {reading > 0 ? <AiMark size={20} busy label={t('ai.working')} /> : byAi.includes('name') && <AiMark size={18} label={t('stock.byAi')} />}
          </div>
        </div>
        <div className="ios-group">
          <div className="ios-row left">
            <Autocomplete
              aria-label={t('stock.make')}
              placeholder={t('stock.make')}
              data={CAR_MAKES}
              filter={typedOnly}
              limit={8}
              value={v.make ?? ''}
              onChange={(m) => typed('make', { make: m, model: canonicalMake(m) !== canonicalMake(v.make ?? '') ? '' : v.model })}
              autoComplete="off"
              w="100%"
              data-stock-make
            />
            {byAi.includes('make') && <AiMark size={18} label={t('stock.byAi')} />}
          </div>
          {!!v.make?.trim() && (
            <div className="ios-row left">
              <Autocomplete aria-label={t('stock.model')} placeholder={t('stock.model')} data={models} filter={typedOnly} limit={8} value={v.model ?? ''} onChange={(m) => typed('model', { model: m })} autoComplete="off" w="100%" data-stock-model />
              {byAi.includes('model') && <AiMark size={18} label={t('stock.byAi')} />}
            </div>
          )}
        </div>
        <div className="chip-row wrap" aria-label={t('stock.kind')} data-stock-kinds>
          {KINDS.map((k) => (
            <button key={k} type="button" className="chip" data-active={v.kind === k} onClick={() => typed('kind', { kind: v.kind === k ? undefined : k })}>
              {t(`stock.kinds.${k}`)}
              {v.kind === k && byAi.includes('kind') && <AiMark size={14} label={t('stock.byAi')} />}
            </button>
          ))}
        </div>
        <div className="ios-group">
          <FormRow label={t('stock.qty')}>
            <QtyStepper value={v.qty} onChange={(n) => setV({ ...v, qty: Math.max(1, Math.round(n)) })} label={t('stock.qty')} />
          </FormRow>
          <FormRow label={t('stock.cost')}>
            <MoneyInput label={undefined} ariaLabel={t('stock.cost')} value={v.costFils} onChange={(f) => setV({ ...v, costFils: f })} />
          </FormRow>
          <FormRow label={aiLabel(t('stock.number'), 'partNumber')}>
            <TextInput aria-label={t('stock.number')} value={v.partNumber ?? ''} onChange={(e) => typed('partNumber', { partNumber: e.currentTarget.value })} autoComplete="off" data-stock-number />
          </FormRow>
          <FormRow label={aiLabel(t('stock.brand'), 'brand')}>
            <TextInput aria-label={t('stock.brand')} value={v.brand ?? ''} onChange={(e) => typed('brand', { brand: e.currentTarget.value })} autoComplete="off" data-stock-brand />
          </FormRow>
          <FormRow label={t('stock.place')}>
            <TextInput aria-label={t('stock.place')} placeholder={t('stock.placePh')} value={v.place ?? ''} onChange={(e) => setV({ ...v, place: e.currentTarget.value })} autoComplete="off" data-stock-place />
          </FormRow>
        </div>
        <Button size="lg" loading={busy} onClick={save} data-stock-save>
          {v.name.trim() ? t('stock.save') : t('stock.noName')}
        </Button>
        {part && (
          <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={remove} data-stock-remove>
            {t('stock.remove')}
          </Button>
        )}
      </Stack>
      {pick.inputs}
    </Modal>
  );
}
