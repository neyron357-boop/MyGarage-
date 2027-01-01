import { Button, Modal, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconBrandWhatsapp, IconChevronDown, IconChevronRight, IconCircle, IconCircleCheckFilled, IconShoppingCart, IconUsers } from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { db } from '../../db/db';
import { buyStep, buySum, buyWords, cashShort, clientStep, mechanicStep, ownerStep, whenShort, type BuyOkLine, type BuyPay } from '../../domain/buyOk';
import { formatDateTime, formatDate, nowIso } from '../../domain/dates';
import { isAside, unpriced } from '../../domain/flow';
import { pointIn } from '../../domain/garagePlace';
import { paidNet } from '../../domain/invoice';
import { asOnJob, draftLines } from '../../domain/lineGroups';
import { itemTitle } from '../../domain/items';
import { formatAed } from '../../domain/money';
import { consentOf } from '../../domain/jobStatus';
import { offerSource, priceSaidAt } from '../../domain/offerSource';
import { priceOldDays } from '../../domain/shopTalk';
import { shopAsksNow } from '../../domain/shopNow';
import { shopRoute } from '../../domain/shopRoute';
import { buyChoice, collectOf, collectWhens, orderable, orderKind, takenFirst, toBuy, type BuyChoice, type CollectWhen } from '../../domain/supplierOrder';
import { shopsLine, shortSupplier } from '../../domain/suppliers';
import type { OrderItem, PartOffer, Supplier } from '../../domain/types';
import { waAutoOf, type WaTarget } from '../../domain/waAuto';
import { agreeByClient, askOwner, backToDraft, buysGoing, confirmByOwner, openBuyOf, ownerAskOnWay, ownerAskWords, takeBackClient, takeBackOk, takeOutOfDraft, type BuyAsk } from '../../services/buyOk';
import { onlyMoved, type DraftMoved } from '../../services/lineGroups';
import { openCreditors } from '../../services/debtPay';
import { cashState } from '../../services/money';
import type { OrderBundle } from '../../services/orders';
import { askStill, stillsOnWay, type StillPick } from '../../services/shopAnswers';
import { orderedByHand, orderFromSupplier, type BuyPick, type OrderByHand } from '../../services/supplierOrder';
import { saveWaAuto } from '../../services/waAuto';
import { useWaAsks } from '../../services/waConfirm';
import { useHeldMarks } from '../../services/waSentMarks';
import { waShotCan } from '../../services/waShot';
import { chatOfNumber, chatOfPhone, waCan, waReady } from '../../services/whatsapp';
import { SheetFor } from '../../ui/lazy';
import { ShotSheet } from '../whatsapp/ShotSheet';
import { copyText } from '../../ui/clipboard';
import { ConfirmModal, Money, MoneyInput, undoToast } from '../../ui/components';
import { Fold } from '../../ui/Fold';
import { haptic } from '../../ui/haptics';
import { useAction, useErrorText, usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { holdKeyboard } from '../../ui/keyboard';
import { useWaSel } from '../../ui/waSel';
import { CustomerLineView, useCustomerLine } from '../customers/CustomerLine';
import { ChatPicker } from '../whatsapp/ChatPicker';
import { usePasteFiles } from '../whatsapp/Files';
import { partsAsked, partsSince, partStops } from '../../services/partChecks';
import { BuyByHand, BuyPayRow, BuySteps, type StepsHandle, type Who } from './BuyOk';
import { SupplierChips } from './PartTools';

/*
 * «Заказать» (audit 27/11: ~15 taps and a typed «беру» for each part). v1.108 (the owner's note №118: «можно выбрать только
 * предложенные приложением; сделать так, чтобы можно было выбрать все или несколько позиций из заказа с ценами, выбрать поставщика и
 * отправить. Также доработай дизайн»): every part of the job is a row — a tap takes it or leaves it, its price on the right (a tap —
 * the offers to choose from and the price typed); «Кому» — each from whom offered it, or one supplier for all; when they are
 * collected; «Заказать · N» — one message to each supplier (through «Проверить и отправить»), the lines «заказано» once it went.
 * v1.111 (№128, «золотое правило»): first the customer agrees to these parts, then the owner confirms the purchase and how it is paid —
 * and only then the order goes to the shops (features/job/BuyOk.tsx). One big button — the step that is next.
 * v1.118 (№137: «сделай так чтобы из черновика тоже было отправлят заказы и тд»): opened on the manager's draft — `only`, its parts, by the
 * same three steps; the first yes takes them into the job (services/buyOk.ts), the sheet stays on them, the job's tab opens under it
 * (`onTab`).
 * v1.159 (№33 «Как в банке»): the sum of the purchase first, under it whose yes is there and whose is not; the rest — quiet rows, each
 * opened where it stands: «Магазины» (the parts with their prices, the shops), «Забрать», «Оплата»; «Маршрут» — the maps with every shop.
 * One button below does the next step by itself (domain/buyOk.ts `buyStep`).
 */

type SetName = 'shops' | 'when' | 'pay';

/** A quiet row: a word and what it stands at; a tap opens what changes it, in place. */
function BuySet({ name, label, value, warn, open, onToggle, children }: { name: SetName; label: string; value: ReactNode; /** Said under the word, in orange, while it is closed. */ warn?: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <div className="buy-set" data-buy-set={name} data-open={open || undefined}>
      <button type="button" className="buy-set-line" aria-expanded={open} onClick={onToggle}>
        <span className="buy-set-word">
          {label}
          {warn && !open && <span className="buy-set-warn">{warn}</span>}
        </span>
        <span className="buy-set-value tnum">{value}</span>
        <IconChevronRight size={18} stroke={2} className="buy-set-chev" aria-hidden />
      </button>
      <Fold open={open} lazy>
        {children}
      </Fold>
    </div>
  );
}

export function BuySheet({ b, opened, onClose, only, onTab, onParts }: { b: OrderBundle; opened: boolean; onClose: () => void; only?: readonly string[]; onTab?: (group: string) => void; /** v1.133: the parts' confirmations. */ onParts?: () => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'en' ? 'en' : 'ru';
  const errorText = useErrorText();
  const { run, busy } = useAction({ exclusive: true });
  const docLang = b.order.docLanguage ?? 'en';
  // Those still to buy first; what is ordered or here already after them, not taken by itself.
  const scope = useMemo(() => (only ? asOnJob(b.order, b.items, only) : b.items), [b.order, b.items, only]);
  const parts = useMemo(() => {
    const all = scope.filter(orderable);
    return [...all.filter(toBuy), ...all.filter((i) => !toBuy(i))];
  }, [scope]);
  const [to, setTo] = useState<string | undefined>(undefined);
  const [offer, setOffer] = useState<Record<string, string>>({});
  const [price, setPrice] = useState<Record<string, number | null>>({});
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  // v1.111: as the owner was asked about each part — the shop, its offer, the price (the sheet opened again on a purchase he knows of).
  const [known, setKnown] = useState<Record<string, BuyOkLine>>({});
  const [wayPicked, setWay] = useState<BuyPay>();
  const phone = usePhone();
  const [open, setOpen] = useState<string | null>(null);
  const whens = collectWhens();
  // (the sheet stays made between its openings: «сегодня 17:00» picked by itself in the morning is past by the evening)
  const [picked, setWhen] = useState<CollectWhen>('evening');
  const when = whens.includes(picked) ? picked : 'morning';
  const offersOf = (i: OrderItem): PartOffer[] => (i.offers ?? []).filter((o) => !o.na && !!o.supplierId && (!to || o.supplierId === to));
  const ids = [...new Set([to, ...Object.values(known).map((l) => l.supplierId), ...parts.flatMap((i) => [i.supplierId, ...(i.offers ?? []).map((o) => o.supplierId)])].filter((x): x is string => !!x))].sort();
  const suppliers = useScreenLiveQuery(() => db.suppliers.bulkGet(ids), [ids.join()]);
  const nameOf = (id?: string) => shortSupplier((suppliers ?? []).find((s): s is Supplier => !!s && s.id === id)?.name ?? t('buy.supplier'));
  const choiceOf = (i: OrderItem): BuyChoice => {
    const picked = offersOf(i).find((o) => o.id === offer[i.id]);
    const l = known[i.id];
    // (another shop picked for all — its own offers and prices, not those the owner was asked about)
    const as = l && (!to || to === l.supplierId) ? l : undefined;
    const c: BuyChoice = picked
      ? { supplierId: picked.supplierId, offer: picked, costFils: picked.costFils || undefined }
      : as
        ? { supplierId: as.supplierId, offer: offersOf(i).find((o) => o.id === as.offerId) ?? offersOf(i).find((o) => o.supplierId === as.supplierId && o.costFils === as.costFils), costFils: as.costFils }
        : buyChoice(i, to);
    const typed = price[i.id];
    // (a price typed here is the manager's word — no longer another supplier's)
    return typed === undefined ? c : { ...c, costFils: typed ?? undefined, priceOf: undefined };
  };
  const rows = parts.map((i) => ({ i, c: choiceOf(i) }));
  // Taken by itself: what the customer agreed to and is still to buy — with nobody picked for all, only what has a supplier (none has —
  // all: one is picked next).
  const asked = consentOf(b.customer) === 'ask';
  const taken = takenFirst(parts, asked);
  const waits = (i: OrderItem) => toBuy(i) && !taken(i);
  const someKnown = rows.some(({ i, c }) => taken(i) && c.supplierId);
  // In an order on its way to the shop already («Позже», WhatsApp away): not taken again by itself.
  useHeldMarks();
  const going = buysGoing();
  const isOn = (i: OrderItem, c: BuyChoice) => ticked[i.id] ?? (taken(i) && !going.has(i.id) && (!!to || !someKnown || !!c.supplierId));
  const chosen = rows.filter(({ i, c }) => isOn(i, c));
  const lost = chosen.filter(({ c }) => !c.supplierId).length;
  const bySupplier = new Map<string, typeof chosen>();
  for (const x of chosen) if (x.c.supplierId) bySupplier.set(x.c.supplierId, [...(bySupplier.get(x.c.supplierId) ?? []), x]);
  const offered = [...new Set(parts.flatMap((i) => (i.offers ?? []).filter((o) => !o.na).map((o) => o.supplierId)).filter((x): x is string => !!x))];
  // How it is paid: cash while the cash box has enough for all of it; not — the card, by itself.
  const cash = useScreenLiveQuery(() => (opened ? cashState().then((c) => c.expected) : undefined), [opened]);
  const { sum: total, vat } = buySum(chosen.map(({ i, c }) => ({ item: i, costFils: c.costFils, supplierId: c.supplierId })));
  const short = cash === undefined ? 0 : cashShort(total, cash);
  const pay: BuyPay = short && (wayPicked ?? 'cash') === 'cash' ? 'card' : (wayPicked ?? 'cash');
  // The two yeses, read from the job's own records.
  const words = useMemo(() => buyWords(b.events), [b.events]);
  const client = clientStep({ items: chosen.map(({ i }) => i), consent: consentOf(b.customer), decisions: b.decisions, versions: b.versions, words });
  const bare = chosen.filter(({ c }) => !c.costFils);
  const lines = chosen.filter(({ c }) => !!c.costFils).map(({ i, c }) => ({ itemId: i.id, qty: i.qty, costFils: c.costFils!, supplierId: c.supplierId }));
  const owner = ownerStep(bare.length ? [] : lines, pay, words);
  // The question to him on its way — about these very parts.
  useWaAsks();
  const way = ownerAskOnWay(b.order.id);
  const onWay = way && ownerStep(lines, pay, { asks: [{ ...way.note, at: '' }], oks: [], shots: [] }).state === 'asked' ? way.state : undefined;
  const clientOk = client.state === 'ok' || client.state === 'free';
  // v1.133: which part it is — the mechanic's word before the order (services/buyOk.ts `buyGate` holds it too).
  const stopsKey = chosen.map(({ i }) => i.id).join();
  const mech = useScreenLiveQuery(async () => ({ on: !!(await partsSince()), stops: await partStops(b.order, b.vehicle, chosen.map(({ i }) => i)), asked: await partsAsked(chosen.map(({ i }) => i.id)) }), [stopsKey, b.items, b.vehicle]);
  const stopped = chosen.filter(({ i }) => mech?.stops.has(i.id));
  const mechanic = mechanicStep(chosen.map(({ i }) => ({ stops: mech?.stops.get(i.id) ?? [], asked: !!mech?.asked.has(i.id) })));
  // v1.159: the mechanic is asked first; the manager may go on with the yeses meanwhile (a tap on the row).
  const [later, setLater] = useState(false);
  const step = buyStep({ picked: chosen.length, noShop: lost, noPrice: bare.length, mechanic, later, client: client.state, owner: owner.state, asking: onWay === 'going' });
  const turn: Who | undefined = step === 'client' ? 'client' : step === 'ask' || step === 'confirm' ? 'owner' : undefined;
  const next: Who | undefined = step !== 'mechanic' ? undefined : !clientOk ? 'client' : owner.state !== 'ok' ? 'owner' : undefined;
  const steps = useRef<StepsHandle>(null);
  const [off, setOff] = useState<Who>();
  // (whose yes the dialog is about — while it goes away too)
  const offOf = useRef<Who>('owner');
  if (off) offOf.current = off;
  const [picking, setPicking] = useState(false);
  const [sets, setSets] = useState<Partial<Record<SetName, boolean>>>({});
  const toggle = (name: SetName) => (setSets((x) => ({ ...x, [name]: !x[name] })), haptic('selection'));
  const [byHand, setByHand] = useState<{ id: string; name: string; order: OrderByHand; of: string }[]>([]);
  // What was made ready for a shop holds while its parts, prices, payment and time are the same and both yeses are there.
  const ofShop = (id: string) => JSON.stringify([pay, when, lines.filter((l) => l.supplierId === id)]);
  const handNow = step === 'go' ? byHand.filter((h) => h.of === ofShop(h.id)) : [];
  const ready = useWaSel(waReady);
  const boss = waAutoOf(b.settings.waAuto).boss.to;
  // v1.113 (the calm-decisions audit, A22): a shop's price of days ago — said on its row, asked again by one tap before the order.
  const now = nowIso();
  const askedAt = useMemo(() => {
    const out = new Map<string, string>();
    for (const e of b.events) if (e.type === 'shop_asked') for (const id of (e.payload?.itemIds as string[] | undefined) ?? []) out.set(`${e.payload?.supplierId}:${id}`, e.at);
    return out;
  }, [b.events]);
  // Being asked already: prepared in «Проверить и отправить», or handed over and not gone.
  const asking = stillsOnWay(b.order.id);
  const saidAt = (o: PartOffer) => offerSource(o, b.order.asks)?.at ?? '';
  /** Its price, how many days old; asked about it since — when; another one said since — `now` (the line keeps the price the manager set). */
  const oldOf = (i: OrderItem, c: BuyChoice): OldPrice | undefined => {
    if (!toBuy(i) || going.has(i.id) || !c.supplierId) return undefined;
    const asked = askedAt.get(`${c.supplierId}:${i.id}`);
    // (looked for among his offers, not on the choice: the one the owner was asked about may be gone, its price with it)
    const since = asked ? (i.offers ?? []).filter((o) => o.supplierId === c.supplierId && !o.na && !!o.costFils && saidAt(o) > asked && (!c.offer || c.offer.unsure || o.unsure || o.kind === c.offer.kind)).sort((x, y) => Number(y.kind === c.offer?.kind) - Number(x.kind === c.offer?.kind) || saidAt(y).localeCompare(saidAt(x))) : [];
    // («the same» said to it since — it holds)
    const holds = !!asked && ((c.offer?.costFils === c.costFils && (c.offer?.still ?? '') > asked) || (i.shopSaid?.price?.fils === c.costFils && i.shopSaid?.by === c.supplierId && (i.shopSaid?.price?.at ?? '') > asked));
    if (!holds && since.length && c.costFils && !since.some((o) => o.costFils === c.costFils)) return { now: since[0].costFils };
    // v1.137: he said another price by himself since the customer agreed — said here too, before anything is ordered at the old one
    const raised = holds ? undefined : shopAsksNow(i);
    if (raised && raised.supplierId === c.supplierId && raised.was === c.costFils) return { now: raised.fils };
    if (asking.has(`${c.supplierId}:${i.id}`)) return { going: true };
    const at = priceSaidAt(i, c, b.order.asks);
    const days = priceOldDays(at, (c.costFils ?? 0) * i.qty, now);
    if (!days) return undefined;
    return { days, ...(asked && asked > at! ? { asked } : {}) };
  };
  /** The shop said since that it has none: its price stands on the line, the part is not there. */
  const goneOf = (i: OrderItem, c: BuyChoice): boolean => {
    const his = (i.offers ?? []).filter((o) => o.supplierId === c.supplierId);
    if (!toBuy(i) || !c.supplierId || !his.length || his.some((o) => !o.na)) return false;
    // (his «no» after that price was said or asked about — a price agreed by phone after it is not «gone»)
    const price = priceSaidAt(i, c, b.order.asks) ?? askedAt.get(`${c.supplierId}:${i.id}`);
    return !!price && his.some((o) => saidAt(o) > price);
  };
  const old = chosen.filter(({ i, c }) => {
    const o = oldOf(i, c);
    return !!o?.days && !o.asked && !goneOf(i, c);
  });
  const askOld = () =>
    run(async () => {
      const by = new Map<string, StillPick[]>();
      for (const { i, c } of old) by.set(c.supplierId!, [...(by.get(c.supplierId!) ?? []), { itemId: i.id, costFils: c.costFils!, offer: c.offer }]);
      let went = false;
      let failed: unknown;
      // (a shop with no WhatsApp does not keep the others from being asked)
      for (const [id, picks] of by) {
        try {
          went = (await askStill(b.order.id, id, picks)) || went;
        } catch (e) {
          failed ??= e;
        }
      }
      if (failed) throw failed;
      if (!went) return;
      haptic('success');
      // («Проверить и отправить» comes up over the job)
      onClose();
    });
  // Whose debt and money this is (C2, C14): his cars gone unpaid, what he has already paid for this job.
  const his = useCustomerLine(opened ? b.order.customerId : undefined, true);
  const prepaid = paidNet(b.payments);
  // A shop that gives nothing on credit any more (C29) — with «В долг» picked: said, with what is owed to it.
  const cashOnly = pay === 'credit' ? [...bySupplier.keys()].flatMap((id) => (suppliers ?? []).filter((s): s is Supplier => !!s && s.id === id && !!s.cashOnly)) : [];
  const owed = useScreenLiveQuery(() => (cashOnly.length ? openCreditors(1000) : undefined), [cashOnly.map((s) => s.id).join()]);
  const asks = (): BuyAsk[] => chosen.map(({ i, c }) => ({ itemId: i.id, costFils: c.costFils, supplierId: c.supplierId, offerId: c.offer?.id }));

  // Opened again: the parts, prices, shops and the way of payment as the owner was asked about them — until they are ordered.
  const restored = useRef<string>();
  // What this sheet took out of the draft: a yes taken back by × puts it there again, as «Отменить» does.
  const took = useRef<{ who: Who | 'order'; ok?: string; moved: DraftMoved; undo: (only?: readonly string[]) => Promise<void> }[]>([]);
  useEffect(() => {
    if (!opened) return;
    took.current = [];
    setSets({});
    setLater(false);
    // (a question that could not be sent is not what he knows — only when there is nothing else)
    // (of these parts: the job's own purchase and the draft's are two)
    const told = openBuyOf({ events: b.events, items: scope });
    const mine = way && way.note.lines.some((l) => parts.some((i) => i.id === l.itemId)) ? way : undefined;
    const was = mine && (mine.state !== 'failed' || !told) ? mine.note : told;
    if (!was || restored.current === was.id) return;
    restored.current = was.id;
    const still = was.lines.filter((l) => parts.some((i) => i.id === l.itemId && toBuy(i) && !going.has(i.id)));
    if (!still.length) return;
    setTo(undefined);
    setOffer({});
    setTicked(Object.fromEntries(parts.map((i) => [i.id, still.some((l) => l.itemId === i.id)])));
    setPrice({});
    setKnown(Object.fromEntries(still.map((l) => [l.itemId, l])));
    setWay(was.pay);
    // (read once as the sheet opens: what is changed in it since is the manager's)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);

  const shot = useCallback(
    (who: Who, files: File[]) => {
      const pics = files.filter((f) => f.type.startsWith('image/'));
      if (pics.length) yes.current(who, { by: 'shot', files: pics });
    },
    [],
  );
  const yes = useRef<(who: Who, how: { by: 'shot' | 'spoken'; files?: File[] }) => void>(() => undefined);
  yes.current = (who, how) =>
    void run(async () => {
      // (as it is paid now — his word is on this: a part left out later does not turn the card back into cash)
      if (who === 'owner') setWay(pay);
      const done = who === 'client' ? await agreeByClient(b.order.id, chosen.map(({ i }) => i.id), how) : await confirmByOwner(b.order.id, how, asks(), pay);
      haptic('success');
      const mine = done.moved && { who, ...('id' in done ? { ok: done.id } : {}), moved: done.moved, undo: done.undo };
      if (mine) took.current.push(mine);
      if (done.moved) onTab?.(done.moved.to);
      const said = t(`buyOk.done.${who}`);
      // (two lines: what was said, where the parts are now)
      undoToast(done.moved ? <>{said}<br />{t('buyOk.inJob')}</> : said, t('common.undo'), () =>
        void run(async () => {
          await done.undo();
          took.current = took.current.filter((x) => x !== mine);
          if (mine) onTab?.(mine.moved.draft.id);
        }),
      );
    });
  // ×: his word is taken back — and what it took out of the draft is there again. The customer's — of the parts picked here, and only them:
  // one ordered meanwhile, or not picked, keeps his yes (`ClientStep.here`). The owner's — his words about them (`OwnerStep.okIds`), not one
  // about other parts.
  const takeOff = async (who: Who) => {
    const ids = who === 'client' ? client.here : chosen.map(({ i }) => i.id);
    const mine = took.current.filter((x) => (x.ok ? who === 'owner' && owner.okIds.includes(x.ok) : (x.who === who || x.who === 'order') && x.moved.were.lines.some((l) => ids.includes(l.id))));
    for (const x of mine.filter((m) => m.who === who).reverse()) await x.undo(who === 'client' ? ids : undefined);
    await (who === 'client' ? takeBackClient(b.order.id, ids) : takeBackOk(b.order.id, owner.okIds));
    for (const x of mine.filter((m) => m.who === 'order')) await x.undo(ids);
    // (what is left of a yes on several parts can be taken back later)
    const now = new Map((await db.items.bulkGet(mine.flatMap((x) => x.moved.were.lines.map((l) => l.id)))).flatMap((i) => (i ? [[i.id, i] as const] : [])));
    took.current = took.current.filter((x) => !mine.includes(x) || x.moved.were.lines.some((l) => now.get(l.id) && !isAside(now.get(l.id)!)));
    const back = mine.find((x) => x.moved.were.lines.some((l) => now.get(l.id) && isAside(now.get(l.id)!)));
    if (back) onTab?.(back.moved.draft.id);
  };
  // v1.131 (№153): «Скрин» — the chat of the one whose yes it is, photographed of WhatsApp Web; no such server, no number — the gallery.
  const [taking, setTaking] = useState<Who | null>(null);
  const hisPhone = b.customer?.whatsapp || b.customer?.phone;
  const take = (who: Who): boolean => {
    if (!waShotCan() || !(who === 'owner' ? boss : hisPhone)) return false;
    setTaking(who);
    return true;
  };
  // A screenshot pasted on a computer — for the row whose turn it is.
  usePasteFiles(opened && !!turn, (files) => turn && shot(turn, files));

  const askNow = (to?: WaTarget) =>
    run(async () => {
      const r = await askOwner(b.order.id, asks(), pay, { to });
      if (r.state === 'none') return shareAsk();
      setWay(pay);
      haptic('success');
      // «Проверить и отправить» comes up over the job; the sheet opens again as it was.
      onClose();
    });
  // Without the garage's WhatsApp — the same words by the phone's own share sheet (a PC — copied): asked from that moment.
  const shareAsk = async () => {
    const text = ownerAskWords({
      order: b.order,
      customer: b.customer,
      vehicle: b.vehicle,
      settings: b.settings,
      rows: chosen.map(({ i, c }) => ({ item: i, costFils: c.costFils, supplier: (suppliers ?? []).find((s) => s?.id === c.supplierId) ?? undefined, kind: orderKind(i, c.offer), brand: c.offer?.brand ?? (i.brand?.trim() || undefined) })),
      client,
      pay,
      cashFils: cash,
    });
    const sharing = typeof navigator.share === 'function' && phone;
    try {
      if (sharing) await navigator.share({ text });
      else if (!(await copyText(text))) throw new Error('copy');
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return;
      throw e;
    }
    await askOwner(b.order.id, asks(), pay, { share: true });
    setWay(pay);
    haptic('success');
    if (!sharing) notifications.show({ color: 'green', message: t('buyOk.copied') });
  };
  const saidWhen = (x: { how?: string; at?: string }) => [x.how ? t(`buyOk.how.${x.how}`) : '', x.at ? formatDateTime(x.at) : ''].filter(Boolean).join(' · ');
  const ask = () => {
    if (!waCan()) return void run(shareAsk);
    if (boss) return void askNow();
    if (ready) return setPicking(true);
    void run(shareAsk);
  };
  // The owner's chat picked here: the boss of the automation from now on — its reports stay as they were set (as «Владельцу на проверку»).
  const pickOwner = (to: WaTarget) => {
    void saveWaAuto('boss', b.settings.waAuto?.boss?.on === undefined ? { to, on: false } : { to });
    void askNow(to);
  };

  const go = () =>
    run(async () => {
      let failed: unknown;
      const hand: typeof byHand = [];
      // (the owner's word from before still holds, the parts put back into the draft since: into the job, or no order is made of them)
      const inDraft = only ? draftLines(b.order, b.items).filter((i) => chosen.some((x) => x.i.id === i.id)) : [];
      const moved = inDraft.length ? await takeOutOfDraft(b.order.id, inDraft.map((i) => i.id)) : null;
      if (moved) {
        onTab?.(moved.to);
        const mine = { who: 'order' as const, moved, undo: (only?: readonly string[]) => backToDraft(onlyMoved(moved, only)) };
        took.current.push(mine);
        undoToast(t('lg.draftMoved', { n: moved.were.lines.length }), t('common.undo'), () =>
          void run(async () => {
            await mine.undo();
            took.current = took.current.filter((x) => x !== mine);
            onTab?.(moved.draft.id);
          }),
        );
      }
      for (const [supplierId, list] of bySupplier) {
        const picks: BuyPick[] = list.map(({ i, c }) => ({ itemId: i.id, offerId: c.offer?.id, costFils: c.costFils ?? null }));
        try {
          const r = await orderFromSupplier(b.order.id, supplierId, picks, collectOf(when), pay);
          // No WhatsApp of the garage here: nothing went — the manager sends it himself, below.
          if (r.byHand) hand.push({ id: supplierId, name: nameOf(supplierId), order: r.byHand, of: ofShop(supplierId) });
          // Handed over: not a second time, should the next supplier's not go.
          else setTicked((x) => ({ ...x, ...Object.fromEntries(list.map(({ i }) => [i.id, false])) }));
        } catch (e) {
          failed ??= e;
        }
      }
      if (hand.length) setByHand(hand);
      if (failed) throw failed;
      if (hand.length) return;
      haptic('success');
      // (seen and not sent, or dropped in «Проверить и отправить» — the sheet opens on this purchase again)
      restored.current = undefined;
      onClose();
    }).catch((e) => notifications.show({ color: 'red', message: errorText(e) }));
  const sentByHand = (id: string) => {
    const x = handNow.find((h) => h.id === id);
    if (!x) return;
    const left = handNow.filter((h) => h.id !== id);
    void run(async () => {
      const done = await orderedByHand(x.order);
      setTicked((was) => ({ ...was, ...Object.fromEntries(x.order.buy.lines.map((l) => [l.itemId, false])) }));
      setByHand(left);
      undoToast(t('buyOk.ordered', { name: x.name }), t('common.undo'), () =>
        void run(async () => {
          await done.undo();
          // (to order again: its parts taken as before, the big button back)
          setTicked((was) => ({ ...was, ...Object.fromEntries(x.order.buy.lines.map((l) => [l.itemId, true])) }));
          setByHand([]);
        }),
      );
      if (left.length) return;
      restored.current = undefined;
      onClose();
    });
  };
  /** «Магазины» opened, `sel` in sight once it has unfolded. */
  const showShops = (sel: string) => {
    const was = !!sets.shops;
    setSets((x) => ({ ...x, shops: true }));
    window.setTimeout(() => document.querySelector(`.buy-sheet ${sel}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), was ? 60 : 340);
  };
  const main = () => {
    if (step === 'parts' || step === 'supplier') {
      haptic('selection');
      showShops(step === 'parts' ? '[data-buy-part]' : '[data-buy-to-row]');
    } else if (step === 'price') {
      const row = bare[0].i;
      if (open !== row.id || !sets.shops) openRow(row);
      showShops(`[data-buy-part="${row.id}"]`);
    } else if (step === 'client') yes.current('client', { by: 'spoken' });
    else if (step === 'ask') ask();
    else if (step === 'confirm') steps.current?.pick('owner');
    else if (step === 'mechanic') onParts?.();
    else void go();
  };
  const label = {
    parts: t('buy.pickParts'),
    supplier: t('buy.pickSupplier'),
    price: t('buyOk.needPrice', { n: bare.length }),
    client: t('buyOk.yes.client'),
    mechanic: t('pc.ask', { n: stopped.length }),
    ask: t('buyOk.ask'),
    confirm: t('buyOk.okShot'),
    // (that it is with VAT — said under the sum on top)
    go: total ? t('buy.goSum', { sum: formatAed(total, lang, false) }) : t('buy.go', { n: chosen.length }),
  }[step];
  const openRow = (i: OrderItem) => {
    const opening = open !== i.id || !sets.shops;
    // Nothing to choose from — the price is typed at once (the keyboard in this very tap).
    if (opening && !offersOf(i).length) holdKeyboard();
    setOpen(opening ? i.id : null);
    haptic('selection');
  };
  // What is not right about the parts' prices or shops — said on the closed row too.
  const warns = chosen.flatMap(({ i, c }) => {
    const o = oldOf(i, c);
    const word = !c.supplierId ? (bySupplier.size ? t('buy.noSupplier') : '') : goneOf(i, c) ? t('buy.gone') : o?.now ? t('buy.nowPrice', { sum: formatAed(o.now, lang, false) }) : o?.days && !o.asked ? t('buy.old', { n: o.days }) : c.priceOf ? t('buy.priceOf', { name: nameOf(c.priceOf) }) : '';
    return word ? [word] : [];
  });
  const shopIds = [...bySupplier.keys()];
  // v1.159: the maps with the shops of this purchase — to drive to, not when it is brought.
  const route = suppliers && when !== 'deliver' ? shopRoute(shopIds.flatMap((id) => suppliers.filter((s): s is Supplier => s?.id === id)), b.settings.place?.point ?? pointIn(b.settings.googleMapsUrl)) : undefined;
  const wrote = useWaSel((s) => {
    const last = client.state === 'asked' && client.at ? chatOfPhone(hisPhone, s)?.last : undefined;
    return !!last && !last.me && last.t > Date.parse(client.at!);
  });
  const shotBy = step === 'client' ? 'client' : step === 'ask' ? 'owner' : undefined;
  return (
    <Modal opened={opened} onClose={onClose} title={t('buy.title')} classNames={{ content: 'sheet-grouped buy-sheet' }}>
      <Stack gap={10}>
        <div className="buy-sum" data-buy-sum>
          <div className="buy-sum-figure">{total ? <Money fils={total} bare roll /> : <span className="buy-sum-none">—</span>}</div>
          <div className="buy-sum-sub tnum">
            {parts.length ? t('buyOk.parts', { count: chosen.length }) : t('buy.none')}
            {total > 0 && ` · ${vat ? t('price.withVat') : t('buy.noVat')}`}
            {bare.length > 0 && (
              <>
                {' · '}
                <span className="buy-row-warn">{t('buy.bare', { n: bare.length })}</span>
              </>
            )}
          </div>
          {(!!his?.owesFils || prepaid > 0) && (
            <div className="buy-client" data-buy-client>
              {his && <CustomerLineView line={his} debt />}
              {prepaid > 0 && (
                <span className="tnum" data-buy-prepaid>
                  {t('buy.prepaid', { sum: formatAed(prepaid, lang) })}
                </span>
              )}
            </div>
          )}
        </div>
        {parts.length > 0 && (
          <BuySteps
            handle={steps}
            client={client}
            wrote={wrote}
            of={chosen.length}
            owner={owner}
            boss={boss?.name}
            onWay={onWay}
            noPrice={chosen.filter(({ i }) => i.approvalState !== 'approved' && unpriced(i)).length}
            turn={turn}
            next={next}
            onNext={() => (setLater(true), haptic('selection'))}
            busy={busy}
            onTake={take}
            onShot={shot}
            onSpoken={(who) => yes.current(who, { by: 'spoken' })}
            onOff={setOff}
            mechanic={mech?.on && chosen.length ? { step: mechanic, left: stopped.length, open: onParts } : undefined}
          />
        )}
        {parts.length > 0 && (
          <div className="ios-group buy-sets">
            <BuySet
              name="shops"
              label={t(shopIds.length < 2 ? 'buy.shop' : 'buy.shops')}
              value={!suppliers ? '' : !shopIds.length ? t('buy.notPicked') : shopsLine(shopIds.map(nameOf))}
              warn={warns.length ? [warns[0], warns.length > 1 ? `+${warns.length - 1}` : ''].filter(Boolean).join(' ') : undefined}
              open={!!sets.shops}
              onToggle={() => toggle('shops')}
            >
              <div className="buy-set-in" data-buy-to-row>
                <SupplierChips
                  value={to}
                  onChange={(id) => {
                    setTo(id);
                    setOffer({});
                  }}
                  make={b.vehicle.make}
                  first={offered}
                  label={t('buy.to')}
                  lead={
                    offered.length > 0 || Object.keys(known).length > 0 || parts.some((i) => i.supplierId) ? (
                      <button type="button" className="chip" data-active={!to} onClick={() => (setTo(undefined), setKnown({}), setOffer({}), haptic('selection'))} data-buy-as-offered>
                        <IconUsers size={16} stroke={2} aria-hidden />
                        {t('buy.asOffered')}
                      </button>
                    ) : undefined
                  }
                />
              </div>
              <div className="buy-rows">
                {rows.map(({ i, c }) => (
                  <BuyRow
                    key={i.id}
                    i={i}
                    c={c}
                    on={isOn(i, c)}
                    open={open === i.id}
                    name={itemTitle(i, docLang)}
                    from={to ? undefined : c.supplierId ? nameOf(c.supplierId) : null}
                    priceOf={c.priceOf ? nameOf(c.priceOf) : undefined}
                    offers={offersOf(i)}
                    waits={waits(i)}
                    going={going.has(i.id)}
                    old={oldOf(i, c)}
                    gone={goneOf(i, c)}
                    nameOf={nameOf}
                    onTick={() => (setTicked((x) => ({ ...x, [i.id]: !isOn(i, c) })), haptic('selection'))}
                    onOpen={() => openRow(i)}
                    onOffer={(o) => {
                      setOffer((x) => ({ ...x, [i.id]: o.id }));
                      setPrice(({ [i.id]: _, ...rest }) => rest);
                      setTicked((x) => ({ ...x, [i.id]: true }));
                      haptic('selection');
                    }}
                    onPrice={(fils) => setPrice((x) => ({ ...x, [i.id]: fils ?? null }))}
                  />
                ))}
              </div>
              {old.length > 0 && ready && (
                <div className="buy-set-in">
                  <Button variant="light" color="gray" fullWidth leftSection={<IconBrandWhatsapp size={18} />} loading={busy} onClick={() => void askOld()} data-buy-still>
                    {t('buy.still', { n: old.length })}
                  </Button>
                </div>
              )}
            </BuySet>
            <BuySet name="when" label={t('buy.when')} value={t(`buy.whens.${when}`)} open={!!sets.when} onToggle={() => toggle('when')}>
              <div className="buy-set-in">
                <div className="chip-row fade-row" role="radiogroup" aria-label={t('buy.when')}>
                  {whens.map((w) => (
                    <button key={w} type="button" role="radio" aria-checked={when === w} className="chip" data-active={when === w} onClick={() => (setWhen(w), haptic('selection'))} data-buy-when={w}>
                      {t(`buy.whens.${w}`)}
                    </button>
                  ))}
                </div>
              </div>
            </BuySet>
            <BuySet name="pay" label={t('buyOk.pay')} value={t(`buyOk.pays.${pay}`)} open={!!sets.pay} onToggle={() => toggle('pay')}>
              <BuyPayRow pay={pay} onPay={setWay} cashFils={cash} short={short} />
            </BuySet>
            {/* (said with the row closed too: the shop will not give it) */}
            {cashOnly.map((s) => {
              const left = owed?.find((x) => x.pick.kind === 'supplier' && x.pick.id === s.id)?.leftFils;
              return (
                <div key={s.id} className="buy-note" data-buy-cash-only={s.id}>
                  {[t('buy.cashOnly', { name: shortSupplier(s.name) }), left ? t('buy.weOwe', { sum: formatAed(left, lang) }) : ''].filter(Boolean).join(' · ')}
                </div>
              );
            })}
            {route && (
              <div className="buy-set">
                <a className="buy-set-line" href={route.url} target="_blank" rel="noopener noreferrer" data-buy-route>
                  <span className="buy-set-word">{t('buy.route')}</span>
                  <span className="buy-set-value tnum">{route.known < route.of ? t('buy.placesOf', { n: route.known, count: route.of }) : t('buy.places', { count: route.of })}</span>
                  <IconChevronRight size={18} stroke={2} className="buy-set-chev" aria-hidden />
                </a>
              </div>
            )}
          </div>
        )}
        <div className="sheet-footer">
          {handNow.length > 0 ? (
            <BuyByHand list={handNow} onSent={sentByHand} />
          ) : (
            <>
              {/* to several shops: how much to each */}
              {step === 'go' && bySupplier.size > 1 && (
                <div className="buy-to tnum" data-buy-to>
                  {[...bySupplier].map(([id, list]) => `${nameOf(id)} ${formatAed(buySum(list.map(({ i, c }) => ({ item: i, costFils: c.costFils, supplierId: id }))).sum, lang, false)}`).join(', ')}
                </div>
              )}
              <div className="buy-foot">
                {shotBy && (
                  <Button size="lg" variant="default" disabled={busy} onClick={() => steps.current?.pick(shotBy)} data-buy-shot={shotBy}>
                    {t('buyOk.shot')}
                  </Button>
                )}
                {step === 'go' ? (
                  <Button size="lg" leftSection={<IconShoppingCart size={18} />} loading={busy} onClick={main} data-buy-go>
                    {label}
                  </Button>
                ) : (
                  <Button size="lg" loading={busy} disabled={!parts.length} onClick={main} data-buy-next={step} data-buy-ask-owner={step === 'ask' || undefined}>
                    {label}
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      </Stack>
      <ConfirmModal
        opened={!!off}
        onClose={() => setOff(undefined)}
        title={t(`buyOk.offQ.${offOf.current}`)}
        confirmLabel={t('buyOk.off')}
        color="red"
        onConfirm={() => run(async () => (await takeOff(offOf.current), true))}
      >
        {/* what is taken back: how he said it and when */}
        <Text size="sm" c="dimmed" className="tnum">
          {saidWhen(offOf.current === 'client' ? { how: client.how, at: client.at } : { how: owner.by, at: owner.at })}
        </Text>
        {/* (what he agreed to by a quote stays agreed: which parts this is about) */}
        {offOf.current === 'client' && client.here.length < chosen.length && (
          <Text size="sm">{chosen.filter(({ i }) => client.here.includes(i.id)).map(({ i }) => itemTitle(i, docLang)).join(', ')}</Text>
        )}
      </ConfirmModal>
      <SheetFor value={taking}>
        {(who, o) => (
          <ShotSheet
            opened={o}
            onClose={() => setTaking(null)}
            chat={who === 'owner' && boss ? boss.chat : () => chatOfNumber(hisPhone)}
            title={t(`buyOk.${who}`)}
            use={{ label: t(`buyOk.yes.${who}`), run: (file) => shot(who, [file]) }}
            onGallery={() => steps.current?.gallery(who)}
          />
        )}
      </SheetFor>
      {ready && <ChatPicker opened={picking} onClose={() => setPicking(false)} onPick={pickOwner} kind="person" title={t('ownerCheck.pickOwner')} confirmLabel={t('wa.pickThis')} />}
    </Modal>
  );
}

/** One part: taken or not, from whom and what kind, its price; opened — the offers and the price typed. */
/** A shop's price of days ago (v1.113): its age, when he was asked again; or the other price he said to that. */
interface OldPrice {
  days?: number;
  asked?: string;
  now?: number;
  /** The question is on its way. */
  going?: boolean;
}

function BuyRow({ i, c, on, open, name, from, priceOf, offers, waits, going, old, gone, nameOf, onTick, onOpen, onOffer, onPrice }: {
  i: OrderItem;
  c: BuyChoice;
  on: boolean;
  open: boolean;
  name: string;
  /** The supplier of this part (`null` — nobody yet; not given — one for all, said once). */
  from?: string | null;
  priceOf?: string;
  offers: PartOffer[];
  /** The customer has not agreed to it yet (to others he has). */
  waits: boolean;
  /** In an order to a shop not gone yet. */
  going: boolean;
  /** v1.113: the shop's price is days old; asked about it since. */
  old?: OldPrice;
  /** v1.113: the shop says it has none now. */
  gone?: boolean;
  nameOf: (id?: string) => string;
  onTick: () => void;
  onOpen: () => void;
  onOffer: (o: PartOffer) => void;
  onPrice: (fils: number | undefined) => void;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'en' ? 'en' : 'ru';
  const kind = orderKind(i, c.offer);
  const box = useRef<HTMLDivElement>(null);
  const typed = !offers.length;
  // (its own field only once opened: a row of fifteen parts is not fifteen fields)
  const [was, setWas] = useState(open);
  useEffect(() => {
    if (!open) return;
    setWas(true);
  }, [open]);
  useEffect(() => {
    if (open && was && typed) box.current?.querySelector('input')?.focus();
  }, [open, was, typed]);
  const dim = [kind ? t(`buy.kind.${kind}`) : '', c.offer?.brand ?? ''].filter(Boolean).join(' · ');
  return (
    <div className="buy-row" data-buy-part={i.id} data-on={on || undefined} data-open={open || undefined}>
      <div className="buy-row-line">
        <button type="button" className="buy-row-main" aria-pressed={on} onClick={onTick} data-buy-tick>
          {on ? <IconCircleCheckFilled size={22} className="ask-check" data-on aria-hidden /> : <IconCircle size={22} stroke={1.6} className="ask-check" aria-hidden />}
          <span className="buy-row-text">
            <span className="buy-row-name">
              {name}
              {i.qty !== 1 && <span className="buy-row-qty tnum"> × {i.qty}</span>}
            </span>
            <span className="buy-row-sub">
              {from && <span data-buy-from>{from}</span>}
              {from === null && <span className="buy-row-warn">{t('buy.noSupplier')}</span>}
              {dim && <span>{dim}</span>}
              {priceOf && <span className="buy-row-warn" data-buy-price-of>{t('buy.priceOf', { name: priceOf })}</span>}
              {gone && <span className="buy-row-warn" data-buy-gone>{t('buy.gone')}</span>}
              {old && !gone && (
                <span className={old.asked || old.going ? undefined : 'buy-row-warn'} data-buy-old={old.days ?? (old.now ? 'new' : 'going')}>
                  {old.going ? t('buy.stillGoing') : old.now ? t('buy.nowPrice', { sum: formatAed(old.now, lang, false) }) : old.asked ? t('buy.askedOld', { at: whenShort(old.asked, nowIso()) }) : t('buy.old', { n: old.days })}
                </span>
              )}
              {!toBuy(i) && <span>{t('buy.bought')}</span>}
              {/* v1.113: what the shop answered to the order */}
              {(i.procurementStatus === 'ordered' || i.procurementStatus === 'in_transit') && i.shopSaid?.when && i.expectedAt && <span data-buy-comes>{t('buy.comes', { at: whenShort(i.expectedAt, nowIso()) })}</span>}
              {!toBuy(i) && i.shopSaid?.back && !i.shopSaid.back.hand && (i.noReturn || i.returnBy) && <span data-buy-back>{i.noReturn ? t('parts.noReturn') : t('parts.returnUntil', { date: formatDate(i.returnBy!).slice(0, 5) })}</span>}
              {going && <span data-buy-going>{t('buyOk.going')}</span>}
              {waits && !going && <span data-buy-waits>{t('buy.waits')}</span>}
            </span>
          </span>
        </button>
        <button type="button" className="buy-row-price tnum" aria-expanded={open} aria-label={`${t('buy.price')} · ${name}`} onClick={onOpen} data-buy-price>
          {c.costFils ? <Money fils={c.costFils} bare /> : <span className="buy-row-add">+ {t('buy.price')}</span>}
          <IconChevronDown size={16} stroke={2.2} className="buy-row-chev" aria-hidden />
        </button>
      </div>
      <Fold open={open}>
        {(open || was) && (
          <div className="buy-row-edit" ref={box}>
            {offers.length > 0 && (
              <div className="chip-row fade-row" role="radiogroup">
                {offers.map((o) => (
                  <button key={o.id} type="button" role="radio" aria-checked={c.offer?.id === o.id} className="chip" data-active={c.offer?.id === o.id} onClick={() => onOffer(o)} data-buy-offer={o.id} data-on={c.offer?.id === o.id || undefined}>
                    {/* v1.98 (#88): a kind the supplier did not say — with «?», as in the offers' table */}
                    {[nameOf(o.supplierId), `${t(`buy.kind.${o.kind}`)}${o.unsure ? '?' : ''}`, o.costFils ? formatAed(o.costFils, undefined, false) : ''].filter(Boolean).join(' · ')}
                  </button>
                ))}
              </div>
            )}
            <div>
              <MoneyInput label={undefined} ariaLabel={`${t('buy.price')} · ${t('buy.each')}`} value={c.costFils} onChange={onPrice} />
              <div className="buy-each">{t('buy.each')}</div>
            </div>
          </div>
        )}
      </Fold>
    </div>
  );
}
