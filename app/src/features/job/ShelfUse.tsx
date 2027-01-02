import { Button, Modal, Stack, Text, TextInput } from '@mantine/core';
import { IconDroplet, IconFilter } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { inLitres, qtyText, roundQty, shelfName, shelfShort, type PlannedUse } from '../../domain/shelf';
import type { OrderItem, ShelfRole } from '../../domain/types';
import { putLineShelf, setLineShelf, shelfForJob, type JobShelf, type ShelfChoice } from '../../services/shelf';
import { useCalmQuery } from '../../ui/calmQuery';
import { undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction } from '../../ui/hooks';
import { SheetFor } from '../../ui/lazy';
import { QtyStepper } from '../../ui/QtyStepper';

/*
 * The standing stock on a job (v1.79, domain/shelf.ts): what each line uses off the shelf — under the line («HAVOLINE 5W-30 ·
 * 4.5 л · WIX WL7200»), and at «Готово» («С полки уйдёт»: what the invoice takes off, how much is left after). A tap — the
 * product's sheet: another product of its role, the litres, «не с полки» — kept on the line (by hand), with «Отменить».
 */

/** A job's plan of the shelf, read calmly (other jobs take from the shelf too); nothing when its lines use none. */
export function useJobShelf(orderId: string | undefined, items: OrderItem[] | undefined): JobShelf | undefined {
  const key = (items ?? []).map((i) => `${i.id}:${i.titleEn ?? ''}:${i.titleRu ?? ''}:${i.approvalState}:${i.unconfirmed ?? ''}:${i.qty}:${i.unit}:${i.supplierId ?? ''}:${i.costPriceFils ? 1 : ''}:${i.outsource ? 1 : ''}:${i.customerSupplied ? 1 : ''}:${i.fromStock ? 1 : ''}:${JSON.stringify(i.shelf ?? '')}`).join('|');
  return useCalmQuery(['stock', 'stockMoves', 'items', 'expenses'], () => (orderId && items?.length ? shelfForJob(orderId) : Promise.resolve(undefined)), [orderId, key], 600) ?? undefined;
}

/** «4.5 л», «1 шт.». */
export function useQtyWords() {
  const { t } = useTranslation();
  return (role: ShelfRole, n: number) => (inLitres(role) ? t('shelf.litres', { n: qtyText(n) }) : t('shelf.pcs', { n: qtyText(n) }));
}

const RoleIcon = ({ role, size = 15 }: { role: ShelfRole; size?: number }) => (inLitres(role) ? <IconDroplet size={size} stroke={2} aria-hidden /> : <IconFilter size={size} stroke={2} aria-hidden />);

/** Nothing is picked off the shelf for it yet. */
export const shelfUnpicked = (u: PlannedUse, js: JobShelf) => !u.off && !(u.id && js.products.has(u.id));

/** Of a line's uses — the one its row says (v1.166, №9: one mark a line): what is still to pick, else the first. The rest are at «Готово». */
export const oneUse = (uses: PlannedUse[], js: JobShelf): PlannedUse | undefined => uses.find((u) => shelfUnpicked(u, js)) ?? uses.find((u) => !u.off) ?? uses[0];

/** A job's line's second line: what it uses off the shelf («HAVOLINE 5W-30 · 4.5 л»); a tap — its sheet. */
export function ShelfLineNote({ use: u, js, onOpen }: { use: PlannedUse; js: JobShelf; onOpen: (u: PlannedUse) => void }) {
  const { t } = useTranslation();
  const qtyWords = useQtyWords();
  const p = u.id ? js.products.get(u.id) : undefined;
  return (
    <div className="shelf-note" onClick={(e) => e.stopPropagation()} data-shelf-note>
      <button type="button" className="shelf-chip" data-pick={!p && !u.off ? 'none' : undefined} data-out={u.out ? 'true' : undefined} onClick={() => onOpen(u)} data-shelf-use={u.role}>
        <span>{u.off ? t('shelf.off', { role: t(`shelf.roles.${u.role}`) }) : p ? shelfShort(p) : t(`shelf.roles.${u.role}`)}</span>
        {/* (v1.154.1: what to do — whole, never cut off) */}
        {!p && !u.off && ' '}
        {!p && !u.off && <span className="shelf-chip-qty">{`— ${t('shelf.pick')}`}</span>}
        {p && !u.off && <span className="shelf-chip-qty">{` · ${qtyWords(u.role, u.qty)}`}</span>}
      </button>
    </div>
  );
}

/** At «Готово»: what the invoice takes off the shelf — each use, how much, what is left after; a tap — its sheet. */
export function ShelfOutBlock({ orderId, items, lineIds }: { orderId: string; items: OrderItem[]; lineIds: Set<string> }) {
  const { t } = useTranslation();
  const qtyWords = useQtyWords();
  const js = useJobShelf(orderId, items);
  const [open, setOpen] = useState<PlannedUse | null>(null);
  const uses = js?.plan.filter((u) => lineIds.has(u.lineId) && !u.out) ?? [];
  if (!js || !uses.length) return null;
  // what the shelf has after each use, the uses of one product counted together
  const taking = new Map<string, number>();
  for (const u of uses) if (u.id) taking.set(u.id, roundQty((taking.get(u.id) ?? 0) + u.qty));
  return (
    <div className="shelf-out" data-shelf-out>
      <Text size="sm" fw={700} mb={4}>
        {t('shelf.goesOff')}
      </Text>
      {uses.map((u) => {
        const p = u.id ? js.products.get(u.id) : undefined;
        const left = p ? roundQty((js.left.get(p.id) ?? 0) - (taking.get(p.id) ?? 0)) : 0;
        const ask = !p && !u.off;
        return (
          <button key={`${u.lineId}:${u.role}`} type="button" className="shelf-out-row" data-pick={ask ? 'none' : undefined} onClick={() => setOpen(u)} data-shelf-out-row={u.role}>
            <span className="shelf-out-icon">
              <RoleIcon role={u.role} size={18} />
            </span>
            <span className="shelf-out-main">
              <span className="shelf-out-name">{u.off ? t('shelf.off', { role: t(`shelf.roles.${u.role}`) }) : p ? shelfName(p) : `${t(`shelf.roles.${u.role}`)} — ${t('shelf.pick')}`}</span>
              {p && (
                <span className="shelf-out-sub" data-short={left < 0 || undefined}>
                  {left < 0 ? t('shelf.onlyLeft', { n: qtyWords(u.role, js.left.get(p.id) ?? 0) }) : t('shelf.leftAfter', { n: qtyWords(u.role, left) })}
                  {u.litres === 'pack' && <span className="shelf-ask"> · {t('shelf.askLitres')}</span>}
                </span>
              )}
            </span>
            {p && (
              <span className="shelf-out-qty tnum" data-litres={u.litres}>
                {qtyWords(u.role, u.qty)}
              </span>
            )}
          </button>
        );
      })}
      <ShelfUseSheetFor use={open} js={js} onClose={() => setOpen(null)} />
    </div>
  );
}

/** The sheet of a line's use, opened by a value. */
export function ShelfUseSheetFor({ use, js, onClose }: { use: PlannedUse | null; js: JobShelf | undefined; onClose: () => void }) {
  return <SheetFor value={use && js ? { use, js } : null}>{(v, opened) => <ShelfUseSheet use={v.use} js={v.js} opened={opened} onClose={onClose} />}</SheetFor>;
}

/** The usual litres an engine takes (a tap) — the field for the rest. */
const LITRES = [1, 3, 3.5, 4, 4.5, 5, 5.5, 6, 7, 8];

/**
 * A line's use of the shelf: which product (of its role, the most left first), how much (litres: a tap on the usual, or typed;
 * filters: pieces), «Не с полки», and — when set by hand — back to the app's own. Kept on the line with «Отменить».
 */
function ShelfUseSheet({ use, js, opened, onClose }: { use: PlannedUse; js: JobShelf; opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const qtyWords = useQtyWords();
  const { run, busy } = useAction({ exclusive: true });
  const litres = inLitres(use.role);
  const [id, setId] = useState<string | undefined>(use.id);
  const [qty, setQty] = useState(use.qty > 0 ? use.qty : litres ? 4 : 1);
  const [typed, setTyped] = useState('');
  useEffect(() => {
    if (!opened) return;
    setId(use.id);
    setQty(use.qty > 0 ? use.qty : litres ? 4 : 1);
    setTyped('');
  }, [opened, use, litres]);
  const products = js.byRole.get(use.role) ?? [];
  const keep = (choice: ShelfChoice, said: string) =>
    void run(async () => {
      const before = await setLineShelf(use.lineId, use.role, choice);
      haptic('success');
      onClose();
      undoToast(said, t('common.undo'), () => void run(() => putLineShelf(use.lineId, before)));
    });
  const p = id ? js.products.get(id) : undefined;
  return (
    <Modal opened={opened} onClose={onClose} title={t(`shelf.roles.${use.role}`)} classNames={{ content: 'sheet-grouped' }}>
      <Stack gap="lg" data-shelf-sheet={use.role}>
        <div className="ios-group" role="radiogroup" aria-label={t(`shelf.roles.${use.role}`)}>
          {products.map((x) => (
            <button key={x.id} type="button" role="radio" aria-checked={id === x.id} className="shelf-pick" data-active={id === x.id} onClick={() => (setId(x.id), x.packL && litres && !use.id && use.litres === 'pack' ? setQty(x.packL) : undefined)} data-shelf-product={x.id}>
              <span className="shelf-pick-name">{shelfName(x)}</span>
              <span className="shelf-pick-left tnum">{qtyWords(use.role, js.left.get(x.id) ?? 0)}</span>
            </button>
          ))}
        </div>
        {litres ? (
          <div>
            <Text size="sm" c="dimmed" mb={6}>
              {t('shelf.howMany')}
            </Text>
            <div className="chip-row wrap" data-shelf-litres>
              {LITRES.map((n) => (
                <button key={n} type="button" className="chip" data-active={qty === n && !typed} onClick={() => (setQty(n), setTyped(''))}>
                  {qtyText(n)}
                </button>
              ))}
              <TextInput
                aria-label={t('shelf.howMany')}
                placeholder={t('shelf.otherLitres')}
                inputMode="decimal"
                value={typed}
                w={110}
                onChange={(e) => {
                  setTyped(e.currentTarget.value);
                  const n = Number(e.currentTarget.value.replace(',', '.'));
                  if (n > 0) setQty(roundQty(n));
                }}
                data-shelf-litres-typed
              />
            </div>
          </div>
        ) : (
          <div className="ios-group">
            <div className="ios-row">
              <Text size="md">{t('shelf.howManyPcs')}</Text>
              <QtyStepper value={qty} onChange={setQty} label={t('shelf.howManyPcs')} />
            </div>
          </div>
        )}
        <Button size="lg" loading={busy} disabled={!p} onClick={() => p && keep({ id: p.id, qty }, t('shelf.kept', { name: shelfShort(p), n: qtyWords(use.role, qty) }))} data-shelf-save>
          {p ? t('shelf.useThis', { n: qtyWords(use.role, qty) }) : t('shelf.pickOne')}
        </Button>
        <Button variant="subtle" color="gray" onClick={() => keep('off', t('shelf.offSaid'))} data-shelf-none>
          {t('shelf.notFromShelf')}
        </Button>
        {(use.from === 'hand' || use.off) && !use.out && (
          <Button variant="subtle" onClick={() => keep(null, t('shelf.byAppSaid'))} data-shelf-app>
            {t('shelf.byApp')}
          </Button>
        )}
      </Stack>
    </Modal>
  );
}
