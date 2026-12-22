import { ActionIcon, Button, Loader, Modal, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconBell, IconBellOff, IconCopy, IconDeviceDesktop, IconDeviceMobile, IconExternalLink, IconLinkOff, IconListCheck, IconRefresh, IconSend, IconShare, IconUserQuestion, IconX } from '@tabler/icons-react';
import type { TFunction } from 'i18next';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { dubaiDate, dubaiTime, formatDate } from '../../domain/dates';
import { waAutoOf, type WaTarget } from '../../domain/waAuto';
import { tFor } from '../../i18n';
import type { FinanceData } from '../../services/finance';
import { ownerApp, ownerAppOn, ownerUrl, type OwnerAppState, type OwnerCopy } from '../../services/ownerApp';
import { SyncError } from '../../services/sync/api';
import { saveWaAuto } from '../../services/waAuto';
import { askToSend, forgetAsks, waAsks } from '../../services/waConfirm';
import { waReady } from '../../services/whatsapp';
import { copyText } from '../../ui/clipboard';
import { ConfirmModal, List, ListRow, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction } from '../../ui/hooks';
import { LazySheet } from '../../ui/lazy';
import { useWaSel } from '../../ui/waSel';
import { ChatPicker } from '../whatsapp/ChatPicker';
import '../job/carPage.css';
import { OwnerSheet } from './tracker/sheets';

/**
 * «Приложение владельца» (v1.109, the user: «специальная ссылка для владельца… устанавливает на главный экран как приложение… оповещение
 * по каждой операции… чтобы он не задавал мне лишних вопросов»): its link — made once, sent to the owner's WhatsApp through «Проверить
 * и отправить», copied —, the phones it is on (the app or a browser, the notifications, when he last looked), «Отключить» with
 * «Отменить», a new link (the old one stops). Before it is made — who the owner is: else his own money would read as an income.
 */
export function OwnerAppSheet({ opened, onClose, data, onCheck }: { opened: boolean; onClose: () => void; /** The money the page has already (live). */ data: FinanceData; /** The operations the manager has not said the kind of, from this day on. */ onCheck: (from: string) => void }) {
  const { t } = useTranslation();
  return (
    <Modal opened={opened} onClose={onClose} title={t('ownerApp.title')}>
      <Body onClose={onClose} data={data} onCheck={onCheck} />
    </Modal>
  );
}

const when = (iso: string, today: string, t: TFunction) => {
  const day = dubaiDate(iso);
  return `${day === today ? t('common.today').toLowerCase() : formatDate(iso)}, ${dubaiTime(iso)}`;
};

function Body({ onClose, data, onCheck }: { onClose: () => void; data: FinanceData; onCheck: (from: string) => void }) {
  const { t } = useTranslation();
  const { run, busy } = useAction({ exclusive: true });
  const [state, setState] = useState<OwnerAppState>();
  const [failed, setFailed] = useState<'no' | 'old'>();
  const [asking, setAsking] = useState(false);
  const [owning, setOwning] = useState(false);
  const [picking, setPicking] = useState(false);
  const wa = useWaSel(waReady);

  useEffect(() => {
    let alive = true;
    const read = () => void ownerApp().then((s) => alive && (setState(s), setFailed(undefined)), (e) => alive && setFailed(e instanceof SyncError && e.status === 404 ? 'old' : 'no'));
    read();
    // He puts it on his phone while the sheet is open: it is seen here.
    const timer = setInterval(read, 10_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  if (!ownerAppOn() || (failed && !state))
    return (
      <Text c="dimmed" ta="center" py="xl" data-owner-app="none">
        {/* (the app is newer than the garage's server: it has to be started again) */}
        {failed === 'old' ? `${t('notify.serverOld')}. ${t('notify.serverOldHint')}.` : t('carPage.noServer')}
      </Text>
    );
  if (!state)
    return (
      <div className="cp-wait">
        <Loader size="sm" color="gray" />
      </div>
    );

  const boss = waAutoOf(data.settings.waAuto).boss;
  const url = ownerUrl(state);
  const text = tFor(boss.lang)('ownerApp.message', { url });
  const today = dubaiDate();
  /** A message with the link that waits in «Проверить и отправить» still: another takes its place, and one that no longer opens is not sent. */
  const forgetWaiting = () => forgetAsks(waAsks().filter((a) => a.item.key.startsWith('owner:link:')).map((a) => a.id));
  const act = (what: Parameters<typeof ownerApp>[0]) =>
    run(async () => {
      setState(await ownerApp(what));
      if (what?.do === 'off' || what?.do === 'make') forgetWaiting();
      haptic('success');
      return true;
    });
  // (this sheet goes: «Проверить и отправить» comes in its place, not over it)
  const send = (to: WaTarget) => {
    forgetWaiting();
    askToSend([{ key: `owner:link:${Date.now()}`, chat: to.chat, title: to.name, parts: [{ text }] }]);
    onClose();
  };
  const pick = (to: WaTarget) => {
    // The owner's chat picked here: the boss of the automation from now on — its reports stay as they were set.
    void saveWaAuto('boss', data.settings.waAuto?.boss?.on === undefined ? { to, on: false } : { to });
    setPicking(false);
    send(to);
  };
  const turnOff = () =>
    void act({ do: 'off' }).then((ok) => ok && undoToast(t('ownerApp.offDone'), t('common.undo'), () => void act({ do: 'on' })));

  // What he would ask about first: who is the owner, and the operations whose kind is only a guess yet.
  const guessed = data.ops.filter((o) => o.proposal);
  const who = (!data.owner.decided || guessed.length > 0) && (
    <List>
      {!data.owner.decided && (
        <ListRow left={<IconUserQuestion size={20} />} title={t('ownerApp.whoFirst')} subtitle={t('ownerApp.whoWhy')} onClick={() => setOwning(true)} />
      )}
      {data.owner.decided && guessed.length > 0 && (
        <ListRow
          left={<IconListCheck size={20} />}
          title={t('ownerApp.check', { count: guessed.length })}
          subtitle={t('ownerApp.checkWhy')}
          onClick={() => onCheck(guessed.reduce((d, o) => (o.date < d ? o.date : d), guessed[0].date))}
        />
      )}
    </List>
  );

  return (
    <div className="cp-sheet" data-owner-app={!state.link ? 'new' : state.link.off ? 'off' : 'on'}>
      {!state.link ? (
        <>
          <Text fz={15} c="dimmed">
            {t('ownerApp.what')}
          </Text>
          {who}
          <Button fullWidth size="lg" radius="xl" loading={busy} onClick={() => void act({ do: 'make' })} data-owner-app-make>
            {t('ownerApp.make')}
          </Button>
        </>
      ) : state.link.off ? (
        <>
          <Text fz={15} c="dimmed">
            {t('ownerApp.isOff')}
          </Text>
          <Button fullWidth size="lg" radius="xl" loading={busy} onClick={() => void act({ do: 'on' })} data-owner-app-turn-on>
            {t('carPage.turnOn')}
          </Button>
        </>
      ) : (
        <>
          {who}
          {wa ? (
            <Button fullWidth size="lg" radius="xl" leftSection={<IconSend size={20} />} onClick={() => (boss.to ? send(boss.to) : setPicking(true))} data-owner-app-send>
              {t('ownerApp.send')}
            </Button>
          ) : (
            typeof navigator.share === 'function' && (
              <Button fullWidth size="lg" radius="xl" leftSection={<IconShare size={20} />} onClick={() => void navigator.share({ text }).catch(() => undefined)}>
                {t('common.share')}
              </Button>
            )
          )}
          <div className="cp-actions">
            <Button
              variant="default"
              radius="xl"
              leftSection={<IconCopy size={18} />}
              onClick={() =>
                void copyText(url).then((ok) => {
                  haptic(ok ? 'success' : 'error');
                  if (ok) notifications.show({ color: 'green', message: t('carPage.copied') });
                })
              }
              data-owner-app-copy
            >
              {t('carPage.copy')}
            </Button>
            <Button variant="default" radius="xl" leftSection={<IconExternalLink size={18} />} component="a" href={url} target="_blank" rel="noopener">
              {t('carPage.open')}
            </Button>
          </div>
          <div className="cp-section" data-owner-app-copies={state.copies.length}>
            <div className="cp-section-head">
              <Text fw={700} fz={17}>
                {t('ownerApp.where')}
              </Text>
            </div>
            {state.copies.length ? (
              <List>
                {state.copies.map((c) => (
                  <CopyRow key={c.id} c={c} seen={t('ownerApp.seen', { when: when(c.seenAt, today, t) })} onDrop={() => void act({ do: 'drop', id: c.id }).then((ok) => ok && undoToast(t('ownerApp.dropped'), t('common.undo'), () => void act({ do: 'keep', id: c.id })))} />
                ))}
              </List>
            ) : (
              <Text fz={15} c="dimmed">
                {t('ownerApp.notOpened')}
              </Text>
            )}
          </div>
          <div className="cp-actions">
            <Button variant="default" radius="xl" leftSection={<IconRefresh size={18} />} onClick={() => setAsking(true)} data-owner-app-anew>
              {t('ownerApp.anew')}
            </Button>
            <Button variant="default" radius="xl" c="red" leftSection={<IconLinkOff size={18} />} onClick={turnOff} data-owner-app-off>
              {t('ownerApp.off')}
            </Button>
          </div>
        </>
      )}
      <ConfirmModal
        opened={asking}
        onClose={() => setAsking(false)}
        title={t('ownerApp.anewAsk')}
        confirmLabel={t('ownerApp.anew')}
        onConfirm={() => act({ do: 'make', again: true })}
      >
        {t('ownerApp.anewWhy')}
      </ConfirmModal>
      <LazySheet opened={owning}>{(o) => <OwnerSheet opened={o} onClose={() => setOwning(false)} data={data} />}</LazySheet>
      {wa && <ChatPicker opened={picking} onClose={() => setPicking(false)} onPick={pick} kind="person" title={t('dayReport.pickOwner')} confirmLabel={t('wa.pickThis')} />}
    </div>
  );
}

function CopyRow({ c, seen, onDrop }: { c: OwnerCopy; seen: string; onDrop: () => void }) {
  const { t } = useTranslation();
  const phone = /iPhone|iPad|Android/.test(c.name);
  return (
    <ListRow
      left={phone ? <IconDeviceMobile size={20} /> : <IconDeviceDesktop size={20} />}
      title={`${c.name} · ${t(c.app ? 'ownerApp.app' : 'ownerApp.browser')}`}
      subtitle={
        <span className="owner-copy">
          {c.push ? <IconBell size={14} aria-hidden /> : <IconBellOff size={14} aria-hidden />}
          {t(c.push ? 'ownerApp.pushOn' : 'ownerApp.pushOff')} · {seen}
        </span>
      }
      // (the phone that gets the notifications stays on the list)
      right={!c.push && (
        <ActionIcon variant="subtle" color="gray" radius="xl" aria-label={t('ownerApp.drop')} onClick={onDrop}>
          <IconX size={18} />
        </ActionIcon>
      )}
    />
  );
}
