import { Button, Loader, Modal, SegmentedControl, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconCar, IconCopy, IconEyeOff, IconExternalLink, IconLinkOff, IconPlayerPlayFilled, IconSend } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { db } from '../../db/db';
import { formatDate } from '../../domain/dates';
import type { ClientPage, PageMedia, PageQuote } from '../../domain/clientPage';
import { formatAed } from '../../domain/money';
import type { ClientLink, Lang } from '../../domain/types';
import { tFor } from '../../i18n';
import { ensureLink, linkCode, markLinkSent, pageAddress, pageForSheet, pagesOn, renewLink, setPageHidden, setPageLang, switchWaiting, turnLinksOff, turnLinksOn } from '../../services/clientPage';
import { mediaSrc } from '../../services/media';
import { copyText } from '../../ui/clipboard';
import { MediaImage, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction, usePhone } from '../../ui/hooks';
import { LazySheet } from '../../ui/lazy';
import './carPage.css';

/*
 * «Страница авто» (v1.46): the customer's page of their car, from the job — its link (made the first time), «Отправить
 * клиенту» (the message with the link, through the usual sheet — nothing goes by itself), «Копировать», «Открыть»; every photo
 * and video the page shows, a tap takes one off it (or puts it back); the page's language; «Отключить ссылку» with «Отменить».
 * v1.143.5 (the audit Б-07): a link turned off stays off when the sheet is opened — «Новая ссылка» (another address, the old one off for
 * good) or «Включить снова»; «отключена» only when the server has said so.
 * v1.63 (the owner: «я должен видеть, что отображается клиенту, особенно цены»): the quotes the page shows — each agreed version
 * with its lines, prices, discount and total, as the customer sees them, a tap hides one; what is paid and left; the
 * recommendations with their prices (or none).
 */

/** The words that go with the link, in the page's language. */
export function linkMessage(page: Pick<ClientPage, 'customer' | 'car'>, url: string, lang: Lang): string {
  const t = tFor(lang);
  // v1.63: the whole name (not its first word — «Hello Mr» was all a «Mr Ahmed» got).
  const name = page.customer.name.replace(/\s+/g, ' ').trim();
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
  // v1.70 (PC audit Г7): a PC clicks — «Нажмите», not «Касание».
  const phone = usePhone();
  const { run, busy } = useAction();
  const [link, setLink] = useState<ClientLink>();
  const [url, setUrl] = useState('');
  const [made, setMade] = useState<{ page: ClientPage; all: PageMedia[]; full: ClientPage }>();
  const [failed, setFailed] = useState(false);
  const reload = async (id: string) => {
    setLink(await db.clientLinks.get(id));
    setMade(await pageForSheet(id));
  };
  const show = async (l: ClientLink) => {
    setUrl(pageAddress(await linkCode(), l.id));
    await reload(l.id);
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
  const toggle = (m: { id: string }) =>
    void run(async () => {
      haptic('light');
      await setPageHidden(link.id, m.id, !hidden.has(m.id));
      await reload(link.id);
    });
  // The quotes as the customer's page numbers them (the hidden ones out of the count).
  const shownN = new Map(page.visits.flatMap((v) => (v.quotes ?? []).map((q) => [q.id, q.n] as const)));
  const quoted = made.full.visits.filter((v) => v.quotes?.length);
  const advised = page.visits.filter((v) => v.advice?.length);
  const aed = (fils: number) => formatAed(fils, lang);
  const send = () => onSend(linkMessage(page, url, lang), lang, () => markLinkSent(link.id));
  const turnOn = (ids: string[]) =>
    void run(async () => {
      await turnLinksOn(vehicleId, ids);
      const now = await ensureLink(vehicleId);
      await show(now);
    });
  const turnOff = () =>
    void run(async () => {
      const { ids, told } = await turnLinksOff(vehicleId);
      haptic(told ? 'success' : 'warning');
      await reload(link.id);
      undoToast(t(told ? 'carPage.offDone' : 'carPage.offLater'), t('common.undo'), () => turnOn(ids));
    });
  const waiting = switchWaiting(link.id);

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
            {off ? t(waiting ? 'carPage.offLater' : 'carPage.isOff') : waiting ? t('carPage.onLater') : link.sentAt ? t('carPage.sentAt', { when: formatDate(link.sentAt) }) : t('carPage.notSent')}
          </Text>
        </div>
      </div>

      {off ? (
        <>
          <Button fullWidth size="lg" radius="xl" loading={busy} onClick={() => void run(async () => show(await renewLink(vehicleId)))} data-cp-new>
            {t('carPage.newLink')}
          </Button>
          <Button fullWidth size="lg" radius="xl" variant="default" disabled={busy} onClick={() => turnOn([link.id])} data-cp-on>
            {t('carPage.turnOn')}
          </Button>
        </>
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
              {t(phone ? 'carPage.hideHint' : 'carPage.hideHintDesk')}
            </Text>
          </>
        ) : (
          <Text fz={15} c="dimmed">
            {t('carPage.noMedia')}
          </Text>
        )}
      </div>

      <div className="cp-section" data-cp-quotes>
        <div className="cp-section-head">
          <Text fw={700} fz={17}>
            {t('carPage.quotes')}
          </Text>
          <Text fz={13} c="dimmed">
            {quoted.length ? t(phone ? 'carPage.quotesHint' : 'carPage.quotesHintDesk') : t('carPage.noQuotes')}
          </Text>
        </div>
        {quoted.map((v) => {
          const shown = page.visits.find((x) => x.id === v.id);
          return (
            <div key={v.id} className="cp-q-visit">
              {quoted.length > 1 && (
                <Text fz={13} fw={600} c="dimmed">
                  №{v.number} · {formatDate(v.at)}
                </Text>
              )}
              {(v.quotes ?? []).map((q) => (
                <QuoteCard key={q.id} q={q} n={shownN.get(q.id)} many={(v.quotes ?? []).length > 1} hidden={hidden.has(q.id)} aed={aed} onTap={() => toggle(q)} />
              ))}
              {shown && (shown.paid || shown.left) ? (
                <div className="cp-q-money">
                  {shown.paid ? (
                    <div>
                      <span>{t('carPage.paid')}</span>
                      <b>{aed(shown.paid)}</b>
                    </div>
                  ) : null}
                  {shown.left ? (
                    <div data-left>
                      <span>{t('carPage.left')}</span>
                      <b>{aed(shown.left)}</b>
                    </div>
                  ) : (
                    <div data-done>
                      <span>{t('carPage.paidAll')}</span>
                      <b>✓</b>
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {advised.length > 0 && (
        <div className="cp-section" data-cp-advice>
          <div className="cp-section-head">
            <Text fw={700} fz={17}>
              {t('carPage.advice')}
            </Text>
          </div>
          <ul className="cp-q-lines">
            {advised.flatMap((v) =>
              (v.advice ?? []).map((a, i) => (
                <li key={`${v.id}:${i}`}>
                  <span className="cp-q-name">
                    <b>
                      {a.name}
                      {a.qty ? ` ×${a.qty}` : ''}
                    </b>
                    {a.detail && <small>{a.detail}</small>}
                  </span>
                  <span className="cp-q-sum" data-none={a.gross ? undefined : ''}>
                    {a.gross ? aed(a.gross) : t('carPage.noPrice')}
                  </span>
                </li>
              )),
            )}
          </ul>
        </div>
      )}

      {!off && (
        <Button variant="subtle" color="red" radius="xl" fullWidth leftSection={<IconLinkOff size={18} />} onClick={turnOff} data-cp-off>
          {t('carPage.off')}
        </Button>
      )}
    </div>
  );
}

/** An agreed quote as the customer's page shows it — its lines and prices, discount, total; a tap hides it (or shows it again). */
function QuoteCard({ q, n, many, hidden, aed, onTap }: { q: PageQuote; n?: number; many: boolean; hidden: boolean; aed: (fils: number) => string; onTap: () => void }) {
  const { t } = useTranslation();
  return (
    <button type="button" className="cp-quote" data-hidden={hidden || undefined} aria-pressed={!hidden} onClick={onTap} data-cp-quote={q.id}>
      <span className="cp-quote-head">
        <span className="cp-quote-name">
          <b>{many || (n ?? q.n) > 1 ? t('carPage.quoteN', { n: n ?? q.n }) : t('carPage.quoteOne')}</b>
          <small>{hidden ? t('carPage.quoteHidden') : t('carPage.quoteAgreed', { when: formatDate(q.at) })}</small>
        </span>
        <span className="cp-quote-total">{aed(q.total)}</span>
        {hidden && <IconEyeOff size={18} aria-hidden />}
      </span>
      {!hidden && (
        <>
          {(q.added?.length || q.removed?.length || q.repriced?.length) && (
            <span className="cp-q-changes">
              {(q.added ?? []).map((x) => (
                <span key={'a' + x} data-sign="add">
                  + {x}
                </span>
              ))}
              {(q.removed ?? []).map((x) => (
                <span key={'r' + x} data-sign="off">
                  − {x}
                </span>
              ))}
              {(q.repriced ?? []).map((x) => (
                <span key={'p' + x} data-sign="price">
                  ≈ {x}
                </span>
              ))}
            </span>
          )}
          <span className="cp-q-lines">
            {q.lines.map((l, i) => (
              <span key={i} className="cp-q-line">
                <span className="cp-q-name">
                  <b>
                    {l.name}
                    {l.qty > 1 ? ` ×${l.qty}` : ''}
                  </b>
                  {l.detail && <small>{l.detail}</small>}
                </span>
                <span className="cp-q-sum">{aed(l.gross)}</span>
              </span>
            ))}
          </span>
          {q.discount ? (
            <span className="cp-q-line" data-off>
              <span>{t('carPage.discount')}</span>
              <span className="cp-q-sum">−{aed(q.discount)}</span>
            </span>
          ) : null}
          <span className="cp-q-line" data-total>
            <span>{t('carPage.total')}</span>
            <span className="cp-q-sum">{aed(q.total)}</span>
          </span>
        </>
      )}
    </button>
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
