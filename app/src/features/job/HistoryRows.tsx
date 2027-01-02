import {
  IconPlayerPause,
  IconAlertTriangle,
  IconArchive,
  IconArchiveOff,
  IconLock,
  IconLockOpen,
  IconArrowBackUp,
  IconBuildingStore,
  IconCalendarEvent,
  IconCar,
  IconCash,
  IconCheck,
  IconCircleOff,
  IconCopy,
  IconFileImport,
  IconFileInvoice,
  IconFiles,
  IconFlag,
  IconHash,
  IconMinus,
  IconPackage,
  IconPencil,
  IconPercentage,
  IconPhoto,
  IconPlus,
  IconReceiptRefund,
  IconRotate,
  IconSend,
  IconShieldCheck,
  IconShieldOff,
  IconSignature,
  IconStethoscope,
  IconTag,
  IconThumbDown,
  IconThumbUp,
  IconTool,
  IconTruck,
  IconTruckReturn,
  IconUser,
  IconUsersGroup,
  IconX,
  type Icon,
} from '@tabler/icons-react';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { whenShort } from '../../domain/buyOk';
import { dubaiTime, formatDate, formatDateTime, weekdayShort } from '../../domain/dates';
import type { HistoryEntry, HistoryWhat, LineChange } from '../../domain/jobHistory';
import { formatAed } from '../../domain/money';
import type { Lang } from '../../domain/types';
import { useLang } from '../../ui/hooks';

/**
 * The job's history between its notes (v1.35, «История»): what happened, a quiet row each — its time, a small sign, the words
 * (domain/jobHistory.ts says what; here it is said). Not a bubble: the notes are the manager's own words, these are the job's.
 */
const ICON: Record<HistoryWhat, Icon> = {
  created: IconCar,
  booked: IconCalendarEvent,
  arrived: IconCar,
  added: IconPlus,
  removed: IconMinus,
  withdrawn: IconArrowBackUp,
  changed: IconPencil,
  repriced: IconTag,
  revised: IconPencil,
  answerUndone: IconArrowBackUp,
  answerShot: IconPhoto,
  done: IconCheck,
  undone: IconX,
  unconfirmed: IconArchive,
  confirmed: IconArchiveOff,
  quote: IconSend,
  options: IconFiles,
  optionChosen: IconCheck,
  groupAdded: IconPlus,
  adviceAdded: IconPlus,
  draftAdded: IconPlus,
  groupChosen: IconCheck,
  groupRemoved: IconMinus,
  groupsAre: IconFiles,
  linesMoved: IconArrowBackUp,
  linesCopied: IconFiles,
  agreed: IconThumbUp,
  declined: IconThumbDown,
  invoice: IconFileInvoice,
  invoiceChanged: IconFileInvoice,
  credit: IconReceiptRefund,
  payment: IconCash,
  prepayment: IconCash,
  refund: IconReceiptRefund,
  debt: IconSignature,
  sent: IconSend,
  asked: IconBuildingStore,
  group: IconUsersGroup,
  parts: IconPackage,
  outsource: IconTruck,
  supplierReturn: IconTruckReturn,
  discount: IconPercentage,
  step: IconFlag,
  back: IconArrowBackUp,
  reopened: IconRotate,
  hold: IconPlayerPause,
  buyClient: IconThumbUp,
  buyAsked: IconSend,
  ownerShown: IconSend,
  buyOk: IconShieldCheck,
  buyOkOff: IconShieldOff,
  shopAsked: IconSend,
  shopSaid: IconBuildingStore,
  closedUnpaid: IconCircleOff,
  closedOwner: IconCash,
  repairDeclined: IconX,
  mechanic: IconTool,
  customer: IconUser,
  field: IconPencil,
  copied: IconCopy,
  imported: IconFileImport,
  obd: IconStethoscope,
  archived: IconArchive,
  unarchived: IconArchiveOff,
  locked: IconLock,
  unlocked: IconLockOpen,
  renumbered: IconHash,
  signed: IconSignature,
  claim: IconAlertTriangle,
};

/** Meaning in colour, and only there: money in, the customer's yes — green; their no, money back — red. */
const TONE: Partial<Record<HistoryWhat, 'green' | 'red'>> = { payment: 'green', prepayment: 'green', agreed: 'green', buyClient: 'green', declined: 'red', refund: 'red' };

const MAX_NAMES = 6;

/** How a payment came; the owner's own word of it (v1.168) — past the cash box, by that way. */
const wayOf = (t: TFunction, e: HistoryEntry): string | undefined => (e.ownerWay ? t(`ledger.ownerWay.${e.ownerWay}`) : e.word ? t(`payment.method.${e.word}`, { defaultValue: '' }) || undefined : undefined);

function namesOf(e: HistoryEntry, t: TFunction): string {
  const list = e.names ?? [];
  if (list.length <= MAX_NAMES) return list.join(', ');
  return `${list.slice(0, MAX_NAMES - 1).join(', ')} ${t('jobHistory.more', { n: list.length - MAX_NAMES + 1 })}`;
}

/** A line's change in words: «цена 0.00 → 120.00 · закупка 90.00 · ответ AL NOOR». */
function changeWords(c: LineChange, t: TFunction, lang: Lang, suppliers?: ReadonlyMap<string, string>): string[] {
  const aed = (f: number) => formatAed(f, lang, false);
  const out: string[] = [];
  if (c.price) out.push(c.price[1] === 0 ? t('jobHistory.priceOff') : c.price[0] === 0 ? t('jobHistory.priceSet', { to: aed(c.price[1]) }) : t('jobHistory.price', { from: aed(c.price[0]), to: aed(c.price[1]) }));
  if (c.cost) {
    const [a, b] = c.cost;
    out.push(!b ? t('jobHistory.costOff') : !a ? t('jobHistory.costSet', { to: aed(b) }) : t('jobHistory.cost', { from: aed(a), to: aed(b) }));
  }
  if (c.qty) out.push(t('jobHistory.qty', { from: c.qty[0], to: c.qty[1] }));
  if (c.name) out.push(t('jobHistory.renamed', { from: c.name[0] }));
  if (c.detail) out.push(c.detail[1] ? t('jobHistory.detail', { to: c.detail[1] }) : t('jobHistory.detailOff'));
  if (c.supplier) {
    const who = c.supplier[1] ? suppliers?.get(c.supplier[1]) : undefined;
    out.push(!c.supplier[1] ? t('jobHistory.supplierOff') : who ? t('jobHistory.supplier', { to: who }) : t('jobHistory.supplierSet'));
  }
  if (c.by) out.push(c.by === 'reply' && c.who ? t('jobHistory.by.replyWho', { who: c.who }) : t(`jobHistory.by.${c.by}`));
  return out;
}

/** Of a purchase asked about or confirmed: how, how many parts, how it is paid. */
/** What a shop answered (v1.113): its price holds, when it comes, how many days to return it. */
function shopWords(e: HistoryEntry, t: TFunction): string {
  return [e.via === 'still' ? t('jobHistory.shop.same') : '', typeof e.to === 'string' ? t('jobHistory.shop.when', { at: whenShort(e.to, e.at) }) : '', e.days === undefined ? '' : e.days ? t('jobHistory.shop.back', { n: e.days }) : t('jobHistory.shop.noBack')].filter(Boolean).join(' · ');
}

const buyMore = (e: HistoryEntry, t: TFunction): string =>
  [e.via ? t(`jobHistory.buyHow.${e.via}`, { defaultValue: '' }) : '', e.count ? t('buyOk.parts', { count: e.count }) : '', e.word ? t(`buyOk.pays.${e.word}`, { defaultValue: '' }).toLowerCase() : ''].filter(Boolean).join(' · ');

/** What the entry says: its main words and, quieter after them, the details. */
export function historyWords(e: HistoryEntry, t: TFunction, lang: Lang, suppliers?: ReadonlyMap<string, string>): { main: string; more?: string } {
  const aed = (f?: number) => formatAed(f ?? 0, lang, false);
  const names = namesOf(e, t);
  const via = e.via && e.via !== 'messenger' ? t(`jobHistory.via.${e.via}`, { defaultValue: '' }) : '';
  switch (e.what) {
    case 'created':
      return { main: t(e.word === 'copy' ? 'jobHistory.createdCopy' : e.word === 'warranty' ? 'jobHistory.createdWarranty' : 'jobHistory.created') };
    case 'booked':
      return { main: t('jobHistory.booked') };
    case 'arrived':
      return { main: t('jobHistory.arrived') };
    case 'added':
      return { main: t('jobHistory.added', { names }), more: e.fils && e.names?.length === 1 ? aed(e.fils) : undefined };
    case 'removed':
      return { main: names ? t('jobHistory.removed', { names }) : t('jobHistory.removedN', { n: e.fils ?? 1 }) };
    case 'withdrawn':
      return { main: names ? t('jobHistory.withdrawn', { names }) : t('jobHistory.withdrawnN', { n: e.fils ?? 1 }) };
    case 'changed':
      return { main: names, more: e.change ? changeWords(e.change, t, lang, suppliers).join(' · ') : undefined };
    case 'repriced':
      return { main: t('jobHistory.repriced', { name: names }), more: typeof e.from === 'number' && typeof e.to === 'number' ? `${aed(e.from)} → ${aed(e.to)}` : undefined };
    case 'answerShot':
      return { main: t('jobHistory.answerShot') };
    case 'answerUndone':
      return { main: t('jobHistory.answerUndone') };
    case 'revised':
      return { main: t('jobHistory.revised', { names }) };
    case 'done':
      return { main: t('jobHistory.done', { names }) };
    case 'undone':
      return { main: t('jobHistory.undone', { names }) };
    case 'unconfirmed':
      return { main: t('jobHistory.unconfirmed', { n: e.fils ?? 1 }) };
    case 'confirmed':
      return { main: t('jobHistory.confirmed', { n: e.fils ?? 1 }) };
    case 'quote':
      return { main: t('jobHistory.quote', { n: e.ref }), more: [aed(e.fils), via].filter(Boolean).join(' · ') };
    case 'options':
      return { main: t('jobHistory.options') };
    case 'optionChosen':
      return { main: t('jobHistory.optionChosen') };
    case 'groupAdded':
      return { main: t('jobHistory.groupAdded', { n: e.ref }) };
    case 'adviceAdded':
      return { main: t('jobHistory.adviceAdded') };
    case 'draftAdded':
      return { main: t('jobHistory.draftAdded') };
    case 'groupsAre':
      return { main: t('jobHistory.groupsAre', { what: t(e.word === 'choice' ? 'lg.choice' : 'lg.parts') }) };
    case 'groupChosen':
      return { main: t('jobHistory.groupChosen', { name: e.word ?? '' }) };
    case 'groupRemoved':
      return { main: t('jobHistory.groupRemoved', { name: e.word ?? '' }) };
    case 'linesMoved':
      return { main: t('jobHistory.linesMoved', { n: e.fils ?? 1, name: e.word ?? '' }) };
    case 'linesCopied':
      return { main: t('jobHistory.linesCopied', { n: e.fils ?? 1, name: e.word ?? '' }) };
    case 'agreed':
      // v1.52: «Готово» agreed at the invoice — said so, not as an answer in person.
      if (e.via === 'at_invoice') return { main: names ? t('jobHistory.agreedAtInvoice', { names }) : t('jobHistory.agreedAll') };
      return { main: names ? t(e.via === 'in_person' ? 'jobHistory.agreedPerson' : 'jobHistory.agreed', { names }) : t('jobHistory.agreedAll'), more: e.via === 'in_person' ? undefined : via || undefined };
    case 'declined':
      return { main: names ? t('jobHistory.declined', { names }) : t('jobHistory.declinedAll'), more: via || undefined };
    case 'invoice':
      return { main: t('jobHistory.invoice', { ref: e.ref }), more: aed(e.fils) };
    case 'invoiceChanged':
      return { main: t('jobHistory.invoiceChanged', { ref: e.ref }), more: e.from === e.to ? aed(e.to as number) : `${aed(e.from as number)} → ${aed(e.to as number)}` };
    case 'credit':
      return { main: t('jobHistory.credit', { ref: e.ref }), more: aed(e.fils) };
    case 'payment':
    case 'prepayment':
    case 'refund':
      return { main: t(`jobHistory.${e.what}`, { sum: aed(e.fils) }), more: wayOf(t, e) };
    case 'debt':
      return { main: t('jobHistory.debt', { sum: aed(e.fils) }), more: e.ref ? t('jobHistory.until', { day: formatDate(e.ref) }) : undefined };
    case 'sent':
      return { main: t('jobHistory.sent', { what: t(`jobHistory.sentWhat.${e.word ?? 'other'}`) }), more: via || undefined };
    case 'asked':
      return { main: names ? t('jobHistory.asked', { names }) : t('jobHistory.askedAny'), more: e.fils ? t('jobHistory.askedParts', { n: e.fils }) : undefined };
    case 'group':
      return { main: t(`jobHistory.group.${e.word ?? 'work'}`) };
    case 'parts':
      return { main: names, more: e.word === 'stock' ? t('jobHistory.fromStock') : e.word === 'back' ? t('jobHistory.toStock') : e.word ? t(`proc.${e.word}`, { defaultValue: '' }) || undefined : undefined };
    case 'outsource':
      return { main: names, more: t(`jobHistory.outsource.${e.word === 'back' ? 'back' : e.word === 'out' ? 'out' : 'todo'}`) };
    case 'supplierReturn':
      return { main: t('jobHistory.supplierReturn', { names }) };
    case 'discount':
      return { main: t('jobHistory.discount'), more: e.word ?? (e.fils ? aed(e.fils) : undefined) };
    case 'step':
      return { main: t(`jobHistory.step.${e.word ?? 'ready'}`) };
    case 'back':
      // v1.52: the stage's words are shown nowhere — a step back is the job open again.
      return { main: t('jobHistory.back') };
    case 'hold':
      return { main: e.word && e.word !== 'off' ? t('jobHistory.hold', { why: t(`status.hold.${e.word}`) }) : t('jobHistory.holdOff') };
    // v1.111 (№128): the purchase confirmed — his yes on a screenshot, the owner asked, his yes and how, that taken back
    case 'buyClient':
      return { main: names ? t('jobHistory.agreed', { names }) : t('jobHistory.agreedAll'), more: t('jobHistory.buyHow.shot') };
    case 'ownerShown':
      return { main: t('jobHistory.ownerShown'), more: [t('jobHistory.ownerProfit', { sum: aed(e.fils) }), via].filter(Boolean).join(' · ') };
    case 'buyAsked':
    case 'buyOk':
      return { main: t(`jobHistory.${e.what}`), more: [buyMore(e, t), e.fils ? aed(e.fils) : ''].filter(Boolean).join(' · ') || undefined };
    case 'buyOkOff':
      return { main: t('jobHistory.buyOkOff') };
    case 'shopAsked':
      return { main: t('jobHistory.shopAsked', { who: e.word ?? '' }), more: names || undefined };
    case 'shopSaid':
      return { main: t('jobHistory.shopSaid', { who: e.word ?? '', what: shopWords(e, t) }), more: names || undefined };
    case 'reopened':
      return { main: t(e.word === 'work' ? 'jobHistory.backToWork' : e.word === 'gone' ? 'jobHistory.backToWorkUndone' : 'jobHistory.reopened') };
    case 'closedUnpaid':
      return { main: t('jobHistory.closedUnpaid'), more: e.fils ? aed(e.fils) : undefined };
    case 'closedOwner':
      return { main: t('jobHistory.closedOwner'), more: e.fils ? aed(e.fils) : undefined };
    case 'repairDeclined':
      return { main: t('jobHistory.repairDeclined') };
    case 'mechanic':
      return { main: names ? t('jobHistory.mechanic', { names }) : t('jobHistory.mechanicNone') };
    case 'customer':
      return { main: t('jobHistory.customer') };
    case 'field': {
      // v1.110 (D5): «Срок: сб 14/11 17:00 → пн 16/11 12:00» — by its day: «завтра» would be wrong the day after.
      const day = (iso: number | string) => `${weekdayShort(String(iso), lang)} ${formatDateTime(String(iso)).replace(/\/\d{4}/, '')}`;
      if ((e.word === 'due' || e.word === 'booking') && (e.from || e.to))
        return e.to ? { main: t(`jobHistory.moved.${e.word}`, { when: day(e.to) }), more: e.from ? t('jobHistory.movedFrom', { when: day(e.from) }) : undefined } : { main: t(`jobHistory.moved.${e.word}Off`), more: t('jobHistory.movedFrom', { when: day(e.from!) }) };
      return { main: t(`jobHistory.field.${e.word ?? 'complaint'}`, { day: e.ref ? formatDate(e.ref) : '' }) };
    }
    case 'copied':
      return { main: t('jobHistory.copied', { ref: e.ref ?? '' }) };
    case 'imported':
      return { main: t('jobHistory.imported'), more: e.ref };
    case 'obd':
      return { main: t('jobHistory.obd'), more: e.ref };
    case 'archived':
    case 'unarchived':
    case 'locked':
    case 'unlocked':
      return { main: t(`jobHistory.${e.what}`) };
    case 'renumbered':
      return { main: t('jobHistory.renumbered', { from: e.from ?? '', to: e.to ?? '' }) };
    case 'signed':
      return { main: t(`jobHistory.signed.${e.word === 'handover' ? 'handover' : 'intake'}`) };
    case 'claim':
      return { main: t(`jobHistory.claim.${e.word === 'incident' ? 'incident' : e.word === 'warranty_order' ? 'warranty_order' : 'claim'}`) };
    default:
      return { main: '' };
  }
}

/** The sign of what happened, and its colour. */
export const signOf = (e: HistoryEntry): { Sign: Icon; tone?: 'green' | 'red' } => ({ Sign: ICON[e.what], tone: TONE[e.what] });

/**
 * What decides something, as a row of the feed says it (v1.108, HistoryFeed.tsx): a few words, the details under them, and the money
 * on the right by itself — `fils` as it moved (paid — with its plus, given back — with its minus).
 */
export function feedWords(e: HistoryEntry, t: TFunction, lang: Lang, suppliers?: ReadonlyMap<string, string>): { main: string; more?: string; fils?: number; signed?: boolean } {
  const names = namesOf(e, t) || undefined;
  const via = e.via && e.via !== 'messenger' && e.via !== 'in_person' ? t(`jobHistory.via.${e.via}`, { defaultValue: '' }) || undefined : undefined;
  switch (e.what) {
    case 'quote':
      return { main: t('jobHistory.quote', { n: e.ref }), more: via, fils: e.fils };
    case 'agreed':
      return { main: t(e.via === 'in_person' ? 'feed.agreedPerson' : 'jobHistory.agreedAll'), more: [via, names].filter(Boolean).join(' · ') || undefined };
    case 'declined':
      return { main: t('jobHistory.declinedAll'), more: [via, names].filter(Boolean).join(' · ') || undefined };
    case 'buyClient':
      return { main: t('jobHistory.agreedAll'), more: [t('jobHistory.buyHow.shot'), names].filter(Boolean).join(' · ') };
    case 'ownerShown':
      return { main: t('jobHistory.ownerShown'), more: [t('jobHistory.ownerProfit', { sum: formatAed(e.fils ?? 0, lang) }), via].filter(Boolean).join(' · ') };
    case 'buyAsked':
    case 'buyOk':
      return { main: t(`jobHistory.${e.what}`), more: buyMore(e, t) || undefined, fils: e.fils };
    case 'invoice':
      return { main: t('jobHistory.invoice', { ref: e.ref }), fils: e.fils };
    case 'invoiceChanged':
      return { main: t('jobHistory.invoiceChanged', { ref: e.ref }), more: e.from === e.to ? undefined : t('jobHistory.price', { from: formatAed(e.from as number, lang, false), to: formatAed(e.to as number, lang, false) }), fils: e.to as number };
    case 'credit':
      return { main: t('jobHistory.credit', { ref: e.ref }), fils: -(e.fils ?? 0) };
    case 'payment':
    case 'prepayment':
      return { main: t(`payment.kind.${e.what}`), more: wayOf(t, e), fils: e.fils, signed: true };
    case 'refund':
      return { main: t('payment.kind.refund'), more: e.word ? t(`payment.method.${e.word}`, { defaultValue: '' }) || undefined : undefined, fils: -Math.abs(e.fils ?? 0) };
    case 'debt':
      return { main: t('payment.method.debt'), more: e.ref ? t('jobHistory.until', { day: formatDate(e.ref) }) : undefined, fils: e.fils };
    case 'asked':
      return { main: t('feed.asked'), more: [e.fils ? t('jobHistory.askedParts', { n: e.fils }) : undefined, names].filter(Boolean).join(' · ') || undefined };
    case 'supplierReturn':
      return { main: t('feed.supplierReturn'), more: names };
    case 'closedUnpaid':
    case 'closedOwner':
      return { main: t(`jobHistory.${e.what}`), fils: e.fils || undefined };
    default:
      return historyWords(e, t, lang, suppliers);
  }
}

/** A run of history rows: a day's little changes, one after another (the feed — HistoryFeed.tsx). */
export const HistoryRun = memo(function HistoryRun({ entries, suppliers }: { entries: HistoryEntry[]; suppliers?: ReadonlyMap<string, string> }) {
  const { t } = useTranslation();
  const lang = useLang();
  return (
    <ol className="jh-run">
      {entries.map((e) => {
        const words = historyWords(e, t, lang, suppliers);
        const Sign = ICON[e.what];
        return (
          <li key={e.id} className="jh-row" data-hist={e.what} data-tone={TONE[e.what]}>
            <span className="jh-time">{dubaiTime(e.at)}</span>
            <Sign className="jh-sign" size={16} stroke={2} aria-hidden />
            <span className="jh-text">
              {words.main}
              {/* The dot stays with the words before it: a line that wraps does not start with «·». */}
              {words.more ? <span className="jh-more">{' · '}{words.more}</span> : null}
              {e.said ? <span className="jh-more">{' · «'}{e.said}{'»'}</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
});

