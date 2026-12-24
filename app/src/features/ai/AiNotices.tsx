import { notifications } from '@mantine/notifications';
import { IconCar } from '@tabler/icons-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { paintOf } from '../../domain/carColor';
import { dayShort, dubaiDate, whenParts } from '../../domain/dates';
import { formatAed } from '../../domain/money';
import { chatPath } from '../../domain/whatsapp';
import { UNDO_MS } from '../../ui/components';
import { useAction, useLang } from '../../ui/hooks';
import { SheetFor } from '../../ui/lazy';
import { onAiDown, onAiNotice, type AiNotice } from '../../services/ai';
import { openRoute } from '../../ui/openRoute';
import { chime } from '../../ui/sound';
import { DeleteJobModal } from '../orders/DeleteJob';
import { AiMark } from './Ai';

/**
 * What the garage's AI did by itself (v0.48, services/ai.ts), said once — as its own card (v0.48.1): its mark, what it
 * is about, the result to read at a glance (the car's values as pills; the name as it was, crossed, and as it is;
 * a receipt's sum, seller and day), and «Отменить». It came by itself, so it waits its turn: it never takes
 * away the undo of what the user just did (as `undoToast` with `replace: false`).
 */
export function AiNotices() {
  const { t } = useTranslation();
  const lang = useLang();
  const { run } = useAction();
  // v1.110 (Н1): «Отменить» of a job made by the AI that holds money, documents or somebody's work — the job's own «Удалить» asks.
  const [asked, setAsked] = useState<{ id: string; number: number } | null>(null);
  const day = (date: string) => {
    const d = dayShort(`${date}T12:00:00+04:00`, `${dubaiDate()}T12:00:00+04:00`);
    return d.word ? t(`common.${d.word}`) : d.text;
  };
  useEffect(
    () =>
      onAiNotice((n: AiNotice) => {
        const id = `ai-${Date.now()}`;
        let title: string;
        let body: ReactNode;
        // Said by the garage's own car of the same VIN (v0.88): not the AI's — no mark of it, no sound.
        const garage = n.kind === 'car' && n.from === 'garage';
        if (n.kind === 'car') {
          // Seen on the car's photo (v0.89): the AI's, its mark and sound.
          title = garage ? t('ai.carGarage') : n.from === 'photo' ? t('ai.carPhoto') : t('ai.carTitle');
          // The colour off the photo (v1.38): its paint's name in the language of the screen.
          const paint = paintOf(n.filled.color);
          const color = paint ? t(`carColor.${paint}`) : n.filled.color;
          const values = [n.filled.make, n.filled.model, n.filled.year, n.filled.engine, n.filled.type ? t(`vehicle.bodyTypes.${n.filled.type}`) : '', color].filter(Boolean);
          body = (
            <span className="ai-pills">
              {values.map((v) => (
                <span key={String(v)} className="ai-pill">
                  {v}
                </span>
              ))}
            </span>
          );
        } else if (n.kind === 'heard') {
          // v1.78 (note #55): the talk recorded while lines were added held no words — taken off; «Отменить» brings it back.
          title = n.why === 'unclear' ? t('ai.heardUnclear') : t('ai.heardNone');
          body = n.number ? (
            <button type="button" className="ai-toast-main ai-toast-link" data-ai-heard={n.orderId} onClick={() => (openRoute(`/orders/${n.orderId}?tab=notes`), notifications.hide(id))}>
              {`№${n.number}`}
            </button>
          ) : null;
        } else if (n.kind === 'place') {
          // v1.120: a person asked where the garage is — its location went by itself; a tap — the chat.
          title = t('ai.placeTitle');
          body = (
            <button type="button" className="ai-toast-main ai-toast-link" data-ai-place={n.chat} onClick={() => (openRoute(chatPath(n.chat)), notifications.hide(id))}>
              {n.name || 'WhatsApp'}
            </button>
          );
        } else if (n.kind === 'request') {
          // A customer's request in WhatsApp made a job of «Заявки» (v0.90, #69): a tap — the job. v1.30: a booking — «Запись»,
          // and when the car comes. v1.78: made of a photo the manager picked (note #54). v1.110: added to the car's open job — said so.
          title = n.merged && !n.booked ? t('ai.requestMerged') : n.manual ? t('ai.photoJobTitle') : n.booked ? t('ai.bookingTitle') : t('ai.requestTitle');
          const when = n.booked ? whenParts(n.booked, lang) : undefined;
          body = (
            <button type="button" className="ai-toast-main ai-toast-link" data-ai-request={n.orderId} onClick={() => (openRoute(`/orders/${n.orderId}`), notifications.hide(id))}>
              {[`№${n.number}`, n.car, when && `${when.day || t('common.today')} ${when.time}`].filter(Boolean).join(' · ')}
            </button>
          );
        } else if (n.kind === 'oil' || n.kind === 'wash') {
          // v1.80 (notes #57, #58): a group's photo on a job — the line and its description, the price; a tap — the job. Its invoice is
          // out — said only.
          title = n.late ? t('ai.photoLate') : n.kind === 'wash' ? t('ai.washTitle') : n.made ? t('ai.oilMade') : t('ai.oilTitle');
          body = (
            <>
              <button type="button" className="ai-toast-main ai-toast-link" data-ai-photo={n.orderId} onClick={() => (openRoute(`/orders/${n.orderId}`), notifications.hide(id))}>
                {[`№${n.number}`, n.car].filter(Boolean).join(' · ')}
              </button>
              <span className="ai-toast-sub">
                {[
                  n.late && n.kind === 'wash' ? '' : n.line,
                  n.detail,
                  // a wash: its own price and the customer's (with the markup, before VAT)
                  n.kind === 'wash' && n.cost !== undefined && n.fils ? t('ai.washPrice', { cost: formatAed(n.cost, lang), price: formatAed(n.fils, lang) }) : n.fils ? formatAed(n.fils, lang) : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </>
          );
        } else if (n.kind === 'expenseCats') {
          // v1.107: the expenses the AI sorted — what → where; a category it made is said in the title. A tap — «Учёт».
          title = t(n.made.length ? 'ai.expenseCatMade' : 'ai.expenseCatTitle');
          body = (
            <>
              <button type="button" className="ai-toast-main ai-toast-link" data-ai-expense-cat={n.moves.length} onClick={() => (openRoute('/money'), notifications.hide(id))}>
                {n.moves.length === 1 ? n.moves[0].cat[lang] : t('ai.expenseCatMany', { count: n.moves.length })}
              </button>
              <span className="ai-toast-sub">
                {n.moves
                  .slice(0, 3)
                  .map((m) => (n.moves.length === 1 ? [m.what, formatAed(m.amountFils, lang)].filter(Boolean).join(' · ') : `${m.what} → ${m.cat[lang]}`))
                  .join('; ')}
                {n.moves.length > 3 ? '…' : ''}
              </span>
            </>
          );
        } else if (n.kind === 'labourPrice') {
          // v1.85: the labour of what the price list does not know — what for, and the labour charge now; a tap — the job.
          title = t('labourList.aiTitle');
          body = (
            <>
              <button type="button" className="ai-toast-main ai-toast-link" data-ai-labour={n.orderId} onClick={() => (openRoute(`/orders/${n.orderId}`), notifications.hide(id))}>
                {formatAed(n.fils, lang)}
              </button>
              <span className="ai-toast-sub">{t('labourList.aiFor', { what: n.what.join(', ') })}</span>
            </>
          );
        } else if (n.kind === 'follow') {
          // v1.76: the services the AI said the job's lines need (an alignment, a skimming, the AC's gas) — each and what brought it.
          title = t('follow.aiTitle');
          body = (
            <>
              <span className="ai-toast-main">{n.lines.map((l) => (l.qty > 1 ? `${l.title} × ${l.qty}` : l.title)).join(' · ')}</span>
              <span className="ai-toast-sub">{t('follow.for', { what: [...new Set(n.lines.flatMap((l) => l.for))].join(', ') })}</span>
            </>
          );
        } else if (n.kind === 'name' || n.kind === 'detail') {
          title = n.kind === 'detail' ? t('ai.detailTitle') : t('ai.nameTitle');
          body = (
            <>
              <span className="ai-toast-main">{n.to}</span>
              {n.from !== n.to && <span className="ai-toast-was">{n.from}</span>}
            </>
          );
        } else {
          // A receipt recorded as an expense (v0.50): the sum and the seller, the job it went to (or none — a tap away in the sheet).
          title = n.close ? t('ai.receiptClose') : t('ai.receiptTitle');
          body = (
            <>
              <span className="ai-toast-main">{[formatAed(n.amountFils, lang), n.vendor].filter(Boolean).join(' · ')}</span>
              <span className="ai-toast-sub">
                {/* The receipt's day (v0.50.2): a digit hidden or its year put right — orange, to look at. */}
                <span className={n.dateSure ? undefined : 'ai-unsure'} data-receipt-date={n.date}>
                  {day(n.date)}
                  {n.dateSure ? '' : '?'}
                </span>
                {n.method && (
                  <>
                    {' · '}
                    {/* How it was paid (v1.18.3, audit Д7): not on the paper — the cash said by default, orange. */}
                    <span className={n.methodSure ? undefined : 'ai-unsure'} data-receipt-method={n.method}>
                      {t(`payment.method.${n.method}`)}
                      {n.methodSure ? '' : '?'}
                    </span>
                  </>
                )}
                {' · '}
                {[n.job ? `№${n.job.number}${n.job.car ? ` · ${n.job.car}` : ''}` : t('ai.receiptNoJob'), n.supplier?.added ? t('ai.receiptSupplierNew') : '', t('ai.receiptItems', { count: n.items })].filter(Boolean).join(' · ')}
              </span>
            </>
          );
        }
        // The AI has finished with a result: its sound (v0.52).
        if (!garage) chime('found');
        const undo = n.undo;
        notifications.show({
          id,
          className: 'ai-toast',
          // As long as «Отменить» lives anywhere else (v1.18.3, audit Д7: 6 s — the way was unread before it went).
          autoClose: UNDO_MS,
          message: (
            <span className="ai-toast-body" data-ai-notice={garage ? 'garage' : n.kind}>
              {garage ? (
                <span className="ai-garage-mark" aria-hidden>
                  <IconCar size={20} stroke={2} />
                </span>
              ) : (
                <AiMark size={30} />
              )}
              <span className="ai-toast-text">
                <span className="ai-toast-title">{title}</span>
                {body}
              </span>
              {undo && (
                <button
                  type="button"
                  className="ai-undo mantine-UnstyledButton-root"
                  onClick={() => {
                    notifications.hide(id);
                    // v1.110: a failure is said, and what stayed (it was swallowed)
                    void run(async () => {
                      const left = await undo();
                      if (left && 'stayed' in left) notifications.show({ color: 'orange', message: t('ai.undoStayed', { n: left.stayed }) });
                      if (left && 'ask' in left) setAsked(left.ask);
                    });
                  }}
                >
                  {t('common.undo')}
                </button>
              )}
            </span>
          ),
        });
      }),
    [t, lang, run],
  );
  // v1.48 (audit У4): the AI silent for a cause a person can put right (the key, Gemini's limit) — said once a day, plainly: no
  // AI mark, no sound, nothing to undo.
  useEffect(
    () =>
      onAiDown((why) =>
        notifications.show({
          id: `ai-down-${why}`,
          // a plain card: not the AI's work (no AI frame)
          autoClose: UNDO_MS,
          message: (
            <span className="ai-toast-body" data-ai-down={why}>
              <span className="ai-toast-text">
                <span className="ai-toast-title">{t('ai.downTitle')}</span>
                <span className="ai-toast-main">{t(`ai.down.${why}`)}</span>
                <span className="ai-toast-sub">{t('ai.downNote')}</span>
              </span>
            </span>
          ),
        }),
      ),
    [t],
  );
  return (
    <SheetFor value={asked}>
      {(order, o) => (
        <DeleteJobModal
          order={order}
          opened={o}
          onClose={() => setAsked(null)}
          // Its own screen open — away from it first (it must not show an empty page), as the job's «Удалить» does.
          beforeDelete={async () => {
            if (!window.location.hash.includes(`/orders/${order.id}`)) return;
            openRoute('/');
            await new Promise((r) => setTimeout(r, 520));
          }}
        />
      )}
    </SheetFor>
  );
}
