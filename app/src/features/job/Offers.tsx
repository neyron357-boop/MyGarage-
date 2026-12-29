import { ActionIcon } from '@mantine/core';
import { IconBrandWhatsapp, IconCheck, IconCircle, IconFileInvoice, IconX } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { dayShort, dubaiTime, formatDate } from '../../domain/dates';
import { formatAed } from '../../domain/money';
import { offerSource, offersInOrder, type OfferSource } from '../../domain/offerSource';
import { shortSupplier } from '../../domain/suppliers';
import type { Lang, PartAsk, PartOffer } from '../../domain/types';
import type { Purchase } from '../../services/priceBook';
import { AiMark } from '../ai/Ai';

/**
 * The part as the garage bought it before (v1.98, the owner's note #87: «два варианта: актуальные из чатов при запросе, а другой —
 * из всех историй покупок, цены на такой же товар для такого же авто, раньше покупалось у какого поставщика»): one row a supplier
 * and kind — this car first, the newest within (services/priceBook.ts `purchasesFor`): who, what (its kind, brand, the car it was
 * for), the price of one without VAT and how many times, when — on which paper invoice (its photo a tap away) or job. A tap takes
 * it for the line (its seller and cost), as an offer.
 */
export function PurchaseTable({
  list,
  lang,
  make,
  taken,
  onTake,
  onPaper,
  supplierName,
}: {
  list: Purchase[];
  lang: Lang;
  /** The job's car's make (a purchase for its model says the model, for the make — the make). */
  make?: string;
  taken: (p: Purchase) => boolean;
  /** None — the line is only read (v1.126, №144). */
  onTake?: (p: Purchase) => void;
  onPaper: (p: Purchase) => void;
  supplierName: (id?: string) => string | undefined;
}) {
  const { t } = useTranslation();
  const carWords = (p: Purchase) => {
    const { point, near } = p.hint;
    if (near >= 4) return t('offer.bought.byNumber');
    if (near === 3) return t('offer.bought.thisCar');
    if (near === 2) return [point.make ?? make, point.model].filter(Boolean).join(' ') || t('offer.bought.thisCar');
    if (near === 1) return point.make ?? make ?? '';
    return point.make ? [point.make, point.model].filter(Boolean).join(' ') : t('offer.bought.noCar');
  };
  return (
    <div className="offers-table" role="table" aria-label={t('offer.tabBought')} data-purchases-table>
      <div className="offers-row offers-head" role="row">
        <span role="columnheader" aria-hidden />
        <span role="columnheader">{t('offer.col.supplier')}</span>
        <span role="columnheader">{t('offer.col.kind')}</span>
        <span role="columnheader" className="offers-num">
          {t('offer.col.price')}
        </span>
        <span role="columnheader">{t('offer.col.date')}</span>
        <span role="columnheader" aria-hidden />
      </div>
      {list.map((p) => {
        const { point, times } = p.hint;
        const on = taken(p);
        const take = () => onTake?.(p);
        const src = p.paper ? (p.paper.no ? t('offer.bought.paper', { no: p.paper.no }) : t('offer.bought.paperNoNo')) : p.job ? t('offer.bought.job', { n: p.job.number }) : '';
        return (
          <div key={point.id} className="offers-row tap" role="row" tabIndex={0} data-on={on || undefined} onClick={take} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), take())} data-purchase-row={point.id} data-near={p.hint.near}>
            <span role="cell" className="offers-take">
              <button type="button" className="offers-take-btn tap" disabled={!onTake} aria-pressed={on} aria-label={t('offer.take')} onClick={(e) => (e.stopPropagation(), take())} data-purchase-take>
                {on ? <IconCheck size={16} stroke={2.8} /> : <IconCircle size={18} stroke={1.6} />}
              </button>
            </span>
            <span role="cell" className="offers-who">
              {shortSupplier(supplierName(point.supplierId) ?? '') || '—'}
              {times > 1 && <span className="offers-times tnum">{` ×${times}`}</span>}
            </span>
            <span role="cell" className="offers-kind">
              {t(`offer.${point.kind}`)}
              {point.unsure ? '?' : ''}
              <span className="offers-sub">{[point.brand, carWords(p), point.name && point.name !== point.part ? point.name : ''].filter(Boolean).join(' · ')}</span>
            </span>
            <span role="cell" className="offers-num tnum">
              {point.costFils !== undefined ? formatAed(point.costFils, lang, false) : '—'}
            </span>
            <span role="cell" className="offers-date tnum">
              {formatDate(point.at)}
              {src && <span className="offers-sub">{src}</span>}
            </span>
            <span role="cell">
              {p.paper && (
                <ActionIcon size={28} radius="xl" variant="subtle" color="gray" aria-label={t('offer.bought.photo')} onClick={(e) => (e.stopPropagation(), onPaper(p))} data-purchase-paper>
                  <IconFileInvoice size={16} />
                </ActionIcon>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * The sellers' offers of a part as a table (v1.93, the owner: «вместо раскрытия карточки снизу открывать полноценный отдельный экран
 * с таблицей: Поставщик | Тип детали | Цена | Дата; по нажатию на предложение переход к исходному сообщению WhatsApp с подсветкой»):
 * the cheapest first. A tap on an offer read from WhatsApp — its message in its chat, lit (however old); the circle at the left takes
 * it for the line (its seller and cost); × — away. An offer typed by hand: a tap takes it.
 */
export function OfferTable({
  offers,
  asks,
  lang,
  taken,
  onTake,
  onDrop,
  onSource,
  supplierName,
}: {
  offers: PartOffer[];
  asks?: PartAsk[];
  lang: Lang;
  taken: (o: PartOffer) => boolean;
  /** None — the line is only read (v1.126, №144). */
  onTake?: (o: PartOffer) => void;
  onDrop?: (o: PartOffer) => void;
  onSource: (s: OfferSource & { chat: string }) => void;
  supplierName: (id?: string) => string | undefined;
}) {
  const { t } = useTranslation();
  const when = (iso?: string) => {
    if (!iso) return '';
    const d = dayShort(iso);
    return `${d.word ? t(`common.${d.word}`) : d.text} ${dubaiTime(iso)}`;
  };
  return (
    <div className="offers-table" role="table" aria-label={t('offer.title')} data-offers-table>
      <div className="offers-row offers-head" role="row">
        <span role="columnheader" aria-hidden />
        <span role="columnheader">{t('offer.col.supplier')}</span>
        <span role="columnheader">{t('offer.col.kind')}</span>
        <span role="columnheader" className="offers-num">
          {t('offer.col.price')}
        </span>
        <span role="columnheader">{t('offer.col.date')}</span>
        <span role="columnheader" aria-hidden />
      </div>
      {offersInOrder(offers).map((o) => {
        const src = offerSource(o, asks);
        const go = src?.chat ? () => onSource({ ...src, chat: src.chat! }) : undefined;
        const on = taken(o);
        return (
          <div
            key={o.id}
            className="offers-row tap"
            role="row"
            tabIndex={0}
            data-on={on || undefined}
            data-na={o.na || undefined}
            data-offer-source={go ? true : undefined}
            onClick={() => (go ? go() : !o.na && onTake?.(o))}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), go ? go() : !o.na && onTake?.(o))}
            data-offer-row={o.id}
          >
            <span role="cell" className="offers-take">
              {!o.na && (
                <button
                  type="button"
                  className="offers-take-btn tap"
                  disabled={!onTake}
                  aria-pressed={on}
                  aria-label={t('offer.take')}
                  onClick={(e) => {
                    e.stopPropagation();
                    onTake?.(o);
                  }}
                  data-offer-take
                >
                  {on ? <IconCheck size={16} stroke={2.8} /> : <IconCircle size={18} stroke={1.6} />}
                </button>
              )}
            </span>
            <span role="cell" className="offers-who">
              {shortSupplier(supplierName(o.supplierId) ?? '') || '—'}
              {go && <IconBrandWhatsapp size={13} stroke={2} className="offers-wa" aria-label="WhatsApp" />}
            </span>
            <span role="cell" className="offers-kind">
              {t(`offer.${o.kind}`)}
              {o.unsure ? '?' : ''}
              {o.ai && <AiMark size={12} label={t('ai.offerByAi')} />}
              {(o.brand || o.note) && <span className="offers-sub">{[o.brand, o.note].filter(Boolean).join(' · ')}</span>}
            </span>
            <span role="cell" className="offers-num tnum">
              {o.na ? t('wa.ask.na') : o.costFils !== undefined ? formatAed(o.costFils, lang, false) : '—'}
            </span>
            <span role="cell" className="offers-date tnum">
              {when(src?.at) || '—'}
            </span>
            <span role="cell">
              {onDrop && (
                <ActionIcon
                  size={28}
                  radius="xl"
                  variant="subtle"
                  color="gray"
                  aria-label={t('common.delete')}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDrop(o);
                  }}
                >
                  <IconX size={14} />
                </ActionIcon>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}
