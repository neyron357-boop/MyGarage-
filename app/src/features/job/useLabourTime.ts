import { useEffect, useMemo } from 'react';
import { timeAsks, timeShown, type LabourTime } from '../../domain/labourTime';
import type { OrderBundle } from '../../services/orders';
import { AGAIN_MS, aiLabourTime } from '../../services/labourTime';

/** A line just added, a name being put right: asked once the work has stood still so long. */
const STILL_MS = 2500;
/** The AI away (busy, no network): asked again while the job stays open, so many times. */
const TRIES = 5;

/**
 * The time of the labour on each group's charge (v1.130, note №152), by the charge's id; the open group's not known yet — asked of the
 * garage's AI (services/labourTime.ts) while the job is on the screen.
 */
export function useLabourTime(b: OrderBundle | null | undefined, shown: (itemId: string) => boolean): Map<string, LabourTime> {
  const asks = useMemo(() => (b ? timeAsks(b.order, b.items, b.vehicle) : []), [b]);
  const times = new Map<string, LabourTime>();
  for (const a of asks) {
    const time = timeShown(b!.items.find((i) => i.id === a.itemId), a);
    if (time) times.set(a.itemId, time);
  }
  const want = asks.find((a) => shown(a.itemId) && b!.items.find((i) => i.id === a.itemId)?.labourTime?.key !== a.key);
  const orderId = b?.order.id;
  const itemId = want?.itemId;
  const key = want?.key;
  useEffect(() => {
    if (!orderId || !itemId || !key) return;
    let timer: ReturnType<typeof setTimeout>;
    let left = TRIES;
    let on = true;
    const go = async () => {
      const got = document.visibilityState === 'visible' ? await aiLabourTime(orderId, itemId).catch(() => 'later' as const) : 'later';
      if (on && got === 'later' && --left > 0) timer = setTimeout(() => void go(), AGAIN_MS + 1000);
    };
    timer = setTimeout(() => void go(), STILL_MS);
    return () => {
      on = false;
      clearTimeout(timer);
    };
  }, [orderId, itemId, key]);
  return times;
}
