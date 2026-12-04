import { ActionIcon, Button, Group, Text } from '@mantine/core';
import { IconTool, IconX } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import type { Lang } from '../../domain/types';
import { dismissMechanicOffer, doneName, foundName, mechanicOffersOf, takeMechanicOffer, undismissMechanicOffer, undoMechanicOffer, type MechanicOffer } from '../../services/mechanicFound';
import { ListRow, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction, useScreenLiveQuery } from '../../ui/hooks';
import { AiMark } from '../ai/Ai';

const NONE: MechanicOffer[] = [];

/**
 * «Механик нашёл: WATER PUMP · Добавить», «Механик: сделано FRONT BRAKE PADS · Отметить» (v1.49, AI audit Н9, Н10): what the
 * mechanics said in the work group, read by the garage's AI (services/workNotes.ts) — a proposal under the job's lines; one tap puts
 * it (draft lines, the labour charge after them; the finished lines marked), with «Отменить»; × — not needed. The names take the
 * row's whole width, the action under them (a long «Добавить и отметить» beside them squeezed the names on a phone).
 */
export function MechanicRow({ orderId, lang }: { orderId: string; lang: Lang }) {
  const { t } = useTranslation();
  const { run, busy } = useAction({ exclusive: true });
  const offers = useScreenLiveQuery(() => mechanicOffersOf(orderId), [orderId]) ?? NONE;
  if (!offers.length) return null;
  return (
    <>
      {offers.slice(0, 2).map((o) => {
        const label = o.found.length && o.done.length ? t('mech.both') : o.found.length ? t('mech.add', { n: o.found.length }) : t('mech.mark', { n: o.done.length });
        const said = [o.found.length ? `${t('mech.found')}: ${o.found.map(foundName).join(', ')}` : '', o.done.length ? `${o.found.length ? t('mech.doneToo') : t('mech.done')}: ${o.done.map((i) => doneName(i, lang)).join(', ')}` : ''].filter(Boolean);
        return (
          <ListRow
            key={o.noteId}
            left={<IconTool size={20} stroke={1.9} color="var(--mantine-color-orange-6)" aria-hidden />}
            title={
              <Text span inherit data-mechanic-offer={o.noteId}>
                <AiMark size={15} /> {said.join(' · ')}
              </Text>
            }
            subtitle={o.span}
            right={
              <ActionIcon
                variant="subtle"
                color="gray"
                size={36}
                radius="xl"
                aria-label={t('today.notNeeded')}
                data-mechanic-dismiss
                onClick={() =>
                  run(async () => {
                    await dismissMechanicOffer(o.noteId);
                    undoToast(t('today.dismissed'), t('common.undo'), () => void undismissMechanicOffer(o.noteId));
                  })
                }
              >
                <IconX size={16} />
              </ActionIcon>
            }
            below={
              <Group gap={8} wrap="nowrap">
                <Button
                  size="compact-md"
                  variant="light"
                  color="orange"
                  disabled={busy}
                  data-mechanic-take
                  onClick={() =>
                    run(async () => {
                      const r = await takeMechanicOffer(orderId, o);
                      haptic('success');
                      undoToast(t('mech.taken', { added: r.added.length, done: r.done.length }), t('common.undo'), () => void undoMechanicOffer(r));
                    })
                  }
                >
                  {label}
                </Button>
              </Group>
            }
          />
        );
      })}
    </>
  );
}
