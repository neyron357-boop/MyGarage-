import { Menu } from '@mantine/core';
import { IconSend, IconTag } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { linePill, type PillWord } from '../../domain/linePill';
import { shortSupplier } from '../../domain/suppliers';
import type { OrderItem, PartAsk } from '../../domain/types';
import { askedTogether, hasAutopilot, lineAsks, type LineAsks } from '../../services/autopilot';
import type { OrderBundle } from '../../services/orders';
import { useWaAsks } from '../../services/waConfirm';

/*
 * The pill of a line without a price (v1.152, the owner's №17: «Умная пилюля»): its word is about that very line — «Ждём», «Спросить»,
 * «+ Цена» (domain/linePill.ts) — in the place of the row over the lines that spoke for all of them («Спросить цены · 3», «Ждём цены»).
 */

const NONE: LineAsks = { busy: new Set(), who: new Map() };

/** Each line's word, read again as the job changes, a request is prepared or sent, a shop asked becomes a silent one. */
export function useLinePills(b: OrderBundle | null | undefined, on: boolean): { asks: LineAsks; wordOf: (i: OrderItem) => PillWord } {
  const [asks, setAsks] = useState<LineAsks>(NONE);
  const [tick, setTick] = useState(0);
  const id = b?.order.id;
  const works = !!b && on && hasAutopilot(b.order);
  const waiting = useWaAsks().filter((a) => a.item.ask?.orderId === id).length;
  useEffect(() => {
    if (!works || !id) return setAsks(NONE);
    let alive = true;
    let timer: number | undefined;
    void lineAsks(id).then(
      (x) => {
        if (!alive) return;
        setAsks(x);
        const wait = x.next ? x.next - Date.now() : 0;
        if (wait > 0 && wait < 24 * 3600_000) timer = window.setTimeout(() => setTick((n) => n + 1), wait + 1000);
      },
      () => undefined,
    );
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [b, id, works, tick, waiting]);
  const now = Date.now();
  return {
    asks,
    wordOf: (i) => (works ? linePill(i, { asks: b.order.asks ?? [], now, busy: asks.busy.has(i.id), others: asks.who.get(i.id)?.length, asking: true }) : 'price'),
  };
}

/** Where the pill tapped stands: its menu opens under it. */
export interface PillAt {
  id: string;
  right: number;
  bottom: number;
}

/** «Спросить»: its two ways — the next shops (by name; the request is seen before it goes), or the price said by phone. */
export function PillMenu({ at, items, asks, sent, onAsk, onPrice, onClose }: { at: PillAt | null; items: OrderItem[]; asks: LineAsks; /** The job's requests: somebody was asked about it — «ещё». */ sent?: PartAsk[]; onAsk: (i: OrderItem) => void; onPrice: (i: OrderItem) => void; onClose: () => void }) {
  const { t } = useTranslation();
  // The screen goes from under it — it closes (it stands where the pill was).
  useEffect(() => {
    if (!at) return;
    const shut = (e: Event) => !(e.target instanceof Element && e.target.closest('.pill-menu')) && onClose();
    window.addEventListener('scroll', shut, { capture: true, passive: true });
    window.addEventListener('resize', shut);
    return () => {
      window.removeEventListener('scroll', shut, { capture: true });
      window.removeEventListener('resize', shut);
    };
  }, [at, onClose]);
  const i = at && items.find((x) => x.id === at.id);
  if (!at || !i) return null;
  const who = asks.who.get(i.id) ?? [];
  // More of the job's parts that say the same go in the same message.
  const together = askedTogether(asks, items, i.id).length;
  return createPortal(
    <Menu opened onChange={(o) => !o && onClose()} position="bottom-end" offset={8} width={284} middlewares={{ shift: { padding: 12 }, flip: true }} withinPortal returnFocus={false} classNames={{ dropdown: 'pill-menu' }}>
      <Menu.Target>
        <span aria-hidden style={{ position: 'fixed', left: at.right, top: at.bottom, width: 0, height: 0, pointerEvents: 'none' }} />
      </Menu.Target>
      <Menu.Dropdown data-pill-menu>
        {who.length > 0 && (
          <Menu.Item leftSection={<IconSend size={20} stroke={1.9} aria-hidden />} onClick={() => onAsk(i)} data-pill-ask={who.length}>
            <span className="pill-menu-word">{t(sent?.some((a) => a.items.includes(i.id)) ? 'pill.askN' : 'pill.firstN', { n: who.length })}</span>
            <span className="pill-menu-note">{[who.map((s) => shortSupplier(s.name)).join(', '), together > 1 && t('buyOk.parts', { count: together })].filter(Boolean).join(' · ')}</span>
          </Menu.Item>
        )}
        <Menu.Item leftSection={<IconTag size={20} stroke={1.9} aria-hidden />} onClick={() => onPrice(i)} data-pill-price>
          <span className="pill-menu-word">{t('pill.type')}</span>
          <span className="pill-menu-note">{t('pill.typeNote')}</span>
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>,
    document.body,
  );
}
