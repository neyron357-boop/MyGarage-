import { ActionIcon, Button, Modal, Stack } from '@mantine/core';
import { useRef, useState } from 'react';
import { IconCheck, IconChevronDown, IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { shortSupplier } from '../../domain/suppliers';
import type { PricePoint } from '../../domain/types';
import { useTranslation } from 'react-i18next';
import { itemAmounts, itemTitle, keptBuyVat } from '../../domain/items';
import { lineFigures } from '../../domain/lineFigures';
import { markupFor, pricedByApp, saleInMode } from '../../domain/markup';
import { formatAed, withMarkup } from '../../domain/money';
import { nameCount } from '../../domain/sides';
import type { OrderItem } from '../../domain/types';
import { enteredPrice, fromNet, priceFromEntered, rateFor, vatModeOf, type VatMode } from '../../domain/vat';
import { markupChoices } from '../../domain/priceChoices';
import { freeLine } from '../../domain/flow';
import { updateItem } from '../../services/estimate';
import { syncStage } from '../../services/flow';
import type { OrderBundle } from '../../services/orders';
import { historyPick } from '../../domain/priceBook';
import { priceHintsFor } from '../../services/priceBook';
import { useCalmQuery } from '../../ui/calmQuery';
import { usePhone } from '../../ui/hooks';
import { haptic } from '../../ui/haptics';
import { useAction, useLang } from '../../ui/hooks';
import { holdKeyboard } from '../../ui/keyboard';
import { useKeepTyped } from '../../ui/keepTyped';
import { forgetSuggestions } from './LineSheet';
import { cleanOff, type LineOff } from './LineOff';
import { isLabourCharge } from '../../domain/linePrices';
import { LabourBefore, LabourHow } from './LabourHow';
import { PriceBlock } from './PriceBlock';
import { roughText } from './rough';
import { wantsRough, type RoughSale } from '../../domain/roughPrice';

/** Has no price yet: what «+ Цена» goes on to with «Дальше». */
const unpriced = (x: OrderItem | undefined) => !!x && x.approvalState === 'draft' && !freeLine(x) && x.kind !== 'discount' && itemAmounts(x).gross === 0;

/*
 * «+ Цена» on a line (v0.81, the user's brief: «у позиции без цены справа «+ Цена»… «Закупка» и «Продажа», курсор сразу в
 * «Закупке», цифровая клавиатура; после ввода закупки рассчитать продажу через существующую логику (30 % и налог)…
 * продажную цену можно изменить вручную»). The prices of a draft line, as its card counts them (LineSheet.tsx):
 *  - the cost is typed without VAT (a part as bought, a service — what we pay those who do it);
 *  - the customer's price is the cost at the garage's markup (`withMarkup`, «Наценка» in the settings; a part — by the steps, to five dirhams: domain/markup.ts, v1.137),
 *    in the line's VAT mode (VAT on top, or in the price when prices are typed with VAT — `vatModeOf`): a price typed
 *    by hand stays as typed, a cost typed after it moves it only while it is still the markup's;
 *  - work (the labour charge) has no cost: the price alone.
 * Saved on the draft line as its card would save it; a line told to the customer changes its price by its own sheet.
 * The line-items rework (18/12/2026): the money is the card's block (`PriceBlock`, one shape however it is filled — the sheet no
 * longer grows under the finger), with how many; and the sheet goes on: «‹ 3 / 15 ›» — the job's lines in their order, a step
 * saves what was typed on the line it leaves; «Дальше» — saved, and the next line without a price, the keyboard staying up (Enter
 * on a computer; Ctrl+Enter — saved and closed; Alt+↑ ↓ or PgUp PgDn — the line before or after). Typed and not saved — the sheet
 * does not shut by a tap beside it, and asks before it closes.
 */
export function PriceSheet({ b, roughs, item, opened, onClose, serviceOf, seq }: { b: OrderBundle; /** v1.134: about what its parts will cost the customer. */ roughs?: Map<string, RoughSale>; item: OrderItem | null; opened: boolean; onClose: () => void; serviceOf: (i: OrderItem) => boolean; seq: string[] }) {
  const { t } = useTranslation();
  const phone = usePhone();
  const { run } = useAction();
  // The line on the sheet: the one tapped, then where «‹ ›» and «Дальше» take it.
  const [at, setAt] = useState<string>();
  const [cost, setCost] = useState<number>();
  const [price, setPrice] = useState<number>();
  const [qty, setQty] = useState(1);
  const [mode, setMode] = useState<VatMode>('add');
  const [noBuyVat, setNoBuyVat] = useState(false);
  // The line's own discount (v0.82).
  const [off, setOff] = useState<LineOff>();
  // The prices of a car not said (v1.06.1, the audit of 29/11: four of five, beside the one bought for this make — not to compare): folded.
  const [noCarOpen, setNoCarOpen] = useState(false);
  // design/calm (the owner's series 5–6): the markup picked by a chip — the price follows the cost at it.
  const [markupBp, setMarkupBp] = useState<number>();
  /** The price was typed here by hand: it does not follow the cost, whatever it comes to (v1.137). */
  const [byHand, setByHand] = useState(false);
  // v1.62: the history's price taken here — its supplier goes on the line with its cost (as the panel under the line did).
  const [picked, setPicked] = useState<PricePoint>();
  // What the sheet showed as the line came on it: what changed since is what a step or «Сохранить» writes. State, not a ref (v1.95):
  // it changes while rendering (a newer state of the line followed), and a render may run twice — a ref changed by the first run
  // made the second take an untouched cost for a typed one.
  const [shown, setShown] = useState<{ cost?: number; price?: number; qty: number; mode: VatMode; noBuyVat: boolean; off?: string }>();
  // Lines priced here a moment ago: «Дальше» does not come back to them while their write is on its way.
  const priced = useRef(new Set<string>());
  // The state of the line the sheet holds — a newer one of the same line is followed (v1.95), not lost under what is shown.
  const [seen, setSeen] = useState<OrderItem>();
  const incl = b.settings.pricesIncludeVat;
  const i = (at ? b.items.find((x) => x.id === at) : undefined) ?? item ?? undefined;
  const taxRate = i?.vatRateBp ? i.vatRateBp : b.settings.vatRateBp;
  /** A line's values as the sheet holds them (what `shown` keeps of it). */
  const valuesOf = (x: OrderItem) => {
    const m = vatModeOf(x, incl);
    const p = enteredPrice(x, x.vatRateBp ? x.vatRateBp : b.settings.vatRateBp, m);
    return { cost: x.costPriceFils, price: p > 0 ? p : x.zeroByHand ? 0 : undefined, qty: x.qty || 1, mode: m, noBuyVat: x.purchaseVatFils === 0, off: JSON.stringify(cleanOff(x.lineOff) ?? null) };
  };
  /** The sheet as a line comes on it: its own values. */
  const fill = (x: OrderItem) => {
    const m = vatModeOf(x, incl);
    const rate = x.vatRateBp ? x.vatRateBp : b.settings.vatRateBp;
    const p = enteredPrice(x, rate, m);
    setAt(x.id);
    setSeen(x);
    setCost(x.costPriceFils);
    setPrice(p > 0 ? p : x.zeroByHand ? 0 : undefined);
    setQty(x.qty || 1);
    setMode(m);
    setNoBuyVat(x.purchaseVatFils === 0);
    setOff(x.lineOff);
    setNoCarOpen(false);
    setMarkupBp(undefined);
    setByHand(false);
    setPicked(undefined);
    setShown(valuesOf(x));
  };
  // The line it opens on — its own values from the very first frame: filled while rendering, not in an effect after the paint
  // (that showed the line before for a frame, and cost a second commit as the sheet came up — e2e/addline.cjs «+ Цена» up).
  const [openOn, setOpenOn] = useState<string>();
  const want = opened ? item?.id : undefined;
  if (want !== openOn) {
    setOpenOn(want);
    if (want && item) {
      priced.current.clear();
      fill(item);
    }
  } else if (opened && i && i !== seen) {
    // The line on the sheet changed while it is open — a supplier's reply put its cost, another device its price (v1.95): a field
    // typed here stays, one not touched follows the line. Until v1.95 the sheet kept what it showed, and «Сохранить» wrote that
    // old cost back over the supplier's.
    if (seen?.id === i.id && shown) {
      const was = shown;
      const now = valuesOf(i);
      const typed = { cost: cost !== was.cost, price: price !== was.price, qty: qty !== was.qty, mode: mode !== was.mode, noBuyVat: noBuyVat !== was.noBuyVat, off: JSON.stringify(cleanOff(off) ?? null) !== was.off };
      if (!typed.cost) setCost(now.cost);
      if (!typed.price) setPrice(now.price);
      if (!typed.qty) setQty(now.qty);
      if (!typed.mode) setMode(now.mode);
      if (!typed.noBuyVat) setNoBuyVat(now.noBuyVat);
      if (!typed.off) setOff(i.lineOff);
      setShown({ cost: typed.cost ? was.cost : now.cost, price: typed.price ? was.price : now.price, qty: typed.qty ? was.qty : now.qty, mode: typed.mode ? was.mode : now.mode, noBuyVat: typed.noBuyVat ? was.noBuyVat : now.noBuyVat, off: typed.off ? was.off : now.off });
    }
    setSeen(i);
  }
  const part = i?.kind === 'part';
  const service = !!i && serviceOf(i);
  const costs = part || service;
  const counts = !!i && (i.kind !== 'labor' || service || i.qty !== 1);
  const dirty =
    !!shown &&
    !!i &&
    at === i.id &&
    (cost !== shown.cost || price !== shown.price || qty !== shown.qty || mode !== shown.mode || noBuyVat !== shown.noBuyVat || JSON.stringify(cleanOff(off) ?? null) !== shown.off);
  const keepTyped = useKeepTyped(opened && dirty, onClose);
  // v0.91.7: what the suppliers said before for this part — this car, its model, its make first (the price book); a tap — the cost.
  const hints = useCalmQuery(['priceBook', 'suppliers', 'vehicles', 'items'], () => (opened && i && part ? priceHintsFor(i.id) : Promise.resolve(undefined)), [opened, i?.id, part], 800);
  if (!i) return null;
  // v1.137: a part — by the steps (domain/markup.ts) or the chip picked, to five dirhams; work outside — by the one markup, as it is.
  const fromCost = (c: number | undefined, bp = markupBp, n = qty) =>
    c === undefined ? undefined : part ? saleInMode(c, taxRate, mode, b.settings, n, bp) : enteredPrice({ unitPriceFils: withMarkup(c, bp ?? b.settings.defaultMarkupBp) }, taxRate, mode);
  /** The price is the markup's (or none yet): it follows the cost. */
  const ruled = !price || (!byHand && (price === fromCost(cost) || (price === shown?.price && pricedByApp(i, b.settings))));
  /** A price of the book taken: the cost, and the customer's price with it while it is the markup's (or none). */
  const take = (p: PricePoint) => {
    haptic('selection');
    if (ruled) setPrice(fromCost(p.costFils));
    setCost(p.costFils);
    setPicked(p);
  };
  const markups = markupChoices(!part ? b.settings.defaultMarkupBp : cost ? markupFor(cost, b.settings) : 0).map((bp) => ({ bp, at: cost ? fromCost(cost, bp) : undefined }));
  const lit = markups.filter((m) => m.at !== undefined && m.at === price).map((m) => m.bp);
  const markupOn = [markupBp, part && cost ? markupFor(cost, b.settings) : undefined].find((bp) => bp !== undefined && lit.includes(bp)) ?? lit[0];
  // v1.134: the rough price — a tap makes it the customer's price; the cost stays empty (nobody has said it), a supplier's answer puts it.
  const rough = wantsRough(i) && cost === undefined && mode === shown?.mode ? roughs?.get(i.id) : undefined;
  const lineQty = counts ? qty || 1 : (i.qty ?? 1);
  const pricedNow = { ...priceFromEntered(price ?? 0, taxRate, mode), vatRateBp: rateFor(mode, taxRate) };
  /** The seller's VAT the line keeps (v1.87): none — he charged none; at the rate — unless a figure of his stays as it was. */
  const buyVat = (n: number) => (noBuyVat ? 0 : i.purchaseVatFils ? keptBuyVat(i, cost, n) : undefined);
  const figures = lineFigures({ kind: i.kind === 'part' ? 'part' : 'labor', outsource: part ? undefined : (i.outsource ?? (service ? { state: 'todo' } : undefined)), qty: lineQty, priced: pricedNow, lineOff: cleanOff(off), costs, cost, purchaseVatFils: buyVat(lineQty) });
  /** What the sheet writes on the line: what changed — a price cleared is not «no price» (the line keeps its own). */
  const patchOf = (): Partial<OrderItem> | null => {
    if (!dirty) return null;
    const patch: Partial<OrderItem> = { lineOff: cleanOff(off) };
    // v1.100.3: 0 typed is a price (the line costs the customer nothing) — written, and the app does not price it again
    if (price !== undefined) Object.assign(patch, pricedNow);
    if (price === 0) patch.zeroByHand = true;
    else if (price && i.zeroByHand) patch.zeroByHand = undefined;
    if (counts && lineQty !== i.qty) {
      patch.qty = lineQty;
      // Fewer than its name says (LINK ROD LEFT AND RIGHT, one): set on purpose — the line does not ask «×2?» again.
      const n = nameCount(i.titleEn || i.titleRu || '');
      if (n && lineQty < n) patch.qtyNoted = n;
    }
    if (part) {
      patch.costPriceFils = cost;
      patch.purchaseVatFils = buyVat(lineQty);
      if (picked && cost === picked.costFils) Object.assign(patch, historyPick(i, picked));
    } else if (service && cost !== undefined && cost > 0) {
      // What we pay them makes it work done outside (as in its card): its cost is theirs.
      patch.outsource = i.outsource ?? { state: 'todo' };
      patch.costPriceFils = cost;
      patch.purchaseVatFils = buyVat(lineQty);
    } else if (service && i.outsource) {
      patch.costPriceFils = cost;
      patch.purchaseVatFils = buyVat(lineQty);
    }
    return patch;
  };
  /** Write what changed on the line on the sheet — in the background: the sheet does not wait (v1.65). An error says itself. */
  const write = () => {
    const patch = patchOf();
    if (!patch) return;
    const id = i.id;
    const orderId = i.orderId;
    if (patch.unitPriceFils || patch.zeroByHand) priced.current.add(id);
    void run(async () => {
      await updateItem(id, patch);
      forgetSuggestions();
      haptic('light');
      await syncStage(orderId);
    });
  };
  // The job's lines with a price to set, in their order on the job.
  const ids = seq.filter((id) => b.items.some((x) => x.id === id));
  const pos = ids.indexOf(i.id);
  const lineOf = (id: string | undefined) => (id ? b.items.find((x) => x.id === id) : undefined);
  /** The next line without a price after this one (then from the start), not this one, not one priced a moment ago. */
  const nextUnpriced = (() => {
    if (pos < 0) return undefined;
    const order = [...ids.slice(pos + 1), ...ids.slice(0, pos)];
    return order.find((id) => !priced.current.has(id) && unpriced(lineOf(id)));
  })();
  const left = ids.filter((id) => id !== i.id && !priced.current.has(id) && unpriced(lineOf(id))).length;
  /** Another line on the sheet: what was typed here saved first; the keyboard stays up for its field. */
  const go = (id: string | undefined) => {
    const x = lineOf(id);
    if (!x) return;
    if (phone) holdKeyboard();
    haptic('selection');
    write();
    fill(x);
  };
  /** Saved, and the sheet closes. Nothing changed — it just closes. */
  const done = () => {
    write();
    onClose();
  };
  const next = () => (nextUnpriced ? go(nextUnpriced) : done());
  const onKey = (e: React.KeyboardEvent) => {
    if ((e.nativeEvent as KeyboardEvent).isComposing) return;
    // Enter in a field (a chip under the focus is pressed by its own Enter): on to the next line without a price, or saved and closed.
    if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey || !nextUnpriced) done();
      else next();
    } else if ((e.altKey && e.key === 'ArrowDown') || e.key === 'PageDown') {
      e.preventDefault();
      if (pos >= 0 && pos < ids.length - 1) go(ids[pos + 1]);
    } else if ((e.altKey && e.key === 'ArrowUp') || e.key === 'PageUp') {
      e.preventDefault();
      if (pos > 0) go(ids[pos - 1]);
    }
  };
  return (
    <Modal
      opened={opened}
      onClose={keepTyped.close}
      closeOnClickOutside={keepTyped.outside}
      title={<span className="ps-title">{itemTitle(i, b.order.docLanguage)}</span>}
      classNames={{ content: 'sheet-grouped price-sheet' }}
    >
      {keepTyped.ask}
      <Stack gap="md" onKeyDown={onKey}>
        {ids.length > 1 && pos >= 0 && (
          // Where the sheet is among the job's lines — and a step to the one before or after (what was typed here is saved).
          <div className="ps-nav" role="group" aria-label={t('price.lines')}>
            <ActionIcon variant="subtle" color="gray" size={40} radius="xl" disabled={pos === 0} onMouseDown={(e) => e.preventDefault()} onClick={() => go(ids[pos - 1])} aria-label={t('price.prevLine')} data-price-prev>
              <IconChevronLeft size={20} stroke={2.2} />
            </ActionIcon>
            <span className="ps-pos tnum" data-price-pos>
              {pos + 1} / {ids.length}
            </span>
            <ActionIcon variant="subtle" color="gray" size={40} radius="xl" disabled={pos === ids.length - 1} onMouseDown={(e) => e.preventDefault()} onClick={() => go(ids[pos + 1])} aria-label={t('price.nextLine')} data-price-next-line>
              <IconChevronRight size={20} stroke={2.2} />
            </ActionIcon>
            {left > 0 && (
              <span className="ps-left" data-price-left>
                {t('price.leftN', { n: left })}
              </span>
            )}
          </div>
        )}
        <PriceBlock
          key={i.id}
          look="quick"
          costs={costs}
          pays={service}
          cost={cost}
          onCost={(c) => {
            // The price follows the cost while it is still the markup's (or none) — a price typed by hand stays.
            if (ruled) setPrice(fromCost(c));
            setCost(c);
          }}
          price={price}
          onPrice={(p) => (setByHand(true), setPrice(p))}
          markupOn={markupOn}
          markups={markups}
          onMarkup={(bp, at) => (setMarkupBp(bp), setByHand(false), setPrice(at))}
          roundBase={price ? (mode === 'add' ? fromNet(price, pricedNow.vatRateBp).gross : price) : undefined}
          onRound={(r) => {
            // A round sum is with VAT: a price typed without it is kept as typed with VAT (so it does not drift by a fils).
            if (mode === 'add') setMode('incl');
            setByHand(true);
            setPrice(r);
          }}
          mode={mode}
          onMode={setMode}
          rate={taxRate / 100}
          counts={counts}
          qty={qty}
          onQty={(n) => {
            // (a cheap piece of several is rounded to a dirham, one — to five: domain/markup.ts)
            if (part && cost && price && !byHand && price === fromCost(cost)) setPrice(fromCost(cost, undefined, n));
            setQty(n);
          }}
          off={off}
          onOff={setOff}
          figures={figures}
          noBuyVat={noBuyVat}
          onNoBuyVat={setNoBuyVat}
          costAi={!!i.costAi && cost === i.costPriceFils}
          focus={costs ? 'cost' : 'price'}
        />
        {/* The app's labour charge priced by the list (v1.66): what it is made of. */}
        {i.labourGuess && i.unitPriceFils === i.labourGuess.fils && <LabourHow g={i.labourGuess} />}
        {/* v1.85: what the garage charged for this work before — beside the app's price and beside one typed by hand. */}
        {i.kind === 'labor' && !i.outsource && isLabourCharge(i.titleEn || i.titleRu || '') && <LabourBefore itemId={i.id} />}
        {rough && (
          <button type="button" className="price-hint-row price-rough-row" data-active={price === rough.entered || undefined} aria-pressed={price === rough.entered} onClick={() => (haptic('selection'), setPrice(rough.entered))} data-rough-take>
            <span className="price-hint-top">
              {price === rough.entered && <IconCheck size={15} stroke={2.8} aria-hidden />}
              <span className="price-hint-who">{t('price.rough')}</span>
              <span className="price-hint-price tnum">{roughText(rough.entered)}</span>
            </span>
            <span className="price-hint-note tnum">{t('price.roughNote', { lo: Math.round(rough.lo / 100).toLocaleString('en-US'), hi: Math.round(rough.hi / 100).toLocaleString('en-US') })}</span>
          </button>
        )}
        {!!hints?.hints.length && (
          <div className="price-hints" data-price-hints>
            <span className="price-hints-title">{t('priceBook.hint')}</span>
            {/* v1.06.1 (the audit of 29/11): one row each, the price in a column at the right; under it, always the same: what it
                was called · for which car · where from and when; the one taken — a tint and a check; a car not said — folded. */}
            {hints.hints
              .filter((h) => !!h.point.make || h.near > 0)
              .map(({ point: p }) => (
                <PriceHintRow key={p.id} p={p} who={hints.suppliers.get(p.supplierId ?? '')?.name} on={cost === p.costFils} onTake={() => take(p)} />
              ))}
            {hints.hints.some((h) => !h.point.make && h.near === 0) && (
              <>
                <button type="button" className="chip price-hints-more" aria-expanded={noCarOpen} onClick={() => setNoCarOpen((v) => !v)} data-price-nocar>
                  {t('price.noCarN', { n: hints.hints.filter((h) => !h.point.make && h.near === 0).length })}
                  <IconChevronDown size={16} stroke={2.2} style={{ transform: noCarOpen ? 'rotate(180deg)' : undefined }} aria-hidden />
                </button>
                {noCarOpen &&
                  hints.hints
                    .filter((h) => !h.point.make && h.near === 0)
                    .map(({ point: p }) => <PriceHintRow key={p.id} p={p} who={hints.suppliers.get(p.supplierId ?? '')?.name} on={cost === p.costFils} onTake={() => take(p)} />)}
              </>
            )}
          </div>
        )}
        {/* Pinned to the bottom (v1.06.1: five prices pushed it out of sight). With lines still to price — «Дальше» beside it. */}
        <div className="sheet-footer ps-foot">
          <Button size="lg" variant={nextUnpriced ? 'default' : 'filled'} disabled={price === undefined && !dirty} onMouseDown={(e) => e.preventDefault()} onClick={done} style={{ flex: 1 }} data-price-save>
            {t('common.save')}
          </Button>
          {nextUnpriced && (
            <Button size="lg" rightSection={<IconChevronRight size={18} stroke={2.4} />} onMouseDown={(e) => e.preventDefault()} onClick={next} style={{ flex: 1.3 }} data-price-next>
              {t('price.next')}
            </Button>
          )}
        </div>
      </Stack>
    </Modal>
  );
}

/** A price field's name and, under it, what the figure is (one piece · without VAT) — the audit of 29/11: «Cost 150» for three? */
export function PriceLabel({ word, note }: { word: string; note: string }) {
  return (
    <span className="price-label">
      {word}
      {note && <span className="price-label-note">{note}</span>}
    </span>
  );
}

/**
 * A price of the book (v1.06.1): the supplier's short name and the price in a column at the right; under them, always in this
 * order — the line as it was called (an invoice's, its leading «*» gone), the car it was for (or «car not said»), where from
 * and when. Taken — tinted, with a check.
 */
function PriceHintRow({ p, who, on, onTake }: { p: PricePoint; who?: string; on: boolean; onTake: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const printed = (p.name ?? '').replace(/^[^\p{L}\p{N}]+/u, '').trim();
  const car = p.make ? [p.make, p.model].filter(Boolean).join(' ') : t('suppliers.bought.noCar');
  const when = `${p.at.slice(5, 7)}/${p.at.slice(0, 4)}`;
  const from = p.via === 'paper' ? `${t('papers.paperWord')} ${when}` : `${t('job.hist.told')} ${when}`;
  return (
    <button type="button" className="price-hint-row" data-active={on || undefined} aria-pressed={on} onClick={onTake} data-price-hint={p.id}>
      <span className="price-hint-top">
        {on && <IconCheck size={15} stroke={2.8} aria-hidden />}
        <span className="price-hint-who">{who ? shortSupplier(who) : t('priceBook.someone')}</span>
        <span className="price-hint-price tnum">{formatAed(p.costFils ?? 0, lang, false)}</span>
      </span>
      <span className="price-hint-note">{[printed && printed !== p.part ? printed : p.part, p.partNumber ? `№ ${p.partNumber}` : '', p.brand, car, from, p.kind === 'oem' ? t('priceBook.oem') : p.kind === 'used' ? t('priceBook.used') : ''].filter(Boolean).join(' · ')}</span>
    </button>
  );
}
