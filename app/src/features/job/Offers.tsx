import { ActionIcon } from '@mantine/core';
import { IconBrandWhatsapp, IconCheck, IconFileInvoice, IconTrash } from '@tabler/icons-react';
import type { HTMLAttributes, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { countryWord } from '../../domain/autoDetail';
import { daysBetween, dubaiDate, formatDate, nowIso } from '../../domain/dates';
import { formatAed } from '../../domain/money';
import { offerSource, offersInOrder, type OfferSource } from '../../domain/offerSource';
import { offerAge, offerFacts } from '../../domain/partShop';
import { shortSupplier } from '../../domain/suppliers';
import type { Lang, PartAsk, PartOffer } from '../../domain/types';
import type { Purchase } from '../../services/priceBook';
import { List, ListRow } from '../../ui/components';
import { AiMark } from '../ai/Ai';

/*
 * «Предложения» of a part (v1.160, the owner chose №40 «Касание берёт»; v1.93–v1.159 a table of four columns with a circle to take one,
 * the history behind a tab of its own): two lines a shop — whose, what it is and when it comes; its price and what the customer would
 * pay. A tap takes it all and goes back to the card, with «Отменить». The green sign — its message in WhatsApp, lit, however old. A swipe
 * left (a PC — the button under the mouse) takes an offer away, with «Отменить». Under them — what the garage paid for it before.
 */

/** Attributes of the row itself (for the tests and the styles). */
const mark = (data: Record<string, unknown>) => data as HTMLAttributes<HTMLDivElement>;
const first = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);

/** «Копия · KYB · Korea · на месте · need sample». */
function useOfferWords(make?: string) {
  const { t } = useTranslation();
  return (o: PartOffer): string => {
    const f = offerFacts(o, make);
    const when = f.hours ? t('offer.hours', { count: f.hours }) : f.here ? t('offer.here') : f.days === undefined ? '' : f.days <= 0 ? t('offer.today') : f.days === 1 ? t('offer.tomorrow') : t('offer.inDays', { count: f.days });
    return [`${first(t(`offer.short.${o.kind}`))}${o.unsure ? '?' : ''}`, f.brand, f.country && countryWord(f.country), f.months && t('offer.warranty', { n: f.months }), when, f.rest].filter(Boolean).join(' · ');
  };
}

export function OfferList({
  offers,
  asks,
  lang,
  make,
  taken,
  clientOf,
  each,
  onTake,
  onDrop,
  onSource,
  supplierName,
}: {
  offers: PartOffer[];
  asks?: PartAsk[];
  lang: Lang;
  make?: string;
  taken?: PartOffer;
  /** What the customer pays for it, with VAT (the one taken — the card's own sum). */
  clientOf: (o: PartOffer) => number | undefined;
  /** The line is of several: the sums are of one. */
  each: boolean;
  /** None — the line is only read (v1.126, №144). */
  onTake?: (o: PartOffer) => void;
  onDrop?: (o: PartOffer) => void;
  onSource: (s: OfferSource & { chat: string }) => void;
  supplierName: (id?: string) => string | undefined;
}) {
  const { t } = useTranslation();
  const words = useOfferWords(make);
  const now = nowIso();
  const rows = offersInOrder(offers).map((o) => ({ o, src: offerSource(o, asks) }));
  const chats = rows.some((r) => r.src?.chat);
  return (
    <div className="offer-list" data-offers-list>
      <List>
        {rows.map(({ o, src }) => {
          const on = o === taken;
          const client = o.na || o.costFils === undefined ? undefined : clientOf(o);
          const age = offerAge(o.still ?? src?.at, now);
          return (
            <ListRow
              key={o.id}
              handlers={mark({ 'data-offer-row': o.id, 'data-on': on || undefined, 'data-na': o.na || undefined })}
              title={
                <span className="offer-who">
                  <span>{shortSupplier(supplierName(o.supplierId) ?? '') || t('partCard.noShop')}</span>
                  {on && <IconCheck size={18} stroke={2.8} aria-hidden />}
                  {o.ai && <AiMark size={13} label={t('ai.offerByAi')} />}
                </span>
              }
              subtitle={[words(o), age && t('offer.ago', { count: age })].filter(Boolean).join(' · ')}
              right={
                <span className="offer-end">
                  <span className="offer-sums tnum">
                    <span className="offer-cost">{o.na ? t('wa.ask.na') : o.costFils !== undefined ? formatAed(o.costFils, lang, false) : '—'}</span>
                    {client !== undefined && <span className="offer-client">{t(each ? 'offer.clientEach' : 'offer.client', { sum: formatAed(client, lang, false) })}</span>}
                  </span>
                  {src?.chat ? (
                    <ActionIcon
                      size={44}
                      radius={16}
                      variant="light"
                      color="green"
                      className="offer-chat"
                      aria-label={t('offer.source')}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSource({ ...src, chat: src.chat! });
                      }}
                      data-offer-chat
                    >
                      <IconBrandWhatsapp size={22} stroke={1.8} aria-hidden />
                    </ActionIcon>
                  ) : (
                    chats && <span className="offer-chat" aria-hidden />
                  )}
                </span>
              }
              onClick={onTake && !o.na && o.costFils !== undefined ? () => onTake(o) : undefined}
              trailing={onDrop ? { label: t('common.delete'), icon: IconTrash, color: 'red', onCommit: () => onDrop(o) } : undefined}
            />
          );
        })}
      </List>
    </div>
  );
}

/**
 * «Раньше брали» — the part as the garage bought it before (v1.98, the owner's note #87: «из всех историй покупок, цены на такой же товар
 * для такого же авто, раньше покупалось у какого поставщика»): one line a supplier and kind — this car first, the newest within
 * (services/priceBook.ts `purchasesFor`); a tap takes it as an offer, the sign of a paper — its invoice's photo.
 */
export function BoughtList({ list, lang, make, taken, onTake, onPaper, supplierName }: { list: Purchase[]; lang: Lang; /** The job's car's make: another's is said. */ make?: string; taken: (p: Purchase) => boolean; onTake?: (p: Purchase) => void; onPaper: (p: Purchase) => void; supplierName: (id?: string) => string | undefined }) {
  const { t } = useTranslation();
  const today = dubaiDate();
  const day = (iso: string) => (daysBetween(dubaiDate(iso), today) < 300 ? formatDate(iso).slice(0, 5) : formatDate(iso));
  const car = (p: Purchase): ReactNode => {
    const { point, near } = p.hint;
    if (near >= 4) return t('offer.bought.byNumber');
    if (near === 3) return t('offer.bought.thisCar');
    const other = point.make && point.make.toLowerCase() !== make?.toLowerCase() ? point.make : '';
    return [other, point.model].filter(Boolean).join(' ') || (near ? '' : point.make);
  };
  return (
    <div className="offer-list" data-bought>
      <div className="offer-head">{t('offer.bought.title')}</div>
      <List>
        {list.map((p) => {
          const { point, times } = p.hint;
          const on = taken(p);
          return (
            <ListRow
              key={point.id}
              handlers={mark({ 'data-purchase-row': point.id, 'data-near': p.hint.near, 'data-on': on || undefined })}
              title={
                <span className="bought-line">
                  <b>
                    {shortSupplier(supplierName(point.supplierId) ?? '') || t('partCard.noShop')}
                    {on && <IconCheck size={15} stroke={2.8} aria-hidden />}
                  </b>{' '}
                  <span className="bought-what tnum">{[day(point.at), car(p), !point.unsure && t(`offer.short.${point.kind}`), point.brand, times > 1 && `×${times}`].filter(Boolean).join(', ')}</span>
                </span>
              }
              right={
                <span className="offer-end">
                  <span className="bought-cost tnum">{point.costFils !== undefined ? formatAed(point.costFils, lang, false) : '—'}</span>
                  {p.paper && (
                    <ActionIcon size={44} radius={16} variant="subtle" color="gray" aria-label={t('offer.bought.photo')} onClick={(e) => (e.stopPropagation(), onPaper(p))} data-purchase-paper>
                      <IconFileInvoice size={20} stroke={1.8} aria-hidden />
                    </ActionIcon>
                  )}
                </span>
              }
              onClick={onTake && point.costFils !== undefined ? () => onTake(p) : undefined}
            />
          );
        })}
      </List>
    </div>
  );
}
