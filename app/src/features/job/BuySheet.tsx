import { Button, Modal, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconBrandWhatsapp, IconChevronDown, IconCircle, IconCircleCheckFilled, IconShoppingCart, IconUsers } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { db } from '../../db/db';
import { itemTitle } from '../../domain/items';
import { formatAed } from '../../domain/money';
import { consentOf } from '../../domain/jobStatus';
import { buyChoice, collectOf, collectWhens, orderable, orderKind, takenFirst, toBuy, type BuyChoice, type CollectWhen } from '../../domain/supplierOrder';
import { shortSupplier } from '../../domain/suppliers';
import type { OrderItem, PartOffer, Supplier } from '../../domain/types';
import type { OrderBundle } from '../../services/orders';
import { keepLinkBuy, orderFromSupplier, undoLinkBuy, type BuyPick, type LinkBuy } from '../../services/supplierOrder';
import { whatsappUrl } from '../../services/messages';
import { Money, MoneyInput, undoToast } from '../../ui/components';
import { Fold } from '../../ui/Fold';
import { haptic } from '../../ui/haptics';
import { useAction, useErrorText, useScreenLiveQuery } from '../../ui/hooks';
import { holdKeyboard } from '../../ui/keyboard';
import { SupplierChips } from './PartTools';

/*
 * «Заказать» (audit 27/11: ~15 taps and a typed «беру» for each part). v1.108 (the owner's note №118: «можно выбрать только
 * предложенные приложением; сделать так, чтобы можно было выбрать все или несколько позиций из заказа с ценами, выбрать поставщика и
 * отправить. Также доработай дизайн»): every part of the job is a row — a tap takes it or leaves it, its price on the right (a tap —
 * the offers to choose from and the price typed); «Кому» — each from whom offered it, or one supplier for all; when they are
 * collected; «Заказать · N» — one message to each supplier (through «Проверить и отправить»), the lines «заказано» once it went.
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
  const [open, setOpen] = useState<string | null>(null);
  // No garage's WhatsApp on this device (v1.110): each order's chat to open by hand.
  const [links, setLinks] = useState<LinkBuy[]>([]);
  useEffect(() => {
    if (!opened) setLinks([]);
  }, [opened]);
  const whens = collectWhens();
  // (the sheet stays made between its openings: «сегодня 17:00» picked by itself in the morning is past by the evening)
  const [picked, setWhen] = useState<CollectWhen>('evening');
  const when = whens.includes(picked) ? picked : 'morning';
  const offersOf = (i: OrderItem): PartOffer[] => (i.offers ?? []).filter((o) => !o.na && !!o.supplierId && (!to || o.supplierId === to));
  const ids = [...new Set([to, ...parts.flatMap((i) => [i.supplierId, ...(i.offers ?? []).map((o) => o.supplierId)])].filter((x): x is string => !!x))].sort();
  const suppliers = useScreenLiveQuery(() => db.suppliers.bulkGet(ids), [ids.join()]);
  const nameOf = (id?: string) => shortSupplier((suppliers ?? []).find((s): s is Supplier => !!s && s.id === id)?.name ?? t('buy.supplier'));
  const choiceOf = (i: OrderItem): BuyChoice => {
    const picked = offersOf(i).find((o) => o.id === offer[i.id]);
    const c = picked ? { supplierId: picked.supplierId, offer: picked, costFils: picked.costFils || undefined } : buyChoice(i, to);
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
  const isOn = (i: OrderItem, c: BuyChoice) => ticked[i.id] ?? (taken(i) && (!!to || !someKnown || !!c.supplierId));
  const chosen = rows.filter(({ i, c }) => isOn(i, c));
  const lost = chosen.filter(({ c }) => !c.supplierId).length;
  const sum = chosen.reduce((a, { i, c }) => a + Math.round((c.costFils ?? 0) * i.qty), 0);
  const bySupplier = new Map<string, typeof chosen>();
  for (const x of chosen) if (x.c.supplierId) bySupplier.set(x.c.supplierId, [...(bySupplier.get(x.c.supplierId) ?? []), x]);
  const offered = [...new Set(parts.flatMap((i) => (i.offers ?? []).filter((o) => !o.na).map((o) => o.supplierId)).filter((x): x is string => !!x))];
  const allOn = rows.length > 0 && chosen.length === rows.length;
  const go = () =>
    run(async () => {
      let failed: unknown;
      const byHand: LinkBuy[] = [];
      for (const [supplierId, list] of bySupplier) {
        const picks: BuyPick[] = list.map(({ i, c }) => ({ itemId: i.id, offerId: c.offer?.id, costFils: c.costFils ?? null }));
        try {
          const r = await orderFromSupplier(b.order.id, supplierId, picks, collectOf(when));
          // (opened by hand: taken until its chat is opened)
          if (r.link) {
            byHand.push(r.link);
            continue;
          }
          // Handed over: not a second time, should the next supplier's not go.
          setTicked((x) => ({ ...x, ...Object.fromEntries(list.map(({ i }) => [i.id, false])) }));
        } catch (e) {
          failed ??= e;
        }
      }
      // (a chat not opened yet stays — unless its supplier or its parts are asked anew: a part is not ordered twice)
      const anew = new Set([...bySupplier.values()].flat().map(({ i }) => i.id));
      setLinks((was) => [...was.filter((x) => !byHand.some((l) => l.supplierId === x.supplierId) && !x.item.buy?.lines.some((l) => anew.has(l.itemId))), ...byHand]);
      if (failed) throw failed;
      // Nothing went: said so, the sheet stays with the chats to open.
      if (byHand.length) return;
      haptic('success');
      onClose();
    }).catch((e) => notifications.show({ color: 'red', message: errorText(e) }));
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
              <Button variant="subtle" size="compact-md" onClick={() => (setTicked(Object.fromEntries(rows.map(({ i }) => [i.id, !allOn]))), haptic('selection'))} data-buy-all>
                {allOn ? t('job.pickNone') : t('job.pickAll')}
              </Button>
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
              offered.length > 0 || parts.some((i) => i.supplierId) ? (
                <button type="button" className="chip" data-active={!to} onClick={() => (setTo(undefined), setOffer({}), haptic('selection'))} data-buy-as-offered>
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
        {links.length > 0 && (
          <div data-buy-links>
            <Text size="sm" c="orange" fw={600} mb={8}>
              {t('buy.byHand')}
            </Text>
            <Stack gap="xs">
              {links.map((l) => (
                <Button
                  key={l.supplierId}
                  component="a"
                  href={whatsappUrl(l.phone, l.text)}
                  target="_blank"
                  rel="noopener"
                  fullWidth
                  size="md"
                  color="green"
                  leftSection={<IconBrandWhatsapp size={20} />}
                  onClick={() =>
                    void keepLinkBuy(l).then((were) => {
                      const left = links.filter((x) => x !== l);
                      setLinks(left);
                      setTicked((x) => ({ ...x, ...Object.fromEntries((l.item.buy?.lines ?? []).map((i) => [i.itemId, false])) }));
                      undoToast(t('buy.ordered', { name: shortSupplier(l.name) }), t('common.undo'), () => void undoLinkBuy(were));
                      if (!left.length) onClose();
                    })
                  }
                  data-buy-link={l.supplierId}
                >
                  {shortSupplier(l.name)}
                </Button>
              ))}
            </Stack>
          </div>
        )}
        <div className="sheet-footer">
          {bySupplier.size > 0 && (
            <div className="buy-to" data-buy-to>
              {[...bySupplier].map(([id, list]) => (bySupplier.size > 1 ? `${nameOf(id)} · ${list.length}` : nameOf(id))).join(', ')}
            </div>
          )}
          <Button size="lg" fullWidth leftSection={<IconShoppingCart size={18} />} loading={busy} disabled={!chosen.length || lost > 0} onClick={() => void go()} data-buy-go>
            {!chosen.length ? t('buy.pickParts') : lost ? t('buy.pickSupplier') : [t('buy.go', { n: chosen.length }), sum ? formatAed(sum, lang) : ''].filter(Boolean).join(' · ')}
          </Button>
        </div>
      </Stack>
    </Modal>
  );
}

/** One part: taken or not, from whom and what kind, its price; opened — the offers and the price typed. */
function BuyRow({ i, c, on, open, name, from, priceOf, offers, waits, nameOf, onTick, onOpen, onOffer, onPrice }: {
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
              {waits && <span data-buy-waits>{t('buy.waits')}</span>}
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
