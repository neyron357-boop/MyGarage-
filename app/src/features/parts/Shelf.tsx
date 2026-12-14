import { Autocomplete, Button, Group, Modal, Stack, Text, TextInput, ThemeIcon } from '@mantine/core';
import { IconCamera, IconDroplet, IconFilter, IconListCheck, IconPlus, IconTrash, IconTruckDelivery } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { CAR_MAKES, modelsFor } from '../../domain/carCatalog';
import { dayShort } from '../../domain/dates';
import { cansOf, FILTER_ROLES, gradeOf, inLitres, LITRE_ROLES, packOf, qtyText, roleOf, roundQty, shelfName } from '../../domain/shelf';
import type { ShelfRole, StockPart } from '../../domain/types';
import {
  addShelfProduct,
  countShelf,
  loadShelf,
  putShelfProduct,
  restockShelf,
  shelfHistory,
  undoShelfMoves,
  updateShelfProduct,
  type ShelfInput,
  type ShelfRow,
} from '../../services/shelf';
import { removeStockPart, restoreStockPart } from '../../services/stock';
import { useCalmQuery } from '../../ui/calmQuery';
import { FormRow, List, ListRow, MoneyInput, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { typedOnly, useAction } from '../../ui/hooks';
import { SheetFor } from '../../ui/lazy';
import { QtyStepper } from '../../ui/QtyStepper';
import { useQtyWords } from '../job/ShelfUse';

/*
 * «Запчасти → Склад → Масла и фильтры» (v1.78, the owner 14/12: «нету мониторинга остатков масла, то, что у нас на полке должны
 * всегда лежать»): the standing stock — each oil, fluid and filter with what is left (litres — and whole cans with the open one;
 * pieces), how long it lasts at its pace, «заканчивается» first (the least to keep — the app's own by its pace, or set by hand).
 * «Инвентаризация» and «Приход» — the shelf photographed (features/parts/Inventory.tsx); a tap — the product's sheet: count it,
 * what came, its history, its words.
 */

export const RoleIcon = ({ role, size = 20 }: { role?: ShelfRole; size?: number }) => (inLitres(role) ? <IconDroplet size={size} /> : <IconFilter size={size} />);

/** «14.5 л · 3 кан. + 2.5 л», «12 шт.». */
export function useAmountWords() {
  const { t } = useTranslation();
  const qtyWords = useQtyWords();
  return (p: Pick<StockPart, 'role' | 'packL'>, n: number) => {
    const main = qtyWords(p.role!, n);
    const c = inLitres(p.role) ? cansOf(n, p.packL) : undefined;
    if (!c || (c.cans === 0 && c.rest === n)) return { main };
    return { main, cans: c.rest > 0 ? t('shelf.cansAndRest', { cans: c.cans, rest: qtyText(c.rest) }) : t('shelf.cans', { count: c.cans }) };
  };
}

/** How long it lasts: «хватит на 5 дн.», «заканчивается», «закончилось». */
function usePaceWords() {
  const { t } = useTranslation();
  return (r: ShelfRow) => {
    if (r.left <= 0) return t('shelf.none');
    if (r.pace.low) return r.pace.days !== undefined ? t('shelf.lowDays', { count: Math.max(0, Math.floor(r.pace.days)) }) : t('shelf.low');
    if (r.pace.days !== undefined) return t('shelf.lasts', { count: Math.floor(r.pace.days) });
    return '';
  };
}

export function ShelfSection() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const rows = useCalmQuery(['stock', 'stockMoves', 'items'], () => loadShelf(), [], 700);
  const [open, setOpen] = useState<StockPart | 'new' | null>(null);
  const amount = useAmountWords();
  const pace = usePaceWords();
  if (!rows) return null;
  const low = rows.filter((r) => r.pace.low);
  const rest = rows.filter((r) => !r.pace.low);
  const fluids = rest.filter((r) => LITRE_ROLES.includes(r.part.role!));
  const filters = rest.filter((r) => FILTER_ROLES.includes(r.part.role!));

  const row = (r: ShelfRow) => {
    const p = r.part;
    const a = amount(p, r.left);
    const said = pace(r);
    const sub = [t(`shelf.roles.${p.role}`), p.grade && !shelfName(p).includes(p.grade) ? p.grade : '', p.place ?? ''].filter(Boolean).join(' · ');
    return (
      <ListRow
        key={p.id}
        onClick={() => setOpen(p)}
        left={
          <ThemeIcon variant="light" color={r.pace.low ? 'orange' : inLitres(p.role) ? 'yellow' : 'gray'} size={40} radius="md">
            <RoleIcon role={p.role} />
          </ThemeIcon>
        }
        title={shelfName(p)}
        titleClamp={2}
        subtitle={said ? `${sub}${sub ? ' · ' : ''}${said}` : sub}
        right={
          <div className="stock-right shelf-right" data-shelf-row={p.id} data-shelf-left={r.left} data-low={r.pace.low || undefined}>
            <span className="stock-qty tnum">{a.main}</span>
            {a.cans && <span className="shelf-cans tnum">{a.cans}</span>}
          </div>
        }
      />
    );
  };

  return (
    <Stack gap="sm" data-shelf>
      <Group justify="space-between" wrap="nowrap" className="shelf-head">
        <div className="group-title">{t('shelf.title')}</div>
        <Button size="compact-md" variant="subtle" leftSection={<IconPlus size={16} />} onClick={() => setOpen('new')} data-shelf-add>
          {t('shelf.add')}
        </Button>
      </Group>
      <div className="shelf-actions">
        <Button variant="light" leftSection={<IconListCheck size={18} />} data-route="/parts/count" onClick={() => navigate('/parts/count')} data-shelf-count>
          {t('shelf.count')}
        </Button>
        <Button variant="light" color="green" leftSection={<IconTruckDelivery size={18} />} data-route="/parts/count?in=1" onClick={() => navigate('/parts/count?in=1')} data-shelf-in>
          {t('shelf.arrive')}
        </Button>
      </div>
      {!rows.length && (
        <button type="button" className="shelf-start" onClick={() => navigate('/parts/count')} data-route="/parts/count" data-shelf-start>
          <IconCamera size={22} aria-hidden />
          <span>
            <b>{t('shelf.startTitle')}</b>
            <span>{t('shelf.startHint')}</span>
          </span>
        </button>
      )}
      {!!low.length && (
        <>
          <div className="group-title shelf-low-title" data-shelf-low>
            {t('shelf.lowN', { n: low.length })}
          </div>
          <List animate>{low.map(row)}</List>
        </>
      )}
      {!!fluids.length && (
        <>
          {(!!low.length || !!filters.length) && <div className="group-title">{t('shelf.fluids')}</div>}
          <List animate>{fluids.map(row)}</List>
        </>
      )}
      {!!filters.length && (
        <>
          <div className="group-title">{t('shelf.filters')}</div>
          <List animate>{filters.map(row)}</List>
        </>
      )}
      <SheetFor value={open} keyboard={(v) => v === 'new'}>
        {(v, opened) => <ShelfSheet part={v === 'new' ? undefined : v} row={v === 'new' ? undefined : rows.find((r) => r.part.id === v.id)} opened={opened} onClose={() => setOpen(null)} />}
      </SheetFor>
    </Stack>
  );
}

const ROLES: ShelfRole[] = ['engineOil', 'gearOil', 'coolant', 'brakeFluid', 'oilFilter', 'airFilter', 'cabinFilter', 'fuelFilter'];

/** An amount typed as people count it: whole cans and the open one's litres (oils), pieces (filters). */
export function AmountField({ role, packL, value, onChange, label }: { role?: ShelfRole; packL?: number; value: number; onChange: (n: number) => void; label: string }) {
  const { t } = useTranslation();
  if (!inLitres(role) || !packL) return <QtyStepper value={value} onChange={(n) => onChange(roundQty(n))} label={label} min={0} />;
  const c = cansOf(value, packL)!;
  const opens = [0, 0.25, 0.5, 0.75].map((f) => roundQty(f * packL));
  return (
    <div className="shelf-amount">
      <Group gap="xs" wrap="nowrap">
        <QtyStepper value={c.cans} onChange={(n) => onChange(roundQty(Math.round(n) * packL + c.rest))} label={label} min={0} />
        <Text size="sm" c="dimmed">
          {t('shelf.cansWord', { pack: qtyText(packL) })}
        </Text>
      </Group>
      <div className="chip-row wrap" aria-label={t('shelf.open')}>
        <Text size="sm" c="dimmed" mr={4}>
          {t('shelf.open')}
        </Text>
        {opens.map((o) => (
          <button key={o} type="button" className="chip" data-active={Math.abs(c.rest - o) < 0.01} onClick={() => onChange(roundQty(c.cans * packL + o))}>
            {o ? t('shelf.litres', { n: qtyText(o) }) : '—'}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * A product of the standing stock: what is left and its pace; «Пересчитать» (what is on the shelf now — a count), «Пришло» (an
 * arrival); its words (name, role, maker, grade, can, number, the car a filter is for, cost, the least to keep, where); its
 * history. Each with «Отменить».
 */
export function ShelfSheet({ part, row, opened, onClose, preset }: { part?: StockPart; row?: ShelfRow; opened: boolean; onClose: () => void; preset?: Partial<ShelfInput> }) {
  const { t } = useTranslation();
  const { run, busy } = useAction({ exclusive: true });
  const amount = useAmountWords();
  const [v, setV] = useState<ShelfInput>({ name: '', role: 'engineOil' });
  const [count, setCount] = useState(0);
  const [came, setCame] = useState(1);
  const [costPack, setCostPack] = useState<number | undefined>();
  const [history, setHistory] = useState<Awaited<ReturnType<typeof shelfHistory>>>([]);
  useEffect(() => {
    if (!opened) return;
    const init: ShelfInput = part
      ? { name: part.name, role: part.role!, brand: part.brand, grade: part.grade, packL: part.packL, partNumber: part.partNumber, make: part.make, model: part.model, costFils: part.costFils, minQty: part.minQty, place: part.place, supplierId: part.supplierId }
      : { name: '', role: 'engineOil', ...preset };
    setV(init);
    setCostPack(init.costFils !== undefined ? (inLitres(init.role) && init.packL ? Math.round(init.costFils * init.packL) : init.costFils) : undefined);
    setCount(row?.left ?? 0);
    setCame(1);
    setHistory([]);
    if (part) void shelfHistory(part.id).then(setHistory);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, part?.id]);
  const litres = inLitres(v.role);
  const pack = litres ? v.packL ?? packOf(v.name) : undefined;
  const unit = (n: number) => (litres ? t('shelf.litres', { n: qtyText(n) }) : t('shelf.pcs', { n: qtyText(n) }));
  const input = (): ShelfInput => ({ ...v, ...(pack ? { packL: pack } : {}), costFils: costPack !== undefined ? (litres && pack ? Math.round(costPack / pack) : costPack) : undefined });

  const typedName = (name: string) => {
    const role = roleOf(name);
    setV({ ...v, name, ...(!part && role ? { role } : {}), ...(!v.grade && gradeOf(name) ? { grade: gradeOf(name) } : {}), ...(!v.packL && packOf(name) ? { packL: packOf(name) } : {}) });
  };
  const save = () =>
    void run(async () => {
      if (part) {
        const was = await updateShelfProduct(part.id, input());
        haptic('success');
        onClose();
        undoToast(t('common.saved'), t('common.undo'), () => void run(() => putShelfProduct(was)));
      } else {
        const p = await addShelfProduct(input());
        const m = count > 0 ? await countShelf(p.id, count) : undefined;
        haptic('success');
        onClose();
        undoToast(t('shelf.added', { name: shelfName(p) }), t('common.undo'), () => void run(() => undoShelfMoves(m ? [m.id] : [], [p.id])));
      }
    });
  const recount = () =>
    part &&
    void run(async () => {
      const m = await countShelf(part.id, count, { place: v.place });
      haptic('success');
      onClose();
      undoToast(t('shelf.countedOne', { name: shelfName(part), n: unit(count) }), t('common.undo'), () => void run(() => undoShelfMoves([m.id])));
    });
  const arrive = () =>
    part &&
    void run(async () => {
      const qty = litres && pack ? came * pack : came;
      const cost = costPack !== undefined ? (litres && pack ? Math.round(costPack / pack) : costPack) : undefined;
      const m = await restockShelf(part.id, qty, cost !== undefined ? { costFils: cost } : {});
      haptic('success');
      onClose();
      undoToast(t('shelf.arrived', { name: shelfName(part), n: unit(qty) }), t('common.undo'), () => void run(() => undoShelfMoves([m.id])));
    });
  const remove = () =>
    part &&
    void run(async () => {
      await removeStockPart(part.id);
      haptic('light');
      onClose();
      undoToast(t('stock.removed', { name: shelfName(part) }), t('common.undo'), () => void run(() => restoreStockPart(part.id)));
    });
  const models = modelsFor(v.make ?? '');
  const a = row ? amount(row.part, row.left) : undefined;
  return (
    <Modal opened={opened} onClose={onClose} title={part ? shelfName(part) : t('shelf.addTitle')} classNames={{ content: 'sheet-grouped' }}>
      <Stack gap="lg" data-shelf-sheet-product>
        {part && row && a && (
          <div className="shelf-now" data-shelf-now={row.left}>
            <span className="shelf-now-n tnum">{a.main}</span>
            {a.cans && <span className="shelf-cans tnum">{a.cans}</span>}
            <span className="shelf-now-sub">
              {[
                row.pace.perDay > 0 ? t('shelf.perWeek', { n: unit(roundQty(row.pace.perDay * 7)) }) : '',
                row.pace.least !== undefined ? (row.pace.byHand ? t('shelf.least', { n: unit(row.pace.least) }) : t('shelf.leastAuto', { n: unit(row.pace.least) })) : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
        )}
        {part && (
          <>
            <div className="ios-group">
              <div className="ios-row left shelf-op">
                <Text fw={600}>{t('shelf.onShelfNow')}</Text>
                <AmountField role={v.role} packL={pack} value={count} onChange={setCount} label={t('shelf.onShelfNow')} />
              </div>
              <Button variant="light" m="sm" loading={busy} onClick={recount} data-shelf-recount>
                {t('shelf.saveCount', { n: unit(count) })}
              </Button>
            </div>
            <div className="ios-group">
              <div className="ios-row left shelf-op">
                <Text fw={600}>{litres && pack ? t('shelf.cameCans', { pack: qtyText(pack) }) : t('shelf.came')}</Text>
                <QtyStepper value={came} onChange={(n) => setCame(Math.max(1, Math.round(n)))} label={t('shelf.came')} />
              </div>
              <Button variant="light" color="green" m="sm" loading={busy} onClick={arrive} data-shelf-arrive>
                {t('shelf.addCame', { n: unit(litres && pack ? came * pack : came) })}
              </Button>
            </div>
          </>
        )}
        <div className="ios-group">
          <div className="ios-row left">
            <TextInput aria-label={t('shelf.name')} placeholder={t('shelf.namePh')} value={v.name} onChange={(e) => typedName(e.currentTarget.value)} w="100%" data-autofocus={!part || undefined} data-shelf-name />
          </div>
        </div>
        <div className="chip-row wrap" role="radiogroup" aria-label={t('shelf.role')} data-shelf-roles>
          {ROLES.map((r) => (
            <button key={r} type="button" role="radio" aria-checked={v.role === r} className="chip" data-active={v.role === r} onClick={() => setV({ ...v, role: r })}>
              {t(`shelf.roles.${r}`)}
            </button>
          ))}
        </div>
        {!part && (
          <div className="ios-group">
            <div className="ios-row left shelf-op">
              <Text fw={600}>{t('shelf.onShelfNow')}</Text>
              <AmountField role={v.role} packL={pack} value={count} onChange={setCount} label={t('shelf.onShelfNow')} />
            </div>
          </div>
        )}
        <div className="ios-group">
          <FormRow label={t('shelf.brand')}>
            <TextInput aria-label={t('shelf.brand')} value={v.brand ?? ''} onChange={(e) => setV({ ...v, brand: e.currentTarget.value })} autoComplete="off" data-shelf-brand />
          </FormRow>
          {litres && (
            <>
              <FormRow label={t('shelf.grade')}>
                <TextInput aria-label={t('shelf.grade')} placeholder="5W-30" value={v.grade ?? ''} onChange={(e) => setV({ ...v, grade: e.currentTarget.value })} autoComplete="off" data-shelf-grade />
              </FormRow>
              <FormRow label={t('shelf.pack')}>
                <TextInput
                  aria-label={t('shelf.pack')}
                  inputMode="decimal"
                  placeholder="4"
                  value={v.packL !== undefined ? String(v.packL) : ''}
                  onChange={(e) => {
                    const n = Number(e.currentTarget.value.replace(',', '.'));
                    setV({ ...v, packL: n > 0 ? n : undefined });
                  }}
                  autoComplete="off"
                  data-shelf-pack
                />
              </FormRow>
            </>
          )}
          {!litres && (
            <>
              <FormRow label={t('shelf.number')}>
                <TextInput aria-label={t('shelf.number')} value={v.partNumber ?? ''} onChange={(e) => setV({ ...v, partNumber: e.currentTarget.value })} autoComplete="off" data-shelf-number />
              </FormRow>
              <FormRow label={t('stock.make')}>
                <Autocomplete aria-label={t('stock.make')} data={CAR_MAKES} filter={typedOnly} limit={8} value={v.make ?? ''} onChange={(m) => setV({ ...v, make: m })} autoComplete="off" />
              </FormRow>
              {!!v.make?.trim() && (
                <FormRow label={t('stock.model')}>
                  <Autocomplete aria-label={t('stock.model')} data={models} filter={typedOnly} limit={8} value={v.model ?? ''} onChange={(m) => setV({ ...v, model: m })} autoComplete="off" />
                </FormRow>
              )}
            </>
          )}
          <FormRow label={litres && pack ? t('shelf.costCan') : t('shelf.costPcs')}>
            <MoneyInput label={undefined} ariaLabel={t('shelf.costPcs')} value={costPack} onChange={setCostPack} />
          </FormRow>
          <FormRow label={t('shelf.minQty')}>
            <TextInput
              aria-label={t('shelf.minQty')}
              inputMode="decimal"
              placeholder={row?.pace.least !== undefined && !row.pace.byHand ? t('shelf.minAuto', { n: qtyText(row.pace.least) }) : t('shelf.minAutoNone')}
              value={v.minQty !== undefined ? String(v.minQty) : ''}
              onChange={(e) => {
                const raw = e.currentTarget.value.trim();
                const n = Number(raw.replace(',', '.'));
                setV({ ...v, minQty: raw && n >= 0 ? n : undefined });
              }}
              autoComplete="off"
              data-shelf-min
            />
          </FormRow>
          <FormRow label={t('stock.place')}>
            <TextInput aria-label={t('stock.place')} placeholder={t('stock.placePh')} value={v.place ?? ''} onChange={(e) => setV({ ...v, place: e.currentTarget.value })} autoComplete="off" />
          </FormRow>
        </div>
        <Button size="lg" variant={part ? 'default' : 'filled'} loading={busy} disabled={!v.name.trim()} onClick={save} data-shelf-save-product>
          {v.name.trim() ? (part ? t('shelf.saveWords') : t('shelf.addOne')) : t('stock.noName')}
        </Button>
        {!!history.length && (
          <div>
            <div className="group-title">{t('shelf.history')}</div>
            <List>
              {history.map((h, k) => {
                const d = dayShort(h.at);
                const when = d.word ? t(`common.${d.word}`) : d.text;
                const what = h.why === 'count' ? t('shelf.hCount', { n: unit(h.counted ?? 0) }) : h.why === 'in' ? t('shelf.hIn') : t('shelf.hJob', { n: h.number ?? '' });
                return (
                  <ListRow
                    key={k}
                    title={what}
                    subtitle={[when, h.line].filter(Boolean).join(' · ')}
                    right={
                      <span className="tnum shelf-hist-qty" data-sign={h.qty > 0 ? 'in' : h.qty < 0 ? 'out' : undefined}>
                        {h.qty > 0 ? '+' : h.qty < 0 ? '−' : ''}
                        {unit(Math.abs(h.qty))}
                      </span>
                    }
                  />
                );
              })}
            </List>
          </div>
        )}
        {part && (
          <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={remove} data-shelf-remove>
            {t('shelf.remove')}
          </Button>
        )}
      </Stack>
    </Modal>
  );
}
