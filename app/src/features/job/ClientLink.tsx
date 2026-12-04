import { Button, Loader, Modal, SegmentedControl, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconCar, IconCopy, IconEyeOff, IconExternalLink, IconLinkOff, IconPlayerPlayFilled, IconSend } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { db } from '../../db/db';
import { formatDate } from '../../domain/dates';
import type { ClientPage, PageMedia } from '../../domain/clientPage';
import type { ClientLink, Lang } from '../../domain/types';
import { tFor } from '../../i18n';
import { ensureLink, linkCode, markLinkSent, pageAddress, pageForSheet, pagesOn, setLinkOff, setPageHidden, setPageLang } from '../../services/clientPage';
import { mediaSrc } from '../../services/media';
import { copyText } from '../../ui/clipboard';
import { MediaImage, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction } from '../../ui/hooks';
import { LazySheet } from '../../ui/lazy';
import './carPage.css';

/*
 * «Страница авто» (v1.46): the customer's page of their car, from the job — its link (made the first time), «Отправить
 * клиенту» (the message with the link, through the usual sheet — nothing goes by itself), «Копировать», «Открыть»; every photo
 * and video the page shows, a tap takes one off it (or puts it back); the page's language; «Отключить ссылку» with «Отменить».
 */

/** The words that go with the link, in the page's language. */
export function linkMessage(page: Pick<ClientPage, 'customer' | 'car'>, url: string, lang: Lang): string {
  const t = tFor(lang);
  const name = page.customer.name.split(/\s+/)[0] ?? '';
  return t(name ? 'carPage.message' : 'carPage.messageNoName', { name, car: page.car.title, url });
}

function Thumb({ m, hidden, onTap }: { m: PageMedia; hidden: boolean; onTap: () => void }) {
  const { t } = useTranslation();
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    let alive = true;
    if (m.kind === 'video') void mediaSrc(m.id).then((u) => alive && setSrc(u));
    return () => {
      alive = false;
    };
  }, [m.id, m.kind]);
  return (
    <button type="button" className="cp-thumb" data-hidden={hidden || undefined} data-round={m.round || undefined} aria-pressed={!hidden} aria-label={t(hidden ? 'carPage.hidden' : m.kind === 'video' ? 'notes.video' : 'notes.photo')} onClick={onTap}>
      {m.kind === 'photo' ? <MediaImage id={m.id} h="100%" w="100%" radius="0" /> : src ? <video src={`${src}#t=0.001`} muted playsInline preload="metadata" tabIndex={-1} aria-hidden /> : <span />}
      {m.kind === 'video' && (
        <span className="cp-thumb-play" aria-hidden>
          <IconPlayerPlayFilled size={14} />
        </span>
      )}
      {hidden && (
        <span className="cp-thumb-off" aria-hidden>
          <IconEyeOff size={20} stroke={2} />
        </span>
      )}
    </button>
  );
}

function Body({ vehicleId, onSend }: { vehicleId: string; onSend: (text: string, lang: Lang, onConfirm: () => Promise<unknown>) => void }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const [link, setLink] = useState<ClientLink>();
  const [url, setUrl] = useState('');
  const [made, setMade] = useState<{ page: ClientPage; all: PageMedia[] }>();
  const [failed, setFailed] = useState(false);
  const reload = async (id: string) => {
    setLink(await db.clientLinks.get(id));
    setMade(await pageForSheet(id));
  };
  useEffect(() => {
    let alive = true;
    void run(async () => {
      try {
        const l = await ensureLink(vehicleId);
        const code = await linkCode();
        if (!alive) return;
        setUrl(pageAddress(code, l.id));
        await reload(l.id);
      } catch (e) {
        if (alive) setFailed(true);
        throw e;
      }
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vehicleId]);

  if (!pagesOn())
    return (
      <Text c="dimmed" ta="center" py="xl">
        {t('carPage.noServer')}
      </Text>
    );
  if (!link || !made)
    return failed ? (
      <Text c="dimmed" ta="center" py="xl">
        {t('carPage.noServer')}
      </Text>
    ) : (
      <div className="cp-wait">
        <Loader size="sm" color="gray" />
      </div>
    );

  const page = made.page;
  const hidden = new Set(link.hidden ?? []);
  const lang = page.lang;
  const visits = page.visits.length;
  const off = !!link.offAt;
  const toggle = (m: PageMedia) =>
    void run(async () => {
      haptic('light');
      await setPageHidden(link.id, m.id, !hidden.has(m.id));
      await reload(link.id);
    });
  const send = () => onSend(linkMessage(page, url, lang), lang, () => markLinkSent(link.id));
  const turnOff = () =>
    void run(async () => {
      await setLinkOff(link.id, true);
      haptic('success');
      await reload(link.id);
      undoToast(t('carPage.offDone'), t('common.undo'), () =>
        void run(async () => {
          await setLinkOff(link.id, false);
          await reload(link.id);
        }),
      );
    });

  return (
    <div className="cp-sheet">
      <div className="cp-head">
        <span className="cp-cover">{page.car.cover ? <MediaImage id={page.car.cover} h="100%" w="100%" radius="0" /> : <IconCar size={28} stroke={1.6} aria-hidden />}</span>
        <div className="cp-head-text">
          <Text fw={700} fz={17} lh={1.25}>
            {page.car.title}
          </Text>
          {page.customer.name && (
            <Text fz={15} c="dimmed" lh={1.3}>
              {page.customer.name}
            </Text>
          )}
          <Text fz={13} c={off ? 'red' : 'dimmed'} lh={1.3} data-cp-state>
            {off ? t('carPage.isOff') : link.sentAt ? t('carPage.sentAt', { when: formatDate(link.sentAt) }) : t('carPage.notSent')}
          </Text>
        </div>
      </div>

      {off ? (
        <Button fullWidth size="lg" radius="xl" loading={busy} onClick={() => void run(async () => (await setLinkOff(link.id, false), await reload(link.id)))}>
          {t('carPage.turnOn')}
        </Button>
      ) : (
        <>
          <Button fullWidth size="lg" radius="xl" leftSection={<IconSend size={20} />} onClick={send} data-cp-send>
            {t('carPage.send')}
          </Button>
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
            >
              {t('carPage.copy')}
            </Button>
            <Button variant="default" radius="xl" leftSection={<IconExternalLink size={18} />} component="a" href={url} target="_blank" rel="noopener">
              {t('carPage.open')}
            </Button>
          </div>
        </>
      )}

      <div className="cp-row">
        <Text fz={15}>{t('carPage.lang')}</Text>
        <SegmentedControl
          size="sm"
          radius="xl"
          value={lang}
          data={[
            { value: 'en', label: 'EN' },
            { value: 'ru', label: 'RU' },
          ]}
          onChange={(v) => void run(async () => (await setPageLang(link.id, v as Lang), await reload(link.id)))}
        />
      </div>

      <div className="cp-section">
        <div className="cp-section-head">
          <Text fw={700} fz={17}>
            {t('carPage.onPage')}
          </Text>
          <Text fz={13} c="dimmed">
            {t('carPage.counts', { visits, media: page.media.length, marks: page.visits.reduce((s, v) => s + v.marks.length, 0) })}
          </Text>
        </div>
        {made.all.length ? (
          <>
            <div className="cp-grid">
              {made.all.map((m) => (
                <Thumb key={m.id} m={m} hidden={hidden.has(m.id)} onTap={() => toggle(m)} />
              ))}
            </div>
            <Text fz={13} c="dimmed" mt={8}>
              {t('carPage.hideHint')}
            </Text>
          </>
        ) : (
          <Text fz={15} c="dimmed">
            {t('carPage.noMedia')}
          </Text>
        )}
      </div>

      {!off && (
        <Button variant="subtle" color="red" radius="xl" fullWidth leftSection={<IconLinkOff size={18} />} onClick={turnOff} data-cp-off>
          {t('carPage.off')}
        </Button>
      )}
    </div>
  );
}

/** «Страница авто»: the sheet (made only when opened). */
export function ClientLinkSheet({ vehicleId, opened, onClose, onSend }: { vehicleId: string; opened: boolean; onClose: () => void; onSend: (text: string, lang: Lang, onConfirm: () => Promise<unknown>) => void }) {
  const { t } = useTranslation();
  return (
    <LazySheet opened={opened}>
      {(o) => (
        <Modal opened={o} onClose={onClose} title={t('carPage.title')}>
          <Body vehicleId={vehicleId} onSend={onSend} />
        </Modal>
      )}
    </LazySheet>
  );
}
