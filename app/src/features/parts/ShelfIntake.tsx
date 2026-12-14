import { Button, ThemeIcon } from '@mantine/core';
import { IconCheck, IconTruckDelivery } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { inLitres, qtyText, shelfName } from '../../domain/shelf';
import { productOf, seenAmount, type ShelfSeen } from '../../domain/shelfRead';
import { keysOnShelf, restockSeen, shelfProducts, undoShelfMoves } from '../../services/shelf';
import { useCalmQuery } from '../../ui/calmQuery';
import { List, ListRow, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction } from '../../ui/hooks';
import { RoleIcon } from './Shelf';

/*
 * «На полку» under a supplier's paper or a receipt's lines (v1.78, the owner: «приход — из скана инвойса или чека»): the lines
 * that are oils, fluids or filters (domain/shelfRead.ts `paperSeen` / `receiptSeen`), each with the product it is (or «новый»),
 * picked by a tap; «На полку · N» — an arrival of each, keyed by the paper's line (the same line never twice — on any device).
 * Nothing goes onto the shelf by itself: a paper is knowledge, a tap puts it (as with «Записать расходом»).
 */

const PACKS = [1, 4, 5, 20];

export function ShelfIntake({ seen, keyOf, expenseId }: { seen: (ShelfSeen & { n: number })[]; keyOf: (n: number) => string; expenseId?: string }) {
  const { t } = useTranslation();
  const { run, busy } = useAction({ exclusive: true });
  const keys = seen.map((s) => keyOf(s.n)).join('|');
  const data = useCalmQuery(
    ['stock', 'stockMoves'],
    async () => {
      if (!seen.length) return { products: [], put: new Set<string>() };
      const [products, put] = await Promise.all([shelfProducts(), keysOnShelf(seen.map((s) => keyOf(s.n)))]);
      return { products, put };
    },
    [keys],
    700,
  );
  /** Lines the manager took off (a tap): not put. */
  const [off, setOff] = useState<Set<number>>(new Set());
  /** A can's litres picked where nothing says it. */
  const [packs, setPacks] = useState<Record<number, number>>({});
  if (!seen.length || !data) return null;
  const rows = seen.map((s) => {
    const p = productOf(s, data.products);
    const pack = p?.packL ?? s.packL ?? packs[s.n];
    return { s, p, pack, done: data.put.has(keyOf(s.n)) };
  });
  const open = rows.filter((r) => !r.done && !off.has(r.s.n) && (!inLitres(r.s.role) || r.pack));
  const unit = (r: (typeof rows)[number], n: number) => (inLitres(r.s.role) ? t('shelf.litres', { n: qtyText(n) }) : t('shelf.pcs', { n: qtyText(n) }));
  const put = () =>
    void run(async () => {
      const done = await restockSeen(
        open.map((r) => ({ seen: r.s, key: keyOf(r.s.n), ...(r.p ? { id: r.p.id } : {}), ...(r.pack ? { packL: r.pack } : {}) })),
        expenseId ? { expenseId } : {},
      );
      haptic('success');
      undoToast(t('shelf.cameSaved', { count: done.moves.length }), t('common.undo'), () => void run(() => undoShelfMoves(done.moves, done.made)));
    });
  return (
    <div data-shelf-intake={rows.length}>
      <div className="group-title">
        {t('shelf.toShelfTitle')} <span className="count">{rows.length}</span>
      </div>
      <List>
        {rows.map((r) => {
          const taken = !r.done && !off.has(r.s.n);
          const needPack = inLitres(r.s.role) && !r.pack;
          return (
            <ListRow
              key={r.s.n}
              onClick={r.done ? undefined : () => setOff((o) => (o.has(r.s.n) ? new Set([...o].filter((x) => x !== r.s.n)) : new Set([...o, r.s.n])))}
              left={
                r.done ? (
                  <ThemeIcon variant="light" color="green" size={32} radius="md">
                    <IconCheck size={18} />
                  </ThemeIcon>
                ) : (
                  <span className="shelf-radio square" data-on={taken || undefined} aria-hidden />
                )
              }
              title={
                <span className="shelf-intake-name">
                  <RoleIcon role={r.s.role} size={15} />
                  {r.p ? shelfName(r.p) : r.s.name}
                </span>
              }
              titleClamp={2}
              subtitle={
                r.done ? (
                  t('shelf.onShelfDone')
                ) : needPack ? (
                  <span className="chip-row wrap shelf-intake-packs" onClick={(e) => e.stopPropagation()}>
                    <span className="shelf-warn">{t('shelf.needPack')}</span>
                    {PACKS.map((n) => (
                      <button key={n} type="button" className="chip" onClick={() => setPacks({ ...packs, [r.s.n]: n })}>
                        {t('shelf.litres', { n })}
                      </button>
                    ))}
                  </span>
                ) : (
                  [r.p ? '' : t('shelf.isNew'), inLitres(r.s.role) && r.pack ? t('shelf.cansWord', { pack: qtyText(r.pack) }) : ''].filter(Boolean).join(' · ')
                )
              }
              right={
                <span className="tnum stock-qty" data-shelf-intake-row={r.s.n} data-done={r.done || undefined}>
                  {r.done || !needPack ? `+${unit(r, seenAmount(r.s, r.pack))}` : `× ${r.s.count}`}
                </span>
              }
            />
          );
        })}
      </List>
      {!!open.length && (
        <Button mt="sm" fullWidth variant="light" color="green" leftSection={<IconTruckDelivery size={18} />} loading={busy} onClick={put} data-shelf-intake-put>
          {t('shelf.toShelf', { count: open.length })}
        </Button>
      )}
    </div>
  );
}
