import { useMemo } from 'react';
import { askedOnJob, type AskedBefore, type AskOutState } from '../../domain/askedBefore';
import { useWaAsks } from '../../services/waConfirm';
import { useOutboxKeys } from '../../services/waOutbox';
import type { OrderBundle } from '../../services/orders';
import { useWaSel } from '../../ui/waSel';

const NOBODY: AskedBefore[] = [];

/**
 * Who was asked about a job's parts (v1.09; the owner: «забыл, каким поставщикам отправил»), as its screen sees it: the requests kept on the
 * job, those waiting in «Проверить и отправить», a request the server never sent left out (domain/askedBefore.ts). `on` — off, nobody.
 */
export function useAsked(b: OrderBundle | null | undefined, on: boolean): AskedBefore[] {
  const waiting = useWaAsks();
  const asks = on ? b?.order.asks : undefined;
  const id = b?.order.id;
  const keys = (asks ?? []).map((a) => a.key).filter((k): k is string => !!k);
  useOutboxKeys(keys);
  const states = useWaSel((st) => keys.map((k) => st.outbox[k]?.state).join(','));
  return useMemo(() => {
    if (!on || !id) return NOBODY;
    const st = states.split(',');
    const faces: Record<string, AskOutState | undefined> = Object.fromEntries(keys.map((k, n) => [k, (st[n] || undefined) as AskOutState | undefined]));
    return askedOnJob(asks ?? [], waiting.flatMap((a) => (a.item.ask?.orderId === id ? [a.item.ask.ask] : [])), faces);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, id, asks, waiting, states]);
}
