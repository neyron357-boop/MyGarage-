import { Button, Stack, Text } from '@mantine/core';
import { IconBrandWhatsapp, IconCheck, IconClock } from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { db } from '../../db/db';
import { notifications } from '@mantine/notifications';
import { dubaiDate, dubaiTime, formatDateTime } from '../../domain/dates';
import { waAutoOf, type WaTarget } from '../../domain/waAuto';
import { expenseGoes, expenseTold, expenseToldAt, saveWaAuto, sendExpenseToBoss } from '../../services/waAuto';
import { useHeldMarks } from '../../services/waSentMarks';
import { waCan } from '../../services/whatsapp';
import { haptic } from '../../ui/haptics';
import { useAction, useSettings } from '../../ui/hooks';
import { ChatPicker } from '../whatsapp/ChatPicker';

/**
 * «Отправить руководителю» in an expense's sheet (v0.81, the user's brief: «разрешить отправку распознанного расхода только
 * после сохранения ручной привязки… кнопка «Отправить руководителю» одним нажатием отправляет данные расхода и вручную
 * выбранного заказа прямо в настроенный чат через интеграцию WhatsApp»): lit once the expense is on a job; one tap — the
 * expense and that job to the boss's chat (the first time the chat is picked here and kept as the boss's; the boss's own
 * reports stay as they were set). Sent — it says when; corrected since, or another job picked (v1.110) — «Отправить изменение»,
 * and he gets it as a change. v1.122: on its way by itself («Авто» of the expenses) — when it goes, and a tap sends that same message
 * now. Only with the garage's WhatsApp. v1.143.6: put into the review — `onAsk` (the sheet it stands in goes: «Проверить и отправить»
 * comes in its place, opened from here it would lie under it); gone at once, known already or failed — the sheet stays, the button says it.
 */
export function BossSend({ expenseId, onAsk }: { expenseId: string; onAsk: () => void }) {
  const { t } = useTranslation();
  const settings = useSettings();
  const e = useLiveQuery(() => db.expenses.get(expenseId), [expenseId]);
  // (what is handed over and not gone yet is kept apart from the base: it is read again when that changes)
  const held = useHeldMarks();
  const told = useLiveQuery(() => expenseTold(expenseId), [expenseId, e, held]);
  // (an expense in parts: told once, whichever part's sheet is open)
  const toldAt = useLiveQuery(() => expenseToldAt(expenseId), [expenseId, e, held]);
  const on = useLiveQuery(() => expenseGoes(expenseId), [expenseId, e, held]);
  const [picking, setPicking] = useState(false);
  const { run, busy } = useAction({ exclusive: true });
  if (!waCan() || !e || !settings) return null;
  const boss = waAutoOf(settings.waAuto).boss;
  const goes = on && on.at > Date.now() ? new Date(on.at) : undefined;
  const time = goes && dubaiTime(goes.toISOString());
  const send = (to?: WaTarget) =>
    run(async () => {
      // (what was done is said, not what the button promised: handed over · in the review · he knows it — the button itself says so)
      const did = await sendExpenseToBoss(expenseId, to);
      haptic('success');
      if (did !== 'told') notifications.show({ color: 'green', message: t(did === 'now' ? 'wa.confirm.sent' : 'wa.boss.sent'), icon: <IconCheck size={18} stroke={2.6} /> });
      if (did === 'ask') onAsk();
    });
  const sent = !goes && told === 'told' && !!toldAt;
  return (
    <Stack gap={6}>
      <Button
        fullWidth
        color="green"
        variant={sent || goes ? 'light' : 'filled'}
        leftSection={sent ? <IconCheck size={18} /> : <IconBrandWhatsapp size={18} />}
        disabled={!e.orderId && !toldAt && !goes}
        loading={busy}
        data-boss-send={goes ? 'goes' : told}
        onClick={() => (boss.to ? void send() : setPicking(true))}
      >
        {/* Whose chat it goes to (v1.18.7, stress audit Е4). */}
        {goes && !on!.old ? t('wa.boss.sendNow') : sent ? t('wa.boss.sentAt', { time: formatDateTime(toldAt) }) : told === 'changed' ? t('wa.boss.sendChange') : boss.to ? `${t('wa.boss.send')} · ${boss.to.name}` : t('wa.boss.send')}
      </Button>
      {goes && (
        <Text size="sm" c="dimmed" ta="center" className="tnum boss-goes" data-boss-goes>
          <IconClock size={15} aria-hidden />
          {t('wa.boss.goes', { when: t(dubaiDate(goes) === dubaiDate() ? 'wa.confirm.at' : 'wa.confirm.atTomorrow', { time }) })}
        </Text>
      )}
      {!e.orderId && !toldAt && !goes && (
        <Text size="sm" c="dimmed" ta="center">
          {t('wa.boss.pickJob')}
        </Text>
      )}
      <ChatPicker
        opened={picking}
        onClose={() => setPicking(false)}
        kind="person"
        title={t('ownerCheck.pickOwner')}
        confirmLabel={t('wa.pickThis')}
        onPick={(to) => {
          // The boss's chat from now on; its reports are not turned on from here.
          void saveWaAuto('boss', settings.waAuto?.boss?.on === undefined ? { to, on: false } : { to });
          setPicking(false);
          void send(to);
        }}
      />
    </Stack>
  );
}
