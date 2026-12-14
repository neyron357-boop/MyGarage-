import { Button, Group, Modal, Stack, Text, TextInput, ThemeIcon } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconCamera, IconCheck, IconPlus, IconTrash, IconTruckDelivery, IconX } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { gradeOf, inLitres, packOf, qtyText, roleOf, roundQty, shelfName, SHELF_ROLES } from '../../domain/shelf';
import { mergeSeen, productOf, sameThing, seenAmount, type ShelfSeen } from '../../domain/shelfRead';
import type { ShelfRole, StockPart } from '../../domain/types';
import { aiOn } from '../../services/ai';
import { aiTrust } from '../../services/aiTrust';
import { countShelf, countShelfRow, restockSeen, shelfLefts, shelfProducts, undoShelfMoves } from '../../services/shelf';
import { readShelfPhoto, SHELF_WORK } from '../../services/shelfPhoto';
import { useCalmQuery } from '../../ui/calmQuery';
import { List, ListRow, PageHeader, PageSkeleton, StickyBar, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction, usePhone } from '../../ui/hooks';
import { SheetFor } from '../../ui/lazy';
import { usePhotoPick } from '../../ui/photoPick';
import { QtyStepper } from '../../ui/QtyStepper';
import { AiMark, useAiWorking } from '../ai/Ai';
import { useAmountWords, RoleIcon } from './Shelf';

/*
 * «Инвентаризация» and «Приход» (v1.78, the owner: «придумай, как облегчить, автоматизировать вот эту инвентаризацию, чтобы
 * вначале весь остаток внести в приложение» — «фото полки + ИИ»; «фото коробок при приёмке»): shelf by shelf — a photo, the
 * garage's AI counts the cans and boxes on it (services/shelfPhoto.ts), each thing found among the products (or a new one); the
 * manager puts the counts right with a finger and taps «Полка готова»: each product's count is written — summed with what the same
 * stocktaking counted of it on the shelves before (a product on two shelves is counted once, whole). Anything can be added by hand,
 * a product not on any photo — from «Ещё не посчитаны». «Приход» — the same rows, put onto the shelf as an arrival. The session is
 * this device's own (localStorage): the app unloaded by the iPhone keeps the shelf being counted.
 */

interface Row {
  key: string;
  seen: ShelfSeen;
  /** The product it is (found or picked); `undefined` — a new one. */
  id?: string;
  /** The AI's own count of it (for the trust: put right by hand). */
  ai?: number;
}

interface Session {
  place: string;
  rows: Row[];
  /** What this stocktaking counted of each product so far (litres or pieces). */
  counted: Record<string, number>;
  /** Shelves done (for the next shelf's name). */
  shelves: number;
}

const KEY = (arrival: boolean) => (arrival ? 'mygarage.shelfIn' : 'mygarage.shelfCount');
const EMPTY: Session = { place: '', rows: [], counted: {}, shelves: 0 };

function readSession(arrival: boolean): Session {
  try {
    const s = JSON.parse(localStorage.getItem(KEY(arrival)) || 'null') as Session | null;
    if (s && Array.isArray(s.rows)) return { ...EMPTY, ...s };
  } catch {
    // a new one
  }
  return EMPTY;
}
function keepSession(arrival: boolean, s: Session) {
  try {
    if (!s.rows.length && !Object.keys(s.counted).length && !s.shelves) localStorage.removeItem(KEY(arrival));
    else localStorage.setItem(KEY(arrival), JSON.stringify(s));
  } catch {
    // kept in memory
  }
}

let rowKey = 0;
const nextKey = () => `r${Date.now().toString(36)}${(rowKey++).toString(36)}`;

/** The can a row's litres are counted in: the product's, else what was read, else none (asked). */
const packOfRow = (r: Row, products: StockPart[]) => products.find((p) => p.id === r.id)?.packL ?? r.seen.packL;

export function InventoryPage() {
  const { t } = useTranslation();
  const phone = usePhone();
  const [params] = useSearchParams();
  const arrival = params.get('in') === '1';
  const { run, busy } = useAction({ exclusive: true });
  const data = useCalmQuery(
    ['stock', 'stockMoves', 'items'],
    async () => {
      const products = await shelfProducts();
      return { products, left: await shelfLefts(products) };
    },
    [],
    700,
  );
  const [s, setS] = useState<Session>(() => readSession(arrival));
  useEffect(() => keepSession(arrival, s), [arrival, s]);
  const [shot, setShot] = useState<string | undefined>();
  useEffect(() => () => void (shot && URL.revokeObjectURL(shot)), [shot]);
  const [edit, setEdit] = useState<Row | null>(null);
  const [adding, setAdding] = useState(false);
  const reading = useAiWorking(SHELF_WORK);
  const amount = useAmountWords();
  const products = data?.products ?? [];
  const sRef = useRef(s);
  sRef.current = s;

  const place = s.place.trim() || t('shelf.shelfN', { n: s.shelves + 1 });
  const unit = (role: ShelfRole | undefined, n: number) => (inLitres(role) ? t('shelf.litres', { n: qtyText(n) }) : t('shelf.pcs', { n: qtyText(n) }));

  /** New rows onto the shelf being counted: the same thing twice — one row, counts added. */
  const addRows = (seen: (ShelfSeen & { id?: string })[], ai: boolean) =>
    setS((was) => {
      const rows = was.rows.map((r) => ({ ...r, seen: { ...r.seen } }));
      for (const x of seen) {
        const { id: given, ...one } = x;
        const id = given ?? productOf(one, products)?.id;
        const twin = rows.find((r) => (id && r.id === id) || (!id && !r.id && sameThing(r.seen, one) >= 2));
        if (twin) {
          [twin.seen] = mergeSeen([twin.seen, one]);
          if (ai) twin.ai = (twin.ai ?? 0) + one.count;
          continue;
        }
        rows.push({ key: nextKey(), seen: one, ...(id ? { id } : {}), ...(ai ? { ai: one.count } : {}) });
      }
      return { ...was, rows };
    });

  const fromPhotos = (files: File[]) =>
    void run(async () => {
      const pics = files.filter((f) => f.type.startsWith('image/'));
      if (!pics.length) return;
      setShot(URL.createObjectURL(pics[pics.length - 1]));
      if (!aiOn()) {
        notifications.show({ message: t('shelf.noAi'), color: 'orange' });
        return;
      }
      let got = 0;
      let none = true;
      for (const f of pics) {
        const seen = await readShelfPhoto(f);
        if (seen === undefined) continue;
        none = false;
        got += seen.length;
        if (seen.length) addRows(seen, true);
      }
      if (none) notifications.show({ message: t('shelf.noAi'), color: 'orange' });
      else if (!got) notifications.show({ message: t('shelf.nothingSeen') });
      else haptic('success');
    });
  const pick = usePhotoPick(fromPhotos, { multiple: true });

  const setRow = (key: string, patch: Partial<Row> | null) =>
    setS((was) => ({ ...was, rows: patch === null ? was.rows.filter((r) => r.key !== key) : was.rows.map((r) => (r.key === key ? { ...r, ...patch } : r)) }));

  /** Rows whose litres cannot be counted: no can size known. */
  const noPack = s.rows.filter((r) => inLitres(r.seen.role) && !packOfRow(r, products) && r.seen.count > 0);
  const ready = s.rows.filter((r) => !noPack.includes(r));

  const trust = (rows: Row[]) => {
    const fromAi = rows.filter((r) => r.ai !== undefined);
    if (!fromAi.length) return 0;
    aiTrust('shelf', 'taken', fromAi.length);
    const edited = fromAi.filter((r) => r.ai !== r.seen.count).length;
    if (edited) aiTrust('shelf', 'edited', edited);
    return fromAi.length;
  };

  const shelfDone = () =>
    void run(async () => {
      const was = sRef.current;
      const rows = ready.map((r) => ({ seen: r.seen, ...(r.id ? { id: r.id } : {}), ...(packOfRow(r, products) ? { packL: packOfRow(r, products) } : {}) }));
      if (!rows.length) return;
      const ai = trust(ready);
      if (arrival) {
        const done = await restockSeen(rows);
        haptic('success');
        setS((x) => ({ ...x, rows: x.rows.filter((r) => !ready.includes(r)), shelves: x.shelves + 1 }));
        undoToast(t('shelf.cameSaved', { count: done.moves.length }), t('common.undo'), () =>
          void run(async () => {
            await undoShelfMoves(done.moves, done.made);
            if (ai) aiTrust('shelf', 'undone', ai);
            setS(was);
          }),
        );
        return;
      }
      const done = await countShelfRow(rows, was.counted, place);
      haptic('success');
      setS((x) => ({ ...x, rows: x.rows.filter((r) => !ready.includes(r)), counted: done.counted, shelves: x.shelves + 1, place: '' }));
      setShot(undefined);
      undoToast(t('shelf.shelfSaved', { place, count: rows.length }), t('common.undo'), () =>
        void run(async () => {
          await undoShelfMoves(done.moves, done.made);
          if (ai) aiTrust('shelf', 'undone', ai);
          setS(was);
        }),
      );
    });

  /** The products the stocktaking has not counted: none on any shelf — 0, when the manager says so. */
  const notCounted = arrival ? [] : products.filter((p) => s.counted[p.id] === undefined && !s.rows.some((r) => r.id === p.id));
  const zeroAll = () =>
    void run(async () => {
      const was = sRef.current;
      const ids = notCounted.map((p) => p.id);
      const moves: string[] = [];
      for (const id of ids) moves.push((await countShelf(id, 0)).id);
      haptic('success');
      setS((x) => ({ ...x, counted: { ...x.counted, ...Object.fromEntries(ids.map((id) => [id, 0])) } }));
      undoToast(t('shelf.zeroed', { count: ids.length }), t('common.undo'), () =>
        void run(async () => {
          await undoShelfMoves(moves);
          setS(was);
        }),
      );
    });

  const finish = () => {
    setS(EMPTY);
    setShot(undefined);
    try {
      localStorage.removeItem(KEY(arrival));
    } catch {
      // nothing kept
    }
    window.history.back();
  };

  const countedIds = Object.keys(s.counted);
  const known = useMemo(() => [...new Set(products.map((p) => p.place).filter(Boolean) as string[])].slice(0, 8), [products]);
  if (!data) return <PageSkeleton />;

  const row = (r: Row) => {
    const p = products.find((x) => x.id === r.id);
    const pack = packOfRow(r, products);
    const litres = inLitres(r.seen.role);
    const now = p ? data.left.get(p.id) ?? 0 : undefined;
    const amountNow = seenAmount(r.seen, pack);
    const sub = [
      p ? t('shelf.hasNow', { n: amount(p, now ?? 0).main }) : t('shelf.isNew'),
      litres && r.seen.openL ? t('shelf.plusOpen', { n: qtyText(r.seen.openL) }) : '',
      litres && pack && r.seen.count ? `= ${unit(r.seen.role, amountNow)}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    return (
      <ListRow
        key={r.key}
        onClick={() => setEdit(r)}
        left={
          <ThemeIcon variant="light" color={r.seen.unsure || noPack.includes(r) ? 'orange' : p ? (litres ? 'yellow' : 'gray') : 'green'} size={40} radius="md">
            <RoleIcon role={r.seen.role} />
          </ThemeIcon>
        }
        title={
          <>
            {p ? shelfName(p) : r.seen.name}
            {r.ai !== undefined && (
              <span className="shelf-ai-mark">
                <AiMark size={15} label={t('shelf.byAi')} />
              </span>
            )}
          </>
        }
        titleClamp={3}
        subtitle={
          <span data-inv-sub>
            {noPack.includes(r) ? <span className="shelf-warn">{t('shelf.needPack')}</span> : r.seen.unsure ? <span className="shelf-warn">{t('shelf.unsure')} · </span> : null}
            {!noPack.includes(r) && sub}
          </span>
        }
        below={
          <span className="shelf-row-qty" onClick={(e) => e.stopPropagation()} data-inv-row={r.id ?? 'new'} data-inv-count={r.seen.count}>
            <QtyStepper value={r.seen.count} onChange={(n) => setRow(r.key, { seen: { ...r.seen, count: Math.max(0, Math.round(n)) } })} label={r.seen.name} min={0} />
            <span className="shelf-row-unit">{litres && pack ? t('shelf.cansWord', { pack: qtyText(pack) }) : litres ? '' : t('shelf.pcsWord')}</span>
          </span>
        }
      />
    );
  };

  return (
    <>
      <PageHeader back={phone} title={arrival ? t('shelf.inTitle') : t('shelf.countTitle')} />
      <Stack gap="md" data-inventory={arrival ? 'in' : 'count'}>
        {!arrival && (
          <div className="ios-group">
            <div className="ios-row left">
              <TextInput
                aria-label={t('shelf.place')}
                placeholder={t('shelf.shelfN', { n: s.shelves + 1 })}
                value={s.place}
                onChange={(e) => setS({ ...s, place: e.currentTarget.value })}
                autoComplete="off"
                w="100%"
                data-inv-place
              />
            </div>
            {!!known.length && (
              <div className="chip-row fade-row shelf-places">
                {known.map((k) => (
                  <button key={k} type="button" className="chip" data-active={s.place === k} onClick={() => setS({ ...s, place: s.place === k ? '' : k })}>
                    {k}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <button
          type="button"
          className="shelf-shoot"
          {...pick.handlers}
          onClick={() => {
            if (pick.consumeClick()) return;
            pick.camera();
          }}
          disabled={reading}
          data-inv-shoot
        >
          {reading ? <AiMark size={26} busy /> : arrival ? <IconTruckDelivery size={26} aria-hidden /> : <IconCamera size={26} aria-hidden />}
          <span>
            <b>{reading ? t('shelf.reading') : arrival ? t('shelf.shootIn') : t('shelf.shoot', { place })}</b>
            <span>{t('shelf.shootHint')}</span>
          </span>
        </button>
        {shot && (
          <div className="shelf-shot">
            <img src={shot} alt="" />
          </div>
        )}
        {!!s.rows.length && (
          <div data-inv-rows>
            <div className="group-title">
              {arrival ? t('shelf.cameRows') : place} <span className="count">{s.rows.length}</span>
            </div>
            <List animate>{s.rows.map(row)}</List>
          </div>
        )}
        <Button variant="subtle" leftSection={<IconPlus size={18} />} onClick={() => setAdding(true)} data-inv-add>
          {t('shelf.addRow')}
        </Button>
        {!arrival && !!countedIds.length && (
          <div data-inv-counted>
            <div className="group-title">
              {t('shelf.countedSoFar')} <span className="count">{countedIds.length}</span>
            </div>
            <List>
              {countedIds.map((id) => {
                const p = products.find((x) => x.id === id);
                if (!p) return null;
                return (
                  <ListRow
                    key={id}
                    left={
                      <ThemeIcon variant="light" color="green" size={32} radius="md">
                        <IconCheck size={18} />
                      </ThemeIcon>
                    }
                    title={shelfName(p)}
                    titleClamp={1}
                    right={<span className="tnum stock-qty">{amount(p, s.counted[id]).main}</span>}
                  />
                );
              })}
            </List>
          </div>
        )}
        {!!notCounted.length && (!!countedIds.length || !!s.rows.length) && (
          <div data-inv-not-counted>
            <div className="group-title">
              {t('shelf.notCounted')} <span className="count">{notCounted.length}</span>
            </div>
            <List>
              {notCounted.map((p) => (
                <ListRow
                  key={p.id}
                  onClick={() => addRows([{ id: p.id, name: p.name, role: p.role!, count: 0, ...(p.packL ? { packL: p.packL } : {}), ...(p.brand ? { brand: p.brand } : {}), ...(p.grade ? { grade: p.grade } : {}) }], false)}
                  left={
                    <ThemeIcon variant="light" color="gray" size={32} radius="md">
                      <RoleIcon role={p.role} size={18} />
                    </ThemeIcon>
                  }
                  title={shelfName(p)}
                  titleClamp={1}
                  subtitle={t('shelf.hasNow', { n: amount(p, data.left.get(p.id) ?? 0).main })}
                  right={<IconPlus size={18} className="dim" />}
                />
              ))}
            </List>
            {!!countedIds.length && (
              <Button mt="xs" fullWidth variant="subtle" color="gray" onClick={zeroAll} loading={busy} data-inv-zero>
                {t('shelf.allZero')}
              </Button>
            )}
          </div>
        )}
        {(!!countedIds.length || (arrival && s.shelves > 0)) && !s.rows.length && (
          <Button variant="default" size="lg" onClick={finish} data-inv-finish>
            {t('shelf.finish')}
          </Button>
        )}
      </Stack>
      {!!s.rows.length && (
        <StickyBar>
          <Button size="lg" fullWidth color={arrival ? 'green' : undefined} loading={busy} disabled={!ready.length} onClick={shelfDone} data-inv-done>
            {!ready.length ? t('shelf.needPackN', { count: noPack.length }) : arrival ? t('shelf.toShelf', { count: ready.length }) : t('shelf.shelfDone', { count: ready.length })}
          </Button>
        </StickyBar>
      )}
      {pick.inputs}
      <SheetFor value={edit}>
        {(r, opened) => (
          <RowSheet
            row={s.rows.find((x) => x.key === r.key) ?? r}
            products={products}
            opened={opened}
            onClose={() => setEdit(null)}
            onChange={(patch) => setRow(r.key, patch)}
            onRemove={() => {
              setRow(r.key, null);
              setEdit(null);
            }}
          />
        )}
      </SheetFor>
      <SheetFor value={adding ? true : null} keyboard={() => true}>
        {(_, opened) => (
          <AddSheet
            products={products}
            opened={opened}
            onClose={() => setAdding(false)}
            onPick={(seen) => {
              addRows([seen], false);
              setAdding(false);
            }}
          />
        )}
      </SheetFor>
    </>
  );
}

const PACKS = [1, 4, 5, 18, 20, 208];

/** A row of the shelf: which product it is (or a new one), its kind and can, how many full cans and litres in the open one. */
function RowSheet({ row, products, opened, onClose, onChange, onRemove }: { row: Row; products: StockPart[]; opened: boolean; onClose: () => void; onChange: (p: Partial<Row>) => void; onRemove: () => void }) {
  const { t } = useTranslation();
  const r = row.seen;
  const litres = inLitres(r.role);
  const pack = packOfRow(row, products);
  const same = products.filter((p) => p.role === r.role);
  const set = (seen: Partial<ShelfSeen>) => onChange({ seen: { ...r, ...seen } });
  return (
    <Modal opened={opened} onClose={onClose} title={r.name} classNames={{ content: 'sheet-grouped' }}>
      <Stack gap="lg" data-inv-sheet>
        <div className="ios-group">
          <div className="ios-row left shelf-op">
            <Text fw={600}>{litres && pack ? t('shelf.cansWord', { pack: qtyText(pack) }) : t('shelf.howManyPcs')}</Text>
            <QtyStepper value={r.count} onChange={(n) => set({ count: Math.max(0, Math.round(n)) })} label={r.name} min={0} />
          </div>
          {litres && pack && (
            <div className="chip-row wrap shelf-open-row">
              <Text size="sm" c="dimmed" mr={4}>
                {t('shelf.open')}
              </Text>
              {[0, 0.25, 0.5, 0.75].map((f) => {
                const o = roundQty(f * pack);
                return (
                  <button key={o} type="button" className="chip" data-active={Math.abs((r.openL ?? 0) - o) < 0.01} onClick={() => set({ openL: o || undefined })}>
                    {o ? t('shelf.litres', { n: qtyText(o) }) : '—'}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        {litres && !products.find((p) => p.id === row.id)?.packL && (
          <div>
            <div className="group-title">{t('shelf.pack')}</div>
            <div className="chip-row wrap" data-inv-packs>
              {PACKS.map((n) => (
                <button key={n} type="button" className="chip" data-active={r.packL === n} onClick={() => set({ packL: n })}>
                  {t('shelf.litres', { n })}
                </button>
              ))}
            </div>
          </div>
        )}
        {!row.id && (
          <div>
            <div className="group-title">{t('shelf.role')}</div>
            <div className="chip-row wrap" role="radiogroup" aria-label={t('shelf.role')}>
              {SHELF_ROLES.map((x) => (
                <button key={x} type="button" role="radio" aria-checked={r.role === x} className="chip" data-active={r.role === x} onClick={() => set({ role: x })}>
                  {t(`shelf.roles.${x}`)}
                </button>
              ))}
            </div>
          </div>
        )}
        <div>
          <div className="group-title">{t('shelf.whichProduct')}</div>
          <List>
            <ListRow
              onClick={() => onChange({ id: undefined })}
              left={<span className="shelf-radio" data-on={!row.id || undefined} />}
              title={t('shelf.newProduct')}
              subtitle={r.name}
              titleClamp={1}
            />
            {same.map((p) => (
              <ListRow key={p.id} onClick={() => onChange({ id: p.id })} left={<span className="shelf-radio" data-on={row.id === p.id || undefined} />} title={shelfName(p)} titleClamp={2} />
            ))}
          </List>
        </div>
        <Group grow>
          <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={onRemove} data-inv-remove>
            {t('shelf.removeRow')}
          </Button>
          <Button variant="light" leftSection={<IconCheck size={16} />} onClick={onClose}>
            {t('common.done')}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/** A thing added by hand: a product of the stock (searched), or a new one by its name. */
function AddSheet({ products, opened, onClose, onPick }: { products: StockPart[]; opened: boolean; onClose: () => void; onPick: (s: ShelfSeen & { id?: string }) => void }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  useEffect(() => {
    if (opened) setQ('');
  }, [opened]);
  const words = q.trim().toUpperCase().split(/\s+/).filter(Boolean);
  const found = products.filter((p) => words.every((w) => `${shelfName(p)} ${p.partNumber ?? ''}`.toUpperCase().includes(w))).slice(0, 30);
  const name = q.trim().toUpperCase();
  const role = roleOf(name);
  return (
    <Modal opened={opened} onClose={onClose} title={t('shelf.addRow')} classNames={{ content: 'sheet-grouped' }}>
      <Stack gap="md" data-inv-add-sheet>
        <div className="ios-group">
          <div className="ios-row left">
            <TextInput
              aria-label={t('shelf.name')}
              placeholder={t('shelf.searchPh')}
              value={q}
              onChange={(e) => setQ(e.currentTarget.value)}
              autoFocus
              data-autofocus
              w="100%"
              rightSection={
                q ? (
                  <button type="button" className="compact-icon" aria-label={t('common.clear')} onClick={() => setQ('')}>
                    <IconX size={16} />
                  </button>
                ) : null
              }
              autoComplete="off"
              data-inv-add-q
            />
          </div>
        </div>
        <List>
          {!!name && !found.some((p) => shelfName(p).toUpperCase() === name) && (
            <ListRow
              onClick={() => onPick({ name, role: role ?? 'engineOil', count: 1, ...(gradeOf(name) ? { grade: gradeOf(name) } : {}), ...(packOf(name) ? { packL: packOf(name) } : {}) })}
              left={
                <ThemeIcon variant="light" color="green" size={32} radius="md">
                  <IconPlus size={18} />
                </ThemeIcon>
              }
              title={t('shelf.addNew', { name })}
              titleClamp={2}
              data-route={undefined}
            />
          )}
          {found.map((p) => (
            <ListRow
              key={p.id}
              onClick={() => onPick({ id: p.id, name: p.name, role: p.role!, count: 1, ...(p.packL ? { packL: p.packL } : {}), ...(p.brand ? { brand: p.brand } : {}), ...(p.grade ? { grade: p.grade } : {}) })}
              left={
                <ThemeIcon variant="light" color="gray" size={32} radius="md">
                  <RoleIcon role={p.role} size={18} />
                </ThemeIcon>
              }
              title={shelfName(p)}
              titleClamp={2}
            />
          ))}
        </List>
      </Stack>
    </Modal>
  );
}
