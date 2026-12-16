import { Button, Modal, Stack, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import { IconCheck, IconChevronDown } from '@tabler/icons-react';
import { shortSupplier } from '../../domain/suppliers';
import type { PricePoint } from '../../domain/types';
import { useTranslation } from 'react-i18next';
import { itemAmounts, itemCostPaid, itemTitle, keptBuyVat } from '../../domain/items';
import { formatAed, roundFils, withMarkup } from '../../domain/money';
import type { OrderItem } from '../../domain/types';
import { enteredPrice, fromNet, priceFromEntered, rateFor, vatModeOf, type VatMode } from '../../domain/vat';
import { markupChoices, roundUps } from '../../domain/priceChoices';
import { updateItem } from '../../services/estimate';
import { syncStage } from '../../services/flow';
import type { OrderBundle } from '../../services/orders';
import { FormRow, Money, MoneyInput } from '../../ui/components';
import { historyPick } from '../../domain/priceBook';
import { priceHintsFor } from '../../services/priceBook';
import { useScreenLiveQuery } from '../../ui/hooks';
import { haptic } from '../../ui/haptics';
import { useAction, useLang } from '../../ui/hooks';
import { forgetSuggestions } from './LineSheet';
import { cleanOff, LineOffRow, type LineOff } from './LineOff';
import { isLabourCharge } from '../../domain/linePrices';
import { LabourBefore, LabourHow } from './LabourHow';

/*
 * «+ Цена» on a line (v0.81, the user's brief: «у позиции без цены справа «+ Цена»… «Закупка» и «Продажа», курсор сразу в
 * «Закупке», цифровая клавиатура; после ввода закупки рассчитать продажу через существующую логику (30 % и налог)…
 * продажную цену можно изменить вручную»). The prices of a draft line, as its card counts them (LineSheet.tsx):
 *  - the cost is typed without VAT (a part as bought, a service — what we pay those who do it);
 *  - the customer's price is the cost at the garage's markup (`withMarkup`, «Наценка» in the settings — 30 % by default),
 *    in the line's VAT mode (VAT on top, or in the price when prices are typed with VAT — `vatModeOf`): a price typed
 *    by hand stays as typed, a cost typed after it moves it only while it is still the markup's;
 *  - work (the labour charge) has no cost: the price alone.
 * Saved on the draft line as its card would save it; a line told to the customer changes its price by its own sheet.
 */
export function PriceSheet({ b, item, opened, onClose, service }: { b: OrderBundle; item: OrderItem | null; opened: boolean; onClose: () => void; service: boolean }) {
  const { t } = useTranslation();
  const uiLang = useLang();
  const { run, busy } = useAction();
  const [cost, setCost] = useState<number>();
  const [price, setPrice] = useState<number>();
  // The line's own discount (v0.82).
  const [off, setOff] = useState<LineOff>();
  // The prices of a car not said (v1.06.1, the audit of 29/11: four of five, beside the one bought for this make — not to compare): folded.
  const [noCarOpen, setNoCarOpen] = useState(false);
  // design/calm (the owner's series 5–6): the markup picked by a chip — the price follows the cost at it; a round price picked
  // for a line priced without VAT keeps that round sum with VAT (stored as typed with VAT, so it does not drift by a fils).
  const [markupBp, setMarkupBp] = useState(b.settings.defaultMarkupBp);
  const [roundedIncl, setRoundedIncl] = useState(false);
  // v1.62: the history's price taken here — its supplier goes on the line with its cost (as the panel under the line did).
  const [picked, setPicked] = useState<PricePoint>();
  const i = item;
  const incl = b.settings.pricesIncludeVat;
  const taxRate = i?.vatRateBp ? i.vatRateBp : b.settings.vatRateBp;
  const mode: VatMode = roundedIncl ? 'incl' : vatModeOf(i ?? undefined, incl);
  const part = i?.kind === 'part';
  const costs = part || service;
  const fromCost = (c: number | undefined, bp = markupBp) => (c === undefined ? undefined : enteredPrice({ unitPriceFils: withMarkup(c, bp) }, taxRate, mode));
  // v0.91.7: what the suppliers said before for this part — this car, its model, its make first (the price book); a tap — the cost.
  const hints = useScreenLiveQuery(() => (opened && i && part ? priceHintsFor(i.id) : undefined), [opened, i?.id, part]);
  useEffect(() => {
    if (!opened || !i) return;
    setCost(i.costPriceFils);
    setOff(i.lineOff);
    setNoCarOpen(false);
    setMarkupBp(b.settings.defaultMarkupBp);
    setRoundedIncl(false);
    setPicked(undefined);
    const p = enteredPrice(i, taxRate, mode);
    setPrice(p > 0 ? p : undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, i?.id]);
  if (!i) return null;
  const qty = i.qty || 1;
  /** A price of the book taken: the cost, and the customer's price with it while it is the markup's (or none). */
  const take = (p: PricePoint) => {
    haptic('selection');
    if (!price || price === fromCost(cost)) setPrice(fromCost(p.costFils));
    setCost(p.costFils);
    setPicked(p);
  };
  const priced = { ...priceFromEntered(price ?? 0, taxRate, mode), vatRateBp: rateFor(mode, taxRate) };
  const total = price ? itemAmounts({ ...i, ...priced, lineOff: cleanOff(off) }) : undefined;
  // A part's cost and — v1.87 (note #65) — a service's done outside: typed without VAT, the seller's VAT on top (none if he charged none).
  const paid = costs && cost !== undefined ? itemCostPaid({ kind: i.kind, outsource: part ? undefined : (i.outsource ?? { state: 'todo' }), costPriceFils: cost, qty, vatRateBp: priced.vatRateBp, purchaseVatFils: keptBuyVat(i, cost, qty) }) : undefined;
  const save = () => {
    const patch: Partial<OrderItem> = { ...priced, lineOff: cleanOff(off) };
    if (part) {
      patch.costPriceFils = cost;
      patch.purchaseVatFils = keptBuyVat(i, cost, qty);
      if (picked && cost === picked.costFils) Object.assign(patch, historyPick(i, picked));
    }
    else if (service && cost !== undefined && cost > 0) {
      // What we pay them makes it work done outside (as in its card): its cost is theirs.
      patch.outsource = i.outsource ?? { state: 'todo' };
      patch.costPriceFils = cost;
      patch.purchaseVatFils = keptBuyVat(i, cost, qty);
    } else if (service && i.outsource) {
      patch.costPriceFils = cost;
      patch.purchaseVatFils = keptBuyVat(i, cost, qty);
    }
    // v1.65: the sheet goes at once, the price comes on the line a moment later — the write and what follows it (the journal, the
    // labour line, the job's step) kept the sheet over the job, its button spinning, ~1.1 s at CPU ×4. An error says itself.
    onClose();
    return run(async () => {
      await updateItem(i.id, patch);
      forgetSuggestions();
      haptic('light');
      await syncStage(i.orderId);
    });
  };
  const cells: { key: string; label: string; fils: number; note?: string; tone?: 'good' | 'bad' }[] = [];
  if (total && total.gross) {
    cells.push({ key: 'total', label: t('qi.sumClient'), fils: total.gross, note: mode === 'none' ? t('qi.sumNoVat') : t('qi.sumVat', { vat: formatAed(total.vat, uiLang, false) }) });
    if (paid !== undefined) {
      const bought = cost !== undefined ? roundFils(cost * qty) : paid;
      cells.push({ key: 'cost', label: part ? t('qi.sumCost') : t('outsource.cost'), fils: paid, note: paid > bought ? t('qi.sumVat', { vat: formatAed(paid - bought, uiLang, false) }) : t('qi.sumNoVat') });
      cells.push({ key: 'margin', label: part ? t('qi.sumMargin') : t('qi.sumLeft'), fils: total.gross - paid, tone: total.gross >= paid ? 'good' : 'bad', note: total.gross > 0 ? `${Math.round(((total.gross - paid) / total.gross) * 100)} %` : undefined });
    }
  }
  return (
    <Modal opened={opened} onClose={onClose} title={itemTitle(i, b.order.docLanguage)} classNames={{ content: 'sheet-grouped price-sheet' }}>
      <Stack gap="md" onKeyDown={(e) => e.key === 'Enter' && !(e.nativeEvent as KeyboardEvent).isComposing && (e.preventDefault(), void save())}>
        <div className="ios-group">
          {costs && (
            <FormRow label={<PriceLabel word={t('price.cost')} note={[qty !== 1 ? t('job.hist.each') : '', t('qi.sumNoVat')].filter(Boolean).join(' · ')} />}>
              <MoneyInput
                bare
                label={undefined}
                ariaLabel={t('price.cost')}
                value={cost}
                autoFocus
                leftSection={qty !== 1 ? `${qty} ×` : undefined}
                onChange={(c) => {
                  // The price follows the cost while it is still the markup's (or none).
                  if (!price || price === fromCost(cost)) setPrice(fromCost(c));
                  setCost(c);
                }}
              />
            </FormRow>
          )}
          {/* The cost's markups (series 5, «Закупка и наценка»): the customer's price at 20, 30, 40 % — a tap puts it. */}
          {costs && !!cost && (
            <div className="price-chips" data-markup-chips>
              {markupChoices(b.settings.defaultMarkupBp).map((bp) => {
                const at = fromCost(cost, bp);
                return (
                  <button
                    key={bp}
                    type="button"
                    className="chip"
                    data-active={price === at ? 'true' : undefined}
                    aria-pressed={price === at}
                    // The field keeps the keyboard (a chip does not take the focus).
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      haptic('selection');
                      setMarkupBp(bp);
                      setPrice(at);
                    }}
                  >
                    {t('price.markupChip', { n: bp / 100 })}
                    <span className="chip-note tnum">{formatAed(at ?? 0, uiLang, false)}</span>
                  </button>
                );
              })}
            </div>
          )}
          <FormRow label={<PriceLabel word={t('price.sell')} note={[qty !== 1 ? t('job.hist.each') : '', mode === 'incl' ? t('price.withVat') : t('qi.sumNoVat')].filter(Boolean).join(' · ')} />}>
            <MoneyInput bare label={undefined} ariaLabel={t('price.sell')} value={price} autoFocus={!costs} leftSection={qty !== 1 ? `${qty} ×` : undefined} onChange={setPrice} />
          </FormRow>
          {/* Round prices (series 6, «Выбираю сам»): the customer's sum with VAT up to 1, 5, 10 AED — a tap puts it; nothing rounds by itself. */}
          {!!price && (
            <RoundChips
              gross={mode === 'add' ? fromNet(price, priced.vatRateBp).gross : price}
              onPick={(r) => {
                haptic('selection');
                if (mode === 'add') setRoundedIncl(true);
                setPrice(r);
              }}
            />
          )}
          {/* Typed without VAT: what the customer sees on the line, beside it (v1.18.4, stress audit Б2 — 120 here, 126 on the job). */}
          {mode === 'add' && !!price && (
            <Text size="sm" c="dimmed" ta="right" px="md" pb={6} data-price-gross>
              {t('price.isGross', { sum: formatAed(fromNet(price, priced.vatRateBp).gross, uiLang) })}
            </Text>
          )}
          <LineOffRow value={off} onChange={setOff} />
        </div>
        {/* The app's labour charge priced by the list (v1.66): what it is made of. */}
        {i.labourGuess && i.unitPriceFils === i.labourGuess.fils && <LabourHow g={i.labourGuess} />}
        {/* v1.85: what the garage charged for this work before — beside the app's price and beside one typed by hand. */}
        {i.kind === 'labor' && !i.outsource && isLabourCharge(i.titleEn || i.titleRu || '') && <LabourBefore itemId={i.id} />}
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
        {cells.length > 0 && (
          <div className="line-sum" role="group" data-cells={cells.length}>
            {cells.map((c) => (
              <div key={c.key} className="line-sum-cell" data-sum={c.key} data-tone={c.tone}>
                <span className="line-sum-label">{c.label}</span>
                <span className="line-sum-value">
                  <Money fils={c.fils} signed={c.key === 'margin'} roll bare />
                </span>
                {c.note && <span className="line-sum-note">{c.note}</span>}
              </div>
            ))}
          </div>
        )}
        {/* Pinned to the bottom (v1.06.1: five prices pushed it out of sight) */}
        <div className="sheet-footer">
          <Button size="lg" fullWidth loading={busy} disabled={!price} onClick={() => void save()}>
            {t('common.save')}
          </Button>
        </div>
      </Stack>
    </Modal>
  );
}

/** Round sums above the customer's price with VAT: «392 · 395 · 400». */
function RoundChips({ gross, onPick }: { gross: number; onPick: (fils: number) => void }) {
  const { t } = useTranslation();
  const ups = roundUps(gross);
  if (!ups.length) return null;
  return (
    <div className="price-chips" data-round-chips aria-label={t('price.round')}>
      <span className="price-chips-word">{t('price.round')}</span>
      {ups.map((r) => (
        <button key={r} type="button" className="chip tnum" onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(r)}>
          {r / 100}
        </button>
      ))}
    </div>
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
