import { Autocomplete, Button, Modal, Stack, TextInput, ThemeIcon } from '@mantine/core';
import { IconArrowBackUp, IconBox, IconCheck, IconPackageImport, IconPlus, IconTrash } from '@tabler/icons-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { CAR_MAKES, canonicalMake, canonicalModel, modelsFor } from '../../domain/carCatalog';
import { itemTitle } from '../../domain/items';
import { stockCar } from '../../domain/stock';
import type { StockPart } from '../../domain/types';
import { addStockPart, loadStock, putStockPart, removeStockPart, restoreStockPart, returnToStock, retakeStock, takeFromStock, undoTakeFromStock, updateStockPart, type StockInput, type StockJobLine, type StockRow } from '../../services/stock';
import { EmptyState, FormRow, List, ListRow, Money, MoneyInput, PageSkeleton, PlateText, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { typedOnly, useAction, useLang } from '../../ui/hooks';
import { useCalmQuery } from '../../ui/calmQuery';
import { SheetFor } from '../../ui/lazy';
import { QtyStepper } from '../../ui/QtyStepper';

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
  // Read by the tables' names (ui/calmQuery.ts): the shelf follows every job's lines, not only those it read last time.
  const rows = useCalmQuery(['stock', 'items', 'orders', 'vehicles'], loadStock, [], 800);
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
          <ThemeIcon variant="light" color={r.fits.length && r.left > 0 ? 'orange' : 'green'} size={40} radius="md">
            <IconBox size={20} />
          </ThemeIcon>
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
      <Button variant="light" leftSection={<IconPlus size={18} />} onClick={() => setOpen('new')} style={{ alignSelf: 'flex-start' }} data-stock-add>
        {t('stock.add')}
      </Button>
      {!rows.length && (
        <EmptyState icon={IconPackageImport} title={t('stock.empty')}>
          {t('stock.emptyHint')}
        </EmptyState>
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

/** A part onto the shelf, or one there changed: its name, car, kind, pieces, cost, number, brand, where it lies. */
export function StockSheet({ part, opened, onClose, preset }: { part?: StockPart; opened: boolean; onClose: () => void; preset?: Partial<StockInput> }) {
  const { t } = useTranslation();
  const { run, busy } = useAction({ exclusive: true });
  const [v, setV] = useState<StockInput>(() => ({ name: '', qty: 1, ...preset }));
  useEffect(() => {
    if (!opened) return;
    setV(
      part
        ? { name: part.name, partNumber: part.partNumber, brand: part.brand, kind: part.kind, make: part.make, model: part.model, qty: part.qty, costFils: part.costFils, place: part.place, supplierId: part.supplierId }
        : { name: '', qty: 1, ...preset },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, part?.id]);
  const models = useMemo(() => modelsFor(v.make ?? ''), [v.make]);
  const save = () =>
    void run(async () => {
      const input = { ...v, make: v.make ? canonicalMake(v.make) : undefined, model: v.make && v.model ? canonicalModel(v.make, v.model) : undefined };
      if (part) {
        const was = await updateStockPart(part.id, input);
        haptic('success');
        onClose();
        undoToast(t('common.saved'), t('common.undo'), () => void run(() => putStockPart(was)));
      } else {
        const p = await addStockPart(input);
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
        <div className="ios-group">
          <div className="ios-row left line-name">
            <TextInput aria-label={t('stock.name')} placeholder={t('stock.namePh')} value={v.name} onChange={(e) => setV({ ...v, name: e.currentTarget.value })} w="100%" data-autofocus={!part || undefined} data-stock-name />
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
              onChange={(m) => setV({ ...v, make: m, model: canonicalMake(m) !== canonicalMake(v.make ?? '') ? '' : v.model })}
              autoComplete="off"
              w="100%"
              data-stock-make
            />
          </div>
          {!!v.make?.trim() && (
            <div className="ios-row left">
              <Autocomplete aria-label={t('stock.model')} placeholder={t('stock.model')} data={models} filter={typedOnly} limit={8} value={v.model ?? ''} onChange={(m) => setV({ ...v, model: m })} autoComplete="off" w="100%" data-stock-model />
            </div>
          )}
        </div>
        <div className="chip-row wrap" aria-label={t('stock.kind')} data-stock-kinds>
          {KINDS.map((k) => (
            <button key={k} type="button" className="chip" data-active={v.kind === k} onClick={() => setV({ ...v, kind: v.kind === k ? undefined : k })}>
              {t(`stock.kinds.${k}`)}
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
          <FormRow label={t('stock.number')}>
            <TextInput aria-label={t('stock.number')} value={v.partNumber ?? ''} onChange={(e) => setV({ ...v, partNumber: e.currentTarget.value })} autoComplete="off" />
          </FormRow>
          <FormRow label={t('stock.brand')}>
            <TextInput aria-label={t('stock.brand')} value={v.brand ?? ''} onChange={(e) => setV({ ...v, brand: e.currentTarget.value })} autoComplete="off" />
          </FormRow>
          <FormRow label={t('stock.place')}>
            <TextInput aria-label={t('stock.place')} placeholder={t('stock.placePh')} value={v.place ?? ''} onChange={(e) => setV({ ...v, place: e.currentTarget.value })} autoComplete="off" />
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
    </Modal>
  );
}
