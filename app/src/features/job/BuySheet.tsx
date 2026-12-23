import { Button, Modal, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconChevronDown, IconCircle, IconCircleCheckFilled, IconShoppingCart, IconUsers } from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { db } from '../../db/db';
import { buySum, buyWords, cashShort, clientStep, ownerStep, type BuyOkLine, type BuyPay } from '../../domain/buyOk';
import { formatDateTime } from '../../domain/dates';
import { unpriced } from '../../domain/flow';
import { itemTitle } from '../../domain/items';
import { formatAed } from '../../domain/money';
import { consentOf } from '../../domain/jobStatus';
import { buyChoice, collectOf, collectWhens, orderable, orderKind, takenFirst, toBuy, type BuyChoice, type CollectWhen } from '../../domain/supplierOrder';
import { shortSupplier } from '../../domain/suppliers';
import type { OrderItem, PartOffer, Supplier } from '../../domain/types';
import { waAutoOf, type WaTarget } from '../../domain/waAuto';
import { agreeByClient, askOwner, buysGoing, confirmByOwner, openBuyOf, ownerAskOnWay, ownerAskWords, takeBackClient, takeBackOk, type BuyAsk } from '../../services/buyOk';
import { cashState } from '../../services/money';
import type { OrderBundle } from '../../services/orders';
import { orderedByHand, orderFromSupplier, type BuyPick, type OrderByHand } from '../../services/supplierOrder';
import { saveWaAuto } from '../../services/waAuto';
import { useWaAsks } from '../../services/waConfirm';
import { useHeldMarks } from '../../services/waSentMarks';
import { waCan, waReady } from '../../services/whatsapp';
import { copyText } from '../../ui/clipboard';
import { ConfirmModal, Money, MoneyInput, undoToast } from '../../ui/components';
import { Fold } from '../../ui/Fold';
import { haptic } from '../../ui/haptics';
import { useAction, useErrorText, usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { holdKeyboard } from '../../ui/keyboard';
import { useWaSel } from '../../ui/waSel';
import { ChatPicker } from '../whatsapp/ChatPicker';
import { usePasteFiles } from '../whatsapp/Files';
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
 */

export function BuySheet({ b, opened, onClose }: { b: OrderBundle; opened: boolean; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'en' ? 'en' : 'ru';
  const errorText = useErrorText();
  const { run, busy } = useAction({ exclusive: true });
  const docLang = b.order.docLanguage ?? 'en';
  // Those still to buy first; what is ordered or here already after them, not taken by itself.
  const parts = useMemo(() => {
    const all = b.items.filter(orderable);
    return [...all.filter(toBuy), ...all.filter((i) => !toBuy(i))];
  }, [b.items]);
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
  const free = rows.filter(({ i }) => !going.has(i.id));
  const allOn = free.length > 0 && free.every(({ i, c }) => isOn(i, c));
  // How it is paid: cash while the cash box has enough for all of it; not — the card, by itself.
  const cash = useScreenLiveQuery(() => (opened ? cashState().then((c) => c.expected) : undefined), [opened]);
  const total = buySum(chosen.map(({ i, c }) => ({ item: i, costFils: c.costFils }))).sum;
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
  const step = !chosen.length ? 'parts' : lost ? 'supplier' : bare.length ? 'price' : !clientOk ? 'client' : owner.state === 'ok' ? 'go' : owner.state === 'asked' || onWay === 'going' ? 'confirm' : 'ask';
  const turn: Who | undefined = step === 'client' ? 'client' : step === 'ask' || step === 'confirm' ? 'owner' : undefined;
  const steps = useRef<StepsHandle>(null);
  const [lit, setLit] = useState<Who>();
  const [off, setOff] = useState<Who>();
  // (whose yes the dialog is about — while it goes away too)
  const offOf = useRef<Who>('owner');
  if (off) offOf.current = off;
  const [picking, setPicking] = useState(false);
  const [byHand, setByHand] = useState<{ id: string; name: string; order: OrderByHand; of: string }[]>([]);
  // What was made ready for a shop holds while its parts, prices, payment and time are the same and both yeses are there.
  const ofShop = (id: string) => JSON.stringify([pay, when, lines.filter((l) => l.supplierId === id)]);
  const handNow = step === 'go' ? byHand.filter((h) => h.of === ofShop(h.id)) : [];
  const ready = useWaSel(waReady);
  const boss = waAutoOf(b.settings.waAuto).boss.to;
  const asks = (): BuyAsk[] => chosen.map(({ i, c }) => ({ itemId: i.id, costFils: c.costFils, supplierId: c.supplierId, offerId: c.offer?.id }));

  // Opened again: the parts, prices, shops and the way of payment as the owner was asked about them — until they are ordered.
  const restored = useRef<string>();
  useEffect(() => {
    if (!opened) return;
    // (a question that could not be sent is not what he knows — only when there is nothing else)
    const told = openBuyOf(b);
    const was = way && (way.state !== 'failed' || !told) ? way.note : told;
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
      undoToast(t(`buyOk.done.${who}`), t('common.undo'), () => void run(done.undo));
    });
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
  const main = () => {
    if (step === 'price') {
      const row = bare[0].i;
      if (open !== row.id) openRow(row);
      window.setTimeout(() => document.querySelector(`[data-buy-part="${row.id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
    } else if (step === 'client') {
      haptic('selection');
      document.querySelector('[data-buy-step="client"]')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      setLit(undefined);
      window.setTimeout(() => setLit('client'), 20);
      window.setTimeout(() => setLit(undefined), 1900);
    } else if (step === 'ask') ask();
    else if (step === 'confirm') steps.current?.pick('owner');
    else if (step === 'go') void go();
  };
  const sumWords = total ? formatAed(total, lang, false) : '';
  const label = {
    parts: t('buy.pickParts'),
    supplier: t('buy.pickSupplier'),
    price: t('buyOk.needPrice', { n: bare.length }),
    client: t('buyOk.clientQ'),
    // (his name and the sum — over the button: together they are wider than a phone)
    ask: t('buyOk.ask'),
    confirm: t('buyOk.okShot'),
    go: [t('buy.go', { n: chosen.length }), sumWords].filter(Boolean).join(' · '),
  }[step];
  const openRow = (i: OrderItem) => {
    const opening = open !== i.id;
    // Nothing to choose from — the price is typed at once (the keyboard in this very tap).
    if (opening && !offersOf(i).length) holdKeyboard();
    setOpen(opening ? i.id : null);
    haptic('selection');
  };
  return (
    <Modal opened={opened} onClose={onClose} title={t('buy.title')} classNames={{ content: 'sheet-grouped buy-sheet' }}>
      <Stack gap="md">
        {parts.length ? (
          <div>
            <div className="buy-head">
              <div className="group-title" style={{ margin: 0 }}>
                {t('buy.parts')} <span className="count">{chosen.length}</span>
              </div>
              <span className="buy-each">{t('buy.each')}</span>
              {free.length > 0 && (
                <Button variant="subtle" size="compact-md" onClick={() => (setTicked(Object.fromEntries(rows.map(({ i }) => [i.id, !allOn && !going.has(i.id)]))), haptic('selection'))} data-buy-all>
                  {allOn ? t('job.pickNone') : t('job.pickAll')}
                </Button>
              )}
            </div>
            <div className="ios-group buy-rows">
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
          </div>
        ) : (
          <Text c="dimmed" size="sm">
            {t('buy.none')}
          </Text>
        )}
        <div data-buy-to-row>
          <div className="group-title">{t('buy.to')}</div>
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
        <div>
          <div className="group-title">{t('buy.when')}</div>
          <div className="chip-row fade-row">
            {whens.map((w) => (
              <button key={w} type="button" className="chip" data-active={when === w} onClick={() => (setWhen(w), haptic('selection'))} data-buy-when={w}>
                {t(`buy.whens.${w}`)}
              </button>
            ))}
          </div>
        </div>
        {parts.length > 0 && <BuyPayRow pay={pay} onPay={setWay} cashFils={cash} short={short} />}
        {parts.length > 0 && (
          <BuySteps
            handle={steps}
            client={client}
            of={chosen.length}
            owner={owner}
            onWay={onWay}
            noPrice={chosen.filter(({ i }) => i.approvalState !== 'approved' && unpriced(i)).length}
            turn={turn}
            lit={lit}
            busy={busy}
            onShot={shot}
            onSpoken={(who) => yes.current(who, { by: 'spoken' })}
            onOff={setOff}
          />
        )}
        <div className="sheet-footer">
          {handNow.length > 0 ? (
            <BuyByHand list={handNow} onSent={sentByHand} />
          ) : (
            <>
              {/* to whom the button sends: the owner, or the shops (the other steps send nothing) */}
              {(step === 'go' || step === 'supplier' || step === 'ask') && bySupplier.size > 0 && (
                <div className="buy-to" data-buy-to>
                  {step === 'ask' ? [boss?.name, total ? formatAed(total, lang) : ''].filter(Boolean).join(' · ') : [...bySupplier].map(([id, list]) => (bySupplier.size > 1 ? `${nameOf(id)} · ${list.length}` : nameOf(id))).join(', ')}
                </div>
              )}
              {step === 'go' ? (
                <Button size="lg" fullWidth leftSection={<IconShoppingCart size={18} />} loading={busy} onClick={main} data-buy-go>
                  {label}
                </Button>
              ) : (
                <Button size="lg" fullWidth loading={busy} disabled={step === 'parts' || step === 'supplier'} onClick={main} data-buy-next={step} data-buy-ask-owner={step === 'ask' || undefined}>
                  {label}
                </Button>
              )}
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
        onConfirm={() => run(async () => ((await (offOf.current === 'client' ? takeBackClient(b.order.id, client.here) : takeBackOk(b.order.id, owner.okIds))), true))}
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
      {ready && <ChatPicker opened={picking} onClose={() => setPicking(false)} onPick={pickOwner} kind="person" title={t('ownerCheck.pickOwner')} confirmLabel={t('wa.pickThis')} />}
    </Modal>
  );
}

/** One part: taken or not, from whom and what kind, its price; opened — the offers and the price typed. */
function BuyRow({ i, c, on, open, name, from, priceOf, offers, waits, going, nameOf, onTick, onOpen, onOffer, onPrice }: {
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
  nameOf: (id?: string) => string;
  onTick: () => void;
  onOpen: () => void;
  onOffer: (o: PartOffer) => void;
  onPrice: (fils: number | undefined) => void;
}) {
  const { t } = useTranslation();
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
              {!toBuy(i) && <span>{t('buy.bought')}</span>}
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
            <MoneyInput label={undefined} ariaLabel={`${t('buy.price')} · ${t('buy.each')}`} value={c.costFils} onChange={onPrice} />
          </div>
        )}
      </Fold>
    </div>
  );
}
