import { ActionIcon, Button } from '@mantine/core';
import { IconBrandWhatsapp, IconCircle, IconCircleCheckFilled, IconClock, IconX } from '@tabler/icons-react';
import { useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { BUY_PAYS, whenShort, type BuyPay, type ClientStep, type OwnerStep } from '../../domain/buyOk';
import { formatDateTime, nowIso } from '../../domain/dates';
import { formatAed } from '../../domain/money';
import { NBSP } from '../../domain/nbsp';
import type { ownerAskOnWay } from '../../services/buyOk';
import { whatsappUrl } from '../../services/messages';
import type { OrderByHand } from '../../services/supplierOrder';
import { MediaImage } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useLang } from '../../ui/hooks';
import { PhotoViewer } from '../../ui/PhotoViewer';

/*
 * The golden rule of buying in the sheet «Заказать» (v1.111, №128: the customer → the owner → the shop): how it is paid — against
 * what is in the cash box — and the two yeses, a row each: a mark, who, how and when; on the row whose turn it is — «Скрин» and
 * «Устно». The rules — domain/buyOk.ts, the records — services/buyOk.ts.
 */

/** «Оплата»: cash, card or on credit; the cash box says by itself when it has not enough — then cash cannot be picked. */
export function BuyPayRow({ pay, onPay, cashFils, short }: { pay: BuyPay; onPay: (p: BuyPay) => void; cashFils?: number; short: number }) {
  const { t } = useTranslation();
  const lang = useLang();
  const have = cashFils === undefined ? undefined : formatAed(Math.max(0, cashFils), lang, false);
  const missing = short > 0 ? t('buyOk.short', { have, short: formatAed(short, lang, false) }) : undefined;
  return (
    <div>
      <div className="buy-head">
        <div className="group-title" style={{ margin: 0 }}>
          {t('buyOk.pay')}
        </div>
        {have !== undefined && (
          <span className="buy-till tnum" data-short={!!missing || undefined} data-buy-cash>
            {/* (a narrow phone breaks it between the two figures, never inside one) */}
            {(missing ?? t('buyOk.till', { have })).split(' · ').map((w, k) => (
              <span key={w}>
                {k > 0 && ' · '}
                <span className="nowrap">{w}</span>
              </span>
            ))}
          </span>
        )}
      </div>
      <div className="chip-row fade-row" role="radiogroup" aria-label={t('buyOk.pay')}>
        {BUY_PAYS.map((p) => {
          const off = p === 'cash' && !!missing;
          return (
            <button key={p} type="button" role="radio" aria-checked={pay === p} aria-disabled={off || undefined} aria-label={off ? `${t('buyOk.pays.cash')} · ${missing}` : undefined} className="chip" data-active={pay === p} onClick={() => (off ? haptic('error') : (onPay(p), haptic('selection')))} data-buy-pay={p}>
              {t(`buyOk.pays.${p}`)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The day and the time together: a narrow row breaks before them. */
const moment = (iso: string) => formatDateTime(iso).replace(' ', NBSP);

export type Who = 'client' | 'owner';
export interface StepsHandle {
  /** Opens the gallery for that row's screenshot (inside a tap). */
  pick: (who: Who) => void;
  /** The gallery itself (v1.131: from the screenshot's sheet). */
  gallery: (who: Who) => void;
}

/** «Подтверждение»: the customer, then the owner. */
export function BuySteps({ client, of, owner, onWay, noPrice, turn, lit, busy, onTake, onShot, onSpoken, onOff, handle, mechanic }: {
  client: ClientStep;
  /** How many parts are picked. */
  of: number;
  owner: OwnerStep;
  /** The question to the owner not gone yet (`ownerAskOnWay`), about these very parts. */
  onWay?: NonNullable<ReturnType<typeof ownerAskOnWay>>['state'];
  /** Parts whose price to the customer is not set: he agrees to them without one. */
  noPrice: number;
  /** Whose yes is needed now. */
  turn?: Who;
  /** The row the big button pointed at. */
  lit?: Who;
  busy: boolean;
  /** v1.131 (№153): «Скрин» takes it of the chat itself — true; false — from the gallery. */
  onTake?: (who: Who) => boolean;
  onShot: (who: Who, files: File[]) => void;
  onSpoken: (who: Who) => void;
  onOff: (who: Who) => void;
  handle?: Ref<StepsHandle>;
  /** v1.133: the parts' confirmations by the mechanic — how many of the picked are held; a tap opens them. */
  mechanic?: { left: number; open?: () => void };
}) {
  const { t } = useTranslation();
  const [view, setView] = useState<{ ids: string[]; at: number } | null>(null);
  const inputs = useRef<Partial<Record<Who, HTMLInputElement | null>>>({});
  const gallery = (who: Who) => inputs.current[who]?.click();
  const pick = (who: Who) => void (onTake?.(who) || gallery(who));
  useImperativeHandle(handle, () => ({ pick, gallery }));
  const now = nowIso();
  const sub = (words: (string | undefined | false)[]) => words.filter(Boolean).join(' · ');
  const clientDone = client.state === 'ok' || client.state === 'free';
  const said: Record<Who, { state: 'none' | 'asked' | 'ok' | 'free'; words: string; warn?: string; mediaIds: string[]; off: boolean }> = {
    client: {
      state: client.state,
      words:
        client.state === 'free'
          ? t('buyOk.free')
          : client.state === 'ok'
            ? sub([client.how ? t(`buyOk.how.${client.how}`) : t('buyOk.agreed'), client.at && moment(client.at)])
            : sub([client.state === 'asked' && client.at && t('buyOk.quoteAt', { at: whenShort(client.at, now) }), !!client.left.length && (client.left.length < of ? t('buyOk.leftN', { n: client.left.length }) : client.state === 'none' && t('buyOk.left'))]),
      warn: !clientDone && noPrice ? t('buyOk.noPrice', { n: noPrice }) : undefined,
      mediaIds: client.mediaIds,
      // (what he answered to a quote is taken back on the line itself; here — what was said here)
      off: client.here.length > 0,
    },
    owner: {
      state: owner.state === 'ok' ? 'ok' : owner.state === 'asked' || onWay === 'going' ? 'asked' : 'none',
      words:
        owner.state === 'ok'
          ? sub([owner.by && t(`buyOk.how.${owner.by}`), owner.at && moment(owner.at)])
          : owner.state === 'asked' && owner.at
            ? t('buyOk.askedAt', { at: whenShort(owner.at, now) })
            : onWay && onWay !== 'failed'
              ? t(`buyOk.${onWay}`)
              : !clientDone
                ? t('buyOk.after')
                : owner.state === 'changed' || onWay
                  ? ''
                  : t('buyOk.notAsked'),
      warn: owner.state === 'changed' && owner.changed && !(onWay === 'going') ? t(`buyOk.changed.${owner.changed}`) : onWay === 'failed' && owner.state === 'none' ? t('buyOk.notGone') : undefined,
      mediaIds: owner.mediaIds,
      off: owner.state === 'ok',
    },
  };
  return (
    <div data-buy-steps>
      <div className="group-title">{t('buyOk.title')}</div>
      <div className="ios-group buy-ok">
        {mechanic && (
          <button type="button" className="buy-ok-row buy-ok-mech" data-buy-step="mechanic" data-state={mechanic.left ? 'asked' : 'ok'} onClick={mechanic.open}>
            <span className="buy-ok-mark" aria-hidden>
              {mechanic.left ? <IconClock size={22} stroke={1.8} /> : <IconCircleCheckFilled size={22} />}
            </span>
            <span className="buy-ok-name">{t('pc.seal.mechanicName')}</span>
            <span className="buy-ok-sub">{mechanic.left ? t('pc.buyLeft', { n: mechanic.left }) : t('pc.buyOk')}</span>
          </button>
        )}
        {(['client', 'owner'] as const).map((who) => {
          const s = said[who];
          const act = turn === who;
          return (
            <div key={who} className="buy-ok-row" data-buy-step={who} data-state={s.state} data-turn={act || undefined} data-wide={(act && !!s.warn) || undefined} data-lit={lit === who || undefined} data-idle={(who === 'owner' && !clientDone && s.state !== 'ok') || undefined}>
              <span className="buy-ok-mark" aria-hidden>
                {s.state === 'ok' || s.state === 'free' ? <IconCircleCheckFilled size={22} /> : s.state === 'asked' ? <IconClock size={22} stroke={1.8} /> : <IconCircle size={22} stroke={1.6} />}
              </span>
              <span className="buy-ok-name">{t(`buyOk.${who}`)}</span>
              {(s.words || s.warn) && (
                <span className="buy-ok-sub tnum">
                  {s.words}
                  {s.words && s.warn && ' · '}
                  {s.warn && <span className="buy-row-warn">{s.warn}</span>}
                </span>
              )}
              <span className="buy-ok-side">
                {act && (
                  <>
                    <Button size="compact-md" radius="xl" variant="default" disabled={busy} onClick={() => pick(who)} data-buy-shot>
                      {t('buyOk.shot')}
                    </Button>
                    <Button size="compact-md" radius="xl" variant="default" disabled={busy} onClick={() => onSpoken(who)} data-buy-spoken>
                      {t('buyOk.spoken')}
                    </Button>
                  </>
                )}
                {s.mediaIds.length > 0 && (
                  <button type="button" className="buy-ok-thumb" aria-label={t('buyOk.open')} onClick={() => setView({ ids: s.mediaIds, at: 0 })} data-buy-shot-open>
                    <MediaImage id={s.mediaIds[0]} w={36} h={36} radius="8px" />
                    {s.mediaIds.length > 1 && <span>{s.mediaIds.length}</span>}
                  </button>
                )}
                {s.off && (
                  <ActionIcon variant="subtle" color="gray" size={28} radius="xl" aria-label={t(`buyOk.offQ.${who}`)} disabled={busy} onClick={() => onOff(who)} data-buy-off>
                    <IconX size={17} stroke={2.2} />
                  </ActionIcon>
                )}
              </span>
              {/* From the gallery, not the camera: a screenshot is a photo already there; several at once — a long talk. */}
              <input
                ref={(el) => void (inputs.current[who] = el)}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(e) => {
                  const files = [...(e.currentTarget.files ?? [])];
                  e.currentTarget.value = '';
                  if (files.length) onShot(who, files);
                }}
                data-buy-shot-input
              />
            </div>
          );
        })}
      </div>
      {view && <PhotoViewer items={view.ids.map((id) => ({ id }))} index={view.at} onIndex={(at) => setView({ ...view, at })} onClose={() => setView(null)} />}
    </div>
  );
}

/**
 * No WhatsApp of the garage on this device: nothing was sent (until v1.111 the sheet closed as if it had) — each shop's chat with the
 * order's words ready; opened — its parts are «заказано».
 */
export function BuyByHand({ list, onSent, note }: { list: { id: string; name: string; order: OrderByHand }[]; onSent: (id: string) => void; note?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="buy-hand" data-buy-by-hand>
      <div className="buy-hand-note">{note ?? t('buyOk.byHand')}</div>
      {list.map((x) => (
        <Button key={x.id} component="a" href={whatsappUrl(x.order.phone, x.order.text)} target="_blank" rel="noopener" size="lg" fullWidth color="green" leftSection={<IconBrandWhatsapp size={20} />} onClick={() => onSent(x.id)} data-buy-hand={x.id}>
          <span className="dt-clip">{x.name}</span>
        </Button>
      ))}
    </div>
  );
}
