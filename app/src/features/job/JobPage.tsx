import { ActionIcon, Box, Button, Group, Kbd, Modal, Stack, Text, Textarea, UnstyledButton } from '@mantine/core';
import { builtIn, vinBuilt } from '../../domain/vin';
import { partsAgentPrompt } from '../../domain/partsPrompt';
import { shortAddress } from '../../domain/signature';
import { placeLinks } from '../../domain/garagePlace';
import { AiLineWork, AiMark } from '../ai/Ai';
import { CarCheckPill } from '../ai/CarCheck';
import { ActionTiles, JobActionsSheet, type Tile } from './JobActions';
import { CarTab, MechanicChip, useCarLook } from './CarTab';
import { JobHead } from './JobHead';
import { quoteReminderOf } from './jobDocs';
import { PanelFoot, PanelHead, type PanelTotal } from './PanelParts';
import { IconArchive,
  IconStack2,
  IconX,
  IconHistory,
  IconBrandWhatsapp,
  IconPlus,
  IconBuildingCommunity,
  IconUsersGroup,
  IconAlarm,
  IconBell,
  IconBellOff,
  IconCalendar,
  IconCalendarTime,
  IconCar,
  IconCash,
  IconCashOff,
  IconChevronDown,
  IconWand,
  IconCheck,
  IconChecks,
  IconCircle,
  IconCircleCheckFilled,
  IconBox,
  IconClipboardCheck,
  IconClock,
  IconCopy,
  IconDiscount,
  IconDots,
  IconLayoutSidebarRightExpand,
  IconLock,
  IconLockOpen,
  IconTag,
  IconEngine,
  IconStethoscope,
  IconFileDollar,
  IconFileInvoice,
  IconFileTypePdf,
  IconKey,
  IconListCheck,
  IconMenu2,
  IconMessage2,
  IconPencil,
  IconPhone,
  IconBuildingStore,
  IconTool,
  IconRestore,
  IconRobot,
  IconScale,
  IconSend,
  IconSignature,
  IconSteeringWheel,
  IconTrash,
  IconArrowBackUp,
  IconCamera,
  IconDroplet,
  IconArrowRight,
  IconEye,
  IconUser,
  IconUserDollar,
  IconUserPlus,
  IconShare2,
  IconTruck,
  IconShoppingCart,
  IconTruckDelivery,
  IconUserCheck,
  IconUserX,
  IconWorldShare,
  IconFolder,
  type Icon,
} from '@tabler/icons-react';
import { Fragment, useCallback, memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { db } from '../../db/db';
import { buysGoing, openBuyOf } from '../../services/buyOk';
import { useHeldMarks } from '../../services/waSentMarks';
import { jobDiags } from '../../services/scanDiags';
import type { TFunction } from 'i18next';
import { mechanicsOf } from '../../domain/crew';
import { jobCrew } from '../../services/payroll';
import { billingOf, debtDueOf, debtSince, overdue } from '../../domain/debts';
import { addDays, dayShort, dubaiDate, dubaiTime, dueShort, formatDate, hoursBetween, monthLong, nowIso, shortDuration } from '../../domain/dates';
import { notifications } from '@mantine/notifications';
import { lockedMonthOf } from '../../domain/monthLock';
import { currentDiscount, discountBase } from '../../domain/discount';
import { freeLine, isAside, isToSend, isUnconfirmed, jobLines, liveLines, newLines, quoteToRemind, type Phase } from '../../domain/flow';
import { liveOptions, optionGross, optionName, optionsToChoose } from '../../domain/quoteOptions';
import { chooseQuoteOption } from '../../services/quoteOptions';
import type { QuoteOption } from '../../domain/types';
import { activeInvoice, amendingInvoice, canAmendInvoice, invoiceBuyer, invoiceSince, paidNet, reissueDue } from '../../domain/invoice';
import { canReprice, isAwaitingClient, itemAmounts, itemTitle, lineName, unitGross, unitGrossPrice } from '../../domain/items';
import { formatAed, roundFils } from '../../domain/money';
import { formatPhone } from '../../domain/phone';
import { quickList } from '../../domain/quickLists';
import { boughtOutside, jobProfit } from '../../domain/profit';
import { NBSP } from '../../domain/nbsp';
import { canBackToWork, canReopen } from '../../domain/stages';
import { sumAmounts } from '../../domain/vat';
import type { BatteryWarranty, Lang, OrderItem, Payment } from '../../domain/types';
import { tFor } from '../../i18n';
import { syncDiscount } from '../../services/discount';
import { AppError } from '../../services/errors';
import { debtPdf, invoicePdf, openPdf, quotationPdf } from '../../services/documents';
import { addItem, addLinePhotos, ensureLabourLine, updateItem } from '../../services/estimate';
import { onLabourGone } from '../../services/labourLine';
import { untouched as untouchedFollow } from '../../domain/followUps';
import { askSuppliers, onAnswerMoved } from '../../services/waAsk';
import { NotGoneRows } from '../whatsapp/NotGone';
import { undoLeave } from '../../services/flow';
import { amendInvoice, answerLines, approveAll, carArrived, dropLine, editInvoice, leaveOnDebt, lineDone, phaseOf, statusOf, refuseAll, removeLines, reopenJob, reorderLines, repriceLine, restoreFromBin, reviseLine, setUnconfirmed, syncStage, takeBack } from '../../services/flow';
import { chatGreeting, invoiceSend, optionsMessage, partNamesText, reportText, whatsappUrl } from '../../services/messages';
import { waCan, waReady } from '../../services/whatsapp';
import { forgetAsks, waAsks } from '../../services/waConfirm';
import { openWaAsks } from '../whatsapp/WaConfirm';
import { useWaSel } from '../../ui/waSel';
import { useOpenChat } from '../whatsapp/openChat';
import { waAutoOf } from '../../domain/waAuto';
import { getSettings } from '../../services/settings';
import { sendClientReport, sendWorkReport } from '../../services/waAuto';
import { copyText } from '../../ui/clipboard';
import { withUndo } from '../../services/jobUndo';
import { quickInvoice } from '../../services/money';
import { bundleAmountDue, changeStage, toggleMechanic, updateOrder, type OrderBundle } from '../../services/orders';
import { putDoneBy, setOutsource, setProcurement } from '../../services/parts';
import { loadJobSpending } from '../../services/jobSpending';
import { ConfirmModal, List, ListRow, Money, MoneyInput, NotFound, PageHeader, PageSkeleton, PlateText, ScrollTabs, StickyBar, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { celebrate } from '../../ui/motion';
import { useLongPress } from '../../ui/longPress';
import { useSortable } from '../../ui/sortable';
import { useAction, useLang, useOrderBundle, usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { labourByWords, labourHowText } from './LabourHow';
import { useLabourTime } from './useLabourTime';
import { timeText } from '../../domain/labourTime';
import { useCalmQuery } from '../../ui/calmQuery';
import { comingOf } from '../../domain/shopTalk';
import { askedOtherwise } from '../../domain/askedName';
import { lineLoss } from '../../domain/lineFigures';
import { shopAsksNow } from '../../domain/shopNow';
import { shortSupplier } from '../../domain/suppliers';
import { historyOffersFor, priceFromHistory, roughPricesFor, takeReadyPrice, undoHistoryPrices, type HistoryOffer } from '../../services/priceBook';
import { askAbout } from '../../services/autopilot';
import { customerHeard, lineParts, partsElsewhere, type LinePart } from '../../domain/lineParts';
import type { PillWord } from '../../domain/linePill';
import { PartHead, useDoers, type PartTone } from './LineParts';
import { PillMenu, useLinePills, type PillAt } from './PricePill';
import { readyPrice } from '../../domain/readyPrice';
import { wantsRough, type RoughSale } from '../../domain/roughPrice';
import { putOnStock, removeStockPart, retakeStock, returnToStock, stockForJob, stockNo, takeFromStock, undoStockNo, undoTakeFromStock } from '../../services/stock';
import { stockCar, type StockFit } from '../../domain/stock';
import { DeskMenu, useDesk, useDeskHotkeys, useDeskPane, type DeskMenuItem } from '../../ui/desk';
import { Fold } from '../../ui/Fold';
import { openTwin, useTwin } from '../../ui/deskTwin';
import { useDeskTab } from '../../ui/deskTabs';
import { SendDialog, type SendRequest } from '../../ui/SendDialog';
import { useJobQuick, type JobPlus, type JobQuick } from '../../ui/jobQuick';
import { jobStepWaits, takeJobStep, type JobStepAsk } from '../../ui/jobStep';
import { LazySheet, SheetFor } from '../../ui/lazy';
import { holdKeyboard } from '../../ui/keyboard';
import { SupplierReturnSheet } from './SupplierReturn';
import { CarWarrantyRow, LineWarranty } from '../warranty/WarrantyMarks';
import { WarrantySheet, type CardTarget } from '../warranty/WarrantySheet';
import { ClientDocsSheet, type DocsOf } from '../docs/ClientDocs';
import { jobWarranties, wantsCard } from '../../services/warranties';
import { markJobOpened } from '../../ui/recentJobs';
import { LabourPin, LabourSheet } from './LabourPin';
import { QuickAddSheet, type QuickKind } from './QuickAdd';
import { ComplaintAi } from './ComplaintAi';
import { offLabel } from './LineOff';
import { SupplierAskSheet } from './SupplierAsk';
import { BuySheet } from './BuySheet';
import { whenShort } from '../../domain/buyOk';
import { toBuy } from '../../domain/supplierOrder';
import { PriceSheet } from './PriceSheet';
import { setJobQuiet } from '../../services/notify';
import { onNewsHere, seeNewsOf } from '../../services/news';
import { ReminderSheet } from '../notify/ReminderSheet';
import { OwnerCheckSheet } from './OwnerCheck';
import { QuoteOptionsSheet } from './QuoteOptions';
import { draftGross, GroupMoveSheet, GroupSheet, GroupTabs } from './LineGroups';
import { lineFilled } from '../../domain/lineFilled';
import { asOnJob, chosenGroup, draftLines, groupGross, groupOf, groupsAwaiting, groupsChoice, groupsToSend, groupTitle, isAdvice, isDraftGroup, isWork, switchOf, tabsOf, unpricedIn } from '../../domain/lineGroups';
import { lineTwins } from '../../domain/lineTwins';
import { chooseLineGroup, draftBack, draftToJob, markGroupsSent, removeLineGroup, restoreLineGroup, setGroupsAre } from '../../services/lineGroups';
import { quotationGroupsPdf } from '../../services/documents';
import { garageNameOnPaper } from '../../services/firstStart';
import { PartThumb, WorkThumb } from './PartThumb';
import { usePhotoPick } from '../../ui/photoPick';
import { PartsBatchSheet } from './PartsBatch';
import { afterStep } from '../../ui/historyLayer';
import { scrollToTop, useScreen, useStackBack } from '../../ui/stack';
import { useStuck } from '../../ui/sticky';
import { useTabSwipe } from '../../ui/tabSwipe';
import { useSwipeHint, type SwipeSpec } from '../../ui/swipe';
import { CustomerModal, VehicleModal } from '../customers/forms';
import { hasPlate } from '../../domain/plates';
import { DiscountSheet } from '../money/DiscountSheet';
import { PaymentModal } from '../money/PaymentSheets';
import { DeleteJobModal } from '../orders/DeleteJob';
import { CarCover, MulkiyaTile, VinTile } from './CarCover';
import { NoPlateButton, PlateSheet } from './PlateRead';
import { useSendVersion } from './sendVersion';
import { DueChip, DueSheet } from './Due';
import { JobDayChip, JobDaySheet } from './JobDay';
import { FirstRows } from '../../ui/firstRows';
import { invoiceDayOf } from '../../domain/jobDay';
import { DriverLine, DriverSheet } from './Driver';
import { OdometerChip } from './Odometer';
import { JobCardChip } from './JobCard';
import { HANDOVER_CHECKS, HandoverChecks } from './HandoverChecks';
import { MechanicSheet } from './MechanicSheet';
import { JobHistory } from './History';
import { JobMoneyTab } from './JobMoney';
import { OutsourceActions, ReturnTerms } from './LineExtras';
import { stashedLine } from './lineStash';
import { GiveSheet, RequestButton, SupplierChips, WhoChips } from './PartTools';
import { ObdLine, useObdImport } from './ObdScan';
import { JobSums, type SumsTotal } from './JobSums';
import { LineAct, LineActs } from './LineActs';
import { useAsked } from './useAsked';
import { answersOf, notBought } from '../../domain/askPick';
import { LineSheet, useSuggestions, type LineKind, type Suggestion } from './LineSheet';
import { isLabourCharge } from '../../domain/linePrices';
import { isService, servicePatch, servicePriceFor } from '../../domain/servicePrice';
import { binOf } from '../../domain/bin';
import { BinSheet } from './BinSheet';
import { DuplicateSheet } from './Duplicate';
import { ClientLinkSheet } from './ClientLink';
import { StatementSheet } from '../money/Statement';
import { duplicateJob, undoDuplicate } from '../../services/jobCopy';
import { pagesOn } from '../../services/clientPage';
import { nameWithoutCount, qtyShort } from '../../domain/sides';
import { labourWords, plainLabour } from '../../domain/labourName';
import { QtyCheckSheet } from './QtyCheck';
import { LineCheckList, LinesCheckSheet, useLineCheck } from './LineCheck';
import { InvoiceConfirmBody, useRoundTotal } from './InvoiceConfirm';
import { ShelfLineNote, ShelfUseSheetFor, useJobShelf } from './ShelfUse';
import { inLitres, lineRoles, packOf, type PlannedUse } from '../../domain/shelf';
import type { JobShelf } from '../../services/shelf';
import { accountNow } from '../../services/sync/identity';
import { metaOf, PhaseTrack, useMetaGlow } from './phase';
import { consentOf } from '../../domain/jobStatus';
import { JobStatusPill } from '../board/PlaceSheet';
import { DeclinedBefore, PrevVisit } from './PrevVisit';
import { CustomerAnswerRow } from './CustomerAnswer';
import { MechanicRow } from './MechanicFound';
import { lineWord, PartBadge, PartsCheckSheet, PartsRow } from './PartsCheck';
import { askable, jobParts } from '../../services/partChecks';
import type { PartStatus } from '../../domain/parts/types';
import { PaymentShotRow } from './PaymentShot';
import { roughText } from './rough';
import { AskTurnsRow } from './AskTurns';
import { ShareJobButton, useShareJob } from './ShareJob';
import { ClientView } from './ClientView';
import { lockForClient, useClientLock } from '../../ui/clientLock';
import { orderLocked } from '../../domain/orderLock';
import { lockOrder, unlockOrder } from '../../services/orderLock';
import { tidyDetail } from '../../domain/lineDetail';

/**
 * The garage's own stock has this part (v1.24, the owner: «чтобы система показывала, если подходящий заказ будет и ему нужны такие
 * же детали, которые у нас уже есть, чтобы не заказывать»): under the line, before the history's prices — the part on the shelf, for
 * which car, how many, where it lies; «Взять» — onto this line (its cost, the price by the markup), with «Отменить». Sure only for the
 * same model or number; the same part for a car not said — «проверьте, подходит ли».
 */
function StockPanel({ fits, make, onTake, onNo }: { fits: StockFit[]; make?: string; onTake: (f: StockFit) => void; onNo: (f: StockFit) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  return (
    <div className="stock-panel" data-stock-panel onClick={(e) => e.stopPropagation()}>
      {fits.slice(0, 2).map((f) => {
        const car = stockCar(f.part);
        // the job's own make is not said again («Camry», not «Toyota Camry» on a Toyota's job)
        const carText = car.make && make && car.make.toLowerCase() === make.toLowerCase() ? car.model ?? car.make : [car.make, car.model].filter(Boolean).join(' ');
        const sub = [carText || t('stock.anyCar'), f.part.kind ? t(`stock.kinds.${f.part.kind}`) : '', f.part.place ?? '', f.part.costFils !== undefined ? formatAed(f.part.costFils, lang, false) : ''].filter(Boolean).join(' · ');
        return (
          <div key={f.part.id} className="stock-offer" data-near={f.near} data-stock-offer={f.part.id}>
            <span className="stock-offer-icon" aria-hidden>
              <IconBox size={18} stroke={2} />
            </span>
            <span className="hist-main">
              <span className="stock-offer-head">
                {t('stock.inStock')} · {t('stock.pcs', { n: f.left })}
              </span>
              <span className="hist-sub stock-offer-sub">
                {sub}
                {f.near === 1 && <span className="stock-check"> · {t('stock.check')}</span>}
              </span>
            </span>
            <span className="stock-offer-acts">
              {/* v1.100.1 (note #98): «Нет» — not this line's part; it is not offered to the line again (with «Отменить») */}
              <Button size="compact-md" variant="default" onClick={(e) => (e.stopPropagation(), onNo(f))} data-tip={t('stock.noLabel')} data-stock-no>
                {t('stock.no')}
              </Button>
              <Button size="compact-md" color="green" onClick={(e) => (e.stopPropagation(), onTake(f))} data-stock-take>
                {t('stock.take')}
              </Button>
            </span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * A line's short facts under its name (v1.22.2): «4 × 31,40 · ✦ по истории · Заказано» — each fact whole on its line, the dot
 * between them; a fact that moves to the next line takes no dot to its start (the run's own clip hides it), and none is left
 * hanging at the end of the line before it (it was: «4 × 31.40 ·» and «cost by history» alone under it).
 */
function LineMeta({ parts }: { parts: ReactNode[] }) {
  const list = parts.filter(Boolean);
  if (!list.length) return null;
  return (
    <span className="line-meta">
      <span className="line-meta-in">
        {list.map((p, n) => (
          <span key={n} className="line-meta-item">
            {p}
          </span>
        ))}
      </span>
    </span>
  );
}

/**
 * Under the job's lines: «Добавить позицию» (a PC; on a phone it is «＋» — v1.108, the owner's note №117) and, as narrow tiles, what
 * is done with the lines at once — the discount, the suppliers, the order, the owner. A phone (v1.158, №41): after the invoice alone,
 * «Скидка» and «Изменить» — before it each of them stands in its own place (LineActs.tsx).
 */
function AddBar({ onAdd, flush, children }: { onAdd: (kind: QuickKind) => void; flush?: boolean; children?: ReactNode }) {
  const { t } = useTranslation();
  const desk = useDesk();
  // v1.108 (№117: «по одному нажатию на плюс — добавить позиции; ту кнопку, которая раньше добавляла, убрать»): a phone's «＋»
  // adds a line — here only the extras: capsules, their word beside their sign (v1.152).
  if (!desk) return <div className="add-row add-extras">{children}</div>;
  // v0.91.7 (the owner: «оставить одну сплошную кнопку с автоопределением типа позиции… добавляю вперемешку запчасть, труд
  // или услугу»): one wide tile — the kind of each line is found as it is typed (QuickAdd.tsx, «Авто»).
  const one = (
    <button type="button" className="action-tile add-btn add-one" onClick={() => onAdd('auto')} data-add-line>
      <span className="tile-icon" style={{ '--c': 'var(--mantine-color-cobalt-6)' } as React.CSSProperties}>
        <IconPlus size={19} stroke={2.4} aria-hidden />
      </span>
      <span>{t('job.addLine')}</span>
      <Kbd className="add-kbd" aria-hidden>
        1
      </Kbd>
    </button>
  );
  return (
    <div className="add-row" data-flush={flush || undefined}>
      {one}
      {children}
    </div>
  );
}

/**
 * A narrow tile beside them: its symbol only (the name for screen readers). In a row of their own (a phone, three or
 * more) the extras are tiles as wide as the three above — and, as those, say their word under the symbol (v0.57).
 */
function AddExtra({ act, icon: I, label, word, badge, pale, onClick }: { act: string; icon: Icon; label: string; word: string; /** v1.158: how many of those asked have answered. */ badge?: string; /** v1.158: the customer has agreed to none of it yet. */ pale?: boolean; onClick: () => void }) {
  return (
    <button type="button" className="action-tile add-extra" aria-label={label} aria-description={badge} data-pale={pale || undefined} onClick={onClick} data-line-act={act}>
      <I size={21} stroke={1.9} aria-hidden />
      <span className="add-extra-word">{word}</span>
      {badge && (
        <span className="line-act-n tnum" aria-hidden data-line-act-n>
          {badge}
        </span>
      )}
    </button>
  );
}

/**
 * The job's actions beside it on a PC (v1.70, PC audit З9: 14 tiles open, the red «Удалить» among the everyday ones): the
 * everyday ones open; the rare ones — «Промпт для ИИ» (v1.157), «Дублировать», «День», «Выбрать», «Удалить» — under «Ещё», «Удалить» last.
 */
const RARE_TILES = ['prompt', 'copy', 'day', 'select', 'remove'];
function DeskTiles({ tiles }: { tiles: Tile[] }) {
  const { t } = useTranslation();
  const [more, setMore] = useState(false);
  const daily = tiles.filter((x) => !RARE_TILES.includes(x.key));
  const rare = RARE_TILES.map((k) => tiles.find((x) => x.key === k)).filter((x): x is Tile => !!x);
  return (
    <>
      <ActionTiles tiles={daily} />
      {rare.length > 0 && (
        <>
          <button type="button" className="desk-tiles-more" aria-expanded={more} onClick={() => setMore((m) => !m)} data-tiles-more>
            <span>{`${t('common.more')} · ${rare.length}`}</span>
            <IconChevronDown size={15} stroke={2.2} aria-hidden />
          </button>
          <Fold open={more}>
            <ActionTiles tiles={rare} />
          </Fold>
        </>
      )}
    </>
  );
}

/** What the customer said, with the garage's quick phrases. */
function ComplaintSheet({ b, opened, onClose }: { b: OrderBundle; opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const [text, setText] = useState('');
  useEffect(() => {
    if (opened) setText(b.order.complaint ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);
  const add = (p: string) => setText((c) => (c.includes(p) ? c : c ? `${c}, ${p}` : p));
  // v1.55: said aloud in Russian — the garage's AI writes it in English (`ComplaintAi`); «Сохранить» waits while it writes.
  const [writing, setWriting] = useState(false);
  return (
    <Modal opened={opened} onClose={onClose} title={t('job.complaint')}>
      <Stack gap="md">
        <div className="chip-row wrap">
          {quickList(b.settings, 'complaints').map((p) => (
            <button key={p} type="button" className="chip" data-active={text.includes(p)} onClick={() => add(p)}>
              {p}
            </button>
          ))}
        </div>
        <Textarea aria-label={t('job.complaint')} autosize minRows={2} value={text} onChange={(e) => setText(e.currentTarget.value)} />
        <ComplaintAi value={text} onChange={setText} car={[b.vehicle.make, b.vehicle.model, b.vehicle.year].filter(Boolean).join(' ')} onBusy={setWriting} />
        <Button
          size="lg"
          loading={busy || writing}
          onClick={() =>
            run(async () => {
              await updateOrder(b.order.id, { complaint: text.trim() });
              onClose();
            })
          }
        >
          {t('common.save')}
        </Button>
      </Stack>
    </Modal>
  );
}

/** A line row that a long press starts picking from (like the iPhone's lists): the press is not also a tap. */
function PickRow({ onLong, onMenu, onClick, ...row }: Parameters<typeof ListRow>[0] & { onLong?: () => void; /** A PC's right click (v1.70, PC audit З5): the line's menu where the mouse is — not «Выбрать» at once. */ onMenu?: (at: { x: number; y: number }) => void }) {
  const press = useLongPress(() => onLong?.());
  const handlers = onLong && onMenu ? { ...press.handlers, onContextMenu: (e: React.MouseEvent) => (e.preventDefault(), onMenu({ x: e.clientX, y: e.clientY })) } : onLong ? press.handlers : undefined;
  return <ListRow {...row} handlers={handlers} onClick={onClick && (() => !press.consumeClick() && onClick())} />;
}

/**
 * A new price for a line the customer has seen, per unit with VAT — as the job shows it: saved with the
 * check (or Enter). Several of it: the price of one, and the line's total under it.
 */
function PriceField({ item, onDone }: { item: OrderItem; onDone: (now: 'draft' | 'agreed' | null) => void }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const [value, setValue] = useState<number | undefined>(() => unitGross(item));
  const several = item.qty !== 1;
  // An agreed line: who agrees to the new price is asked (v1.18.5, stress audit В3) — the customer in person, or it goes to him.
  const agreed = item.approvalState === 'approved';
  const [asking, setAsking] = useState(false);
  const was = unitGross(item);
  const save = (how?: 'in_person' | 'send') =>
    run(async () => {
      if (!value) return;
      if (agreed && !how && value !== was) return setAsking(true);
      const { done: now, undo } = await withUndo(item.orderId, () => repriceLine(item.id, value, how ?? 'in_person'));
      if (now) haptic('light');
      if (now === 'agreed') undoToast(t('job.priceAgreed', { sum: formatAed(value) }), t('common.undo'), () => void run(undo));
      onDone(now);
    });
  if (asking)
    return (
      <Stack gap="xs" className="rise-enter" data-reprice-ask>
        <Text size="sm" fw={600}>
          {t('job.newPriceWho', { sum: formatAed(value ?? 0) })}
        </Text>
        <Button color="green" loading={busy} leftSection={<IconCheck size={18} />} onClick={() => void save('in_person')} data-reprice-person>
          {t('job.newPricePerson')}
        </Button>
        <Button variant="light" loading={busy} leftSection={<IconSend size={18} />} onClick={() => void save('send')} data-reprice-send>
          {t('job.newPriceSend')}
        </Button>
      </Stack>
    );
  return (
    <div className="rise-enter">
      <Group gap="sm" wrap="nowrap" onKeyDown={(e) => e.key === 'Enter' && void save()}>
        <Box style={{ flex: 1, minWidth: 0 }}>
          {/* What the figure is (v1.18.4, stress audit Б2: a price with VAT here, without it in «+ Цена», no word on it). */}
          <MoneyInput label={undefined} ariaLabel={t('job.changePrice')} value={value} onChange={setValue} autoFocus leftSection={several ? `${item.qty} ×` : undefined} description={several ? t('price.grossEach') : t('price.withVat')} />
        </Box>
        <ActionIcon size={44} radius="xl" variant="filled" loading={busy} disabled={!value} aria-label={t('common.save')} onClick={() => void save()} data-reprice-save>
          <IconCheck size={22} />
        </ActionIcon>
      </Group>
      {several && !!value && (
        <Text c="dimmed" fz={15} mt={6}>
          = <Money fils={itemAmounts({ ...item, ...unitGrossPrice(item, value) }).gross} />
        </Text>
      )}
    </div>
  );
}

/** A line already told to the customer: the answer, done or not, where its part is — or take it off. */
/** The cost of a part the customer agreed to (v0.99, audit З14): typed here, per piece, without VAT — the price stays. */
function AgreedCost({ item }: { item: OrderItem }) {
  const { t } = useTranslation();
  const { run } = useAction();
  const [value, setValue] = useState<number | undefined>(item.costPriceFils);
  const save = () => value !== item.costPriceFils && run(() => setProcurement(item.id, { status: item.procurementStatus ?? 'needed', costPriceFils: value ?? 0 }), 'common.saved');
  return (
    <Group gap="sm" wrap="nowrap" align="flex-end" data-agreed-cost>
      <Box style={{ flex: 1, minWidth: 0 }}>
        <MoneyInput label={t('job.costEach')} value={value} onChange={setValue} leftSection={item.qty !== 1 ? `${item.qty} ×` : undefined} />
      </Box>
      <ActionIcon size={44} radius="xl" variant="filled" disabled={value === item.costPriceFils} aria-label={t('common.save')} onClick={() => void save()}>
        <IconCheck size={22} />
      </ActionIcon>
    </Group>
  );
}

function LineActions({ b, item, onClose, onEdit }: { b: OrderBundle; item: OrderItem | null; onClose: () => void; onEdit: (i: OrderItem) => void }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const inPanel = !!useDeskPane()?.panel;
  // The sheet keeps showing the line while it slides away — as it is now (a chip tapped here changes it).
  const last = useRef(item);
  if (item) last.current = b.items.find((x) => x.id === item.id) ?? item;
  // Typing a new price: closed again each time the sheet opens (kept while it slides away).
  const [pricing, setPricing] = useState(false);
  const [editAsk, setEditAsk] = useState(false);
  const [returning, setReturning] = useState(false);
  const [openFor, setOpenFor] = useState(item);
  if (item !== openFor) {
    setOpenFor(item);
    if (item) {
      setPricing(false);
      setEditAsk(false);
      setReturning(false);
    }
  }
  const i = last.current;
  if (!i) return null;
  const waiting = isAwaitingClient(i);
  const agreed = i.approvalState === 'approved';
  const invoiced = !!activeInvoice(b.invoices);
  const repriceable = canReprice(i) && !invoiced;
  const part = i.kind === 'part' && !i.customerSupplied;
  // (Beside the PC board's list, v1.125, a line without a photo has no empty square to take one by: its first photo is taken here.)
  const photo = inPanel && i.kind === 'part' && !invoiced ? <PartThumb item={i} editable /> : null;
  const act = (fn: () => Promise<unknown>) =>
    run(async () => {
      await fn();
      haptic('light');
      onClose();
    });
  return (
    <>
    <Modal opened={!!item} onClose={onClose} title={itemTitle(i, b.order.docLanguage)}>
      <Stack gap="md">
        {photo}
        {pricing && repriceable ? (
          <PriceField
            item={i}
            onDone={(now) => {
              setPricing(false);
              // Back to a draft (it waited for the answer): the new price goes to the customer from the job.
              if (now === 'draft') onClose();
            }}
          />
        ) : repriceable ? (
          <UnstyledButton className="tap price-tap" aria-label={t('job.changePrice')} onClick={() => setPricing(true)}>
            <Text span fz={22} fw={700} lh={1.1}>
              <Money fils={itemAmounts(i).gross} display roll />
            </Text>
            <IconPencil size={18} stroke={1.8} color="var(--app-label-3)" aria-hidden />
          </UnstyledButton>
        ) : (
          <Text fz={22} fw={700} lh={1.1}>
            <Money fils={itemAmounts(i).gross} display />
          </Text>
        )}
        {waiting && (
          <Group grow gap="sm">
            <Button color="red" variant="light" loading={busy} onClick={() => act(() => answerOne(i, 'decline', t, run))}>
              {t('job.refused')}
            </Button>
            <Button color="green" loading={busy} leftSection={<IconCheck size={18} />} onClick={() => act(() => answerOne(i, 'approve', t, run))}>
              {t('job.agreed')}
            </Button>
          </Group>
        )}
        {agreed && !invoiced && (
          // «Не сделано» undoes: grey, its symbol a step back — not the green ✓✓ of «done» (З8).
          <Button color={i.done ? 'gray' : 'green'} variant={i.done ? 'light' : 'filled'} loading={busy} leftSection={i.done ? <IconArrowBackUp size={18} /> : <IconChecks size={18} />} onClick={() => act(() => lineDone(i.id, !i.done))}>
            {i.done ? t('job.lineUndone') : t('job.lineDone')}
          </Button>
        )}
        {part && !invoiced && (
          <>
            {/* v1.52.1 (С4): who sells it and at what price — no switch «Ищем · Заказано · Есть» (the parts come the same day). */}
            <SupplierChips value={i.supplierId} make={b.vehicle.make} onChange={(s) => void run(() => setProcurement(i.id, { status: i.procurementStatus ?? 'needed', supplierId: s ?? '' }))} />
            {!i.done && <RequestButton vehicle={b.vehicle} item={i} supplierId={i.supplierId} photoIds={i.mediaIds ?? []} />}
            {/* (bought or about to be — its return terms, while not fitted) */}
            {!i.done && <ReturnTerms item={i} />}
          </>
        )}
        {/* v1.24: off the garage's shelf — back onto it (the line wants its part again), with «Отменить» */}
        {part && i.fromStock && !invoiced && !i.done && (
          <Button
            variant="light"
            color="gray"
            loading={busy}
            leftSection={<IconBox size={18} />}
            onClick={() =>
              act(async () => {
                const before = await returnToStock(i.id);
                undoToast(t('stock.returned', { name: itemTitle(i, 'en') }), t('common.undo'), () => void run(() => retakeStock(i.id, before)));
              })
            }
            data-line-to-stock
          >
            {t('stock.returnTo')}
          </Button>
        )}
        {/* v1.54 (the status audit, С8 · Д2): a part bought from a seller — sent back to them (wrong, faulty, not needed); then the line and
            «Запчасти → Возвраты» say it the same way. */}
        {i.kind === 'part' && !i.customerSupplied && !i.fromStock && !!i.supplierId && i.procurementStatus !== 'returned' && (
          <Button
            variant="subtle"
            color="red"
            leftSection={<IconArrowBackUp size={18} />}
            onClick={() => {
              holdKeyboard();
              setReturning(true);
            }}
            data-line-return
          >
            {t('parts.return')}
          </Button>
        )}
        {/* v1.24: a part here that the customer refused (or the line cancelled) — onto the shelf, for the next car that needs it */}
        {i.kind === 'part' && !i.customerSupplied && !i.fromStock && (i.approvalState === 'declined' || i.approvalState === 'cancelled') && (!!i.supplierId || i.procurementStatus === 'received') && (
          <Button
            variant="light"
            color="green"
            loading={busy}
            leftSection={<IconBox size={18} />}
            onClick={() =>
              act(async () => {
                const p = await putOnStock(i.id);
                undoToast(t('stock.added', { name: p.name }), t('common.undo'), () => void run(() => removeStockPart(p.id)));
              })
            }
            data-line-put-stock
          >
            {t('stock.putOn')}
          </Button>
        )}
        {i.kind === 'labor' && !invoiced && !i.done && agreed && (
          <>
            <WhoChips value={i.employeeId} onChange={(e) => void run(() => updateItem(i.id, { employeeId: e }))} />
            <OutsourceActions item={i} make={b.vehicle.make} />
          </>
        )}
        {/* The whole line again (name, how many, price): back to a draft — told again, as a new line is. */}
        {/* A part bought after the customer agreed (v0.99, audit З14): its cost here — the price to the customer stays. */}
        {part && agreed && !invoiced && <AgreedCost item={i} />}
        {(waiting || (agreed && !invoiced && i.kind !== 'discount')) && (
          <Button
            variant="subtle"
            color={editAsk ? 'orange' : undefined}
            loading={busy}
            leftSection={<IconPencil size={18} />}
            onClick={() => {
              // v0.99 (audit З11): the line back to a draft only after a second tap that says so — a look at it took the
              // customer's yes away.
              if (!editAsk) return setEditAsk(true);
              void run(async () => {
                if (waiting) await takeBack([i.id]);
                else await reviseLine(i.id);
                onClose();
                onEdit({ ...i, approvalState: 'draft', done: false });
              });
            }}
            data-line-edit
          >
            {editAsk ? t('job.editAgain') : t('common.edit')}
          </Button>
        )}
        {(waiting || (agreed && !invoiced)) && (
          <Button
            variant="subtle"
            color="red"
            loading={busy}
            onClick={() =>
              act(async () => {
                const { undo } = await withUndo(i.orderId, () => (waiting ? takeBack([i.id], { cancel: true }) : dropLine(i.id)));
                // v0.99 (audit З12): «Отменить» — the line back (v1.154.1: agreed or waiting, as it was, with its discount).
                undoToast(t('item.removed', { title: itemTitle(i, b.order.docLanguage) }), t('common.undo'), () => void run(undo));
              })
            }
          >
            {t('job.drop')}
          </Button>
        )}
      </Stack>
    </Modal>
    {/* Over the line's sheet (after it: its layer on top). */}
    <SupplierReturnSheet
      item={i}
      opened={!!item && returning}
      onClose={() => {
        setReturning(false);
        onClose();
      }}
    />
    </>
  );
}

/**
 * The job's tabs, in their order on screen: the job, and its notes. No «WhatsApp» tab (v0.90, the owner's note #71: «убрать
 * отсюда WhatsApp, сделать возможным открытие WhatsApp чат клиента только через быстрые действия»): the customer's chat is
 * «＋» → «Чат» on a phone (the «…» tile on a PC), and opens in «WhatsApp».
 */
// v1.100 (note #96): «Расходы» — the car's money by visit, its receipts and invoices (features/job/JobMoney.tsx), right of «История».
const JOB_TABS = ['main', 'notes', 'expenses'] as const;
/** A phone's (v1.108, note №119): the car and its customer on a tab of their own; a PC has them beside the lines. */
const JOB_TABS_PHONE = ['main', 'car', 'notes', 'expenses'] as const;

/**
 * The job, on one screen: who and what, the lines (work and parts) with what the customer said to
 * each, and one button for the next step — tell the customer, agreed, done, paid, gone. The job moves
 * through its stages by itself; everything rarer lives under "…".
 */
/**
 * The customer's answer on one line — with «Отменить» (v1.18.5, stress audit 30/11, В5: one tap in the line's sheet or a
 * swipe wrote it for good): the line waits for him again, its discount with it, as before the tap (v1.154.1, services/jobUndo.ts).
 */
async function answerOne(i: OrderItem, decision: 'approve' | 'decline', t: TFunction, run: (fn: () => Promise<void>) => unknown): Promise<void> {
  const { undo } = await withUndo(i.orderId, () => answerLines([i.id], decision));
  undoToast(t(decision === 'approve' ? 'job.agreedOne' : 'job.refusedOne', { name: lineName(i.titleEn || i.titleRu || '') }), t('common.undo'), () => void run(undo));
}

/**
 * A figure the app set itself (v1.18.9, stress audit И5): one mark for all — the quantity read off the name, a supplier's answer's
 * cost, the history's cost or labour price; its words say from where (the title says more). Gone once a person types the figure.
 */
function AppSet({ from, title, ai, children }: { from: 'name' | 'reply' | 'history' | 'photo'; title: string; /** Read by the garage's AI (v1.54, С8 · П4): its spark instead of the wand. */ ai?: boolean; children: ReactNode }) {
  return (
    <span className="app-set" data-app-set={from} data-ai={ai || undefined} title={title}>
      {ai ? <AiMark size={13} /> : <IconWand size={13} stroke={2.2} aria-hidden />}
      {children}
    </span>
  );
}

/**
 * Where a service's price the history put is from (v1.73, domain/servicePrice.ts): «как раньше · 05/12» — this car; «как у его Camry ·
 * 05/12» — the customer's other car; «как у Camry · 05/12» — anyone's car of that model or kind.
 */
function svcFromWords(h: NonNullable<OrderItem['histPrice']>, t: TFunction): string {
  const d = dayShort(`${h.at}T12:00:00+04:00`, `${dubaiDate()}T12:00:00+04:00`);
  const day = d.word ? t(`common.${d.word}`).toLocaleLowerCase() : d.text;
  if (h.from === 'car' || !h.car) return t('appSet.svcCar', { day });
  return t(h.from === 'fleet' || h.from === 'customer' ? 'appSet.svcCustomer' : 'appSet.svcOther', { car: h.car, day });
}

/** A part as a part; the labour charge as work; anything else done to the car — a service (v0.68), outside or here. */
const lineKindOf = (i: OrderItem): LineKind => (i.kind === 'part' ? 'part' : i.outsource || !isLabourCharge(itemTitle(i, i.titleEn ? 'en' : 'ru')) ? 'service' : 'labor');

/**
 * A line's title as the job shows it (v1.06.2, the design audit): a labour charge «LABOR CHARGE: …» — its head, the words after
 * the colon under it; a part whose name begins with its quantity («2 AXLE SEAL», 2 pcs) — without it (the «2 ×» is under it).
 * The documents print the name as it is.
 */
function lineTitleOf(i: OrderItem, docLang: Lang): { head: string; detail?: string } {
  const full = itemTitle(i, docLang) || '—';
  if (i.kind === 'labor') {
    const k = full.indexOf(':');
    if (k > 0 && k < full.length - 1) return { head: full.slice(0, k).trim(), detail: full.slice(k + 1).trim() };
  }
  if (i.kind === 'part' && i.qty > 1) {
    const m = /^(\d+)\s+(?:(?:X|PCS?)\s+)?(?=\S)/i.exec(full);
    if (m && Number(m[1]) === i.qty) return { head: full.slice(m[0].length).trim() };
  }
  // The line-items rework (18/12/2026): a count written in the name («× 2», «X4», «3 PCS», «4 ШТ») that is its quantity — said once,
  // by the quantity under it (lines typed before kept it in the name; the documents print the name as it is).
  if (i.kind !== 'discount' && i.qty > 1) return { head: nameWithoutCount(full, i.qty) };
  return { head: full };
}

/** «ENGINE OIL 5W-30» never breaks as «5W- / 30» (the line-items rework, 18/12): a word with a hyphen and a figure stays whole. */
function wholeWords(text: string): ReactNode {
  if (!/\d/.test(text) || !/\S-\S/.test(text)) return text;
  return text.split(/(\s+)/).map((w, n) =>
    /\d/.test(w) && /\S-\S/.test(w) ? (
      <span key={n} className="word-whole">
        {w}
      </span>
    ) : (
      w
    ),
  );
}

/** The grounds of a line's three buttons under the left swipe (v1.152): graphite, lighter and lighter. */
const SWIPE_GROUND = ['var(--swipe-1)', 'var(--swipe-2)', 'var(--swipe-3)'];

/** What a line's row asks of its job's screen when it is tapped (v1.65): read at the tap, never compared — the latest screen's. */
interface LineApi {
  run: ReturnType<typeof useAction>['run'];
  oid: string;
  /** Its card (a draft) or its actions (a line the customer heard of). */
  open: (i: OrderItem) => void;
  /** `sure` — «Изменить цену» of its menu: the prices even of a line filled in (v1.126). */
  price: (i: OrderItem, sure?: boolean) => void;
  /** v1.138: its ready price put in one tap, with «Отменить». */
  take: (i: OrderItem) => void;
  qty: (i: OrderItem) => void;
  /** Picked or not, while lines are picked. */
  pick: (id: string) => void;
  /** A hold: picking begins with it. */
  hold: (id: string) => void;
  /** A draft into the bin, with «Отменить» (a PC's right-click menu, v1.70). */
  remove: (i: OrderItem) => void;
  bin: () => void;
  discount: () => void;
  stock: (i: OrderItem, f: StockFit) => void;
  /** «Нет» under «На складе» (v1.100.1, note #98): not this line's part. */
  stockNo: (i: OrderItem, f: StockFit) => void;
  /** What a line uses off the standing stock — its sheet (v1.79). */
  shelf: (u: PlannedUse) => void;
  /** v1.152: «Спросить» on its pill — its two ways, under the pill. */
  pill: (i: OrderItem, at: PillAt) => void;
  /** v1.152, the left swipe: who does the work — the garage itself, or a contractor picked there; a part — its suppliers; the camera. */
  ours: (i: OrderItem) => void;
  give: (i: OrderItem) => void;
  suppliers: (id: string) => void;
  photo: (i: OrderItem) => void;
  /** A battery's warranty card (v1.75). */
  card: (i: OrderItem) => void;
  /** v1.133: the part's confirmations — its card. */
  part: (id: string) => void;
  /** v1.137: the shop whose price stands on a renamed line, asked about it as it is now. */
  askAgain: (i: OrderItem) => void;
  grip: ReturnType<typeof useSortable>;
  /** Drafts into their group's archive (with «Отменить») or back out of it (v1.72, note #53). */
  archive: (ids: string[], on: boolean) => void;
}

/**
 * A line of the job (v1.65, the owner 09/12: «глубокая оптимизация… управления карточкой заказа»): its own row, drawn again only
 * when the line or what its row says of the job changed — not with every change of the job (adding a line drew every line again,
 * a dozen times: each write read the job again; a tap while picking drew all of them). Everything it says is in its props (the
 * line itself kept the same object while it does not change — domain/keepSame.ts); what a tap does is asked of the screen then
 * (`api`).
 */
const JobLine = memo(function JobLine({
  item: i,
  picking,
  selected,
  editable,
  binRestore,
  invoiced,
  gripOn,
  who,
  twin,
  time,
  stock,
  rough,
  ready,
  pill,
  comes,
  doer,
  costShown,
  shelf,
  shelfJs,
  card,
  pc,
  askedAs,
  make,
  docLang,
  lang,
  phone,
  api,
}: {
  item: OrderItem;
  picking: boolean;
  selected: boolean;
  editable: boolean;
  binRestore: boolean;
  /** An invoice is out (the customer's own part is not said then). */
  invoiced: boolean;
  /** More than one line: the grip to move it. */
  gripOn: boolean;
  /** Whose line it is, when the job has more than its one mechanic. */
  who: string;
  /** v1.101: the job counts it twice — «Повтор» and where the other is. */
  twin?: string;
  /** v1.130 (№152): how long the work takes, by the garage's AI — on the labour charge. */
  time?: string;
  /** The shelf's parts for it (v1.24). */
  stock?: StockFit[];
  /** v1.134: about what it will cost the customer (its sum with VAT), while it has no price. */
  rough?: number;
  /** v1.138: its price by its known cost and the garage's steps, not put yet — a tap puts it. */
  ready?: number;
  /** v1.152: the word of its pill while it has no price (domain/linePill.ts). */
  pill: PillWord;
  /** v1.113, v1.152: when it comes, by the shop's own words («Autostore: привезёт завтра 10:00») — on the line itself. */
  comes?: string;
  /** v1.152: who does this work outside — his name. */
  doer?: string;
  /** v1.138: the eye of the job's profit is open — what the part cost us is said too. */
  costShown?: boolean;
  /** What it uses off the standing stock (v1.79), and the plan they are of. */
  shelf?: PlannedUse[];
  shelfJs?: JobShelf;
  /** A battery's warranty card (v1.75): undefined — not a battery; null — no card kept yet. */
  card?: BatteryWarranty | null;
  /** v1.133: what the mechanic said of the part, while there is something to say. */
  pc?: PartStatus | 'issue';
  /** v1.137: the part its shop was asked about, while the line has become another one at that price. */
  askedAs?: string;
  make?: string;
  docLang: Lang;
  lang: Lang;
  phone: boolean;
  api: { current: LineApi };
}) {
  const { t } = useTranslation();
  // Picking: the lines that can come off (not the discount, not refused ones, not after the invoice).
  const canPick = editable && i.kind !== 'discount' && ['draft', 'pending', 'approved'].includes(i.approvalState);
  // A line with no price yet: «+ Цена» on it; one that goes with the quote stops it (an unconfirmed one does not).
  const noPrice = i.approvalState === 'draft' && !freeLine(i) && itemAmounts(i).gross === 0;
  const unpriced = isToSend(i) && noPrice;
  // v1.137 (№22): sold under its cost — its sum in red.
  const loss = lineLoss(i);
  const kind = lineKindOf(i);
  const oil = lineRoles(i).some(inLitres);
  const title = lineTitleOf(i, docLang);
  const run = (f: () => Promise<unknown>) => void api.current.run(f);
  // A PC's right click (v1.70, PC audit З5): the line's own menu where the mouse is.
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  // Swipes on a line, as in the iPhone's lists. Right — the next good thing: "agreed" on a line that waits, "done" on agreed work, a
  // draft into the archive.
  const swipe: SwipeSpec | undefined =
    // A refused line back (v0.70, «восстановить отменённые»): a draft like it, the job reopened if it was closed.
    !picking && i.approvalState === 'declined' && binRestore
      ? { label: t('job.bin.restore'), icon: IconArrowBackUp, color: 'green', onCommit: () => run(async () => (await restoreFromBin(api.current.oid, [i.id]), haptic('success'))) }
      : picking || !canPick
      ? undefined
      : isAwaitingClient(i)
        ? { label: t('job.agreed'), icon: IconCheck, color: 'green', full: false, onCommit: () => run(async () => (await answerOne(i, 'approve', t, run), haptic('success'))) }
        : i.approvalState === 'approved'
          ? { label: i.done ? t('job.lineUndone') : t('job.lineDone'), icon: i.done ? IconArrowBackUp : IconChecks, color: i.done ? 'gray' : 'green', full: false, onCommit: () => run(async () => (await lineDone(i.id, !i.done), haptic(i.done ? 'light' : 'success'))) }
          : i.approvalState === 'draft' && i.kind !== 'discount' && !isAside(i)
            ? // A draft set aside (v0.88 «не подтверждена»; v1.72, the owner's note #53: «заменить кнопку на не подтвержденные на
              // архивировать, чтобы переместились в архив и в глаза не попадали») — into its group's archive, out of the quote and the
              // invoice; in the archive — back, a draft as any. (Not a line of a group aside.)
              isUnconfirmed(i)
              ? { label: t('job.archive.back'), icon: IconArrowBackUp, color: 'green', full: false, onCommit: () => api.current.archive([i.id], false) }
              : { label: t('job.archive.put'), icon: IconArchive, color: 'gray', full: false, onCommit: () => api.current.archive([i.id], true) }
            : undefined;
  // Left (v1.152, the owner's №22: «ведёте влево и видите три дела») — who does it and its photo, without its card: work — the garage
  // itself, a contractor, the camera; a part — its suppliers, the camera. Nothing here takes a line away (v0.83 stands); several only
  // uncover: a long swipe does nothing.
  const paidOutside = !!i.outsource?.expenseId;
  const deeds: SwipeSpec[] =
    !canPick || picking || isUnconfirmed(i)
      ? []
      : i.kind === 'part'
        ? [
            ...(i.customerSupplied || i.done || i.approvalState === 'pending' ? [] : [{ label: t('ask.title'), icon: IconTruck, color: 'gray', ground: SWIPE_GROUND[0], onCommit: () => api.current.suppliers(i.id) }]),
            { label: t('job.lineDo.photo'), icon: IconCamera, color: 'gray', ground: SWIPE_GROUND[1], onCommit: () => api.current.photo(i) },
          ]
        : [
            // (on a PC the buttons stand by the price: what changes nothing is not among them)
            ...(paidOutside || (!phone && !boughtOutside(i)) ? [] : [{ label: t('job.lineDo.ours'), icon: IconCheck, color: 'gray', ground: SWIPE_GROUND[0], onCommit: () => api.current.ours(i) }]),
            ...(paidOutside ? [] : [{ label: t('job.lineDo.give'), icon: IconBuildingStore, color: 'gray', ground: SWIPE_GROUND[1], onCommit: () => api.current.give(i) }]),
            { label: t('job.lineDo.photo'), icon: IconCamera, color: 'gray', ground: SWIPE_GROUND[2], onCommit: () => api.current.photo(i) },
          ];
  // v1.52.1 (the status audit, С4 — the owner: «привозим в тот же день»): a part's buying (to find · ordered · here) is not said —
  // nobody kept it. Said: off the garage's own shelf (v1.24), the customer's own part.
  const partNote =
    // v1.54 (С8 · Д2): sent back to its seller — said as «Запчасти → Возвраты» says it.
    i.kind === 'part' && i.procurementStatus === 'returned'
      ? t('job.part.returned')
      : i.kind === 'part' && i.fromStock && !i.done
      ? i.fromStock.qty < i.qty
        ? t('stock.fromStockN', { n: i.fromStock.qty, of: i.qty })
        : t('stock.fromStock')
      : i.kind === 'part' && i.customerSupplied && !invoiced
        ? t('job.part.customer')
        : '';
  // Work outside (v1.152: by whom — «Union Alignment», not «У них»); where it stands is said while nobody is named, and once it is back.
  const outNote = i.outsource && !i.done ? [doer, !doer || i.outsource.state === 'back' ? t(`outsource.states.${i.outsource.state}`) : ''].filter(Boolean).join(' · ') : '';
  const qtyText = i.qty !== 1 && (i.kind === 'part' || kind === 'service') ? (unitGross(i) ? `${i.qty} × ${formatAed(unitGross(i), lang, false)}` : `× ${i.qty}`) : '';
  // The pill of a line without a price (v1.152): its price ready to be put, else the word of its own state; the rough price stands on
  // the pill while it says nothing else, under the name while it does.
  const word: PillWord = noPrice && !ready ? pill : 'price';
  const roughAside = noPrice && !ready && !!rough && word !== 'price';
  const facts: ReactNode[] = [
    // The commercial server's garage: done, by the mechanic's word (features/mechanic).
    i.done && !!accountNow() && (
      <span key="done" className="part-note" style={{ color: 'var(--mantine-color-green-light-color)' }} data-line-done>
        {t('mechApp.done')}
      </span>
    ),
    outNote && (
      <span key="out" data-line-doer={i.outsource?.supplierId ?? ''}>
        {outNote}
      </span>
    ),
    roughAside && (
      <span key="rough" className="tnum" data-rough={rough} title={t('price.rough')}>
        {roughText(rough)}
      </span>
    ),
    comes && (
      <span key="comes" data-coming>
        {comes}
      </span>
    ),
    // Its name asks for more than its quantity (v0.70): «×2?» in orange — a tap asks.
    !picking && qtyShort(i) && (
      <button
        key="qty"
        type="button"
        className="qty-short"
        onClick={(e) => {
          e.stopPropagation();
          api.current.qty(i);
        }}
      >
        {t('qty.short', { n: qtyShort(i) })}
      </button>
    ),
    // How many — said once (the line-items rework, 18/12/2026: the name's «× 2», a grey «× 2» and a teal «×2 · по названию» were
    // three): «× 4», or «4 × 126.00» once it has a price (v1.22.2); a part's and a service's (a labour charge is one). Read off the
    // name (v1.18.4, Б1) — the app's wand on it, until it is typed by hand.
    qtyText &&
      (i.qtyByName && i.qtyByName === i.qty ? (
        <AppSet key="qty" from="name" title={t('appSet.name')}>
          <span className="qty-by-name" data-qty-by-name={i.qty}>
            {qtyText}
          </span>
        </AppSet>
      ) : (
        qtyText
      )),
    // A cost the history put (v1.06) — the same mark as every figure the app set (v1.18.9, И5).
    i.costFrom && i.costPriceFils === i.costFrom.fils && !i.costBy && (
      <AppSet key="cost-history" from="history" title={t('appSet.history')}>
        {t('appSet.costHistory')}
      </AppSet>
    ),
    // A service's price the history put (v1.73): which car's and when — until a price is typed by hand.
    i.histPrice && i.unitPriceFils > 0 && i.unitPriceFils === i.histPrice.fils && (
      <AppSet key="svc-history" from="history" title={t('appSet.svcTitle')}>
        <span className="svc-history" data-svc-history={i.histPrice.from}>
          {svcFromWords(i.histPrice, t)}
        </span>
      </AppSet>
    ),
    // v1.80 (notes #57, #58): put off a group's photo by the garage's AI — the oil's description, the wash's price; while they are its own.
    i.fromPhoto && (i.fromPhoto.kind === 'oil' ? !!i.fromPhoto.detail && i.detail === i.fromPhoto.detail : i.fromPhoto.fils === i.unitPriceFils || (i.fromPhoto.cost ?? i.fromPhoto.fils) === i.costPriceFils) && (
      <AppSet key="photo" from="photo" title={t(i.fromPhoto.kind === 'oil' ? 'appSet.photoOil' : 'appSet.photoWash')} ai>
        <span className="line-photo" data-from-photo={i.fromPhoto.kind}>
          {t('appSet.photo', { time: dubaiTime(i.fromPhoto.at) })}
        </span>
      </AppSet>
    ),
    // A service the job's parts brought by themselves (v1.76, domain/followUps.ts): after which lines — and, the discs, how many; until
    // a person changes its count or price.
    i.follow && untouchedFollow(i) && (
      // (the line-items rework, 18/12: «после FRONT SHOCK ABSORBER LEFT & RIGHT × 2» took the row two more lines — a short mark here;
      // after which lines and why — its title and its card)
      <AppSet key="follow" from="history" title={`${t('follow.after', { what: i.follow.for.join(', ') })}. ${t('follow.title')}`} ai={!!i.follow.ai}>
        <span className="line-follow" data-follow={i.follow.id} data-follow-for={i.follow.for.join(', ')}>
          {t('follow.short', { count: i.follow.for.length })}
        </span>
      </AppSet>
    ),
    // Its cost put by a supplier's answer (v1.18.4, stress audit Б6): whose and when, until it is typed by hand.
    i.costBy?.who && i.costPriceFils === i.costBy.fils && (
      <AppSet key="by-reply" from="reply" title={i.costAi ? t('ai.costByAi') : t('appSet.reply')} ai={!!i.costAi}>
        <span className="line-by-reply" data-by-reply>
          {t('job.byReply', { who: shortSupplier(i.costBy.who) + (costShown && i.costPriceFils ? ` ${formatAed(i.costPriceFils, lang, false)}` : ''), time: i.costBy.at ? dubaiTime(i.costBy.at) : '' }).replace(/ · $/, '')}
        </span>
      </AppSet>
    ),
    // v1.138: what it cost us — only while the job's profit is shown (its eye: the customer may stand by the screen).
    costShown && !!i.costPriceFils && !(i.costBy?.who && i.costPriceFils === i.costBy.fils) && (
      <span key="cost" className="tnum" data-line-cost>
        {t('job.costIs', { sum: formatAed(i.costPriceFils, lang, false) })}
      </span>
    ),
    // How long the work takes (v1.130, note №152) — the garage's AI's range for these parts and this car.
    time && (
      <AppSet key="time" from="name" title={t('labourList.timeTitle')} ai>
        <span className="labour-time tnum" data-labour-time>
          {t('labourList.time', { time })}
        </span>
      </AppSet>
    ),
    // The labour charge priced by the garage's history (v0.90, #70), by its price list (v1.66) — said, until a price is typed by hand.
    i.labourGuess && i.unitPriceFils > 0 && i.unitPriceFils === i.labourGuess.fils && (
      <AppSet key="guess" from="history" ai={!!i.labourGuess.ai} title={i.labourGuess.basis === 'list' ? labourHowText(i.labourGuess, t, lang) : t('job.byHistoryN', { n: i.labourGuess.jobs })}>
        <span className="labour-guess" data-labour-guess={i.labourGuess.basis}>
          {labourByWords(i.labourGuess, t)}
        </span>
      </AppSet>
    ),
    // Its own discount (v0.82), in green.
    i.lineOff && (
      <span key="off" className="line-off-note">
        {offLabel(i.lineOff, lang)}
      </span>
    ),
    partNote && (
      <span key="part" className="part-note" data-part-note={i.procurementStatus === 'returned' ? 'returned' : undefined} style={{ color: `var(--mantine-color-${i.procurementStatus === 'returned' ? 'red' : i.customerSupplied ? 'gray' : 'green'}-light-color)` }}>
        {partNote}
      </span>
    ),
    // v1.101 (note №100): the same line twice on the job — in orange among its facts.
    twin && (
      <span key="twin" className="line-twin" data-line-twin>
        {twin}
      </span>
    ),
    who,
    i.vatRateBp === 0 && !i.customerSupplied ? t('item.noVat') : '',
    // v1.75: a battery — its warranty card: «Гарантия?» while none is kept, then until when (a tap — the card).
    // v1.133: the mechanic's word on it; a tap — the part's card.
    pc && !picking && (
      <button
        key="pc"
        type="button"
        className="line-pc"
        data-line-pc={pc}
        data-pc-of={i.id}
        onClick={(e) => {
          e.stopPropagation();
          api.current.part(i.id);
        }}
      >
        <PartBadge status={pc === 'issue' ? 'wrong' : pc} short word={pc} />
      </button>
    ),
    card !== undefined && !picking && <LineWarranty key="warranty" card={card} onOpen={() => api.current.card(i)} />,
  ];
  /**
   * Under a line's name (v1.22.2): the labour charge's words after «:» and its description, each a line of its own (they may be
   * long); then its short facts in one run (`LineMeta`).
   */
  const sub = (() => {
    // The oil off the shelf says its grade and litres itself: the description that says the same litres is not said again.
    const oils = (shelf ?? []).filter((u) => inLitres(u.role) && !u.off && u.id);
    const said = tidyDetail(i.detail);
    const desc = said && oils.some((u) => packOf(said) === u.qty) ? undefined : said;
    const meta = facts.filter(Boolean);
    const shelved = !!shelf && !!shelfJs;
    const asks = shopAsksNow(i);
    const was = picking ? undefined : askedAs;
    if (!title.detail && !desc && !meta.length && !asks && !was && !shelved) return undefined;
    return (
      <>
        {/* A labour charge's words after «:» (v1.06.2): under its name, quieter — not four lines of capitals. */}
        {title.detail && <span className="labour-detail">{title.detail}</span>}
        {/* Its description (v1.19.4): used, a copy, its warranty — as the documents print it under the name. */}
        {desc && (
          <span className="line-detail-text">
            {/* v1.106 (note №106): put by the app — its mark, until typed by hand */}
            {i.autoDetail && i.detail === i.autoDetail.text ? (
              <AppSet from={i.autoDetail.from === 'offer' ? 'reply' : 'name'} ai={i.autoDetail.by === 'ai'} title={t(i.autoDetail.by === 'ai' ? 'appSet.detailAi' : i.autoDetail.from === 'offer' ? 'appSet.detailOffer' : 'appSet.detailName')}>
                <span data-auto-detail={i.autoDetail.from}>{desc}</span>
              </AppSet>
            ) : (
              desc
            )}
          </span>
        )}
        {shelved && <ShelfLineNote uses={shelf} js={shelfJs} onOpen={(u) => api.current.shelf(u)} />}
        <LineMeta parts={meta} />
        {/* v1.137 (№21): what the shop asks now of a line the customer has the price of — its cost stays. */}
        {asks && (
          <span className="line-shop" data-shop-now={asks.fils} title={asks.who}>
            {t('job.shopNow', { sum: formatAed(asks.fils, lang, false) })}
          </span>
        )}
        {/* …(№23): renamed into another part after its shop priced it — asked again in one tap (through «Проверить и отправить»). */}
        {was && (
          <span className="line-shop">
            <span>{t('job.askedAs', { name: was })}</span>
            <button
              type="button"
              className="qty-short"
              data-ask-again={i.id}
              onClick={(e) => {
                e.stopPropagation();
                api.current.askAgain(i);
              }}
            >
              {t('job.askAgain')}
            </button>
          </span>
        )}
      </>
    );
  })();
  // Its right-click menu on a PC (v1.70, PC audit З5): what a tap, «+ Цена», its swipe and «Выбрать» do — and «В корзину», apart.
  const menu: DeskMenuItem[] = menuAt
    ? [
        // as a tap on it: a job locked or done opens no card (v1.93) — a right click is no way round the lock (the rework, 18/12)
        ...(editable ? [{ key: 'open', label: t('common.open'), icon: IconPencil, onClick: () => api.current.open(i) }] : []),
        ...(editable && i.approvalState === 'draft' && !i.customerSupplied ? [{ key: 'price', label: noPrice ? t('price.add') : t('job.changePrice'), icon: IconTag, onClick: () => api.current.price(i, true) }] : []),
        // (A menu has room for the whole words: «Вернуть из архива», not the swipe button's «Вернуть».)
        ...deeds.map((d) => ({ key: d.label, label: d.label, icon: d.icon, onClick: d.onCommit })),
        ...(swipe ? [{ key: 'swipe', label: isUnconfirmed(i) && i.approvalState === 'draft' ? t('job.archive.backFull') : swipe.label, icon: swipe.icon, onClick: () => swipe.onCommit() }] : []),
        { key: 'select', label: t('job.more.select'), icon: IconListCheck, onClick: () => api.current.hold(i.id) },
        ...(editable && i.approvalState === 'draft' ? [{ key: 'bin', label: t('job.toBin'), icon: IconTrash, color: 'red', divided: true, onClick: () => api.current.remove(i) }] : []),
      ]
    : [];
  return (
    <>
    <PickRow
      selected={picking && selected}
      onLong={!picking && canPick ? () => api.current.hold(i.id) : undefined}
      onMenu={!phone && !picking && canPick ? setMenuAt : undefined}
      // No swipe that takes a line away (v0.83, the owner: «убрать свайп для удаления»): a line goes from its sheet or
      // by «Выбрать» (a hold on it).
      leading={swipe}
      trailing={deeds.length ? deeds : undefined}
      // Done lines go into the invoice: their words stay black, the green ✓✓ says done (v1.18.4, stress audit Б9); pale — only
      // the archived ones, in their archive (out of the totals).
      dim={isUnconfirmed(i) && !picking}
      left={
        picking && canPick ? (
          selected ? (
            <IconCircleCheckFilled size={22} color="var(--mantine-color-cobalt-6)" aria-hidden />
          ) : (
            <IconCircle size={22} stroke={1.6} color="var(--app-label-3)" aria-hidden />
          )
        ) : i.kind === 'part' ? (
          // A part: its photo (v0.29) — a place for one, a tap away; an oil without one — its drop (v1.152).
          <PartThumb item={i} editable={editable} icon={oil ? <IconDroplet size={20} stroke={1.8} aria-hidden /> : undefined} />
        ) : (
          // Work and services in a square as wide (v1.06.2: the words in one column), its sign what it is (v1.152, №22): their photo, a
          // shop — given away, a drop — an oil change, a tool — our own work (the shop stood on every service, our own too).
          <WorkThumb item={i} kind={boughtOutside(i) ? 'out' : oil ? 'oil' : 'own'} icon={boughtOutside(i) ? <IconBuildingStore size={20} stroke={1.8} /> : oil ? <IconDroplet size={20} stroke={1.8} /> : <IconTool size={20} stroke={1.8} />} />
        )
      }
      title={
        <Text span inherit td={i.approvalState === 'declined' ? 'line-through' : undefined} c={i.approvalState === 'declined' ? 'dimmed' : undefined} data-line={i.id}>
          {wholeWords(title.head)}
          {/* The garage's AI looking at the line's name (v0.86: every line): its mark twinkles after the name. */}
          {i.kind !== 'discount' && <AiLineWork itemId={i.id} />}
          {/* Its cost put by the AI from a supplier's answer (v0.86): said by the AI's mark — unless the answer's own mark says it
              under the name (v1.54, С8 · П4: one fact, one mark). */}
          {i.costAi && !(i.costBy?.who && i.costPriceFils === i.costBy.fils) && (
            <span style={{ marginLeft: 6, verticalAlign: -2, display: 'inline-flex' }}>
              <AiMark size={15} label={t('ai.costByAi')} />
            </span>
          )}
        </Text>
      }
      subtitle={sub}
      // v1.24: the shelf has it — under the line (not to order what is here). The history's prices are not here (v1.62, the owner:
      // «цены из истории мешают взору… лучше там, где добавление цены; в экране заказа — чисто заголовок и цена»): «+ Цена» has them.
      below={stock ? <StockPanel fits={stock} make={make} onTake={(f) => api.current.stock(i, f)} onNo={(f) => api.current.stockNo(i, f)} /> : undefined}
      // Its whole name (v1.06.1): «FRONT DEFERNTIAL RIGHT SEAL…» hid the word that says which seal.
      titleClamp={0}
      right={
        editable && !picking && i.approvalState === 'draft' && !i.customerSupplied ? (
          // A draft's price (v0.81): «+ Цена» while it has none — a tap, the cost and the price; then the price itself,
          // a tap to change it (the row's name opens its card).
          <button
            type="button"
            className={!noPrice ? 'price-tap-row tnum' : ready ? 'price-add price-ready tnum' : word === 'wait' ? 'price-add price-wait' : word === 'price' && rough ? 'price-add price-rough tnum' : 'price-add'}
            // In the archive (v0.88, v1.72): its sum is out of the total — grey.
            data-off={isUnconfirmed(i) || undefined}
            data-loss={loss || undefined}
            title={loss ? t('job.lossBy', { sum: formatAed(loss, lang, false) }) : undefined}
            aria-label={!noPrice ? t('job.changePrice') : ready ? t('job.readyTake', { sum: formatAed(ready, lang) }) : word !== 'price' ? `${t(`pill.${word}`)} · ${t('price.add')}` : rough ? t('price.roughAdd', { sum: roughText(rough) }) : t('price.add')}
            data-rough={noPrice && !ready && rough && !roughAside ? rough : undefined}
            data-pill={noPrice && !ready ? word : undefined}
            aria-haspopup={word === 'ask' ? 'menu' : undefined}
            data-ready-take={(noPrice && ready) || undefined}
            onClick={(e) => {
              e.stopPropagation();
              if (noPrice && ready) api.current.take(i);
              else if (word === 'ask') {
                const r = e.currentTarget.getBoundingClientRect();
                api.current.pill(i, { id: i.id, right: r.right, bottom: r.bottom });
              } else api.current.price(i);
            }}
          >
            {noPrice && ready ? (
              <>
                <IconCheck size={15} stroke={2.6} aria-hidden />
                {formatAed(ready, lang, false)}
              </>
            ) : word !== 'price' ? (
              t(`pill.${word}`)
            ) : noPrice && rough ? (
              roughText(rough)
            ) : noPrice ? (
              <>
                <IconPlus size={15} stroke={2.6} aria-hidden />
                {t('price.word')}
              </>
            ) : (
              <Money fils={itemAmounts(i).gross} bare={phone} />
            )}
          </button>
        ) : unpriced ? (
          // No price yet (a part still to find): it cannot go to the customer like this.
          <Text fw={700} c="orange.7" aria-label={t('qi.price')}>
            ?
          </Text>
        ) : (
          <Money fils={itemAmounts(i).gross} bare={phone} c={loss ? 'red.7' : i.kind === 'discount' ? 'green.7' : i.approvalState === 'declined' ? 'dimmed' : undefined} />
        )
      }
      // The grip is always there (the user's call, v0.17.2): a line is moved up or down without edit mode.
      grip={
        canPick && gripOn ? (
          <span className="sort-grip" aria-label={t('job.move')} {...api.current.grip(i.id)}>
            <IconMenu2 size={18} stroke={1.8} aria-hidden />
          </span>
        ) : undefined
      }
      onClick={
        picking
          ? canPick
            ? () => api.current.pick(i.id)
            : undefined
          : i.approvalState === 'declined'
          ? binRestore
            ? () => api.current.bin()
            : undefined
          : !editable
          ? undefined
          : i.kind === 'discount'
            ? () => api.current.discount()
            : () => api.current.open(i)
      }
    />
    {menuAt && <DeskMenu at={menuAt} items={menu} onClose={() => setMenuAt(null)} />}
    </>
  );
});

/** True for a moment after `on` turns true while the screen is open (not when it opens so; undefined — not read yet). */
function useFreshStep(on: boolean | undefined, ms = 1200): boolean {
  const [fresh, setFresh] = useState(false);
  const was = useRef(on);
  useEffect(() => {
    const before = was.current;
    was.current = on;
    if (!on || before !== false) return;
    setFresh(true);
    const id = window.setTimeout(() => setFresh(false), ms);
    return () => window.clearTimeout(id);
  }, [on, ms]);
  return fresh && !!on;
}

export function JobPage() {
  const { id } = useParams();
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const b = useOrderBundle(id);
  // v1.106 (the owner's note №105): the job's lines looked at — the rules at once, the garage's AI once they stand still.
  const check = useLineCheck(b ?? undefined);
  // «＋» on this screen is this job's own (v0.85, ui/jobQuick.ts): a tap adds a line, held — what goes to whom; set below, read
  // when «＋» is touched.
  const quickActs = useRef<() => JobPlus>(() => ({ list: [], wait: true }));
  useJobQuick(quickActs);
  // v1.149: opened from the customer's card at its next step — done once the job slid in (ui/jobStep.ts).
  const stepRun = useRef<(s: JobStepAsk) => void>(() => undefined);
  const read = !!b;
  useEffect(() => {
    if (!id || !read || !jobStepWaits(id)) return;
    const wait = window.setTimeout(() => {
      const s = takeJobStep(id);
      if (s) stepRun.current(s);
    }, 420);
    return () => window.clearTimeout(wait);
  }, [id, read]);
  const screen = useScreen();
  // v1.125: the job at the right of the PC board's list (features/board/BoardSplit.tsx) — a head, its lines and a foot of its own.
  const inPanel = useDeskPane()?.panel;
  const bodyRef = useRef<HTMLDivElement>(null);
  const toTop = () => (inPanel ? bodyRef.current?.querySelector('.jp-scroll')?.scrollTo({ top: 0 }) : scrollToTop());
  // Opened (v0.81): the board puts it on top — remembered on this device only, nothing of the job is written.
  // v1.82: the news about it is known now («Зам» does not say it again) — of the job itself nothing is written.
  // (Not beside the board's list, v1.125: a car looked at there does not go to the top under the hand, and one the board shows by itself
  // is not read by anybody yet — BoardSplit says so when it is chosen.)
  const looked = !inPanel;
  useEffect(() => {
    if (!id || !looked) return;
    markJobOpened(id);
    void seeNewsOf(id).catch(() => undefined);
    // (and what comes about it while it is in front)
    return onNewsHere((n) => n.url === `#/orders/${id}` && screen?.front() !== false && void seeNewsOf(id).catch(() => undefined));
  }, [id, screen, looked]);
  // The garage's WhatsApp is linked (v0.78): the customer's chat — «＋» → «Чат» (a PC: the «…» tile), opened in «WhatsApp».
  const waLinked = useWaSel(waReady);
  const phone = usePhone();
  const tabs = phone ? JOB_TABS_PHONE : JOB_TABS;
  // The tabs — the job, its notes (a chat with oneself); the address keeps which, without a step in the history (and keeps
  // the rest of itself: a job beside it on a PC, v0.80).
  const [params, setParams] = useSearchParams();
  const asked = params.get('tab');
  const tab = asked === 'notes' || asked === 'expenses' || (asked === 'car' && phone) ? asked : 'main';
  // v1.45 (#40): the group of lines open on the job's tab — in the address too, without a step in the history; none — the job's own.
  // v1.118: picked from a sheet over the job (a yes to the draft's parts takes them into the job), the address waits until the sheet and its
  // own step of the history are gone — written on that step, «Назад» came back to this job on the other tab. The tab itself changes at once.
  const [groupNow, setGroupNow] = useState<string>();
  const groupInUrl = params.get('group');
  const askedGroup = groupNow ?? groupInUrl;
  const urlGroup = useRef<(g: string) => void>(() => undefined);
  urlGroup.current = (g) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        next.set('group', g);
        return next;
      },
      { replace: true },
    );
  const here = useRef(true);
  const doing = useRef(new Set<string>());
  useEffect(() => ((here.current = true), () => void (here.current = false)), []);
  // (an «Отменить» tapped when this job is not on the screen any more changes nothing on the screen that is)
  const inUrl = useCallback(() => here.current && !(window.history.state as { mgSheet?: boolean } | null)?.mgSheet && screen?.front() !== false, [screen]);
  const pickGroup = useCallback((g: string) => (inUrl() ? (setGroupNow(undefined), urlGroup.current(g)) : setGroupNow(g)), [inUrl]);
  useEffect(() => {
    if (!groupNow) return;
    if (groupNow === groupInUrl) return setGroupNow(undefined);
    const wait = window.setInterval(() => {
      if (!inUrl()) return;
      window.clearInterval(wait);
      urlGroup.current(groupNow);
    }, 120);
    return () => window.clearInterval(wait);
  }, [groupNow, groupInUrl, inUrl]);
  const openCustomerChat = useOpenChat();
  // v1.108 (note №116): a greeting waits in the message field — their name, who writes, about which car.
  const openChat = () => b && openCustomerChat(b.customer.whatsapp || b.customer.phone, chatGreeting({ customer: b.customer, vehicle: b.vehicle, order: b.order, garageName: b.settings.name }));
  const pickTab = (v: string) => {
    if (v === tab) return;
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (v === 'main') next.delete('tab');
        else next.set('tab', v);
        return next;
      },
      { replace: true },
    );
    if (v === 'main') toTop();
  };
  // The tabs move like pages: the page follows the finger sideways, the other one comes in beside it.
  const sw = useTabSwipe(tabs, tab, pickTab);
  // A PC (v0.80; v0.80.3 — a whole second screen, not only a new job): opened beside this job, which stays; v1.43 — in any tab.
  const deskTab = useDeskTab();
  const twinOpen = !!useTwin(deskTab);
  const openBeside = () => openTwin(deskTab, '/');
  // The tabs stay in reach under the navigation bar (a long chat, a long job): backed only once stuck.
  const tabsMark = useRef<HTMLDivElement>(null);
  const tabsBar = useRef<HTMLDivElement>(null);
  const stackBack = useStackBack();
  const { run, busy } = useAction();
  // Where its reports go (v0.79): the work group, set in «WhatsApp → Автоматизация».
  const waGroups = useScreenLiveQuery(async () => ({ work: !!waAutoOf((await getSettings()).waAuto).work.to }), []);
  // Shown to the customer (v0.67): the job locked to its customer's view until the lock is held.
  const locked = useClientLock();
  // Quick lines in the language of this job's documents (English by default), as they will be printed.
  // Read a moment after the job slid in, and only while lines can still be added.
  // Each at the price this car, this customer, this model had (v0.68).
  const suggestions = useSuggestions(
    { lang: b?.order.docLanguage ?? 'en', orderId: b?.order.id, vehicleId: b?.vehicle.id, customerId: b?.order.customerId, make: b?.vehicle.make, model: b?.vehicle.model, type: b?.vehicle.type, complaint: b?.order.complaint },
    !!b && !['closed', 'cancelled'].includes(b.order.stage) && !activeInvoice(b.invoices),
  );
  const sv = useSendVersion(b ?? undefined);
  // v1.25: the staff who work on the cars (a washer, a manager are staff, not a job's mechanics) — and whoever is on it.
  const crewIds = b ? mechanicsOf(b.order).join(',') : '';
  const mechanics = useScreenLiveQuery(() => jobCrew(crewIds ? crewIds.split(',') : []), [crewIds]) ?? [];
  const carLook = useCarLook(b, phone && !!b && !['closed', 'cancelled'].includes(b.order.stage));
  // v1.103: the LAUNCH scanner's sessions linked to this job — the newest first (a tile of «…» opens it).
  const scans = useScreenLiveQuery(() => jobDiags(id ?? ''), [id]);
  const [sheet, setSheet] = useState<{ kind: LineKind; item?: OrderItem; /** «Изменить» asked for already: its fields at once, filled or not (v1.126). */ edit?: boolean } | null>(null);
  const sheetKind = lineKindOf;
  // What a line's row asks of the screen at a tap (v1.65, `JobLine`).
  const lineApi = useRef<LineApi>(null as unknown as LineApi);
  // While the sheet slides away it keeps showing what it showed (not "Add labour" for a part).
  const lastSheet = useRef(sheet);
  if (sheet) lastSheet.current = sheet;
  // New lines (v0.81): the quick sheet — search, one tap adds, the keyboard stays (QuickAdd.tsx); a tile's tap holds the
  // keyboard up for its field (ui/keyboard.ts).
  const [quickKind, setQuick] = useState<QuickKind | null>(null);
  const lastQuick = useRef<QuickKind>('auto');
  if (quickKind) lastQuick.current = quickKind;
  const openQuick = (k: QuickKind) => {
    holdKeyboard();
    setQuick(k);
  };
  // v1.129 (№150): the labour charge described by hand, from its place under the lines (LabourPin.tsx).
  const [labourOpen, setLabourOpen] = useState(false);
  // «+ Цена» on a draft line (v0.81, PriceSheet.tsx): its row's price — a tap; its name — its card.
  const [priceFor, setPriceFor] = useState<OrderItem | null>(null);
  // «Поставщики» (v0.82): the parts to the suppliers that fit, picked in one sheet.
  // «Поставщики» and «Заказать»: of the job, or of the manager's draft (v1.118, №137) — a sheet each, what is picked in one is not the other's.
  const [askOpen, setAskOpen] = useState<'job' | 'draft' | null>(null);
  // (opened on one line — by its swipe, «Спросить» — about it alone, v1.157)
  const [askPart, setAskPart] = useState<string>();
  const openAsk = (of: 'job' | 'draft', part?: string) => {
    setAskPart(part);
    setAskOpen(of);
  };
  const [buyOpen, setBuyOpen] = useState<'job' | 'draft' | null>(null);
  // (the draft's parts as the sheet opened on them: with the first yes they are the job's, and the sheet stays on them)
  const [draftBuy, setDraftBuy] = useState<string[]>([]);
  // v1.152 (№17, №22): the pill's two ways; the contractor picked for a line; the camera of a line's swipe.
  const [pillAt, setPillAt] = useState<PillAt | null>(null);
  const shutPill = useCallback(() => setPillAt(null), []);
  const [giveTo, setGiveTo] = useState<string | null>(null);
  const photoOf = useRef<string>();
  const linePhoto = usePhotoPick((files) => {
    const id = photoOf.current;
    if (id) void run(async () => (await addLinePhotos(id, files), haptic('success')));
  }, { multiple: true });
  const pills = useLinePills(b, !!b && !activeInvoice(b.invoices) && !['closed', 'cancelled'].includes(b.order.stage));
  const doers = useDoers(b?.items);
  const lastPrice = useRef<OrderItem | null>(null);
  const filledBefore = useRef<ReadonlySet<string>>(new Set());
  if (priceFor) lastPrice.current = b?.items.find((x) => x.id === priceFor.id) ?? priceFor;
  const openPrice = (i: OrderItem) => {
    // The job locked (v1.93) or done: no price is set — not by «+ Цена» either.
    if (!editable) return;
    holdKeyboard();
    // (v1.126, №144) «‹ ›» there goes past the lines filled before it opened — not under a finger that types
    filledBefore.current = new Set(b?.items.filter((x) => x.id !== i.id && lineFilled(x, sheetKind(x) === 'service')).map((x) => x.id));
    setPriceFor(i);
  };
  const shownSheet = sheet ?? lastSheet.current;
  // The card's line as the job has it now (v1.95): the line tapped, kept up to date while its card is open — a supplier's reply, the
  // AI's name, another device; the card follows what was not typed in it (`follow` in LineSheet). Until v1.95 it held the line as it
  // was tapped, and its «Сохранить» wrote that over anything newer.
  const sheetItem = shownSheet?.item ? (b?.items.find((x) => x.id === shownSheet.item!.id) ?? shownSheet.item) : undefined;
  // v1.160 (№40): back from a supplier's message in WhatsApp — the part's card he was in opens again with what was typed (lineStash.ts).
  const comeBack = useRef<() => void>(() => undefined);
  const jobRead = !!b;
  useEffect(() => {
    if (!jobRead) return;
    let wait: number | undefined;
    // (once the screen has slid back)
    const soon = () => {
      window.clearTimeout(wait);
      wait = window.setTimeout(() => screen?.front() !== false && comeBack.current(), 360);
    };
    soon();
    const off = screen?.watch(soon);
    return () => (window.clearTimeout(wait), off?.());
  }, [jobRead, screen]);
  // v1.45 (#40): a group's sheet (its tab tapped again), picked lines to another group, the question before choosing a group.
  const [groupSheet, setGroupSheet] = useState<string | null>(null);
  // v1.63: «＋» over the lines — an addition or the recommendations.
  const [moveOpen, setMoveOpen] = useState(false);
  const [chooseAsk, setChooseAsk] = useState<string | null>(null);
  const [act, setAct] = useState<OrderItem | null>(null);
  const [more, setMore] = useState(false);
  // v1.108: a phone shares the job from its actions — the car's photo read as they open (a PC — the round button of its head).
  const share = useShareJob(b, (phone || !!inPanel) && more);
  const [finish, setFinish] = useState(false);
  // The parts short of their names, before the quote goes (v0.70).
  const [qtyCheck, setQtyCheck] = useState(false);
  // One line's question, from its «×2?» (v0.70).
  const [qtyLine, setQtyLine] = useState<OrderItem | null>(null);
  // Picking lines to take off several at once (a long press on a line, or “…” → “Select”); null = not picking.
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [confirmPicked, setConfirmPicked] = useState(false);
  const [refuse, setRefuse] = useState(false);
  const [remove, setRemove] = useState(false);
  // v1.93: the job's lock — its unlocking asked first.
  const [unlockAsk, setUnlockAsk] = useState(false);
  const [pay, setPay] = useState<Payment['kind'] | null>(null);
  const [discountOpen, setDiscountOpen] = useState(false);
  const [customerOpen, setCustomerOpen] = useState(false);
  // Changing the lines once the invoice is out: confirmed first (a credit note), then what was tapped.
  const [amend, setAmend] = useState<{ then?: () => void } | null>(null);
  const [complaintOpen, setComplaintOpen] = useState(false);
  const [send, setSend] = useState<SendRequest | null>(null);
  const [mechanicOpen, setMechanicOpen] = useState(false);
  // v1.133: the parts' confirmations — their sheet, and a part's card in it.
  const [partsOpen, setPartsOpen] = useState<{ part?: string } | null>(null);
  const jp = useScreenLiveQuery(() => (id ? jobParts(id) : undefined), [id]);
  const [dueOpen, setDueOpen] = useState(false);
  const [remindOpen, setRemindOpen] = useState(false);
  const [dayOpen, setDayOpen] = useState(false);
  // The invoice's day at «Готово» (v0.53): today — the job's own day for a job typed in later.
  const [invDay, setInvDay] = useState('');
  const invRound = useRoundTotal(b, finish);
  // Who brought the car (v0.43): a company's driver, picked in one tap.
  const [driverOpen, setDriverOpen] = useState(false);
  // The profit is the manager's: hidden (blurred) until tapped, in case the customer sees the screen.
  const [profitShown, setProfitShown] = useState(false);
  // The job for the owner to check (v0.29): its picture — parts bought and sold, from whom, the profit.
  const [ownerOpen, setOwnerOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  // The job's bin (v0.68): the lines deleted and taken off, to see and bring back.
  const [binOpen, setBinOpen] = useState(false);
  // «Дублировать» (v1.17): a copy of the job with the lines picked — opened at once.
  const [copyOpen, setCopyOpen] = useState(false);
  // v1.46: «Страница авто» — the customer's page of their car (features/job/ClientLink.tsx).
  const [carPageOpen, setCarPageOpen] = useState(false);
  // v1.101 (the owner's note №99): the customer's documents — a passing, an insurance… kept and found again.
  const [docsOf, setDocsOf] = useState<DocsOf | null>(null);
  // The customer's statement with its invoices (v1.36): right after the invoice, owed or not.
  const [statementOpen, setStatementOpen] = useState(false);
  // The parts picked when it opened (they stay its parts while it slides away).
  const [batch, setBatch] = useState<OrderItem[] | null>(null);
  // A scanner report (PDF) read into the job: codes, odometer, what the car card is missing.
  const obd = useObdImport(id ?? '');
  const spending = useScreenLiveQuery(() => (id ? loadJobSpending(id) : undefined), [id]);
  // v1.05.1 → v1.06: a part with no cost yet — what the garage paid (a supplier's invoice) or was told for it for this car before,
  // up to three prices under the line, a tap — its cost (read calmly: the price book grows as invoices are read).
  const partsKey = (b?.items ?? [])
    .filter((i) => i.kind === 'part' && (i.costPriceFils === undefined || !!i.costFrom))
    .map((i) => `${i.id}:${i.titleEn ?? i.titleRu ?? ''}:${i.costFrom?.point ?? ''}:${i.partNumber ?? ''}`)
    .join('|');
  const history = useCalmQuery(['priceBook', 'suppliers'], () => (id && partsKey ? historyOffersFor(id) : Promise.resolve(new Map<string, { offers: HistoryOffer[]; best?: string }>())), [id, partsKey]);
  // v1.134: about what a part without a price will cost the customer, by the garage's own prices — «≈ 240» on its row. Nothing is written.
  const roughKey = (b?.items ?? [])
    .filter(wantsRough)
    .map((i) => `${i.id}:${i.titleEn ?? i.titleRu ?? ''}:${i.partNumber ?? ''}:${i.qty}:${i.vatRateBp}`)
    .join('|');
  const roughs = useCalmQuery(['priceBook'], () => (id && roughKey ? roughPricesFor(id) : Promise.resolve(new Map<string, RoughSale>())), [id, roughKey, b?.vehicle.make, b?.vehicle.model, JSON.stringify(b?.settings.partMarkup)]);
  // «Цены из истории · N»: the parts without a cost that have a price bought for this very car.
  const fromHistory = [...(history?.entries() ?? [])].filter(([itemId, o]) => !!o.best && b?.items.find((i) => i.id === itemId)?.costPriceFils === undefined).length;

  const fillFromHistory = () =>
    void run(async () => {
      if (!id) return;
      const had = await priceFromHistory(id);
      if (!had.size) return;
      await syncStage(id);
      haptic('success');
      undoToast(t('job.hist.done', { n: had.size }), t('common.undo'), () => void run(async () => (await undoHistoryPrices(had), await syncStage(id))));
    });

  // v1.24: the garage's own stock — the parts to find that the shelf has (read calmly: other jobs take from it too)
  const wantKey = (b?.items ?? [])
    .filter((i) => i.kind === 'part' && !i.fromStock && (i.procurementStatus ?? 'needed') === 'needed')
    .map((i) => `${i.id}:${i.titleEn ?? i.titleRu ?? ''}:${i.partNumber ?? ''}:${i.approvalState}:${i.stockNo?.join(',') ?? ''}`)
    .join('|');
  // v1.75: the batteries' warranty cards of this job, by line; the card open in its sheet
  const cards = useScreenLiveQuery(() => (id ? jobWarranties(id) : new Map<string, BatteryWarranty>()), [id]);
  const [cardOf, setCardOf] = useState<CardTarget | null>(null);
  const inStock = useCalmQuery(['stock', 'items'], () => (id && wantKey ? stockForJob(id) : Promise.resolve(new Map<string, StockFit[]>())), [id, wantKey, b?.vehicle.make, b?.vehicle.model]);
  // v1.79: the standing stock — what each line uses off the shelf (the oil change's oil and filter), its sheet open
  const shelfJs = useJobShelf(id, b?.items);
  // v1.111 (№128): the purchase the owner was asked about or confirmed, not ordered yet.
  const held = useHeldMarks();
  // v1.118 (№137): the draft's parts as they would be on the job — what can be ordered from its own tab; its purchase is its own.
  const draftParts = useMemo(() => (b ? asOnJob(b.order, b.items, draftLines(b.order, b.items).filter((i) => i.kind === 'part').map((i) => i.id)) : []), [b]);
  const buyings = useMemo(() => {
    if (!b) return undefined;
    const of = (items: OrderItem[]) => {
      const open = openBuyOf({ events: b.events, items });
      if (open) return { state: open.state, at: open.at };
      // (handed over and not gone yet — «Позже», WhatsApp away: said so, not offered again)
      const going = buysGoing();
      return items.some((i) => toBuy(i) && going.has(i.id)) ? { state: 'going' as const, at: undefined } : undefined;
    };
    return { job: of(b.items), draft: draftParts.length ? of(draftParts) : undefined };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [b, draftParts, held]);
  // v1.158 (№41): whom the job's parts were asked of — how many answered stands on the truck.
  const askedHere = useAsked(b, !!b?.order.asks?.length);
  const coming = useMemo(() => new Map(comingOf(b?.items ?? [], nowIso()).flatMap((c) => c.items.map((i) => [i.id, c] as const))), [b]);
  const shelfByLine = useMemo(() => {
    const m = new Map<string, PlannedUse[]>();
    for (const u of shelfJs?.plan ?? []) m.set(u.lineId, [...(m.get(u.lineId) ?? []), u]);
    return m;
  }, [shelfJs]);
  const [shelfUse, setShelfUse] = useState<PlannedUse | null>(null);
  const takeStock = (i: OrderItem, f: StockFit) =>
    void run(async () => {
      const { before, took } = await takeFromStock(i.id, f.part.id);
      haptic('success');
      undoToast(t('stock.took', { name: f.part.name, n: took }), t('common.undo'), () => void run(() => undoTakeFromStock(i.id, before)));
    });
  // v1.100.1 (note #98): «Нет» — the shelf's part is not this line's; gone from under it, with «Отменить»
  const noStock = (i: OrderItem, f: StockFit) =>
    void run(async () => {
      await stockNo(i.id, f.part.id);
      undoToast(t('stock.noDone', { name: f.part.name }), t('common.undo'), () => void run(() => undoStockNo(i.id, f.part.id)));
    });

  const orderId = b?.order.id;
  const phase: Phase | undefined = b ? phaseOf(b) : undefined;
  // A percentage discount follows the lines: what changes them writes it with them (`changeLines`, services/discount.ts). Here — only for
  // lines changed elsewhere (another device, an older version); it writes only when it is off. The stage is moved by the
  // actions that change the job (services/flow.ts), never by opening it: a look changes nothing.
  const baseKey = b ? discountBase(b.items).map((i) => `${i.id}:${itemAmounts(i).gross}`).join('|') : '';
  const pctDiscount = !!b?.items.some((i) => i.kind === 'discount' && i.approvalState === 'draft' && i.discountPctBp);
  useEffect(() => {
    if (!orderId || !pctDiscount) return;
    // (after the live query that drew this: nothing may be written from inside one — Dexie refuses)
    const wait = window.setTimeout(() => void syncDiscount(orderId).catch((e) => console.error(e)));
    return () => window.clearTimeout(wait);
  }, [orderId, baseKey, pctDiscount]);
  // Once on a device: the first line peeks to the left — lines can be swiped.
  useSwipeHint(!!b && !activeInvoice(b.invoices) && !['closed', 'cancelled'].includes(b.order.stage) && jobLines(b.items).some((i) => i.kind !== 'discount'));
  // The screen glows in the colour of the job's step.
  useStuck(tabsMark, tabsBar, !!b);
  // v1.52: in the colours of its one status.
  useMetaGlow(bodyRef, b ? metaOf(statusOf(b)) : undefined);
  // Paid in full: «Выдать» takes the place of «Оплата» — a moment before it can be tapped, so the second tap of habit
  // does not hand the car over (v1.18.2, audit Г7).
  const outFresh = useFreshStep(phase ? phase === 'out' : undefined);
  // The group whose archive is unfolded under the tabs (v1.72, note #53) — one at a time, folded again on another tab.
  const [archiveAt, setArchiveAt] = useState<string | null>(null);
  // A car without a plate (v1.22): its «Без номера» — a tap, the car's card to put the plate in once it has one.
  const [plateEdit, setPlateEdit] = useState(false);
  // «Согласен лично» in two taps (v1.18.5, stress audit В7: the round ✓ sat by «Клиенту» under the thumb, and «Готово» took its
  // place at once): the first turns it into «Согласен лично · N», the second agrees; it folds back by itself.
  const [agreeArmed, setAgreeArmed] = useState(false);
  useEffect(() => {
    if (!agreeArmed) return;
    const id = window.setTimeout(() => setAgreeArmed(false), 4000);
    return () => window.clearTimeout(id);
  }, [agreeArmed]);
  // Its copies (v1.17) and the lines of it they took (v1.18.5, stress audit В4: nothing on the original said the lines were in
  // the copy too — both invoiced them).
  const copies = useScreenLiveQuery(
    async () => (b ? (await db.orders.where('vehicleId').equals(b.order.vehicleId).toArray()).filter((o) => o.copyOf?.id === b.order.id && o.stage !== 'cancelled') : []),
    [b?.order.id, b?.order.vehicleId],
  );
  // A newer answer of a supplier moved a draft's price (v1.18.4, Б6): said, briefly.
  useEffect(
    () =>
      onAnswerMoved((jobId, _itemId, who) => {
        if (jobId === orderId) notifications.show({ color: 'orange', autoClose: 4000, message: who ? t('job.priceMovedBy', { who }) : t('job.priceMovedByAny') });
      }),
    [orderId, t],
  );
  // The app's own labour charge gone by itself (work of the parts came): said, with «Отменить» (v1.18.4, stress audit Б4).
  useEffect(
    () =>
      onLabourGone((jobId, itemId) => {
        if (jobId !== orderId) return;
        undoToast(t('job.labourGone'), t('common.undo'), () => void restoreFromBin(jobId, [itemId]));
      }),
    [orderId, t],
  );

  // Lines moved by hand in edit mode (≡ at the row's end): the quote and the invoice list them so.
  // v1.45 (#40): the job's groups — the open one's lines on the screen; the discount is the job's (on its own group's tab).
  // v1.151 (№18): the tabs — the groups with lines («пустых вкладок не бывает»).
  const lgGroups = b ? tabsOf(b.order, b.items) : [];
  const lgOn = b ? chosenGroup(b.order) : '';
  // v1.56: the groups are the job's parts (additions) unless made as options — then every tab is the job's.
  const lgChoice = !!b && groupsChoice(b.order);
  const openG = askedGroup && lgGroups.some((g) => g.id === askedGroup) ? askedGroup : lgOn;
  // v1.63: the recommendations' tab — the job's own steps stay (its lines are out of every total, as an option's are).
  const onAdvice = !!b && isAdvice(b.order, openG);
  // v1.108 (№122): the manager's draft — a tab with nothing of the job's steps, money or sending on it.
  const onDraft = !!b && isDraftGroup(b.order, openG);
  const onChosen = !onDraft && (!lgChoice || openG === lgOn || onAdvice);
  const inOpen = (i: OrderItem) => lgGroups.length < 2 || (i.kind === 'discount' ? onChosen : groupOf(i, lgGroups) === openG);
  // v1.130 (№152): how long the work of each group takes, on its labour charge.
  const times = useLabourTime(b, (itemId) => !!b?.items.some((i) => i.id === itemId && inOpen(i)));
  // (Not the archived lines (v1.72): they are in their archive, not moved among the lines.)
  const sortIds = b ? jobLines(b.items).filter((i) => i.kind !== 'discount' && !isUnconfirmed(i) && inOpen(i)).map((i) => i.id) : [];
  const sortGrip = useSortable(sortIds, (ids) => {
    if (orderId) void run(async () => (await reorderLines(orderId, ids), haptic('light')));
  });
  // On a PC (v0.41): the job in two columns; 1 — «Добавить позицию», its kind found (v0.91.7); 2 · 3 · 4 — a part, work, a
  // service by hand.
  // v1.126 (№146: «когда booked, не могу добавлять позиции, сделай чтобы можно было, добавить, отправлять поставщикам и тд»): a booked
  // car's job is worked on before it comes — lines, suppliers, «Заказать», the quote — as any other.
  const addable = !!b && !!phase && !['closed', 'cancelled'].includes(phase) && !activeInvoice(b.invoices) && !orderLocked(b.order);
  useDeskHotkeys(
    [
      ['1', () => setQuick('auto')],
      ['2', () => setQuick('part')],
      ['3', () => setQuick('labor')],
      ['4', () => setQuick('service')],
    ],
    !phone && addable && tab === 'main',
  );

  // (At the right of the board's list its status and its main button do not hop in with every car walked past — only when its step changes.)
  const born = useRef<Phase>();
  if (phase) born.current ??= phase;
  const still = !!inPanel && phase === born.current;
  // (At the right of the board's list a job is there in a blink, and one deleted gives its place to the next car: nothing is drawn between.)
  if (inPanel && (!b || !phase)) return null;
  if (b === undefined) return <PageSkeleton variant="detail" />;
  if (!b || !phase) return <NotFound />;
  if (locked === b.order.id) return <ClientView b={b} />;

  const oid = b.order.id;
  const docLang = b.order.docLanguage;
  const c = b.customer;
  const inv = activeInvoice(b.invoices);
  // Whom the invoice bills, as its PDF prints it (blank on it — the job's customer now).
  const billTo = inv && invoiceBuyer(inv.buyer, c);
  const due = Math.max(0, bundleAmountDue(b));
  const live = liveLines(b.items);
  // The lines of the group open (v1.45) — and those set aside (v0.88), out of every total, the quote and the invoice.
  const listed = jobLines(b.items).filter(inOpen);
  const multi = lgGroups.length > 1;
  // The job's work in groups (v1.56 sums by group) — the recommendations are none of them (v1.63).
  const multiWork = lgGroups.filter(isWork).length > 1;
  const groupLabel = (id: string) => groupTitle(b.order, id, lang);
  // v1.72 (the owner's note #53: «под вкладками групп архивы для каждой группы отдельно… чтобы переместились в архив и в глаза не
  // попадали»): the lines set aside are not among the lines — in the group's archive under its tabs, folded.
  const lines = listed.filter((i) => i.kind !== 'discount' && !isUnconfirmed(i));
  const archived = listed.filter((i) => i.kind !== 'discount' && isUnconfirmed(i));
  // v1.101 (the owner's note №100: «защита от случайных дублей»): a line the job counts twice — both marked, «Повтор», and where the
  // other is when it is in another group (domain/lineTwins.ts).
  const twinsOf = lineTwins(b.order, b.items);
  const twinNote = (i: OrderItem): string | undefined => {
    const others = twinsOf.get(i.id);
    if (!others) return undefined;
    const away = multi ? others.find((o) => groupOf(o, lgGroups) !== groupOf(i, lgGroups)) : undefined;
    return away ? t('job.twin.in', { name: groupLabel(groupOf(away, lgGroups)) }) : t('job.twin.n', { n: others.length + 1 });
  };
  const archiveOpen = archiveAt === openG && archived.length > 0;
  // v1.52: what the customer knows of each line — asked or not (a company is not: `consentOf`).
  const ask = consentOf(c) === 'ask';
  /** A state row among the lines: its symbol over the lines' squares, its words where the lines' words begin. */
  const stateLeft = (icon: ReactNode) => <span className="line-state-left">{icon}</span>;
  const discounts = live.filter((i) => i.kind === 'discount');
  // Refused by the customer — those not brought back from the bin (v0.70).
  const refusedLines = b.items.filter((i) => i.approvalState === 'declined' && !i.restoredAt && inOpen(i));
  const waiting = b.items.filter(isAwaitingClient);
  const sum = sumAmounts(live.map(itemAmounts));
  // A line with no price yet: «+ Цена» on it; one that goes with the quote stops it (an unconfirmed one does not).
  const noPrice = (i: OrderItem) => i.approvalState === 'draft' && !freeLine(i) && itemAmounts(i).gross === 0;
  // (v1.108: of the whole job, the open tab's first — «Клиенту» sends every group, and a part without a price on another tab went at 0.00)
  const priceless = live.filter((i) => i.kind !== 'discount' && isToSend(i) && noPrice(i));
  const unpriced = [...priceless.filter(inOpen), ...priceless.filter((i) => !inOpen(i))];
  /** Its price — on its own tab. */
  const toPrice = (i: OrderItem) => {
    if (!inOpen(i)) pickGroup(groupOf(i, lgGroups));
    openPrice(i);
  };
  // «+ Цена» goes on through these (the line-items rework, 18/12): the lines whose price is set there, in their order on the job.
  const priceSeq = lines.filter((i) => i.approvalState === 'draft' && !i.customerSupplied && !filledBefore.current.has(i.id)).map((i) => i.id);
  // …and a line's card through these: the lines whose card opens at a tap (a draft's).
  const cardSeq = lines.filter((i) => i.approvalState === 'draft').map((i) => i.id);
  const open = phase !== 'closed' && phase !== 'cancelled';
  // v1.93: the job locked (🔒) — nothing of its lines, prices, quantities, VAT, discounts, groups or day is changed until it is
  // unlocked on purpose; it is seen, copied, its documents sent, its money taken as ever.
  const jobLocked = orderLocked(b.order);
  const editable = open && !inv && !jobLocked;
  comeBack.current = () => {
    const left = stashedLine(b.order.id);
    const line = left && editable && !sheet ? b.items.find((x) => x.id === left.item && x.approvalState === 'draft') : undefined;
    if (line) setSheet({ kind: sheetKind(line), item: line, edit: !left!.read });
  };
  // v1.129 (№150): no labour charge on the open group — its place under the lines; taken off (×) — not on this job.
  const labourPin =
    addable && editable && picked === null && !onAdvice && !onDraft && !b.order.labourOff && !b.order.imported && !optionsToChoose(b.items, b.order.quoteOptions).length && ![...listed, ...refusedLines].some((i) => i.kind === 'labor' && isLabourCharge(i.titleEn || i.titleRu || ''));
  // A job of a closed month of its customer (v0.69): nothing of it changes — the services refuse too.
  const lockedMonth = lockedMonthOf(b.order, b.invoices, b.customer);
  // The invoice is out, the job open: its lines can be changed (credit note, then a new invoice) — the car here or
  // gone on credit (v0.34).
  const amendable = !lockedMonth && !jobLocked && canAmendInvoice(b.order.stage, b.invoices);
  // A car gone on credit whose invoice is being changed: it stays handed over, "Done" issues the new invoice — paid
  // in full meanwhile too (audit 25/11: it no longer closes without one, so "Done" stays).
  const reissue = !inv && (phase === 'debt' || (b.order.stage === 'delivered' && reissueDue(b.invoices)));
  // v1.54 (С7 · К4): the invoice a credit note cancelled, while no new one is out — said over the total.
  // v1.107: the invoice open for changes — «Готово» saves them into it (its number and day stay).
  const amending = inv ? undefined : amendingInvoice(b.invoices);
  const askFinish = () => {
    setInvDay(invoiceDayOf(b.order, b.invoices));
    setFinish(true);
  };
  const credited = !inv && !amending && open && reissueDue(b.invoices) ? b.invoices.filter((x) => x.type !== 'credit_note' && x.status === 'credited').sort((a, c) => a.issuedAt.localeCompare(c.issuedAt)).at(-1) : undefined;
  // Lines back from the bin (v0.68; v0.70 — the refused ones too, a job closed reopened for them): before the invoice.
  const binRestore = !lockedMonth && !jobLocked && !reissue && !inv && (editable || canReopen(b.order));
  const ctx = { customer: c, vehicle: b.vehicle, order: b.order, garageName: b.settings.name };

  const removeLine = (i: OrderItem) =>
    run(async () => {
      const { done, undo } = await withUndo(oid, () => removeLines([i.id]));
      const [removed] = done;
      setSheet(null);
      if (removed) undoToast(t('item.removed', { title: itemTitle(removed, lang) }), t('common.undo'), () => void run(undo));
    });
  /** The quote to the customer's chat; the lines wait for the answer only once it really went. */
  const sendNow = () => run(() => sv.prepare(oid, { via: c.preferredChannel === 'telegram' ? 'telegram' : 'whatsapp' }));
  // The quote's options made and not sent yet (the audit of 30/11, В2): the lines are alternatives — they go as options (each
  // its own page and sum), never summed as one quote; «Согласен лично» waits for the customer's choice.
  const toChoose = phase === 'price' ? optionsToChoose(b.items, b.order.quoteOptions) : [];
  const optionsFirst = toChoose.length > 0 && !toChoose.some((o) => o.sentAt);
  // A part whose name asks for more than its quantity (v0.70): looked at before the customer sees the price.
  // v1.106 (the owner's note №105: «отправил смету… один копия и другой оригинал… 2 раза передних амортизаторов. такое не должно быть»):
  // what the rules and the AI found in the lines — before the customer sees them; the AI not done yet — the sheet waits for it.
  const toClient = () => {
    if (optionsFirst) return setOptionsOpen(true);
    // (the AI looking at these lines right now — waited for too)
    if (check.issues.length || live.some((i) => qtyShort(i)) || !check.looked || check.checking) {
      void check.askNow();
      return setQtyCheck(true);
    }
    void sendNow();
  };
  const remind = () => {
    // v0.99 (audit С7): a short reminder, not the whole quote again; its PDF stays with it.
    const r = quoteReminderOf(b);
    if (r) setSend(r);
  };
  // v1.149: what the customer's card asked of this job (ui/jobStep.ts) — as its own buttons.
  stepRun.current = (s) => {
    if (s === 'finish') return phase === 'work' || phase === 'price' ? askFinish() : undefined;
    if (!editable) return;
    if (s === 'add') return openQuick('auto');
    if (s === 'price') return unpriced.length ? toPrice(unpriced[0]) : undefined;
    // (v1.154.1: something new beside a quote that waits — as «Отправить» of its part)
    if ((phase === 'price' || (phase === 'wait' && newLines(b.items).length > 0)) && !unpriced.length) toClient();
  };
  // v1.45.1 (the owner: «Да, добавь»): every group to the customer — one message (each group: its number, lines, total; «answer with
  // the number») and one PDF, a page each; nothing frozen or agreed. A line without its price stops it (never «0.00»).
  const groupsOut = groupsToSend(b.order, b.items, docLang);
  const canSendGroups = editable && groupsOut.length >= 2;
  const sendGroups = () => {
    const n = unpricedIn(groupsOut);
    if (n) {
      haptic('error');
      notifications.show({ color: 'orange', message: t('lg.unpriced', { n }) });
      return;
    }
    void run(async () => {
      await garageNameOnPaper();
      setGroupSheet(null);
      setSend({
        text: optionsMessage(ctx, docLang, groupsOut.map((g) => ({ name: g.name, items: g.items })), addDays(nowIso(), b.settings.estimateValidityDays)),
        template: 'quoteOptions',
        lang: docLang,
        orderId: oid,
        pdf: () => quotationGroupsPdf(oid),
        onConfirm: () => markGroupsSent(oid, groupsOut.map((g) => g.id)),
      });
    });
  };
  // The groups went and he has not chosen yet: said under the lines, his answer read (CustomerAnswerRow).
  const groupsWait = groupsAwaiting(b.order);
  /** What was done, for the customer (or a company's group chat): the lines, the checks, mileage, warranty, photos. */
  const report = () => {
    const tt = tFor(docLang);
    // Before «Готово» (v1.69, PC audit З3): «в работе» — what is done, and what is still to do.
    const agreed = live.filter((i) => i.kind !== 'discount' && i.approvalState === 'approved');
    const done = inv ? inv.lines.filter((l) => l.kind !== 'discount').map((l) => lineName(l.description, l.kind)) : agreed.filter((i) => i.done).map((i) => itemTitle(i, docLang));
    const left = inv ? [] : agreed.filter((i) => !i.done).map((i) => itemTitle(i, docLang));
    const checks = HANDOVER_CHECKS.filter((c) => b.order.qcChecks?.[c]).map((c) => tt(`qc.${c}`));
    const scan = b.order.obdScans?.[b.order.obdScans.length - 1]?.odometer;
    const mileageKm = b.order.mileageKm ?? b.handover?.mileageKm ?? b.intake?.mileageKm ?? (scan?.unit === 'km' ? scan.value : undefined);
    setSend({
      text: reportText(ctx, docLang, { ready: !!inv, done, left, checks, mileageKm, warrantyMonths: b.settings.warrantyLaborMonths, warrantyKm: b.settings.warrantyLaborKm }),
      template: 'report',
      lang: docLang,
      orderId: oid,
      pdf: inv ? () => invoicePdf(inv.id) : undefined,
      photos: live.filter((i) => i.approvalState === 'approved').flatMap((i) => i.mediaIds ?? []),
    });
  };
  // When the customer was told of this invoice (the message logged after it was issued), audit 27/11.
  const toldAt = inv ? b.messages.filter((m) => ['carReady', 'pickUp', 'documents', 'paymentReminder', 'invoice'].includes(m.template) && m.createdAt >= invoiceSince(inv)).map((m) => m.createdAt).sort().pop() : undefined;
  const sendInvoice = () =>
    inv &&
    setSend({
      // v1.56.1: the car still here — «готова» or only the invoice, chosen in the sheet
      ...invoiceSend(b.order.stage, due, ctx, docLang, inv, formatAed(due, docLang)),
      lang: docLang,
      orderId: oid,
      pdf: () => invoicePdf(inv.id),
    });

  // The usual jobs (those that went with a similar complaint first) for one-tap adding.
  // (A labour charge named by the parts, v0.80, is its plain words: its chip does not come back.)
  const onJob = new Set(listed.map((i) => (plainLabour(itemTitle(i, docLang)) ? labourWords(itemTitle(i, docLang)) : itemTitle(i, docLang))));
  const quick = (suggestions?.work.top ?? [])
    .filter((name) => !onJob.has(name))
    .slice(0, 8)
    .map((name) => [name, suggestions!.work.list.get(name)!] as const);
  // A tap adds a line — said, with «Отменить» (v1.18.4, stress audit Б8: nothing said, nothing to take it back). Without a price
  // (v1.69, PC audit З2: the chip put the history's or the price list's price, «а я ещё актуальную цену не разузнал» — v1.62):
  // as «Добавить позицию», the price is put by «+ Цена», where the history's prices are — but a service: its own price by the
  // nearest car (v1.73, domain/servicePrice.ts), as «Добавить позицию» puts it.
  const quickAdd = (s: Suggestion) =>
    run(async () => {
      const svc = isService('labor', s.titleEn, s.titleRu) ? servicePriceFor(suggestions?.svc, s.titleEn, s.titleRu) : undefined;
      // v1.45 (#40): into the group open on the screen.
      const added = await addItem(oid, { kind: 'labor', block: 'A', titleRu: s.titleRu || undefined, titleEn: s.titleEn || undefined, qty: 1, ...(svc ? servicePatch(svc) : {}), ...(multi ? { group: openG } : {}) });
      // The labour charge stays last of the lines (v0.90, #70).
      await ensureLabourLine(oid, multi ? openG : undefined);
      await syncStage(oid);
      haptic('light');
      undoToast(t('job.addedLine', { name: lineName(added.titleEn || added.titleRu || '') }), t('common.undo'), () => void run(async () => (await removeLines([added.id], { added: true }), await syncStage(oid))));
    });
  // Picking: the lines that can come off (not the discount, not refused ones, not after the invoice).
  const canPick = (i: OrderItem) => editable && i.kind !== 'discount' && ['draft', 'pending', 'approved'].includes(i.approvalState);
  const picking = picked !== null && editable;
  const togglePick = (id: string) => {
    haptic('selection');
    setPicked((p) => {
      const n = new Set(p ?? []);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };
  // Where a part is — not on a done line (it is fitted), nor after the invoice.
  // The whole list of lines as text, one tap: to paste to a supplier, the customer, anywhere.
  // The parts by name only, without prices — the car and its VIN on top: pasted to a parts seller as they are.
  const parts = lines.filter((i) => i.kind === 'part');
  const buying = onDraft ? buyings?.draft : buyings?.job;
  const openBuy = () => {
    if (onDraft) setDraftBuy(draftParts.map((i) => i.id));
    setBuyOpen(onDraft ? 'draft' : 'job');
  };
  const copyLines = () =>
    run(async () => {
      if (!(await copyText(partNamesText(parts, docLang, b.vehicle)))) throw new AppError('err.copy');
      haptic('light');
    }, 'job.copiedLines');
  // v1.93 (v1.157, №32: from «Поставщики» to the job's «…» — it is for an AI agent, not for the shops): the car, the VIN and the parts still to
  // buy as a prompt (domain/partsPrompt.ts), with where the garage is (v1.98, note №89: the shops nearest to it).
  const copyPrompt = () =>
    run(async () => {
      const v = b.vehicle;
      const wanted = parts.filter(toBuy);
      const prompt = partsAgentPrompt(
        { make: v.make, model: v.model, year: v.year, engine: v.engine, type: v.type, color: v.color, vin: v.vin, built: builtIn(v.vin, v.make) && v.vin ? vinBuilt(v.vin) : undefined },
        (wanted.length ? wanted : parts).map((i) => ({ name: itemTitle(i, 'en'), qty: i.qty, detail: tidyDetail(i.detail), partNumber: i.partNumber })),
        { address: shortAddress(b.settings.address), map: placeLinks(b.settings.place?.point, { maps: b.settings.googleMapsUrl }).google },
      );
      if (!(await copyText(prompt))) throw new AppError('err.copy');
      haptic('light');
    }, 'job.copiedPrompt');
  // The VIN alone, one tap (v0.70, «быстрый способ копирования VIN — только VIN»): pasted into a catalogue, a chat.
  const vin = b.vehicle.vin?.trim();
  // v1.11: where it was built — only when the VIN is sure of it (domain/vin.ts `builtIn`)
  const made = builtIn(vin, b.vehicle.make);
  const copyVin = () =>
    run(async () => {
      if (!vin || !(await copyText(vin))) throw new AppError('err.copy');
      haptic('light');
    }, 'job.vinCopied');
  const copyButton = (size: number) =>
    parts.length > 0 && (
      <ActionIcon variant="light" color="gray" size={size} radius="xl" aria-label={t('job.copyLines')} onClick={() => void copyLines()} style={{ flexShrink: 0 }}>
        <IconCopy size={size > 40 ? 20 : 18} />
      </ActionIcon>
    );
  // Who does a line — unless it is the one mechanic of the job (with several on it, each line says whose it is).
  const crew = mechanicsOf(b.order);
  const onMechanic = (mid: string) =>
    void run(async () => {
      const was = crew.includes(mid);
      await toggleMechanic(oid, mid);
      // v0.99 (audit З37): taken off by a finger in passing — «Отменить».
      if (was) undoToast(t('job.mechanicOff', { name: mechanics.find((m) => m.id === mid)?.name ?? '' }), t('common.undo'), () => void toggleMechanic(oid, mid));
    });
  const whoNote = (i: OrderItem) => (i.employeeId && !(crew.length === 1 && crew[0] === i.employeeId) ? mechanics.find((m) => m.id === i.employeeId)?.name ?? '' : '');
  /** The shelf's parts for a part to find (v1.24) — while the job is open; not while lines are being picked. */
  const stockOf = (i: OrderItem): StockFit[] | undefined => (!picking && open ? inStock?.get(i.id) : undefined);
  // What a line's row asks of the screen at a tap (v1.65, `JobLine`): the latest of these, never compared.
  const openParts = () => {
    setBuyOpen(null);
    setPartsOpen({});
  };
  /** One at a time for its key: a second quick tap on a line's button, before the line is read again, does nothing. */
  const once = (key: string, fn: () => Promise<unknown>) => {
    if (doing.current.has(key)) return;
    doing.current.add(key);
    void run(async () => {
      try {
        await fn();
      } finally {
        doing.current.delete(key);
      }
    });
  };
  lineApi.current = {
    run,
    oid,
    open: (i) => (!editable ? undefined : i.approvalState === 'draft' ? setSheet({ kind: sheetKind(i), item: i }) : setAct(i)),
    // v1.126 (№144): the sum of a line with all its money in — its card, to read; the menu's «Изменить цену» goes to the prices.
    take: (i) =>
      once(`take:${i.id}`, async () => {
        const was = await takeReadyPrice(i.id);
        if (!was) {
          // (a second quick tap: the price is on the line already)
          const now = await db.items.get(i.id);
          return now && !now.unitPriceFils ? openPrice(now) : undefined;
        }
        await syncStage(oid);
        haptic('success');
        undoToast(t('job.readyTaken', { name: itemTitle(i, lang) }), t('common.undo'), () => void run(async () => (await updateItem(i.id, was), await syncStage(oid))));
      }),
    price: (i, sure) => (!sure && lineFilled(i, sheetKind(i) === 'service') ? lineApi.current.open(i) : openPrice(i)),
    qty: setQtyLine,
    pick: togglePick,
    hold: (id) => setPicked(new Set([id])),
    remove: (i) => removeLine(i),
    bin: () => setBinOpen(true),
    discount: () => setDiscountOpen(true),
    stock: takeStock,
    stockNo: noStock,
    shelf: (u) => setShelfUse(u),
    pill: (_, at) => (haptic('selection'), setPillAt(at)),
    ours: (i) => {
      haptic('light');
      // (already ours — the swipe said so, nothing is written; a contractor's price with nobody named is not ours yet, v1.154.1)
      if (!boughtOutside(i)) return;
      void run(async () => {
        const was = await setOutsource(i.id, undefined);
        undoToast(t('job.lineDo.oursDone', { name: itemTitle(i, lang) }), t('common.undo'), () => void run(() => putDoneBy(i.id, was)));
      });
    },
    give: (i) => setGiveTo(i.id),
    suppliers: (id) => openAsk(onDraft ? 'draft' : 'job', id),
    photo: (i) => {
      photoOf.current = i.id;
      linePhoto.camera();
    },
    card: (i) => setCardOf({ itemId: i.id }),
    part: (pid) => setPartsOpen({ part: pid }),
    askAgain: (i) =>
      once(`ask:${i.id}`, async () => {
        // (this device sends nothing itself: the sheet, with its other ways out)
        if (!waCan()) return openAsk('job', i.id);
        // One request a part at a time: prepared before and not sent yet — this one takes its place; among other parts there — that one is shown.
        const waits = waAsks().filter((a) => a.item.ask?.orderId === oid && a.item.ask.ask.supplierId === i.supplierId && a.item.ask.ask.items.includes(i.id));
        if (waits.some((a) => a.item.ask!.ask.items.length > 1)) return openWaAsks();
        forgetAsks(waits.map((a) => a.id));
        const r = await askSuppliers(oid, [{ supplierId: i.supplierId!, again: true }], { items: [i], sheets: [], usedFiles: [] });
        haptic('light');
        const off = [...r.noNumber, ...r.noWa];
        if (off.length) notifications.show({ color: 'orange', message: t('ask.noWaFor', { names: off.map(shortSupplier).join(', ') }) });
      }),
    grip: sortGrip,
    // v1.72 (note #53): into the archive — out of sight, so said with «Отменить»; out of it — it is back among the lines, seen.
    archive: (ids, on) =>
      void run(async () => {
        const first = b.items.find((i) => i.id === ids[0]);
        const { undo } = await withUndo(oid, () => setUnconfirmed(ids, on));
        haptic(on ? 'light' : 'success');
        if (on)
          undoToast(ids.length === 1 && first ? t('job.archive.done', { name: itemTitle(first, lang) }) : t('job.archive.doneN', { n: ids.length }), t('common.undo'), () => void run(undo));
      }),
  };
  // v1.152 (№19): the lines in parts — what is agreed, what the customer is asked about, what he has not seen. The recommendations, the
  // manager's draft and another option's tab are nobody's news: one list.
  const parted = onChosen && !onAdvice ? lineParts(lines, customerHeard(live, ask)) : [];
  // (the quote is the whole job's: on «Ждём» what waits or was not sent on another tab has its heading here too, with that tab's name — v1.154.1)
  const awayParts = multi && phase === 'wait' && onChosen && !onAdvice ? partsElsewhere(live, lines, customerHeard(live, ask)) : [];
  const partOfLine = new Map(parted.flatMap((p) => p.items.map((i) => [i.id, p.items.length] as const)));
  /** When a part comes, by the shop's words. */
  const comesText = (id: string): string | undefined => {
    const x = coming.get(id);
    return x && editable ? t('buy.coming', { who: shortSupplier(x.who), at: whenShort(x.at, nowIso()) }).replace(/ /g, NBSP) : undefined;
  };
  /** «Спросить» on a line (v1.152): the next shops, through «Проверить и отправить». */
  const askLine = (i: OrderItem) =>
    once(`ask:${i.id}`, async () => {
      // (this device sends nothing itself: the sheet, with its other ways out)
      if (!waCan()) return openAsk(onDraft ? 'draft' : 'job', i.id);
      const r = await askAbout(oid, i.id);
      haptic('light');
      if (r.notSent) notifications.show({ color: 'orange', message: t(r.asked ? 'ask.notSentTo' : 'ask.notSentAll', { names: r.notSent.map(shortSupplier).join(', ') }) });
      const off = [...r.noNumber, ...r.noWa];
      if (off.length) notifications.show({ color: 'orange', message: t('ask.noWaFor', { names: off.map(shortSupplier).join(', ') }) });
    });
  /** Work given to a contractor (v1.152, №22): agreed already — it is with him; not agreed yet — his, to be given. With «Отменить». */
  const giveLine = (supplierId: string) => {
    const i = b.items.find((x) => x.id === giveTo);
    setGiveTo(null);
    if (!i) return;
    void run(async () => {
      const held = i.outsource;
      const was = await setOutsource(i.id, { ...held, supplierId, state: held && held.state !== 'back' ? held.state : i.approvalState === 'approved' ? 'out' : 'todo' });
      haptic('success');
      undoToast(t('job.lineDo.given', { name: itemTitle(i, lang), who: shortSupplier((await db.suppliers.get(supplierId))?.name ?? '') }), t('common.undo'), () => void run(() => putDoneBy(i.id, was)));
    });
  };
  /** A line's row — among the lines, or in the group's archive (never moved by its grip there). */
  const lineRow = (i: OrderItem, aside: boolean) => (
    <JobLine
      key={i.id}
      item={i}
      picking={picking}
      selected={picking && picked.has(i.id)}
      editable={editable}
      binRestore={binRestore}
      invoiced={!!inv}
      gripOn={!aside && (partOfLine.get(i.id) ?? lines.length) > 1}
      who={whoNote(i)}
      twin={aside ? undefined : twinNote(i)}
      time={aside || !times.has(i.id) ? undefined : timeText(times.get(i.id)!, lang)}
      stock={aside ? undefined : stockOf(i)}
      ready={aside || !editable ? undefined : readyPrice(i, b.settings, waAutoOf(b.settings.waAuto).ask.prefer)?.grossFils}
      costShown={!aside && profitShown && i.kind === 'part' && !i.customerSupplied}
      rough={!aside && wantsRough(i) ? roughs?.get(i.id)?.grossFils : undefined}
      pill={aside || !editable ? 'price' : pills.wordOf(i)}
      comes={aside ? undefined : comesText(i.id)}
      doer={i.outsource?.supplierId ? doers.get(i.outsource.supplierId) : undefined}
      shelf={aside || picking ? undefined : shelfByLine.get(i.id)}
      shelfJs={shelfJs}
      card={aside || !wantsCard(i) ? undefined : (cards?.get(i.id) ?? null)}
      pc={aside ? undefined : lineWord(jp?.by.get(i.id))}
      askedAs={aside || !editable ? undefined : askedOtherwise(i, b.order.asks)?.was}
      make={b.vehicle.make}
      docLang={docLang}
      lang={lang}
      phone={phone}
      api={lineApi}
    />
  );
  const row = (i: OrderItem) => lineRow(i, false);

  // The discount once, as on the documents — however many VAT rates it is split over underneath. Before the invoice (v1.152, №19) — over
  // the total: the parts' sums above are the lines', with it they come to «Итого».
  const discountRow = (title: string, gross: number, onClick?: () => void) => (
    <ListRow
      key="discount"
      title={<span data-line="discount">{title}</span>}
      right={<Money fils={gross} c="green.7" bare={phone} />}
      onClick={onClick}
    />
  );
  const invOff = inv ? inv.lines.filter((l) => l.kind === 'discount') : [];
  const paid = paidNet(b.payments);
  // Closed without the manager taking the money, under the total: paid to the owner (neutral), or let go (orange).
  const waivedRow = b.order.waived ? (
    b.order.waived.via === 'owner' ? (
      <ListRow
        left={<IconUserDollar size={20} stroke={1.8} color="var(--mantine-color-cobalt-6)" aria-hidden />}
        title={<Text span c="dimmed" inherit>{t('job.paidOwner')}</Text>}
        right={<Money fils={b.order.waived.fils} c="dimmed" />}
      />
    ) : (
      <ListRow left={<IconCashOff size={20} stroke={1.8} color="var(--mantine-color-orange-6)" aria-hidden />} title={<Text span c="orange.7" inherit>{t('job.unpaid')}</Text>} right={<Money fils={b.order.waived.fils} c="orange.7" />} />
    )
  ) : null;
  // In a closed month (v0.69): said under the total; a tap — the month among the customer's months.
  // v1.93: locked — said over the lines, unlocked from there too (after a question).
  const lockJob = () =>
    void run(async () => {
      await lockOrder(oid);
      haptic('success');
    }, 'lock.done');
  const jobLockRow = jobLocked ? (
    <div className="job-locked" role="status" data-job-locked>
      <IconLock size={18} stroke={2} aria-hidden />
      <span className="job-locked-words">{t('lock.note')}</span>
      <Button size="compact-sm" variant="light" color="orange" radius="xl" onClick={() => setUnlockAsk(true)} data-job-unlock>
        {t('lock.unlock')}
      </Button>
    </div>
  ) : null;
  const lockRow = lockedMonth ? (
    <ListRow
      chevron
      left={<IconLock size={20} stroke={1.8} color="var(--mantine-color-gray-6)" aria-hidden />}
      title={<Text span c="dimmed" inherit data-job-month-locked>{t('job.monthLocked', { month: monthLong(lockedMonth, lang) })}</Text>}
      data-route={`/money/months?who=${b.order.customerId}&month=${lockedMonth}`} onClick={() => navigate(`/money/months?who=${b.order.customerId}&month=${lockedMonth}`)}
    />
  ) : null;
  // A signed debt, under the total: the date it is due, and its paper (the customer's signature) a tap away.
  const openDebt = b.debts.find((d) => d.status === 'open');
  // v1.136 (the audit 30/12, №12): of a customer on account — its month's term, as «Долги» says it, not the day signed on the paper.
  const debtDay = openDebt && (debtDueOf({ since: debtSince(b.order, activeInvoice(b.invoices)), dueDate: openDebt.dueDate }, b.customer) ?? openDebt.dueDate);
  const debtCalm = billingOf(b.customer) === 'month' && !overdue(debtDay, dubaiDate());
  const debtRow = openDebt ? (
    <ListRow
      left={<IconSignature size={20} stroke={1.8} color={debtCalm ? 'var(--mantine-color-gray-6)' : 'var(--mantine-color-red-6)'} aria-hidden />}
      title={<Text span c={debtCalm ? undefined : 'var(--cash-danger)'} inherit data-debt-till={debtDay}>{t('debt.open', { date: formatDate(debtDay) })}</Text>}
      onClick={() => void run(async () => openPdf(await debtPdf(openDebt.id)))}
      right={
        <Group gap={8} wrap="nowrap">
          {/* What is owed now (the invoice changed since, payments made; while it is changed — by its lines); the
              paper keeps the sum signed. */}
          <Money fils={reissue ? Math.max(0, sum.gross - paid) : due} c="var(--cash-danger)" />
          <IconFileTypePdf size={18} color="var(--mantine-color-dimmed)" aria-label={t('debt.document')} />
        </Group>
      }
    />
  ) : null;
  // What the job earns (with VAT: the total less parts as bought, work outside, expenses) — once some cost is known.
  const profit = jobProfit({ order: b.order, items: b.items, invoices: b.invoices, expenses: [], ...spending });
  // v1.126 (№145): the total, what the job costs the garage and what it earns — one block (JobSums.tsx).
  const sumActs = () =>
    canDiscount || canOwner ? (
      <>
        {canDiscount && (
          <LineAct act="discount" icon={IconDiscount} label={t('discount.all')} onClick={() => setDiscountOpen(true)}>
            {t('discount.title')}
          </LineAct>
        )}
        {canOwner && (
          <LineAct act="owner" icon={IconUserCheck} label={t('job.ownerProfit')} onClick={() => setOwnerOpen(true)}>
            {t('job.ownerProfit')}
          </LineAct>
        )}
      </>
    ) : undefined;
  const sums = (total?: SumsTotal) => (
    <JobSums
      total={total}
      profit={profit}
      // v1.117: in the net profit only what is paid — of a job not paid yet it is what will be.
      whenPaid={!b.order.waived && !b.order.imported?.history && (inv ? due : sum.gross - paid) > 0}
      shown={profitShown}
      onShow={() => setProfitShown((s) => !s)}
      actions={phone ? sumActs() : undefined}
    />
  );
  const hasAgreed = live.some((i) => i.kind !== 'discount' && i.approvalState === 'approved');
  // A booked car's lines all priced and not sent yet (v1.126, №146): they go to the customer before the car comes.
  // v1.134: the whole quote, about — only when every line without a price has a rough one (else the sum would say less than it is).
  const roughSum = (() => {
    // (options to choose between are alternatives: their sum is no one's total)
    if (optionsToChoose(b.items, b.order.quoteOptions).length) return undefined;
    const out = live.filter((i) => isToSend(i) && i.kind !== 'discount' && !i.customerSupplied && !freeLine(i) && itemAmounts(i).gross === 0);
    if (!out.length || !out.every((i) => wantsRough(i) && roughs?.has(i.id))) return undefined;
    // (a discount in per cent is taken off them too)
    const d = currentDiscount(b.items);
    const guess = out.reduce((n, i) => n + roughs!.get(i.id)!.grossFils, 0);
    return live.reduce((n, i) => n + itemAmounts(i).gross, 0) + (d && 'pctBp' in d && d.pctBp ? Math.round((guess * (10_000 - d.pctBp)) / 10_000) : guess);
  })();
  // (v1.152: said under the total — the row over the lines that said it is gone)
  const totalNote = [roughSum && t('autopilot.rough', { sum: roughText(roughSum) }), sum.vat && t('job.vatIn', { vat: formatAed(sum.vat, lang) })].filter(Boolean).join(' · ') || undefined;
  const canSendBooked = phase === 'booked' && editable && !unpriced.length && !optionsFirst && live.some((i) => i.kind !== 'discount' && isToSend(i));
  // «Клиенту · …» says the quote's total: every quote is the whole job (v1.51, the owner 05/12 — «в смете… не вся сумма»; the sum
  // of the new lines alone, v1.18.5 В9, is not what the customer gets any more).
  // The prices of the lines going that the app set itself (Е12): the AI's cost, the history's, a supplier's answer's, the labour guess.
  const byApp = (() => {
    const going = live.filter((i) => i.kind !== 'discount' && isToSend(i) && i.unitPriceFils > 0);
    const ai = going.filter((i) => i.costAi);
    // The labour charge priced by the price list (v1.66) — said so, not «by history».
    const list = going.filter((i) => !i.costAi && i.labourGuess?.basis === 'list' && i.unitPriceFils === i.labourGuess.fils);
    const history = going.filter((i) => !i.costAi && !list.includes(i) && ((i.costFrom && i.costPriceFils === i.costFrom.fils) || (i.labourGuess && i.unitPriceFils === i.labourGuess.fils)));
    const reply = going.filter((i) => !i.costAi && !history.includes(i) && !list.includes(i) && i.costBy && i.costPriceFils === i.costBy.fils);
    return { ai: ai.length, history: history.length, list: list.length, reply: reply.length, ids: [...ai, ...history, ...list, ...reply].map((i) => i.id) };
  })();
  /** The lines in question shown (v1.22.2): the first in the middle of the screen, each lit for a moment (`.line-lit`). */
  const showLines = (ids: string[]) => {
    const rows = ids.map((x) => document.querySelector(`.job-lines [data-line="${x}"]`)?.closest('.list-row')).filter((r): r is Element => !!r);
    if (!rows.length) return;
    haptic('selection');
    // In order of the screen, not of the list made: the first the eye meets.
    rows.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0].scrollIntoView({ block: 'center', behavior: 'smooth' });
    for (const r of rows) {
      r.classList.remove('line-lit');
      // (read back, so the class put again starts the glow again)
      void (r as HTMLElement).offsetWidth;
      r.classList.add('line-lit');
      window.setTimeout(() => r.classList.remove('line-lit'), 1800);
    }
  };
  // What «Готово» agrees in person on the way (v0.99, audit С16): said in its sheet.
  const toAgree = newLines(b.items).length;
  // (What «Готово» says before the invoice — its lines, the ones at 0 AED, the unconfirmed — `InvoiceConfirmBody`.)
  // v0.99 (audit С1): the options went and none is chosen yet — «Варианты отправлены», and the bar is «Вариант N · сумма»
  // (its «Клиенту · сумма» was every line, the original and the copy at once).
  const allOptions = liveOptions(b.items, b.order.quoteOptions);
  const sentOptions = phase === 'price' && !allOptions.some((o) => o.chosenAt) ? allOptions.filter((o) => o.sentAt) : [];
  const optionsSentAt = sentOptions.map((o) => o.sentAt!).sort().pop();

  // The '…' tiles keep their places: the ones every job has first (customer, car), then what this step brings,
  // and the destructive ones always last. Not here (v0.21): the mechanics — their chips on the card (a hold: their
  // task); the discount — "%" under the lines; the check-in act's photo screen — the job card is the inspection.
  const openDocs = () => setDocsOf({ customerId: b.customer.id, vehicleId: b.vehicle.id, orderId: oid });
  const backToWork = () =>
    run(async () => {
      const u = await reopenJob(oid);
      haptic('success');
      undoToast(t('job.backToWorkDone'), t('common.undo'), () => void run(() => undoLeave(u)));
    });
  // v1.108 (notes №116, №119, №123): on a phone what is about the car and the customer is on the «Машина» tab, and what is sent to
  // whom — in «＋», held: not again among these tiles. A PC, which has neither, keeps them all.
  const tiles: Tile[] = [];
  if (!phone) tiles.push({ key: 'customer', icon: IconUser, onClick: () => setCustomerOpen(true) });
  // The customer's WhatsApp chat in the app (v0.78): while the garage's WhatsApp is linked and there is a number. A phone —
  // only «＋» → «Чат» (v0.90, #71); a PC, which has no «＋» of the job, — this tile.
  const waPhone = b.customer.whatsapp || b.customer.phone;
  if (waLinked && waPhone && !phone) tiles.push({ key: 'whatsapp', icon: IconBrandWhatsapp, onClick: openChat });
  // The reports by hand (v0.79): the job to the work group, the visit to the company's own group — no prices.
  // Seen before it goes (v0.85): the report opens in «Проверить и отправить».
  const toWork = () => void run(() => sendWorkReport(oid));
  const toClientGroup = () => void run(() => sendClientReport(oid));
  if (!phone) {
    if (waLinked && waGroups?.work) tiles.push({ key: 'toWork', icon: IconUsersGroup, onClick: toWork });
    if (waLinked && b.customer.waGroup) tiles.push({ key: 'toClient', icon: IconBuildingCommunity, onClick: toClientGroup });
    tiles.push({ key: 'car', icon: IconCar, onClick: () => navigate(`/vehicles/${b.vehicle.id}`) });
    // Who brought the car: a company's job has it on its card too; a private customer's — here only.
    tiles.push({ key: 'driver', icon: IconSteeringWheel, onClick: () => setDriverOpen(true) });
    // v1.101 (note №99: «модуль документы клиента… пассинг или страховку»): the customer's documents, this car's first.
    tiles.push({ key: 'docs', icon: IconFolder, onClick: openDocs });
    // v1.103: the scanner's diagnostic of this visit — the newest; several — the list of this job's.
    if (scans?.length) tiles.push({ key: 'diag', icon: IconStethoscope, onClick: () => navigate(`/diagnostics/${scans[0]}`) });
  }
  // v1.104.1 (замечание №104: «добавить возможность обратно вставить в работу»): the car gone with money owed — in the workshop
  // again (it came back for more, or went by mistake), with «Отменить».
  if (canBackToWork(b.order) && !lockedMonth) tiles.push({ key: 'backToWork', icon: IconRestore, color: 'teal', onClick: backToWork });
  if (open && !phone) tiles.push({ key: 'scanner', icon: IconEngine, onClick: obd.pick });
  // When the car was promised: rarely needed (the user's call, v0.17.3) — a tile here; once set, its chip on the card.
  const canDue = open && phase !== 'booked';
  if (canDue && !phone) tiles.push({ key: 'due', icon: IconClock, onClick: () => setDueOpen(true) });
  // A reminder about this job, on the phone at its time (v0.74); and the job kept quiet — a car that stands for weeks
  // is not said again every hour («Сегодня» lists it all the same).
  // v1.133: the parts and the mechanic's word on them (while the garage's server keeps it).
  if (jp && (jp.by.size || askable(b.order, b.items).length)) tiles.push({ key: 'parts', icon: IconTool, color: 'orange', onClick: () => setPartsOpen({}) });
  if (open) tiles.push({ key: 'remind', icon: IconAlarm, onClick: () => setRemindOpen(true) });
  if (open) {
    const quiet = !!b.order.notifyOff;
    // v1.39 (design audit 02/12, Л2): it changes what the app will say — with «Отменить», as every such change.
    tiles.push({ key: quiet ? 'loud' : 'quiet', icon: quiet ? IconBell : IconBellOff, color: 'gray', onClick: () => void setJobQuiet(oid, !quiet).then(() => undoToast(t(quiet ? 'notify.jobLoud' : 'notify.jobQuiet'), t('common.undo'), () => void setJobQuiet(oid, quiet))) });
  }
  // The day the car came (v0.53): a job typed in later is put on the day it was.
  // A job typed in after the fact keeps its day open to a correction once it is closed too (its month not).
  const canDay = (open || !!b.order.backdated) && phase !== 'booked' && !lockedMonth && !jobLocked;
  if (open && canDay && !phone) tiles.push({ key: 'day', icon: IconCalendar, onClick: () => setDayOpen(true) });
  // v1.45 (#40, «переключил на вкладку другой группы и нажал на печать сметы или инвойса — печатаются позиции именно той группы»):
  // the invoice is the job's group's — on its tab; another group's tab prints that group's quote.
  if (inv && onChosen) tiles.push({ key: 'invoice', icon: IconFileInvoice, onClick: () => void run(async () => openPdf(await invoicePdf(inv.id))) });
  // One file for the customer (v1.36, the owner: «два отдельных заказа и инвойса… один файл»): the statement, then the invoices.
  if (inv && onChosen) tiles.push({ key: 'statement', icon: IconFileDollar, color: 'violet', onClick: () => setStatementOpen(true) });
  // (Not on the draft's tab — v1.108: nothing of it is printed.)
  else if (!onDraft && (multi ? lines.length : live.length)) tiles.push({ key: 'quote', icon: IconFileTypePdf, onClick: () => void run(async () => openPdf(await quotationPdf(oid, multi && lgChoice ? openG : undefined))) });
  if (canSendGroups) tiles.push({ key: 'groups', icon: IconSend, onClick: sendGroups });
  if (inv || hasAgreed) tiles.push({ key: 'report', icon: IconClipboardCheck, color: 'green', onClick: report });
  if (open && !inv && !reissue) tiles.push({ key: 'prepay', icon: IconCash, color: 'green', onClick: () => setPay('prepayment') });
  // Money back (v0.99, audit С35): from here — the payment sheet no longer has «Оплата · Предоплата · Возврат» on top,
  // a refund one tap away from a payment.
  // v1.39 (design audit 02/12, Л10): a refund is not destructive — the plain tile, red is «Удалить»'s.
  if (b.payments.some((p) => p.kind !== 'refund')) tiles.push({ key: 'refund', icon: IconCash, color: 'gray', onClick: () => setPay('refund') });
  // On credit and without payment are ways to settle the job: in the payment sheet ("Pay"), not here.
  if (phase === 'closed') tiles.push({ key: 'claim', icon: IconScale, color: 'orange', onClick: () => navigate(`/orders/${oid}/claim`) });
  // Each action in one place (v1.20.6, design audit 01/12, П1): «Владельцу» is under the lines while the job has parts,
  // «Изменить» under the invoice, «Отказ» beside «Согласен» on «Ждём» — not again among these tiles.
  if (!phone && live.some((i) => i.kind !== 'discount') && (inv || !parts.length)) tiles.push({ key: 'owner', icon: IconUserCheck, onClick: () => setOwnerOpen(true) });
  if (lines.some(canPick)) tiles.push({ key: 'select', icon: IconListCheck, onClick: () => setPicked(new Set()) });
  if (amendable && !inv) tiles.push({ key: 'amend', icon: IconPencil, onClick: () => setAmend({}) });
  // A copy of the job (v1.17, the owner: «разделить на два инвойса… кнопка, которая создаёт дубликат»): any job, not into a closed month.
  if (!lockedMonth) tiles.push({ key: 'copy', icon: IconCopy, color: 'cyan', onClick: () => setCopyOpen(true) });
  if (editable && (phase !== 'booked' || waiting.length > 0) && phase !== 'wait' && !reissue) tiles.push({ key: 'refuse', icon: IconUserX, color: 'gray', onClick: () => setRefuse(true) });
  if (binOf(b.order, b.items).length && !jobLocked) tiles.push({ key: 'bin', icon: IconArrowBackUp, color: 'gray', onClick: () => setBinOpen(true) });
  // v1.93: 🔒 locks the job (on a PC — in the head); «Показать клиенту» (v0.67) is a tile of its own now.
  // (The board's job, v1.125: its head has no room for the lock and the sharing either.)
  if (phone || inPanel) tiles.push(jobLocked ? { key: 'unlock', icon: IconLockOpen, color: 'orange', onClick: () => setUnlockAsk(true) } : { key: 'lock', icon: IconLock, color: 'gray', onClick: () => lockJob() });
  tiles.push({ key: 'show', icon: IconEye, color: 'gray', onClick: () => (haptic('light'), inPanel?.open(), lockForClient(b.order.id)) });
  if (phone || inPanel) tiles.push({ key: 'share', icon: IconShare2, onClick: share });
  // v1.143.5: the page is of the car's owner — not in a job of another person («Другой клиент», the car sold since): it would be sent to them.
  if (pagesOn() && b.order.customerId === b.vehicle.customerId) tiles.push({ key: 'carPage', icon: IconWorldShare, color: 'teal', onClick: () => setCarPageOpen(true) });
  // (v1.157: once in a while — after the others, over none of them on a PC)
  if (open && parts.length) tiles.push({ key: 'prompt', icon: IconRobot, color: 'gray', onClick: () => void copyPrompt() });
  if (!lockedMonth && !jobLocked) tiles.push({ key: 'remove', icon: IconTrash, color: 'red', onClick: () => setRemove(true) });

  // This job's «＋» (v0.85; v1.108, the owner's notes №116–№117): a tap adds a line — with the invoice out, once it is opened for
  // changes; held — four things and no more: to the customer (or their own group), to the work group, to the owner, the chat.
  quickActs.current = () => {
    const list: JobQuick[] = [];
    // The customer's: their group while they have one (its words carry no prices, the paper goes beside them), else by the step —
    // the invoice, the quote's reminder, the quote.
    if (waLinked && b.customer.waGroup) list.push({ key: 'toClient', icon: IconBuildingCommunity, color: 'indigo', run: toClientGroup });
    else if (inv) list.push({ key: 'invoice', icon: IconSend, color: 'cobalt', run: sendInvoice });
    else if (canSendGroups) list.push({ key: 'groups', icon: IconSend, color: 'cobalt', run: sendGroups });
    // (v1.152, №19: something new is not in the quote he has — the new quote goes, not a call for a «yes» to the old sum)
    else if (phase === 'wait' && toAgree > 0) {
      if (!unpriced.length) list.push({ key: 'estimate', icon: IconSend, color: 'cobalt', run: toClient });
    } else if (phase === 'wait' && quoteToRemind(b.items, b.versions)) list.push({ key: 'remind', icon: IconSend, color: 'cobalt', run: remind });
    else if ((phase === 'price' || canSendBooked) && !unpriced.length && live.length) list.push({ key: 'estimate', icon: IconSend, color: 'cobalt', run: toClient });
    if (waLinked && waGroups?.work) list.push({ key: 'toWork', icon: IconUsersGroup, color: 'teal', run: toWork });
    if (live.some((i) => i.kind !== 'discount')) list.push({ key: 'owner', icon: IconUserCheck, color: 'grape', run: () => setOwnerOpen(true) });
    if (waPhone) list.push({ key: 'whatsapp', icon: IconBrandWhatsapp, color: 'green', run: openChat });
    const add = editable ? () => openQuick('auto') : inv && amendable ? () => setAmend({ then: () => setQuick('auto') }) : undefined;
    return { list, add };
  };

  // «Дублировать» (v1.17): the copy opened at once; «Отменить» — it goes, back to this job.
  const makeCopy = (itemIds: string[]) =>
    run(async () => {
      const c = await duplicateJob(oid, itemIds);
      haptic('success');
      setCopyOpen(false);
      // (Beside the board's list, v1.125, the copy takes the job's place there.)
      if (inPanel) inPanel.choose(c.id);
      else navigate(`/orders/${c.id}`);
      undoToast(t('jobCopy.made', { n: c.number }), t('common.undo'), () =>
        void run(async () => {
          await undoDuplicate(c.id);
          if (inPanel) inPanel.choose(oid);
          else if (stackBack) stackBack(`/orders/${oid}`);
          else navigate(`/orders/${oid}`, { replace: true });
        }),
      );
    });

  // «Согласен» (v0.99, audit З10 / С12): the customer's yes in person, with «Отменить» — a thumb that missed «Клиенту»
  // sent the job «В работу» for good. Undo: the job as it was before the tap (v1.154.1, services/jobUndo.ts).
  const agreeAll = () =>
    run(async () => {
      const ids = live.filter((i) => i.kind !== 'discount' && (isToSend(i) || isAwaitingClient(i))).map((i) => i.id);
      // The lines that went to the customer are agreed the way they went (WhatsApp, a call — `answer`), only those never sent
      // «in person»: the toast says «лично» only then (v1.18.5, stress audit В8).
      const sentToo = live.some((i) => i.kind !== 'discount' && isAwaitingClient(i));
      const { undo } = await withUndo(oid, () => approveAll(oid));
      haptic('success');
      undoToast(t(sentToo ? 'job.answeredN' : 'job.agreedN', { n: ids.length }), t('common.undo'), () => void run(undo));
    });
  // The customer's «yes» to the quote that went (the audit of 30/11, В1): only the lines they saw — those waiting. «Согласен»
  // was `approveAll`: lines added after the quote went (even with no price — at 0 AED into the invoice) were agreed «in person»
  // too, and nothing on «Ждём» said they were never sent. Those stay drafts — «Не отправлены клиенту · Отправить».
  const agreeWaiting = () =>
    run(async () => {
      // (the discount goes with its quote's lines, there and back (v1.154.1); one left waiting alone by an older version — answered itself)
      const asked = live.filter(isAwaitingClient);
      const ids = (asked.some((i) => i.kind !== 'discount') ? asked.filter((i) => i.kind !== 'discount') : asked).map((i) => i.id);
      const { undo } = await withUndo(oid, () => answerLines(ids, 'approve'));
      haptic('success');
      undoToast(t('job.answeredN', { n: ids.length }), t('common.undo'), () => void run(undo));
    });
  // «Выдать» (v0.99, audit С38): back on the board, «Выдана · Отменить» — the closed job no longer stays on screen with
  // a big «Возобновить» where «Выдать» was.
  const handOver = () =>
    run(async () => {
      await changeStage(oid, 'closed');
      haptic('success');
      celebrate(t('job.handedOver'));
      const car = [b.vehicle.make, b.vehicle.model].filter(Boolean).join(' ') || t('payment.jobNo', { n: b.order.number });
      undoToast(t('job.handedOverN', { car }), t('common.undo'), () => void run(() => reopenJob(oid)));
      if (stackBack) stackBack('/');
      else navigate('/');
    });

  // The customer's choice, told in person or read in WhatsApp: that option's lines, agreed — with «Отменить».
  const pickOption = (o: QuoteOption, name: string) =>
    run(async () => {
      const { undo } = await withUndo(oid, async () => {
        await chooseQuoteOption(oid, o.id);
        await approveAll(oid);
      });
      haptic('success');
      undoToast(t('job.optionAgreed', { name }), t('common.undo'), () => void run(undo));
    });

  let bar: ReactNode = null;
  if (phase === 'booked')
    bar = (
      <Group gap={10} wrap="nowrap">
        {/* v1.126 (№146): its quote goes before the car comes — round, beside (v1.139: a request's too — its row has no button of its own). */}
        {canSendBooked && (
          <ActionIcon variant="default" size={48} radius="xl" loading={busy} onClick={toClient} aria-label={t('job.toClient')} title={t('job.toClient')} className="bar-round" data-to-client>
            <IconSend size={20} />
          </ActionIcon>
        )}
        {/* …and his «yes» before the car comes: the work is agreed, the job stays booked. */}
        {waiting.length > 0 && editable && (canSendBooked ? (
          <ActionIcon variant="light" color="green" size={48} radius="xl" loading={busy} onClick={agreeWaiting} aria-label={t('job.agreed')} title={t('job.agreed')} className="bar-round" data-agree-waiting>
            <IconCheck size={22} stroke={2.4} />
          </ActionIcon>
        ) : (
          <Button color="green" loading={busy} leftSection={phone ? undefined : <IconCheck size={18} />} onClick={agreeWaiting} px="sm" style={{ flex: 1 }} data-agree-waiting>
            {t('job.agreed')}
          </Button>
        ))}
        <Button variant={waiting.length > 0 && editable && !canSendBooked ? 'default' : undefined} loading={busy} px="sm" onClick={() => run(() => carArrived(oid))} style={{ flex: 1 }} data-arrived>
          {t('job.arrived')}
        </Button>
      </Group>
    );
  else if (sentOptions.length)
    bar = (
      <Group gap={8} wrap="wrap" data-options-bar>
        {sentOptions.slice(0, 3).map((o, k) => {
          const name = optionName(o, allOptions.indexOf(o) + 1, lang);
          return (
            <Button key={o.id} color="green" variant={k === 0 ? 'filled' : 'light'} loading={busy} onClick={() => void pickOption(o, name)} className="opt-btn" style={{ flex: '1 1 0', minWidth: 0 }} data-pick-option={o.id}>
              {/* Two lines (its name, its sum): «Вариант 2 · 157,50» did not fit beside another and «＋». */}
              <span className="opt-btn-name">{name}</span>
              <span className="opt-btn-sum tnum">{formatAed(optionGross(b.items, o), lang, false)}</span>
            </Button>
          );
        })}
      </Group>
    );
  else if (phase === 'price')
    bar = (
      <Group gap={10} wrap="nowrap">
        {optionsFirst ? null : hasAgreed && amending ? (
          // v1.107: the invoice open for changes — saving it is the main thing here; the new line to the customer first — round, beside.
          unpriced.length > 0 ? null : (
            <ActionIcon variant="default" size={48} radius="xl" loading={busy} onClick={toClient} aria-label={t('job.toClient')} title={t('job.toClient')} className="bar-round" data-to-client>
              <IconSend size={20} />
            </ActionIcon>
          )
        ) : hasAgreed ? (
          // v0.99 (audit С16): a line added while the work went on — «Готово» agrees it in person and makes the invoice.
          <Button variant="default" c="green.7" loading={busy} disabled={unpriced.length > 0} leftSection={<IconChecks size={18} />} onClick={askFinish} style={{ flex: '0 0 auto' }} data-done-now>
            {t('job.done')}
          </Button>
        ) : unpriced.length > 0 ? null : (
          // Not while a part has no price (v1.06.1, the audit of 29/11: a grey button that could not be tapped squeezed «Цена · 2»
          // under «＋»): the price first, then the customer. v1.06.2 (the design audit: «Send · 409.50» squeezed to «nd · 409.5»):
          // a round ✓ — its name for the finger that holds it and for screen readers; the main button whole.
          agreeArmed ? (
            <Button color="green" loading={busy} leftSection={<IconCheck size={18} />} onClick={() => (setAgreeArmed(false), agreeAll())} style={{ flex: 1 }} data-agreed-in-person-sure>
              {t('job.agreedInPersonN', { n: live.filter((i) => i.kind !== 'discount' && (isToSend(i) || isAwaitingClient(i))).length })}
            </Button>
          ) : (
            <ActionIcon variant="default" size={48} radius="xl" loading={busy} onClick={() => (haptic('selection'), setAgreeArmed(true))} aria-label={t('job.agreedInPerson')} title={t('job.agreedInPerson')} className="bar-round" data-agreed-in-person>
              <IconCheck size={22} stroke={2.4} />
            </ActionIcon>
          )
        )}
        {agreeArmed ? null : unpriced.length > 0 ? (
          <Button color="orange" loading={busy} disabled={!editable} leftSection={<IconTag size={18} />} onClick={() => toPrice(unpriced[0])} style={{ flex: 1 }} data-price-missing>
            {t('job.priceMissing', { n: unpriced.length })}
          </Button>
        ) : amending && hasAgreed && !optionsFirst ? (
          <Button color="green" loading={busy} leftSection={<IconChecks size={18} />} onClick={askFinish} style={{ flex: 1, minWidth: 0 }} data-done-now>
            {t('common.save')} · {formatAed(sum.gross)}
          </Button>
        ) : (
          // (v1.118: beside «Готово» on a phone — no icon and no «AED»: «Клиенту · 1,690.50 A» was cut)
          <Button loading={busy} leftSection={phone && hasAgreed ? undefined : <IconSend size={18} />} onClick={toClient} style={{ flex: 1, minWidth: 0 }} data-to-client>
            {optionsFirst ? t('qo.toClientN', { n: toChoose.length }) : `${t('job.toClient')} · ${formatAed(sum.gross, lang, !(phone && hasAgreed))}`}
          </Button>
        )}
      </Group>
    );
  else if (phase === 'wait')
    bar = (
      <Group gap={10} wrap="nowrap">
        {/* v0.99 (audit С9): the same «Отказ» as «…» → «Отказ», asked first — one tap here wrote the customer's no for
            good and left the job on «Смотрим» with no main button. */}
        {/* v1.39 (design audit 02/12, З3): grey like the PC's — a white capsule with a shadow beside the green «Согласен» was a third look. */}
        <Button variant="light" color="gray" c="red" loading={busy} onClick={() => setRefuse(true)} style={{ flex: '0 0 auto' }}>
          {t('job.refused')}
        </Button>
        <Button color="green" loading={busy} leftSection={<IconCheck size={18} />} onClick={agreeWaiting} style={{ flex: 1 }} data-agree-waiting>
          {t('job.agreed')}
        </Button>
      </Group>
    );
  else if (phase === 'work')
    bar = (
      <Button fullWidth color="green" loading={busy} leftSection={<IconChecks size={20} />} onClick={askFinish} data-done>
        {t(amending ? 'common.save' : 'job.done')} · {formatAed(sum.gross)}
      </Button>
    );
  else if (reissue)
    // Gone on credit, the invoice changed: the new one — the debt is then what it leaves.
    bar = (
      <Button fullWidth color="green" loading={busy} disabled={unpriced.length > 0 || !lines.length} leftSection={<IconChecks size={20} />} onClick={askFinish} data-done>
        {t(amending ? 'common.save' : 'job.done')} · {formatAed(sum.gross)}
      </Button>
    );
  else if (phase === 'pay' && openDebt)
    // A debt signed before the car left (an older job): it can go with it now.
    bar = (
      <Group gap={10} wrap="nowrap">
        <Button variant="default" leftSection={<IconCash size={18} />} onClick={() => setPay('payment')} style={{ flex: '0 0 auto' }}>
          {t('job.pay')}
        </Button>
        <Button color="teal" loading={busy} leftSection={<IconKey size={20} />} onClick={() =>
            run(async () => {
              const u = await leaveOnDebt(oid);
              haptic('success');
              // «Отменить» (v1.18.9, stress audit И2): the car back, the debt as it was.
              undoToast(t('debt.saved'), t('common.undo'), () => void undoLeave(u));
            })
          }
          style={{ flex: 1 }}
        >
          {t('debt.give')}
        </Button>
      </Group>
    );
  else if (phase === 'pay' || phase === 'debt')
    bar = (
      // Money coming in: green with cash, as the book shows money in and the step "pay" is coloured.
      <Button fullWidth color="green" leftSection={<IconCash size={20} />} onClick={() => setPay('payment')}>
        {t('job.pay')} · {formatAed(due)}
      </Button>
    );
  else if (phase === 'out')
    bar = (
      // The keys go back: the step's own mint and its key, as its pill on the board.
      <Button
        fullWidth
        color="teal"
        loading={busy}
        leftSection={<IconKey size={20} />}
        onClick={handOver}
        disabled={outFresh}
        data-hand-over
      >
        {t('job.handOver')}
      </Button>
    );
  else if (canReopen(b.order) && !lockedMonth)
    // Closed or cancelled: back on the board in one tap (the car came back, closed by mistake).
    bar = (
      <Button fullWidth variant="default" loading={busy} leftSection={<IconRestore size={20} />} onClick={() => run(async () => (await reopenJob(oid), haptic('success')), 'job.reopened')}>
        {t('job.reopen')}
      </Button>
    );

  // v1.45 (#40): the customer chose this group — its lines the job's. Nothing he was told of in the group that was: at once, with
  // «Отменить»; else asked first (those lines become drafts again).
  const chooseGroup = (g: string) =>
    run(async () => {
      const name = groupLabel(g);
      const r = await chooseLineGroup(oid, g);
      setChooseAsk(null);
      setGroupSheet(null);
      haptic('success');
      if (r.told) notifications.show({ color: 'green', message: t('lg.chosenToast', { name }) });
      else undoToast(t('lg.chosenToast', { name }), t('common.undo'), () => void run(() => chooseLineGroup(oid, r.from)));
    });
  const askChoose = (g: string) => {
    const s = switchOf(b.order, b.items);
    if (s.back.length + s.revise.length) setChooseAsk(g);
    else void chooseGroup(g);
  };
  const printGroup = (g: string) => run(async () => openPdf(await quotationPdf(oid, g)));
  // v1.56: what the groups are (the group's sheet) — with «Отменить».
  const groupsAre = (are: 'parts' | 'choice') =>
    run(async () => {
      const was = await setGroupsAre(oid, are);
      haptic('success');
      undoToast(t('lg.areToast', { what: t(are === 'choice' ? 'lg.choice' : 'lg.parts') }), t('common.undo'), () => void run(() => setGroupsAre(oid, was)));
    });
  const dropGroup = (g: string) =>
    run(async () => {
      const name = groupLabel(g);
      const gone = await removeLineGroup(oid, g);
      setGroupSheet(null);
      if (openG === g) pickGroup(lgOn);
      haptic('light');
      undoToast(t('lg.removed', { name }), t('common.undo'), () => void run(() => restoreLineGroup(gone)));
    });
  // v1.108 (№122): the draft into the job, with «Отменить» — from now its lines count.
  const draftIn = () =>
    run(async () => {
      const moved = await draftToJob(oid);
      if (!moved) return;
      setGroupSheet(null);
      pickGroup(moved.to);
      haptic('success');
      undoToast(t('lg.draftMoved', { n: moved.were.lines.length }), t('common.undo'), () => void run(() => draftBack(moved)));
    });
  // Another group's tab, lines still changeable: its PDF and «Выбрать · сумма» (the job's own steps act on the job's group).
  if (onDraft && editable)
    bar = lines.length ? (
      <Button size="lg" fullWidth loading={busy} leftSection={<IconArrowRight size={20} />} onClick={() => void draftIn()} data-draft-in-bar>
        {t('lg.draftInSum', { n: lines.length, sum: formatAed(draftGross(b.order, b.items), lang) })}
      </Button>
    ) : null;
  else if (multi && !onChosen && editable)
    bar = (
      <Group gap={10} wrap="nowrap">
        <ActionIcon variant="default" size={48} radius="xl" className="bar-round" aria-label={t('lg.pdf')} title={t('lg.pdf')} loading={busy} disabled={!lines.length} onClick={() => void printGroup(openG)} data-group-pdf-bar>
          <IconFileTypePdf size={22} stroke={1.9} />
        </ActionIcon>
        <Button loading={busy} disabled={!lines.length} leftSection={<IconCheck size={18} />} onClick={() => askChoose(openG)} style={{ flex: 1, minWidth: 0 }} data-group-choose-bar>
          {t('lg.chooseN', { sum: formatAed(groupGross(b.order, b.items, openG)) })}
        </Button>
      </Group>
    );

  // Picking lines: the bar becomes Cancel · All · Delete N. Drafts go at once (with Undo); lines the
  // customer was told are confirmed first — they stay in the history as cancelled.
  const pickedLines = picked ? lines.filter((i) => picked.has(i.id) && canPick(i)) : [];
  const allPicked = pickedLines.length > 0 && pickedLines.length === lines.filter(canPick).length;
  // The picked parts (v0.29): one supplier for them, where they stand — all at once.
  const pickedParts = pickedLines.filter((i) => i.kind === 'part' && !i.customerSupplied);
  // The picked drafts (v0.88; v1.72 — note #53): into the group's archive, with «Отменить».
  const pickedDrafts = pickedLines.filter((i) => i.approvalState === 'draft' && !isAside(i));
  const archivePicked = () => {
    setPicked(null);
    lineApi.current.archive(pickedDrafts.map((i) => i.id), true);
  };
  const removePicked = () =>
    run(async () => {
      const { done: removed, undo } = await withUndo(oid, () => removeLines(pickedLines.map((i) => i.id)));
      setPicked(null);
      setConfirmPicked(false);
      haptic('light');
      if (removed.length && removed.length === pickedLines.length) undoToast(t('item.removedN', { n: removed.length }), t('common.undo'), () => void run(undo));
      return true;
    });
  if (picking)
    bar = (
      <Group gap={10} wrap="nowrap">
        {/* v1.45: on a phone a round «×» — beside «Все», the parts', «В группу», «?» and «Удалить» the word did not fit an iPhone 12. */}
        {phone ? (
          <ActionIcon size={44} radius="xl" variant="default" aria-label={t('common.cancel')} title={t('common.cancel')} onClick={() => setPicked(null)} style={{ flex: '0 0 auto' }} data-pick-cancel>
            <IconX size={21} stroke={2} />
          </ActionIcon>
        ) : (
          <Button variant="default" onClick={() => setPicked(null)} style={{ flex: '0 0 auto' }}>
            {t('common.cancel')}
          </Button>
        )}
        <Button variant="default" onClick={() => setPicked(allPicked ? new Set() : new Set(lines.filter(canPick).map((i) => i.id)))} style={{ flex: '0 0 auto' }}>
          {allPicked ? t('job.pickNone') : t('job.pickAll')}
        </Button>
        {pickedParts.length > 0 && (
          <ActionIcon size={44} radius="xl" variant="default" aria-label={t('job.setParts')} onClick={() => setBatch(pickedParts)} style={{ flex: '0 0 auto' }}>
            <IconTruckDelivery size={21} stroke={1.9} />
          </ActionIcon>
        )}
        {/* v1.45 (#40): the picked lines to another group — moved or copied. */}
        {pickedLines.length > 0 && (
          <ActionIcon size={44} radius="xl" variant="default" aria-label={t('lg.toGroup')} title={t('lg.toGroup')} onClick={() => setMoveOpen(true)} style={{ flex: '0 0 auto' }} data-pick-group>
            <IconStack2 size={21} stroke={1.9} />
          </ActionIcon>
        )}
        {pickedDrafts.length > 0 && onChosen && (
          <ActionIcon size={44} radius="xl" variant="default" aria-label={t('job.archive.put')} title={t('job.archive.put')} onClick={archivePicked} style={{ flex: '0 0 auto' }} data-pick-archive>
            <IconArchive size={21} stroke={1.9} />
          </ActionIcon>
        )}
        <Button
          color="red"
          loading={busy}
          disabled={!pickedLines.length}
          leftSection={<IconTrash size={18} />}
          onClick={() => (pickedLines.some((i) => i.approvalState !== 'draft') ? setConfirmPicked(true) : void removePicked())}
          aria-label={t('job.removeN', { n: pickedLines.length })}
          style={{ flex: 1 }}
        >
          {/* Beside the parts' two buttons (v0.53) the words did not fit a phone: its symbol and the number. */}
          {/* Nothing picked — «Удалить», not «Удалить · 0» (Л19). */}
          {/* v1.45: with «В группу» beside it — always, once a line is picked. */}
          {pickedLines.length > 0 && phone ? pickedLines.length : pickedLines.length ? t('job.removeN', { n: pickedLines.length }) : t('job.more.remove')}
        </Button>
      </Group>
    );

  // The car and its customer on a PC (v0.41): in the column beside the lines. A phone has them in the job's head (JobHead.tsx) and on
  // the «Машина» tab (CarTab.tsx) — v1.108, notes №119–№120.
  // design/calm (the owner's calibration «Машина на заказе: строка с фото», 01/12/2026): the car as the board shows it — an
  // 88×60 photo (a tap — the camera or the photo, a hold — the phone's photos, as the band across the card did), whose, the
  // plate and their number, the job's place — not a band of photo across the card. Folded (above) it is this row alone.
  const who = (c.type === 'company' && c.companyName ? c.companyName : c.name) || '';
  const carRow = (
    <div className="job-car-row" data-car-row>
      <CarCover order={b.order} make={b.vehicle.make} model={b.vehicle.model} hideEmpty={!open} thumb />
      <div className="job-car-row-body">
        {who || c.phone ? (
          <UnstyledButton className="job-line job-car-row-name" onClick={() => setCustomerOpen(true)}>
            {/* v1.39 (design audit 02/12, С7/П1): two lines — beside the round buttons one cut the name to «Ahmed Al…», on a PC «Анна…». */}
            <Text fz={16} fw={600} lh={1.25} lineClamp={2}>
              {who || formatPhone(c.phone)}
            </Text>
          </UnstyledButton>
        ) : open ? (
          // The owner, 02/12: «очень не нравится, как расположена кнопка добавления клиента» — a grey capsule over the plate. The
          // first line of the row instead, where the name will be: plain words, the whole line to tap.
          <UnstyledButton className="job-line job-car-row-name job-car-row-add" onClick={() => setCustomerOpen(true)} data-add-client>
            <IconUserPlus size={18} stroke={2} aria-hidden />
            <span>{t('job.addClient')}</span>
          </UnstyledButton>
        ) : null}
        <div className="job-car-row-sub">
          {hasPlate(b.vehicle.plate) ? (
            <PlateText plate={b.vehicle.plate} size="xs" />
          ) : (
            <NoPlateButton order={b.order} onType={() => setPlateEdit(true)} />
          )}
        </div>
      </div>
      {c.phone && (
        <Group gap={8} wrap="nowrap" style={{ flexShrink: 0 }}>
          {/* The garage's WhatsApp linked: the chat only from «＋» (v0.90, #71); without it — WhatsApp itself, as before. */}
          {!waLinked && (
            <ActionIcon component="a" href={whatsappUrl(c.whatsapp || c.phone, '')} target="_blank" rel="noopener" variant="light" color="gray" size={40} radius="xl" aria-label="WhatsApp" className="job-car-call">
              <IconBrandWhatsapp size={21} />
            </ActionIcon>
          )}
          {/* v1.39 (design audit 02/12, С3): grey round buttons, as the header's — not two green ones beside the name. */}
          <ActionIcon component="a" href={`tel:${c.phone}`} variant="light" color="gray" size={40} radius="xl" aria-label={t('customer.call')} className="job-car-call">
            <IconPhone size={20} />
          </ActionIcon>
        </Group>
      )}
    </div>
  );
  // v1.52: the job's one status — what we wait for, from whom, since when; a tap — «Стоит» (features/board/PlaceSheet.tsx).
  // v1.70 (PC audit З1): on a PC — a line of its own under the row (beside the name it was cut: «Сказать цену ·»).
  const carStatus = (
    <div key={phase} className="pop-in job-car-status" data-job-car-status data-still={still || undefined}>
      <JobStatusPill b={b} />
    </div>
  );
  const carFacts = phone ? null : (
    <>
      <DriverLine driver={b.order.driver} company={c.type === 'company'} open={open} onOpen={() => setDriverOpen(true)} />
      {(open || !!b.order.complaint) && (
        <UnstyledButton className="job-line job-complaint" mt="sm" onClick={open ? () => setComplaintOpen(true) : undefined} aria-label={t('job.complaint')} data-said={!!b.order.complaint || undefined}>
          <IconMessage2 size={18} stroke={1.8} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden />
          <Text size="sm" c={b.order.complaint ? undefined : 'dimmed'} lineClamp={3}>
            {b.order.complaint || t('job.complaint')}
          </Text>
        </UnstyledButton>
      )}
      <PrevVisit order={b.order} settings={b.settings} lang={docLang} />
      {/* v1.75: the car's battery under warranty from an earlier visit — found at once when the car is back */}
      <CarWarrantyRow vehicleId={b.vehicle.id} orderId={b.order.id} onOpen={(cid) => setCardOf({ id: cid })} />
      {/* Audit 27/11: what the customer said no to on an earlier visit — a tap puts it on this job. */}
      {addable && <DeclinedBefore orderId={b.order.id} order={b.order} group={multi ? openG : undefined} onJob={b.items.flatMap((i) => [i.titleEn, i.titleRu].filter((x): x is string => !!x))} lang={docLang} />}
      <ObdLine orderId={b.order.id} scans={b.order.obdScans ?? []} open={open} />
      {/* One flow of chips: when the car was promised, the car's own papers (VIN, Mulkiya, Job card, the mileage),
          who does the job (one or several — each chip on or off by itself), its suppliers: beside the lines they wrap. */}
      {/* design/calm (the owner's calibration): the car's papers — VIN, Mulkiya, Job card, the mileage (v0.44: the odometer's
          photo, read on the phone) — rows as in the iPhone's Settings, not chips; a tap and a hold do what the chips did. */}
      <div className="job-papers">
        {inPanel ? (
          // (Beside the board's list, v1.125, the head has no line for the VIN: it is in its row, the copy one tap away as before.)
          <div className="jp-vin" data-vin={!!vin || undefined}>
            <VinTile vehicleId={b.vehicle.id} vin={b.vehicle.vin} year={b.vehicle.year} hideEmpty={!open} full />
            {vin && (
              <ActionIcon variant="subtle" color="gray" size={24} radius="md" className="jp-vin-copy" aria-label={t('job.copyVin')} onClick={() => void copyVin()} data-vin-copy>
                <IconCopy size={15} stroke={2} />
              </ActionIcon>
            )}
            {made && (
              <span className="vin-made" data-vin-made={made}>
                {t('made.line', { country: t(`country.${made}`) })}
              </span>
            )}
          </div>
        ) : (
          <VinTile vehicleId={b.vehicle.id} vin={b.vehicle.vin} year={b.vehicle.year} hideEmpty={!open} />
        )}
        <MulkiyaTile vehicleId={b.vehicle.id} hideEmpty={!open} />
        <JobCardChip orderId={oid} open={open} />
        <OdometerChip order={b.order} open={open} />
      </div>
      <div className="chip-row wrap job-foot" aria-label={t('order.mechanic')}>
        <JobDayChip job={b} fixed={!!lockedMonth} />
        {open && phase !== 'booked' && <DueChip order={b.order} lang={lang} />}
        {open &&
          mechanics.map((m) => (
            <MechanicChip
              key={m.id}
              name={m.name}
              on={crew.includes(m.id)}
              onToggle={() => onMechanic(m.id)}
              onTask={() => setMechanicOpen(true)}
            />
          ))}
      </div>
    </>
  );
  const carCard =
    phone || inPanel ? null : (
      <Box className="surface job-car-card" px="md" pt={0} pb="md" mb="lg">
        {carRow}
        {carStatus}
        <PhaseTrack phase={phase} />
        {carFacts}
      </Box>
    );

  // v1.45 (#40): the groups' tabs over the lines — once the job has lines to group (or two groups); not beside the options of before.
  const groupsShown = !toChoose.length && !sentOptions.length && (multi || (editable && lines.length + archived.length > 0));
  // v1.72 (the owner's note #53): the group's archive under its tabs — «Архив · N», folded; unfolded, its lines (a tap — the line's
  // card, a swipe or the mouse — «Вернуть»). Not while lines are picked (they are the lines', not the archive's).
  const archiveRow =
    archived.length > 0 && !picking ? (
      <div className="line-archive" data-line-archive={archived.length}>
        <Button
          variant="subtle"
          color="gray"
          size="compact-md"
          className="line-archive-head"
          leftSection={<IconArchive size={17} stroke={1.8} aria-hidden />}
          rightSection={<IconChevronDown size={15} stroke={2.2} className="line-archive-chev" aria-hidden />}
          aria-expanded={archiveOpen}
          data-open={archiveOpen || undefined}
          onClick={() => (haptic('selection'), setArchiveAt(archiveOpen ? null : openG))}
          data-line-archive-toggle
        >
          {t('job.archive.titleN', { n: archived.length })}
        </Button>
        <Fold open={archiveOpen}>
          <List animate className="job-lines job-lines-archive">
            {archived.map((i) => lineRow(i, true))}
          </List>
        </Fold>
      </div>
    ) : null;
  const agreedPart = parted.find((p) => p.key === 'agreed');
  const buyInPart = editable && !!agreedPart && (!!buying || agreedPart.items.some(toBuy));
  const buyAlone = editable && (onChosen || onDraft) && !onAdvice && !!buying && !buyInPart;
  const buyOnHead = buyInPart || buyAlone;
  // v1.158 (the owner's №41: «По своим местам» — no row of tiles under the lines on a phone): the suppliers and the order stand by the lines'
  // tabs (LineActs.tsx), the discount and the profit for the owner — in the card of the total they are about.
  const canAsk = editable && (onChosen || onDraft) && parts.length > 0;
  // (one thing in one place, v1.152: «Закупка» on the lines' heading, a discount given — its row over the total)
  const buyList = onDraft ? draftParts : parts;
  const canBuy = editable && !buyOnHead && ((onChosen && !onAdvice) || onDraft) && buyList.some(toBuy);
  // (a customer who is asked has agreed to none of what is to be bought: pale — it opens, and says what is missing)
  const unagreed = ask && !buyList.some((i) => toBuy(i) && i.approvalState === 'approved') && !onDraft;
  const answers = canAsk ? answersOf(askedHere, (onDraft ? draftParts : live.filter((i) => i.kind === 'part')).filter(notBought).map((i) => i.id), b.items, b.order.asks ?? []) : undefined;
  const openAskHere = () => openAsk(onDraft ? 'draft' : 'job');
  const lineActs = phone && (canAsk || canBuy) ? <LineActs onAsk={canAsk ? openAskHere : undefined} answers={answers} onBuy={canBuy ? openBuy : undefined} unagreed={unagreed} /> : undefined;
  const canDiscount = editable && onChosen && !onAdvice && lines.length > 0 && !discounts.length;
  const canOwner = editable && onChosen && !onAdvice && parts.length > 0;
  const groupsRow = groupsShown ? (
    <GroupTabs
      b={b}
      open={openG}
      onOpen={pickGroup}
      onEdit={(g) => (haptic('selection'), setGroupSheet(g))}
      onSendAll={canSendGroups ? sendGroups : undefined}
      acts={lineActs}
    />
  ) : lineActs ? (
    // (options to choose between: no tabs over them, the signs stand alone)
    <div className="lg-row">{lineActs}</div>
  ) : null;

  // The tabs and what they show: the job (its lines, money, next step), a phone's car and its customer (v1.108), its history — what
  // happened, and the notes (v1.35), its expenses.
  const tabsRow = (
    <>
    <div ref={tabsMark} aria-hidden />
    <div ref={tabsBar} className="job-tabs">
      <ScrollTabs
        value={tab}
        onChange={pickTab}
        mb="0"
        segmented
        items={[
          { value: 'main', label: t('job.tab.main') },
          ...(phone ? [{ value: 'car', label: t('job.tab.car'), dot: carLook ? t('job.tab.look') : undefined }] : []),
          { value: 'notes', label: t('job.tab.notes') },
          { value: 'expenses', label: t('job.tab.expenses') },
        ]}
      />
    </div>
    </>
  );
  const amendBar =
    inv && amendable ? (
    // Something forgotten or to change after the invoice: the same tiles, the invoice itself is opened (v1.107). "%" — a
    // discount on the invoice out, while money is due.
    <AddBar onAdd={(kind) => setAmend({ then: () => setQuick(kind) })}>
      {due > 0 && <AddExtra act="discount" icon={IconDiscount} label={t('discount.all')} word={t('discount.title')} onClick={() => setDiscountOpen(true)} />}
      <AddExtra act="amend" icon={IconPencil} label={t('job.amend')} word={t('job.amend')} onClick={() => setAmend({})} />
    </AddBar>
    ) : null;
  // v1.152 (the owner's №19: «По частям»): a heading over each part of the lines — what it is, how many, how much, its one step. It says
  // what the state rows under the lines said («Смета отправлена · 5 д», «Не отправлены клиенту · 2», «Закупка»).
  const buyNote = buying && (
    <span className="part-head-note" data-buy-state-row={buying.state} data-tone={buying.state === 'asked' ? 'orange' : buying.state === 'ok' ? 'green' : undefined}>
      {[t(`buyOk.state.${buying.state}`), buying.at && whenShort(buying.at, nowIso()).replace(' ', NBSP)].filter(Boolean).join(' · ')}
    </span>
  );
  const partFacts = (p: LinePart, since?: string) => [t('job.split.lines', { count: p.items.length }), p.gross > 0 && formatAed(p.gross, lang, false), since && shortDuration(hoursBetween(since), lang)];
  // The options or the groups went and none is chosen yet: the whole list waits for him — since when, how many.
  const awaited = !onChosen || !lines.length ? undefined : optionsSentAt ? { n: t('job.split.options', { count: sentOptions.length }), at: optionsSentAt } : groupsWait.length && b.order.groupsSent ? { n: t('job.split.groups', { count: groupsWait.length }), at: b.order.groupsSent.at } : undefined;
  type Head = { key: string; name: string; tone: PartTone; items: OrderItem[]; facts: (string | false | undefined)[]; note?: ReactNode; action?: Parameters<typeof PartHead>[0]['action'] };
  const partHead = (p: LinePart): Head => {
    const base = { key: p.key, name: t(`job.split.${p.key}`), items: p.items };
    if (p.key === 'agreed') return { ...base, tone: 'green', facts: partFacts(p), note: buyInPart ? buyNote : undefined, action: buyInPart ? { label: t('buyOk.buying'), onClick: openBuy, 'data-act': 'buy' } : undefined };
    if (p.key === 'waiting') {
      const since = b.versions.filter((v) => p.items.some((i) => i.lastVersionId === v.id)).map((v) => v.sentAt).sort()[0];
      // «Напомнить» — only while he has it all: with something new it called him to agree to the old sum.
      return { ...base, tone: 'orange', facts: partFacts(p, since), action: since && quoteToRemind(b.items, b.versions) ? { label: t('job.remind'), onClick: remind, 'data-act': 'remind' } : undefined };
    }
    // (on every other step the bottom button sends it — one button for it, v1.139)
    return { ...base, tone: 'grape', facts: partFacts(p), action: phase === 'wait' && editable && !unpriced.length ? { label: t('job.sendNew'), onClick: toClient, loading: busy, tone: 'grape', 'data-act': 'send' } : undefined };
  };
  const heads: Head[] = awaited
    ? [{ key: 'waiting', name: t('job.split.waiting'), tone: 'orange', items: lines, facts: [awaited.n, shortDuration(hoursBetween(awaited.at), lang)] }]
    : parted.map(partHead);
  /** …and the headings of the other tabs, their lines on them: where, how much (no price yet — how many), the same step. */
  const awayHeads = awaited
    ? []
    : awayParts.map((p) => {
        const h = partHead(p);
        return { ...h, facts: [[...new Set(p.items.map((i) => groupOf(i, lgGroups)))].map(groupLabel).join(', '), ...(p.gross > 0 ? h.facts.slice(1) : h.facts)] };
      });
  const addBar =
    editable && !phone ? (
    // A PC — under the lines: a new line, then what is done with them, each in a word.
    <AddBar onAdd={openQuick} flush={!lines.length}>
      {/* v1.152 (№19): one thing in one place — a discount given stands over the total (a tap changes it), «Закупка» on the lines' heading. */}
      {canDiscount && <AddExtra act="discount" icon={IconDiscount} label={t('discount.all')} word={t('discount.title')} onClick={() => setDiscountOpen(true)} />}
      {/* v0.82 (#22, in «Копия»'s place): the parts to the suppliers that fit, by WhatsApp. */}
      {canAsk && <AddExtra act="suppliers" icon={IconTruck} label={t('ask.title')} word={t('ask.title')} badge={answers && `${answers.answered}/${answers.of}`} onClick={openAskHere} />}
      {/* Audit 27/11, v1.108 (№118): the parts still to buy — any of them, from whom is picked there («Заказать»); v1.118 (№137): of the draft too. */}
      {canBuy && <AddExtra act="buy" icon={IconShoppingCart} label={t('buy.title')} word={t('buy.title')} pale={unagreed} onClick={openBuy} />}
      {canOwner && <AddExtra act="owner" icon={IconUserCheck} label={t('job.ownerProfit')} word={t('job.ownerProfit')} onClick={() => setOwnerOpen(true)} />}
      {/* v0.90 (#72) «Варианты» — the job's groups of lines since v1.45 (#40: «убрать кнопку «Варианты», вместо этого это группы»). */}
    </AddBar>
    ) : null;
  const panel = (
    <div key={tab} ref={sw.panel} className="job-panel">
    {tab === 'notes' ? (
      <JobHistory b={b} editable={open} />
    ) : tab === 'expenses' ? (
      <JobMoneyTab orderId={b.order.id} vehicleId={b.vehicle.id} customerId={b.order.customerId} number={b.order.number} />
    ) : tab === 'car' ? (
      <CarTab
        b={b}
        open={open}
        booked={phase === 'booked'}
        lang={lang}
        made={made}
        waLinked={waLinked}
        scan={scans?.[0]}
        mechanics={mechanics}
        crew={crew}
        acts={{
          car: () => setPlateEdit(true),
          customer: () => setCustomerOpen(true),
          driver: () => setDriverOpen(true),
          complaint: () => setComplaintOpen(true),
          docs: openDocs,
          warranty: (cid) => setCardOf({ id: cid }),
          scanner: open ? obd.pick : undefined,
          day: canDay ? () => setDayOpen(true) : undefined,
          due: canDue ? () => setDueOpen(true) : undefined,
          task: () => setMechanicOpen(true),
          mechanic: onMechanic,
        }}
      />
    ) : (
    <>
    {groupsRow}
    {archiveRow}

    {inv && onChosen ? (
      <>
        <List>
          <ListRow
            left={<IconFileInvoice size={22} stroke={1.7} color="var(--mantine-color-green-6)" aria-hidden />}
            title={inv.number}
            // v1.56.5 (the owner: «день инвойса должен быть виден… в карточке заказа»): its day, then whom it is to.
            subtitle={<Stack gap={2} align='flex-start'><Text span inherit data-invoice-day>{t('debt.invoicedOn', { date: formatDate(inv.issuedAt) })}</Text>{(billTo?.name || billTo?.phone) && <Text span inherit>{billTo?.name || formatPhone(billTo!.phone!)}</Text>}</Stack>}
            right={
              <Group gap={6} wrap="nowrap">
                {copyButton(36)}
                <ActionIcon variant="light" color="gray" size={36} radius="xl" aria-label={t('common.sendClient')} onClick={sendInvoice}>
                  <IconSend size={18} />
                </ActionIcon>
                <ActionIcon variant="light" color="gray" size={36} radius="xl" aria-label="PDF" loading={busy} onClick={() => run(async () => openPdf(await invoicePdf(inv.id)))}>
                  <IconFileTypePdf size={18} />
                </ActionIcon>
              </Group>
            }
          />
          {/* Audit 27/11: the customer's transfer screenshot in WhatsApp — a payment proposal, recorded by a tap. */}
          {due > 0 && (phase === 'pay' || phase === 'out' || phase === 'debt') && <PaymentShotRow orderId={oid} phone={c?.whatsapp || c?.phone} dueFils={due} />}
          {/* Audit 27/11: the invoice told to the customer or not — said here, sent by hand (nothing goes by itself). */}
          {(phase === 'pay' || phase === 'debt' || (phase === 'out' && !!toldAt)) && (
            <ListRow
              left={<IconFileInvoice size={20} stroke={1.9} color={`var(--mantine-color-${toldAt ? 'green' : 'violet'}-6)`} aria-hidden />}
              title={
                <Text span inherit c={toldAt ? 'green.7' : 'dimmed'} data-ready-state={toldAt ? 'told' : 'untold'}>
                  {toldAt ? t('job.readyTold', { time: shortDuration(hoursBetween(toldAt), lang) }) : t('job.readyUntold')}
                </Text>
              }
              right={
                toldAt ? undefined : (
                  <Button variant="light" color="gray" size="compact-md" onClick={sendInvoice}>
                    {t('job.quoteSend')}
                  </Button>
                )
              }
            />
          )}
          {inv.lines
            .filter((l) => l.kind !== 'discount')
            .map((l, k) => (
              <ListRow
                key={k}
                // (as a job's own line: 16, the sum bare — «AED» stands at «Итого», v1.123)
                title={phone ? <Text span inherit fz={16}>{lineName(l.description, l.kind)}</Text> : lineName(l.description, l.kind)}
                subtitle={[l.qty !== 1 ? `${l.qty} × ${formatAed(roundFils(l.gross / l.qty))}` : '', l.vatRateBp === 0 && !l.customerSupplied ? t('item.noVat') : ''].filter(Boolean).join(' · ') || undefined}
                right={<Money fils={l.gross} bare={phone} />}
              />
            ))}
          {invOff.length > 0 && discountRow(invOff[0].description, invOff.reduce((a, l) => a + l.gross, 0), amendable && due > 0 ? () => setDiscountOpen(true) : undefined)}
        </List>
        {!inPanel && amendBar}
        <Box mt="lg">
          <List>
            {/* v1.70 (PC audit З7): the VAT in it after the invoice as before it (a PC). */}
            {sums(inPanel ? undefined : { label: t('job.total'), fils: inv.totalFils, note: !phone && inv.vatFils ? t('job.vatIn', { vat: formatAed(inv.vatFils, lang) }) : undefined })}
            {paid > 0 && <ListRow title={<Text span c="dimmed" inherit>{t('qi.paid')}</Text>} right={<Money fils={paid} c="green.7" />} />}
            {due > 0 && paid > 0 && !openDebt && <ListRow title={<Text span c="dimmed" inherit>{t('qi.due')}</Text>} right={<Money fils={due} c="red.7" />} />}
            {lockRow}
            {debtRow}
            {waivedRow}
          </List>
        </Box>
      </>
    ) : (
      <>
        {jobLockRow}
        {phone && !lines.length && !refusedLines.length && (
          // v1.108: no lines yet — what the customer said (the lines are for it) and that is all; «＋» adds the first.
          <div className="job-empty" data-job-empty>
            <span className="job-empty-title">{t(onDraft ? 'lg.addDraft' : 'job.noLines')}</span>
            {onDraft ? <span className="job-empty-said">{t('lg.draftEmpty')}</span> : b.order.complaint && <span className="job-empty-said">{b.order.complaint}</span>}
          </div>
        )}
        {/* What waits for a word of yours, over the lines: a card of its own (nothing in it — none drawn). The customer's WhatsApp answer to
            the quote first (audit 27/11), one tap records it. */}
        {(lines.length > 0 || refusedLines.length > 0 || labourPin) && (
          <List className="job-asks">
            {onChosen && (phase === 'wait' || (phase === 'booked' && waiting.length > 0) || sentOptions.length > 0 || groupsWait.length > 0) && <CustomerAnswerRow orderId={oid} phone={c?.whatsapp || c?.phone} />}
            {/* v1.49 (AI audit Н9, Н10): what the mechanics found and finished, said in the work group — a proposal, one tap puts it. */}
            {onChosen && phase !== 'out' && <MechanicRow orderId={oid} lang={b.order.docLanguage ?? 'en'} />}
            {/* v1.133: what the mechanic has not confirmed yet, or what is out of step — a tap: the parts. */}
            {onChosen && phase !== 'out' && <PartsRow b={b} jp={jp} onOpen={() => setPartsOpen({})} />}
            {/* v1.10: suppliers asked in turn — whom it waits for, the next one and when, «Следующему сейчас» / «Стоп». */}
            {(onChosen || onDraft) && !!b.order.askTurns?.length && <AskTurnsRow b={b} draft={onDraft} />}
            {/* v1.06 (the owner's dream): every part priced from what the garage paid for it for this car — the quote without waiting. */}
            {onChosen && editable && fromHistory > 0 && (
              <ListRow
                left={stateLeft(<IconHistory size={20} stroke={1.9} color="var(--mantine-color-teal-6)" aria-hidden />)}
                title={
                  <Text span inherit fw={600} data-hist-fill={fromHistory}>
                    {t('job.hist.fill', { n: fromHistory })}
                  </Text>
                }
                subtitle={t('job.hist.fillNote')}
                right={
                  <Button variant="light" color="teal" size="compact-md" onClick={fillFromHistory} data-hist-put>
                    {t('job.hist.put')}
                  </Button>
                }
              />
            )}
          </List>
        )}
        {/* v1.111 (№128), v1.152: the parts about to be bought — the owner asked and not answered yet, or he confirmed and they are not ordered:
            on the heading of what is agreed; no such heading (all is agreed, the draft's tab) — a heading of its own. */}
        {buyAlone && <PartHead part="buying" name={t('buyOk.buying')} tone="gray" facts={[]} note={buyNote} action={{ label: t('buy.title'), onClick: openBuy, 'data-act': 'buy' }} />}
        {(lines.length > 0 || labourPin) &&
          (heads.length ? heads : [undefined]).map((h, k, all) => {
            const rows = h?.items ?? lines;
            const last = k === all.length - 1;
            return (
              <Fragment key={h?.key ?? 'all'}>
                {h && <PartHead part={h.key} name={h.name} tone={h.tone} facts={h.facts} note={h.note} action={h.action} />}
                {/* `job-lines` (v1.22.2): the lines' own rhythm — the rows a breath taller than their square, the names a step smaller (capitals). */}
                <List animate={!picking} className="job-lines">
                  {/* A long job comes in two steps (v0.56): its first lines with the screen, the rest a frame later. */}
                  <FirstRows rows={rows.map(row)} />
                  {last && labourPin && (
                    <LabourPin
                      orderId={oid}
                      docLang={docLang}
                      onOpen={() => {
                        holdKeyboard();
                        setLabourOpen(true);
                      }}
                    />
                  )}
                </List>
              </Fragment>
            );
          })}
        {awayHeads.map((h) => (
          <PartHead key={`away:${h.key}`} part={h.key} away name={h.name} tone={h.tone} facts={h.facts} action={h.action} />
        ))}
        {refusedLines.length > 0 && (
          <>
            <PartHead part="refused" name={t('job.split.refused')} tone="red" facts={[t('job.split.lines', { count: refusedLines.length })]} />
            <List animate={!picking} className="job-lines">
              {refusedLines.map(row)}
            </List>
          </>
        )}
        {/* v1.106 (the owner's note №105): what the rules and the garage's AI found in the lines — under them, each with what to do. */}
        {editable && check.issues.length > 0 && (
          <Box mt="sm" data-line-check-panel>
            <LineCheckList b={b} issues={check.issues} onOpen={(x) => (x.approvalState === 'draft' ? setSheet({ kind: sheetKind(x), item: x, edit: true }) : setAct(x))} />
          </Box>
        )}
        {!phone && phase === 'booked' && (
          // A booked car on a PC (v1.20.6, design audit 01/12, П2): its column said nothing — «Приехал» alone at the top, the
          // time it is booked for nowhere on the screen. When it comes and why.
          <Box mt={lines.length ? 'sm' : undefined}><List data-booked-card>
            <ListRow
              left={<IconCalendarTime size={20} stroke={1.9} color="var(--mantine-color-gray-6)" aria-hidden />}
              title={b.order.bookedFor ? `${t('job.state.booked')} · ${dueShort(b.order.bookedFor, lang)}` : t('job.state.booked')}
              subtitle={b.order.complaint || undefined}
            />
          </List></Box>
        )}
        {!inPanel && addBar}
        {/* v1.108: a phone — what this customer said no to on an earlier visit, chips by the lines (a tap puts it on the job). */}
        {phone && addable && onChosen && !onAdvice && <DeclinedBefore orderId={b.order.id} order={b.order} group={multi ? openG : undefined} onJob={b.items.flatMap((i) => [i.titleEn, i.titleRu].filter((x): x is string => !!x))} lang={docLang} chips />}
        {(phase === 'look' || phase === 'price') && editable && quick.length > 0 && (
          // Building the quote: the usual jobs for such a complaint, one tap each — under the lines, where the work is added.
          // Their names only (v1.69, PC audit З2): the line comes without a price.
          <div className="chip-row fade-row" style={{ marginTop: 12 }} aria-label={t('qi.frequent')}>
            {quick.map(([name, s]) => (
              <button key={name} type="button" className="chip quick-chip" title={name} onClick={() => quickAdd(s)}>
                <span className="quick-chip-name">{name}</span>
              </button>
            ))}
          </div>
        )}
        {/* What did not go in WhatsApp (v1.18.7, Е2): red, with why and «Повторить». */}
        {(onChosen || onDraft) && <NotGoneRows orderId={b.order.id} />}
        {onChosen && copies?.map((c) => {
          const also = live.filter((i) => c.copyOf?.itemIds?.includes(i.id));
          return also.length ? (
            <Text key={c.id} size="sm" c="orange.7" fw={600} mt="sm" data-also-in-copy={c.number}>
              {t('jobCopy.alsoIn', { lines: also.map((i) => lineName(i.titleEn || i.titleRu || '')).join(', '), n: c.number })}
            </Text>
          ) : null;
        })}
        {!onChosen && lines.length > 0 && !inPanel && (
          // Another group's tab (v1.45): its own sum — not the job's, said so.
          <Box mt="lg">
            <List>
              <ListRow
                title={<Text span fw={700} inherit>{t('job.total')}</Text>}
                subtitle={t(onDraft ? 'lg.draftAside' : 'lg.aside')}
                right={<Text fz={24} lh={1.1} data-group-total><Money fils={onDraft ? draftGross(b.order, b.items) : groupGross(b.order, b.items, openG)} display roll /></Text>}
              />
            </List>
          </Box>
        )}
        {onAdvice && (
          // v1.63: the recommendations — said to be out of the total; what is priced of them, for the manager's eye.
          <Box mt="lg" data-advice-total>
            <List>
              <ListRow
                title={<Text span fw={700} inherit>{t('lg.advice')}</Text>}
                subtitle={t('lg.adviceAside')}
                right={lines.some((i) => i.unitPriceFils > 0) ? <Money fils={lines.reduce((x, i) => x + itemAmounts(i).gross, 0)} /> : <Text span c="dimmed" size="sm">{lines.length ? t('lg.adviceN', { n: lines.length }) : t('lg.adviceEmpty')}</Text>}
              />
            </List>
          </Box>
        )}
        {onChosen && !onAdvice && live.length > 0 && (
          <Box mt="lg">
            <List>
              {/* v1.54 (the status audit, С7 · К4): an invoice cancelled by a credit note and no new one — named, not «В работе» in silence. */}
              {/* v1.107: the invoice open for changes — its number and what it said. */}
              {amending && (
                <ListRow
                  left={<IconFileInvoice size={20} stroke={1.8} color="var(--mantine-color-orange-6)" aria-hidden />}
                  title={<Text span c="orange.7" inherit data-invoice-open>{t('job.invoiceOpen', { number: amending.number })}</Text>}
                  right={<Text span c="dimmed" size="sm" style={{ whiteSpace: 'nowrap' }}>{t('job.invoiceWas', { amount: formatAed(amending.totalFils, lang) })}</Text>}
                />
              )}
              {credited && (
                <ListRow
                  left={<IconFileInvoice size={20} stroke={1.8} color="var(--mantine-color-orange-6)" aria-hidden />}
                  title={<Text span c="orange.7" inherit data-invoice-cancelled>{t('job.invoiceCancelled', { number: credited.number })}</Text>}
                />
              )}
              {/* Prices nobody typed, about to go to the customer (v1.18.7, stress audit Е12): how many and from where — by the total they make
                  (v1.152: it was a row among the lines); a tap — the lines, each lit for a moment where it stands. */}
              {(phase === 'price' || phase === 'booked') && editable && byApp.ids.length > 0 && (
                <ListRow
                  onClick={() => showLines(byApp.ids)}
                  left={<IconWand size={20} stroke={1.9} color="var(--mantine-color-orange-6)" aria-hidden />}
                  title={
                    <Text span inherit c="orange.7" fw={600} data-check-prices>
                      {t('job.checkPricesN', { count: byApp.ids.length })}
                    </Text>
                  }
                  subtitle={[byApp.ai ? t('job.byAiN', { n: byApp.ai }) : '', byApp.history ? t('job.byHistoryN2', { n: byApp.history }) : '', byApp.list ? t('job.byListN', { n: byApp.list }) : '', byApp.reply ? t('job.byReplyN', { n: byApp.reply }) : ''].filter(Boolean).join(' · ')}
                  chevron
                />
              )}
              {discounts.length > 0 && discountRow(itemTitle(discounts[0], docLang), discounts.reduce((a, i) => a + itemAmounts(i).gross, 0), editable ? () => setDiscountOpen(true) : undefined)}
              {toChoose.length ? (
                // Options to choose between (В2): each its own sum — the lines are alternatives, their sum is no one's total.
                <ListRow
                  title={<Text span fw={700} inherit>{t('qo.title')}</Text>}
                  right={
                    <Stack gap={2} align="flex-end" data-option-totals>
                      {toChoose.map((o, k) => (
                        <Text key={o.id} size="sm" fw={600} className="tnum">
                          {optionName(o, allOptions.findIndex((x) => x.id === o.id) + 1 || k + 1, lang)} · {formatAed(optionGross(b.items, o), lang)}
                        </Text>
                      ))}
                    </Stack>
                  }
                />
              ) : (
                // v1.56: the job's parts — each group's sum (with VAT), then the job's total of them all (beside the board's list — in its foot).
                sums({
                  label: t(multiWork && !lgChoice ? 'lg.jobTotal' : 'job.total'),
                  fils: inPanel ? undefined : sum.gross,
                  note: totalNote,
                  groups: multiWork && !lgChoice ? lgGroups.map((g) => ({ id: g.id, name: groupLabel(g.id), fils: groupGross(b.order, b.items, g.id) })).filter((g) => g.fils) : undefined,
                })
              )}
              {/* v1.54 (the status audit, С7 · К3): money paid before the invoice is said — and what is left of the total. */}
              {paid > 0 && <ListRow title={<Text span c="dimmed" inherit data-prepaid>{t('qi.paid')}</Text>} right={<Money fils={paid} c="green.7" />} />}
              {paid > 0 && !(reissue && debtRow) && <ListRow title={<Text span c="dimmed" inherit data-prepaid-left>{t('qi.due')}</Text>} right={<Money fils={Math.max(0, sum.gross - paid)} />} />}
              {reissue && debtRow}
              {toChoose.length > 0 && sums()}
              {waivedRow}
            </List>
          </Box>
        )}
      </>
    )}

    {(phase === 'pay' || phase === 'out') && <HandoverChecks order={b.order} />}

    {bar && !inPanel && (
      <StickyBar full={picking}>
        {/* The button of the new step settles in on a spring. */}
        <div key={picking ? 'pick' : phase} className="bar-swap">
          {bar}
        </div>
      </StickyBar>
    )}
    </>
    )}
    </div>
  );

  // v1.70 (PC audit З6): «Тихо» (no reminders of this car) said on the job itself — a crossed bell by its number (a PC).
  const quietMark = (words: string) =>
    !phone && b.order.notifyOff ? (
      <span className="job-quiet" data-job-quiet>
        {words}
        <span className="job-quiet-bell" role="img" aria-label={t('notify.jobQuiet')} data-tip={t('notify.jobQuiet')}>
          <IconBellOff size={14} stroke={2} aria-hidden />
        </span>
      </span>
    ) : (
      words
    );
  // The day the car came (v0.88, the owner: «первоначальная дата должна сохраниться… какой день физически машина
  // приезжала»): always in sight — work continued later, the job closed and opened again, it stays the first one.
  const numberLine = [phase === 'booked' ? `№${b.order.number}${b.order.bookedFor && lines.length ? ` · ${t('job.state.booked')} ${dueShort(b.order.bookedFor, lang)}` : ''}` : activeInvoice(b.invoices) ? `№${b.order.number} · ${t('debt.workOn', { date: formatDate(b.order.arrivedAt ?? b.order.createdAt) })}` : `№${b.order.number} · ${formatDate(b.order.arrivedAt ?? b.order.createdAt)}`, b.order.copyOf ? t('jobCopy.of', { n: b.order.copyOf.number }) : ''].filter(Boolean).join(' · ');
  // v1.125: what the job at the right of the board's list says at its foot — the total of what is open on its tab, as the row under the
  // lines says it on the job's own screen (options to choose between, the recommendations — none).
  const footTotal: PanelTotal | undefined =
    picking || (!inv && (onAdvice || (onChosen && toChoose.length)))
      ? undefined
      : inv && (onChosen || onAdvice)
        ? { label: t('job.total'), fils: inv.totalFils, note: inv.vatFils ? t('job.vatIn', { vat: formatAed(inv.vatFils, lang) }) : undefined }
        : !onChosen
          ? lines.length
            ? { label: t('job.total'), fils: onDraft ? draftGross(b.order, b.items) : groupGross(b.order, b.items, openG), note: t(onDraft ? 'lg.draftAside' : 'lg.aside') }
            : undefined
          : live.length
            ? { label: t(multiWork && !lgChoice ? 'lg.jobTotal' : 'job.total'), fils: sum.gross, note: totalNote }
            : undefined;
  // The VIN alone, one tap (v0.70) — small, under the car's name (v0.71, «переместить наверх под названием авто мелко»).
  const vinLine =
    !phone && !inPanel && (vin || b.vehicle.carCheck) ? (
      <>
        {vin && (
          <button type="button" className="vin-line" onClick={() => void copyVin()} aria-label={t('job.copyVin')} data-vin-copy>
            <span className="vin-line-text">VIN {vin}</span>
            <IconCopy size={14} stroke={2} aria-hidden />
          </button>
        )}
        {made && (
          <span className="vin-made" data-vin-made={made}>
            {t('made.line', { country: t(`country.${made}`) })}
          </span>
        )}
        {/* The photo and the VIN say different cars (v0.89): the person chooses. */}
        <CarCheckPill vehicle={b.vehicle} />
      </>
    ) : undefined;
  const carTitle = (
    <>
      {[b.vehicle.make, b.vehicle.model].filter(Boolean).join(' ') || t('order.title')}{' '}
      {b.vehicle.year && (
        <Text span inherit c="dimmed" fw={500}>
          {b.vehicle.year}
        </Text>
      )}
    </>
  );
  return (
    <>
      {!inPanel && (
      <PageHeader
        back="/"
        // A phone (v1.108, note №120): the car's name and its number in the bar, the photo, the status, the customer, the plate and the
        // VIN right under it (JobHead.tsx); a PC — its toolbar.
        eyebrow={phone ? undefined : quietMark(numberLine)}
        under={phone ? numberLine : undefined}
        subtitle={vinLine}
        title={carTitle}
        right={
          <>
            {/* Shown to the customer (v0.67): the lock — on a PC in the head; on a phone a tile of «…» (v0.99, audit З34: the
                rarest button stood first in the head, and a tap in passing locked the job). */}
            {!phone && (
              <ActionIcon
                variant={jobLocked ? 'light' : 'default'}
                color={jobLocked ? 'orange' : undefined}
                size={40}
                radius="md"
                aria-label={t(jobLocked ? 'lock.unlock' : 'lock.lock')}
                aria-pressed={jobLocked}
                data-job-lock-btn
                onClick={() => (jobLocked ? setUnlockAsk(true) : lockJob())}
              >
                {jobLocked ? <IconLock size={20} /> : <IconLockOpen size={20} />}
              </ActionIcon>
            )}
            {/* The job to the garage's group: the car's photo, the car, the customer's name, the lines (a phone — in «…»). */}
            {!phone && <ShareJobButton b={b} />}
            {phone && c.phone && (
              <ActionIcon component="a" href={`tel:${c.phone}`} variant="default" size={40} radius="xl" aria-label={t('customer.call')} data-job-call>
                <IconPhone size={19} />
              </ActionIcon>
            )}
            {/* A PC (v0.80): a new job beside this one, both on one screen. */}
            {!phone && !twinOpen && (
              <ActionIcon variant="default" size={40} radius="md" aria-label={t('desk.twin')} onClick={openBeside} data-twin-btn>
                <IconLayoutSidebarRightExpand size={20} />
              </ActionIcon>
            )}
            {/* On a wide PC its tiles are beside the job already: the button goes (desk.css). */}
            <ActionIcon variant="default" size={40} radius="md" aria-label={t('common.more')} onClick={() => setMore(true)} className={phone ? undefined : 'job-more-btn'}>
              <IconDots size={20} />
            </ActionIcon>
          </>
        }
      />
      )}

      {phone ? (
        // On a phone: the car and whose it is, then the tabs and what they show (the job keeps a readable width).
        <div className="job-body" ref={bodyRef}>
          <JobHead b={b} vin={vin} open={open} onCopyVin={() => void copyVin()} onCustomer={() => setCustomerOpen(true)} onPlate={() => setPlateEdit(true)} />
          {tabsRow}
          {panel}
        </div>
      ) : inPanel ? (
        // v1.125: at the right of the PC board's list — the head and the foot stand, the lines and the car's facts scroll between them.
        <div className="jp job-desk-main" ref={bodyRef} data-job-panel={oid}>
          <PanelHead
            title={carTitle}
            plate={hasPlate(b.vehicle.plate) ? <PlateText plate={b.vehicle.plate} size="xs" /> : <NoPlateButton order={b.order} onType={() => setPlateEdit(true)} />}
            who={who || (c.phone ? formatPhone(c.phone) : '')}
            onWho={who || c.phone || open ? () => setCustomerOpen(true) : undefined}
            number={quietMark(numberLine)}
            tel={c.phone}
            wa={waPhone ? (waLinked ? openChat : whatsappUrl(waPhone, '')) : undefined}
            paper={tiles.find((x) => x.key === 'invoice') ?? tiles.find((x) => x.key === 'quote')}
            onMore={() => setMore(true)}
            route={`/orders/${oid}${params.size ? `?${params}` : ''}`}
            onOpen={inPanel.open}
          />
          <div className="jp-body">
            <div className="jp-main">
              {tabsRow}
              {tab === 'main' && (inv && onChosen ? amendBar : addBar)}
              <div className="jp-scroll" data-jp-scroll={tab} tabIndex={-1}>
                {panel}
              </div>
            </div>
            <aside className="jp-side">
              <CarCover order={b.order} make={b.vehicle.make} model={b.vehicle.model} hideEmpty={!open} />
              {carStatus}
              <CarCheckPill vehicle={b.vehicle} />
              {carFacts}
            </aside>
          </div>
          {tab === 'main' && (bar || footTotal) && (
            <PanelFoot total={footTotal} full={picking}>
              {bar && (
                <div key={picking ? 'pick' : phase} className="bar-swap" data-still={(still && !picking) || undefined}>
                  {bar}
                </div>
              )}
            </PanelFoot>
          )}
        </div>
      ) : (
        // On a PC (v0.41): the lines — or the notes — in a wide column; the car and the job's actions beside it.
        <div className="job-body job-desk" ref={bodyRef}>
          <aside className="job-desk-aside">
            {carCard}
            <section className="job-desk-actions" aria-label={t('desk.actions')}>
              <DeskTiles tiles={tiles} />
            </section>
          </aside>
          <div className="job-desk-main">
            {tabsRow}
            {panel}
          </div>
        </div>
      )}

      <LazySheet opened={plateEdit}>{(o) => <VehicleModal opened={o} onClose={() => setPlateEdit(false)} vehicle={b.vehicle} />}</LazySheet>
      {/* v1.115 (№130): a car with a photo and no plate — the plate looked at and typed beside it. */}
      <PlateSheet vehicle={b.vehicle} order={b.order} />
      <LazySheet opened={!!sheet} warm={editable}>
        {(o) => (
          <LineSheet
            b={b}
            kind={shownSheet?.kind ?? 'labor'}
            item={sheetItem}
            opened={o}
            edit={shownSheet?.edit}
            onClose={() => setSheet(null)}
            onDelete={sheet?.item ? () => removeLine(sheet.item!) : undefined}
            onPrice={sheetItem && !sheetItem.customerSupplied ? () => (setSheet(null), openPrice(sheetItem)) : undefined}
            suggestions={shownSheet ? suggestions?.[shownSheet.kind] : undefined}
            group={multi ? openG : undefined}
            seq={cardSeq}
            onStep={(id) => {
              const x = b.items.find((y) => y.id === id);
              if (x && editable) setSheet({ kind: sheetKind(x), item: x });
            }}
          />
        )}
      </LazySheet>
      <LazySheet opened={!!quickKind} warm={editable}>
        {(o) => <QuickAddSheet b={b} kind={quickKind ?? lastQuick.current} opened={o} onClose={() => setQuick(null)} suggestions={suggestions} open={openG} places={!toChoose.length && !sentOptions.length} onPlaced={(g) => g !== openG && pickGroup(g)} />}
      </LazySheet>
      <LazySheet opened={labourOpen}>{(o) => <LabourSheet b={b} group={multi ? openG : undefined} opened={o} onClose={() => setLabourOpen(false)} />}</LazySheet>
      <LazySheet opened={askOpen === 'job'}>{(o) => <SupplierAskSheet b={b} opened={o} onClose={() => setAskOpen(null)} part={askPart} />}</LazySheet>
      <LazySheet opened={askOpen === 'draft'}>{(o) => <SupplierAskSheet b={b} opened={o} onClose={() => setAskOpen(null)} part={askPart} draft />}</LazySheet>
      <LazySheet opened={buyOpen === 'job'}>{(o) => <BuySheet b={b} opened={o} onClose={() => setBuyOpen(null)} onParts={openParts} />}</LazySheet>
      <LazySheet opened={buyOpen === 'draft'}>{(o) => <BuySheet b={b} opened={o} onClose={() => setBuyOpen(null)} onParts={openParts} only={draftBuy} onTab={pickGroup} />}</LazySheet>
      <LazySheet opened={!!priceFor}>
        {(o) => <PriceSheet b={b} roughs={roughs} item={lastPrice.current} opened={o} onClose={() => setPriceFor(null)} serviceOf={(x) => sheetKind(x) === 'service'} seq={priceSeq} />}
      </LazySheet>
      <LineActions b={b} item={act} onClose={() => setAct(null)} onEdit={(i) => setSheet({ kind: sheetKind(i), item: i, edit: true })} />
      <LazySheet opened={more}>
        {(o) => (
          <JobActionsSheet opened={o} onClose={() => setMore(false)} tiles={tiles} />
        )}
      </LazySheet>
      <WarrantySheet target={cardOf} onClose={() => setCardOf(null)} />
      <ClientDocsSheet of={docsOf} onClose={() => setDocsOf(null)} />
      {/* v1.152: a line without a price — «Спросить» or the price; work — to whom it goes; the camera of a line's swipe. */}
      <PillMenu at={pillAt} items={b.items} asks={pills.asks} sent={b.order.asks} onAsk={askLine} onPrice={openPrice} onClose={shutPill} />
      <LazySheet opened={!!giveTo}>{(o) => <GiveSheet make={b.vehicle.make} opened={o} onClose={() => setGiveTo(null)} onPick={giveLine} />}</LazySheet>
      <span hidden>{linePhoto.inputs}</span>
      <ShelfUseSheetFor use={shelfUse} js={shelfJs} onClose={() => setShelfUse(null)} />
      <LazySheet opened={binOpen}>{(o) => <BinSheet b={b} opened={o} onClose={() => setBinOpen(false)} canRestore={binRestore} />}</LazySheet>
      <LazySheet opened={statementOpen}>
        {(o) => <StatementSheet customerId={b.customer.id} orderId={oid} day={inv ? dubaiDate(inv.issuedAt) : undefined} opened={o} onClose={() => setStatementOpen(false)} />}
      </LazySheet>
      <LazySheet opened={copyOpen}>{(o) => <DuplicateSheet b={b} opened={o} onClose={() => setCopyOpen(false)} onMake={makeCopy} busy={busy} draftFirst={onDraft} />}</LazySheet>
      <ClientLinkSheet
        vehicleId={b.vehicle.id}
        opened={carPageOpen && b.order.customerId === b.vehicle.customerId}
        onClose={() => setCarPageOpen(false)}
        onSend={(text, lang, onConfirm) => {
          setCarPageOpen(false);
          setSend({ text, template: 'carPage', lang, orderId: oid, onConfirm });
        }}
      />
      <DueSheet order={b.order} lang={lang} opened={dueOpen} onClose={() => setDueOpen(false)} />
      <LazySheet opened={remindOpen} keyboard>{(o) => <ReminderSheet opened={o} onClose={() => setRemindOpen(false)} orderId={oid} />}</LazySheet>
      <JobDaySheet job={b} opened={dayOpen} onClose={() => setDayOpen(false)} />
      <DriverSheet order={b.order} opened={driverOpen} onClose={() => setDriverOpen(false)} />
      <LazySheet opened={!!partsOpen} keyboard>
        {(o) => <PartsCheckSheet b={b} jp={jp} opened={o} onClose={() => setPartsOpen(null)} part={partsOpen?.part} onPart={(pid) => setPartsOpen({ part: pid })} />}
      </LazySheet>
      <LazySheet opened={mechanicOpen}>
        {(o) => (
          <MechanicSheet b={b} opened={o} onClose={() => setMechanicOpen(false)} />
        )}
      </LazySheet>
      {obd.input}
      <SheetFor value={batch}>
        {(parts, o) => (
          <PartsBatchSheet
            parts={parts}
            vehicle={b.vehicle}
            opened={o}
            onClose={() => setBatch(null)}
            onDone={() => {
              setBatch(null);
              setPicked(null);
            }}
          />
        )}
      </SheetFor>
      <LazySheet opened={optionsOpen}>
        {(o) => (
          <QuoteOptionsSheet
            b={b}
            opened={o}
            onClose={() => setOptionsOpen(false)}
            onSend={(r) => {
              setOptionsOpen(false);
              setSend(r);
            }}
          />
        )}
      </LazySheet>
      {/* v1.45 (#40): a group's sheet; picked lines to another group; choosing a group the customer was told of another. */}
      <SheetFor value={groupSheet}>
        {(g, o) => <GroupSheet b={b} id={g} opened={o} onClose={() => setGroupSheet(null)} editable={editable} onChoose={() => askChoose(g)} onPdf={() => void printGroup(g)} onRemove={() => void dropGroup(g)} onSendAll={canSendGroups ? sendGroups : undefined} sendCount={groupsOut.length} onAre={(are) => void groupsAre(are)} onDraftIn={() => void draftIn()} />}
      </SheetFor>
      <LazySheet opened={moveOpen}>
        {(o) => (
          <GroupMoveSheet
            b={b}
            lines={pickedLines}
            opened={o}
            onClose={() => setMoveOpen(false)}
            onDone={(g) => {
              setMoveOpen(false);
              setPicked(null);
              pickGroup(g);
            }}
          />
        )}
      </LazySheet>
      <ConfirmModal
        opened={unlockAsk}
        onClose={() => setUnlockAsk(false)}
        title={t('lock.askTitle', { n: b.order.number })}
        confirmLabel={t('lock.unlock')}
        onConfirm={() =>
          run(async () => {
            await unlockOrder(oid);
            haptic('light');
            return true;
          }, 'lock.opened')
        }
      >
        <Text size="sm">{t('lock.askText')}</Text>
      </ConfirmModal>
      <ConfirmModal
        opened={!!chooseAsk}
        onClose={() => setChooseAsk(null)}
        title={t('lg.askTitle', { name: chooseAsk ? groupLabel(chooseAsk) : '' })}
        confirmLabel={t('lg.askGo')}
        onConfirm={() => chooseGroup(chooseAsk!).then(() => true)}
      >
        <Text size="sm">{t('lg.askBody', { from: groupLabel(lgOn), n: ((s) => s.back.length + s.revise.length)(switchOf(b.order, b.items)) })}</Text>
      </ConfirmModal>
      <LazySheet opened={ownerOpen}>
        {(o) => (
          <OwnerCheckSheet
            b={b}
            opened={o}
            onClose={() => setOwnerOpen(false)}
            onLine={
              editable
                ? (id) => {
                    const i = b.items.find((x) => x.id === id);
                    setOwnerOpen(false);
                    if (i) openPrice(i);
                  }
                : undefined
            }
          />
        )}
      </LazySheet>
      <LazySheet opened={complaintOpen}>
        {(o) => (
          <ComplaintSheet b={b} opened={o} onClose={() => setComplaintOpen(false)} />
        )}
      </LazySheet>
      <LazySheet opened={qtyCheck}>{(o) => <LinesCheckSheet b={b} issues={check.issues} checking={check.checking} opened={o} onClose={() => setQtyCheck(false)} onGo={() => void sendNow()} goLabel={t('job.toClient')} onOpen={editable ? (x) => setSheet({ kind: sheetKind(x), item: x, edit: true }) : undefined} />}</LazySheet>
      <SheetFor value={qtyLine}>{(i, o) => <QtyCheckSheet items={live.filter((x) => x.id === i.id)} lang={docLang} opened={o} onClose={() => setQtyLine(null)} onGo={() => undefined} goLabel={t('common.done')} />}</SheetFor>
      <ConfirmModal
        opened={finish}
        onClose={() => setFinish(false)}
        title={amending ? t('invoice.saveTitle', { number: amending.number }) : t('invoice.confirmTitle')}
        confirmLabel={t(amending ? 'invoice.save' : 'invoice.issue')}
        onConfirm={() =>
          run(async () => {
            await quickInvoice(oid, { day: invDay || undefined, shelf: true, total: invRound.total });
            // Saved: «… открыт для правок · Отменить» has nothing to take back any more.
            if (amending) notifications.clean();
            haptic('success');
            toTop();
            // (Audit 27/11: no sheet pops up here — the customer is often at the counter to pay; «Клиенту не сказано ·
            // Отправить» under the invoice says it, one tap.)
            return true;
          })
        }
      >
        <InvoiceConfirmBody b={b} day={invDay} onDay={setInvDay} {...invRound} agreeing={phase === 'price'} onAddTrn={() => (setFinish(false), setCustomerOpen(true))} />
      </ConfirmModal>
      <ConfirmModal
        opened={!!amend}
        onClose={() => setAmend(null)}
        title={t('job.amendTitle', { number: inv?.number ?? '' })}
        confirmLabel={t('job.amend')}
        // v1.107 (the owner 22/12: «изменить выпущенный инвойс без отмены и перевыпуска»): the invoice itself, its number and day
        // kept; the accountant's way — under it.
        onConfirm={() =>
          run(async () => {
            const then = amend?.then;
            const number = inv?.number ?? '';
            const back = await editInvoice(oid);
            haptic('light');
            undoToast(t('job.invoiceOpen', { number }), t('common.undo'), () => void back().then((ok) => !ok && notifications.show({ color: 'orange', message: t('job.invoiceOpenKept') })));
            then?.();
            return true;
          })
        }
        secondary={{
          label: t('job.amendCredit'),
          color: 'gray',
          onClick: () =>
            run(async () => {
              const then = amend?.then;
              await amendInvoice(oid);
              haptic('light');
              then?.();
              return true;
            }),
        }}
      >
        <Text size="sm">{t('job.amendText')}</Text>
        {inv?.type === 'tax_invoice' && (
          <Text size="sm" c="orange.7" mt={6} data-amend-trn>
            {t('job.amendTrn')}
          </Text>
        )}
      </ConfirmModal>
      <ConfirmModal
        opened={confirmPicked}
        onClose={() => setConfirmPicked(false)}
        title={t('job.removeTitle')}
        confirmLabel={t('job.removeN', { n: pickedLines.length })}
        color="red"
        onConfirm={removePicked}
      >
        <Text size="sm">{t('job.removeText')}</Text>
      </ConfirmModal>
      <ConfirmModal
        opened={refuse}
        onClose={() => setRefuse(false)}
        title={t('job.refuseTitle')}
        confirmLabel={t('job.refused')}
        color="red"
        onConfirm={() =>
          run(async () => {
            const { done: left, undo } = await withUndo(oid, () => refuseAll(oid));
            haptic('light');
            // (Beside the board's list, v1.125, the job closed goes and the next car takes its place: said which one went, with «Отменить».)
            if (inPanel && left === 'closed') undoToast(t('job.refusedOne', { name: [b.vehicle.make, b.vehicle.model].filter(Boolean).join(' ') || t('payment.jobNo', { n: b.order.number }) }), t('common.undo'), () => void run(undo));
            return true;
          })
        }
      >
        <Text size="sm">{t('job.refuseText')}</Text>
      </ConfirmModal>
      <LazySheet opened={remove}>
        {(o) => (
          <DeleteJobModal
            order={b.order}
            opened={o}
            onClose={() => setRemove(false)}
            // The job's screen goes back first (it must not show an empty page), then the job is deleted.
            beforeDelete={async () => {
              if (stackBack) stackBack('/');
              else navigate('/');
              await new Promise((r) => setTimeout(r, 520));
            }}
          />
        )}
      </LazySheet>
      <SheetFor value={pay}>{(kind, o) => <PaymentModal
            b={b}
            opened={o}
            onClose={() => setPay(null)}
            // (the sheet's own step of the history goes first, then the job's: Back is not taken twice)
            // (a PC's sheets make no step; beside the board's list the board puts the next car there itself)
            onGone={() => {
              const go = () => (stackBack ? stackBack('/') : navigate('/'));
              if (phone) return afterStep(() => setPay(null), go);
              setPay(null);
              if (!inPanel) go();
            }}
            kind={kind}
          />}</SheetFor>
      <LazySheet opened={discountOpen}>{(o) => <DiscountSheet b={b} profit={profit} opened={o} onClose={() => setDiscountOpen(false)} />}</LazySheet>
      <LazySheet opened={customerOpen} keyboard>{(o) => <CustomerModal opened={o} onClose={() => setCustomerOpen(false)} customer={c} orderId={oid} />}</LazySheet>
      <SendDialog customer={c} request={sv.send} onClose={() => sv.setSend(null)} onSent={() => void syncStage(oid)} />
      <SendDialog customer={c} request={send} onClose={() => setSend(null)} />
    </>
  );
}
