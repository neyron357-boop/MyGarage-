import { Button, Group, Text } from '@mantine/core';
import { IconListNumbers, IconPlayerPause } from '@tabler/icons-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { dubaiTime } from '../../domain/dates';
import { stepFace, turnView, type AskTurns, type StepFace } from '../../domain/askTurns';
import { draftLines } from '../../domain/lineGroups';
import { shortSupplier } from '../../domain/suppliers';
import type { OrderItem, Supplier } from '../../domain/types';
import { db } from '../../db/db';
import { activeTurns, stopTurns, turnGo, turnNext } from '../../services/askTurns';
import type { OrderBundle } from '../../services/orders';
import { useOutboxKeys } from '../../services/waOutbox';
import { ListRow, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction, useScreenLiveQuery } from '../../ui/hooks';
import { useWaSel } from '../../ui/waSel';

/**
 * Suppliers asked in turn, on the job (v1.10; services/askTurns.ts): «По очереди · 1 из 3» — whom it waits for, the next one and
 * when («если молчит или нет в наличии»), how many parts still have no price; «Следующему сейчас» and «Стоп» (with «Отменить»).
 * Over because every part got a price: «Цены есть — 2 не спрошены» for a while, so it is seen that nobody else was bothered.
 */
export function AskTurnsRow({ b, draft }: { b: OrderBundle; /** The manager's draft is open (v1.118): the queues of its parts — and only there. */ draft?: boolean }) {
  const { t } = useTranslation();
  const { run, busy } = useAction({ exclusive: true });
  const aside = new Set(draftLines(b.order, b.items).map((i) => i.id));
  const ofTab = (x: AskTurns) => (draft ? x.parts.some((id) => aside.has(id)) : !x.parts.length || x.parts.some((id) => !aside.has(id)));
  const all = (b.order.askTurns ?? []).filter(ofTab);
  const q = activeTurns({ askTurns: all }).at(-1) ?? all.filter((x) => x.done?.why === 'priced' && Date.now() - Date.parse(x.done.at) < 6 * 3600_000).at(-1);
  const keys = q ? q.steps.map((s) => s.key) : [];
  useOutboxKeys(keys);
  const faceKey = useWaSel((st) => keys.map((k) => `${st.outbox[k]?.state ?? ''}|${st.outbox[k]?.after ?? ''}|${st.outbox[k]?.at ?? ''}|${st.outbox[k]?.heard ?? ''}|${st.outbox[k]?.done ?? ''}`).join(','));
  const ids = q ? q.steps.map((s) => s.supplierId) : [];
  const names = useScreenLiveQuery(async () => new Map((await db.suppliers.bulkGet(ids)).filter((s): s is Supplier => !!s).map((s) => [s.id, shortSupplier(s.name)] as const)), [ids.join(',')]);
  const view = useMemo(() => {
    if (!q) return undefined;
    const parts = faceKey.split(',');
    const faces: Record<string, StepFace | undefined> = {};
    keys.forEach((k, n) => {
      const [state, after, at, heard, done] = (parts[n] ?? '').split('|');
      if (state) faces[k] = stepFace({ state: state as StepFace['state'], after: Number(after) || undefined, at: Number(at) || undefined, heard: Number(heard) || undefined, done: Number(done) || undefined });
    });
    const items = new Map(b.items.map((i: OrderItem) => [i.id, i]));
    return turnView(q, { items, faces, asks: new Map((b.order.asks ?? []).map((a) => [a.id, a])) });
  }, [q, faceKey, b.items, b.order.asks]);
  if (!q || !view) return null;
  const name = (id?: string) => (id ? names?.get(id) : undefined) ?? '';
  if (q.done) {
    const skipped = q.steps.filter((s) => !(b.order.asks ?? []).some((a) => a.id === s.ask)).length;
    return (
      <ListRow
        left={<IconListNumbers size={20} stroke={1.9} color="var(--mantine-color-green-6)" aria-hidden />}
        title={
          <Text span inherit fw={600} data-ask-turns="done">
            {t('turns.priced')}
          </Text>
        }
        subtitle={skipped ? t('turns.skipped', { n: skipped }) : undefined}
      />
    );
  }
  // v1.10.1: a price came late from one whose turn had passed — nobody else is asked until «Продолжить»
  const late = view.late;
  const sub = [
    late && view.next ? t('turns.next', { name: name(view.next.supplierId), time: t('turns.afterYou') }) : view.going && view.next ? t('turns.going', { name: name(view.next.supplierId) }) : view.held ? t('turns.answered', { name: name(view.last?.supplierId) }) : view.next ? t('turns.next', { name: name(view.next.supplierId), time: view.nextAt ? dubaiTime(new Date(view.nextAt).toISOString()) : t('turns.now') }) : view.last ? t('turns.waitLast', { name: name(view.last.supplierId) }) : '',
    view.missing ? t('turns.missing', { n: view.missing }) : '',
  ].filter(Boolean);
  return (
    <ListRow
      left={late ? <IconPlayerPause size={20} stroke={1.9} color="var(--mantine-color-orange-6)" aria-hidden /> : <IconListNumbers size={20} stroke={1.9} color="var(--mantine-color-orange-6)" aria-hidden />}
      title={
        <Text span inherit fw={600} data-ask-turns={late ? 'paused' : 'run'}>
          {late ? t('turns.paused', { name: name(late.supplierId) }) : t('turns.title', { n: Math.max(1, view.asked), of: view.of })}
        </Text>
      }
      subtitle={sub.join(' · ')}
      below={
        view.next ? (
          <Group gap={8} wrap="nowrap" className="ask-turns-actions">
            {late ? (
              <Button
                size="compact-md"
                variant="light"
                disabled={busy}
                data-ask-turn-go
                onClick={() =>
                  run(async () => {
                    await turnGo(b.order.id, q.id);
                    haptic('light');
                  })
                }
              >
                {t('turns.go')}
              </Button>
            ) : (
              <Button
                size="compact-md"
                variant="light"
                disabled={busy || view.going}
                data-ask-turn-next
                onClick={() =>
                  run(async () => {
                    await turnNext(b.order.id, q.id);
                    haptic('light');
                  })
                }
              >
                {t('turns.nextNow')}
              </Button>
            )}
            <Button
              size="compact-md"
              variant="subtle"
              color="gray"
              disabled={busy}
              data-ask-turn-stop
              onClick={() =>
                run(async () => {
                  const undo = await stopTurns(b.order.id, q.id);
                  haptic('light');
                  undoToast(t('turns.stopped', { n: view.left }), t('common.undo'), () => void undo().catch(() => undefined));
                })
              }
            >
              {t('turns.stop')}
            </Button>
          </Group>
        ) : undefined
      }
    />
  );
}
