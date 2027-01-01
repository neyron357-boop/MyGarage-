import { Switch, TextInput } from '@mantine/core';
import { IconCheck, IconChevronDown, IconChevronRight, IconSearch } from '@tabler/icons-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { LineFigures } from '../../domain/lineFigures';
import { detailShort, shopTiles, type ShopCard, type ShopTile, type ShopWas } from '../../domain/partShop';
import { formatAed } from '../../domain/money';
import { notForMake } from '../../domain/supplierMakes';
import { shortSupplier } from '../../domain/suppliers';
import type { PartOffer, Supplier, Vehicle } from '../../domain/types';
import type { VatMode } from '../../domain/vat';
import { MediaImage, MoneyInput } from '../../ui/components';
import { Fold } from '../../ui/Fold';
import { haptic } from '../../ui/haptics';
import { useLang } from '../../ui/hooks';
import { holdKeyboard } from '../../ui/keyboard';
import { SheetFor } from '../../ui/lazy';
import { useLongPress } from '../../ui/longPress';
import { QtyStepper } from '../../ui/QtyStepper';
import { AiMark, YandexButton } from '../ai/Ai';
import { SupplierSheet } from '../parts/Suppliers';
import { DetailChips, DetailField, DetailRow } from './LineDetail';
import { cleanOff, LineOffAmount, LineOffChips, offLabel, type LineOff } from './LineOff';
import { StockRow, SupplierPicker, useSuppliers } from './PartTools';
import { PriceResults, VatSegment } from './PriceBlock';
import { VinCatalogsRow } from './VinCatalogs';

/*
 * A part's card (v1.160, the owner chose №39 «Как карточка услуги» and №40 «Касание берёт») — the order he chose for a service (v1.150,
 * features/job/ServiceCard.tsx): what it is, from whom, the money, «Ещё». Each thing once: the kind and the warranty in one line under
 * the name (a tap — their chips), each shop with its price right here, the sums with VAT. A shop touched takes everything together
 * (domain/partShop.ts `takeShop`); what was typed by hand and gave way is under its field — «было 300.00 · Вернуть».
 */

/** Its one photo beside the name: a tap — the whole screen. */
export function PartPhoto({ id, src, onOpen }: { id?: string; src?: string; onOpen: () => void }) {
  const { t } = useTranslation();
  return (
    <button type="button" className="line-name-photo svc-photo" aria-label={t('photos.add')} onClick={onOpen} data-line-photo>
      {src ? <img src={src} alt="" /> : id ? <MediaImage id={id} h="100%" w="100%" radius="0" /> : null}
    </button>
  );
}

/** Under the name, one line: «AFTERMARKET · 6 MONTHS»; a tap — the kinds, the warranty, the words (`PartWordsFold`). */
export function PartWords({ detail, open, onToggle }: { detail: string; open: boolean; onToggle: () => void }) {
  const { t } = useTranslation();
  // (a number and its word — never on two lines)
  const words = detailShort(detail).replace(/(\d) /g, '$1\u00a0');
  return (
    <button type="button" className="part-words" aria-expanded={open} aria-label={`${t('detail.title')}${words ? `: ${words}` : ''}`} data-open={open || undefined} data-empty={!words || undefined} onClick={() => (haptic('selection'), onToggle())} data-part-words>
      <span className="part-words-text">{words || t('partCard.words')}</span>
      <IconChevronDown size={15} stroke={2.2} className="line-opt-more" aria-hidden />
    </button>
  );
}

export function PartWordsFold({ open, detail, onDetail }: { open: boolean; detail: string; onDetail: (d: string) => void }) {
  return (
    <Fold open={open} lazy className="part-words-fold">
      <DetailRow part detail={detail} onDetail={onDetail} />
      <DetailField detail={detail} onDetail={onDetail} />
    </Fold>
  );
}

function Tile({ tile, name, full, sub, onTap, onHold }: { tile: ShopTile; name: string; full?: string; sub?: ReactNode; onTap: () => void; onHold?: () => void }) {
  const press = useLongPress(() => onHold?.());
  return (
    <button
      type="button"
      className="shop-tile"
      title={full}
      data-active={tile.on}
      aria-pressed={tile.on}
      {...press.handlers}
      onClick={() => !press.consumeClick() && onTap()}
      data-shop={tile.key}
      data-supplier={tile.supplierId}
      data-offer={tile.offer?.id}
    >
      <span className="shop-tile-name">
        {tile.on && <IconCheck size={15} stroke={2.8} aria-hidden />}
        <span>{name}</span>
      </span>
      {sub && <span className="shop-tile-sub tnum">{sub}</span>}
    </button>
  );
}

/** From whom: the lupa (any other shop, the garage's own shelf), then each shop with its price and what it gives. */
export function ShopStrip({
  offers,
  card: on,
  picked,
  first,
  make,
  stock,
  onShop,
  onFind,
  onAll,
}: {
  offers: PartOffer[];
  /** What the card has now: whose tile is lit. */
  card: Pick<ShopCard, 'supplierId' | 'cost' | 'detail'>;
  /** The shops picked by hand here (and the one it opened with). */
  picked: string[];
  /** Whose the line was as the card opened: he stands first. */
  first?: string;
  make?: string;
  /** «Со склада»: off — first behind the lupa, on — a tile here. None — not this line's. */
  stock?: { on: boolean; busy: boolean; tap: () => void };
  onShop: (tile: ShopTile) => void;
  /** Found behind the lupa (it may be a tile of the row already). */
  onFind: (id: string, tile?: ShopTile) => void;
  onAll: () => void;
}) {
  const { t } = useTranslation();
  const lang = useLang();
  const [picker, setPicker] = useState(false);
  const [card, setCard] = useState<Supplier | null>(null);
  const suppliers = useSuppliers(make);
  const byId = new Map(suppliers.map((s) => [s.id, s]));
  // (one whose card says it is not for this make is no usual one — v1.98, note #86; it is behind the lupa)
  // (one on the line «Со склада» is no shop's: none is lit, a tap takes any)
  const tiles = shopTiles(offers, { card: on, picked, first, usual: suppliers.filter((s) => !s.service && !notForMake(s, make)).slice(0, 8).map((s) => s.id) }).map((x) => (stock?.on ? { ...x, on: false } : x));
  // The one on the line is whole in the row — as it opens and as another is picked.
  const row = useRef<HTMLDivElement>(null);
  const fresh = useRef(true);
  const lit = stock?.on ? 'stock' : tiles.find((x) => x.on)?.key;
  useEffect(() => {
    const r = row.current;
    const el = r?.querySelector<HTMLElement>('[data-active="true"]');
    if (!r || !el) return;
    const behavior = fresh.current ? 'auto' : 'smooth';
    fresh.current = false;
    const left = el.getBoundingClientRect().left - r.getBoundingClientRect().left;
    const over = left + el.offsetWidth - (r.clientWidth - 16);
    if (left < 16) r.scrollBy({ left: left - 16, behavior });
    else if (over > 0) r.scrollBy({ left: Math.min(left - 16, over), behavior });
  }, [lit]);
  const some = tiles.some((x) => x.offer);
  const sub = (x: ShopTile) => {
    const o = x.offer;
    if (!o) return some ? t('partCard.noPrice') : undefined;
    return (
      <>
        {formatAed(o.costFils!, lang, false)} · {t(`offer.short.${o.kind}`)}
        {o.unsure ? '?' : ''}
        {o.ai && <AiMark size={12} label={t('ai.offerByAi')} />}
      </>
    );
  };
  const tile = (x: ShopTile) => {
    const s = x.supplierId ? byId.get(x.supplierId) : undefined;
    return <Tile key={x.key} tile={x} name={s ? shortSupplier(s.name) : t('partCard.noShop')} full={s?.name} sub={sub(x)} onTap={() => onShop(x)} onHold={s ? () => setCard(s) : undefined} />;
  };
  return (
    <div className="shop-strip" ref={row} role="group" aria-label={t('job.supplier')} data-plain={!some || undefined} data-shop-strip>
      <button
        type="button"
        className="shop-tile shop-find"
        aria-label={t('partCard.other')}
        onClick={() => {
          holdKeyboard();
          setPicker(true);
        }}
        data-shop-find
      >
        <IconSearch size={20} stroke={2.2} aria-hidden />
      </button>
      {stock?.on && (
        <button type="button" className="shop-tile" data-active aria-pressed disabled={stock.busy} onClick={stock.tap} data-own-stock="on">
          <span className="shop-tile-name">
            <IconCheck size={15} stroke={2.8} aria-hidden />
            <span>{t('stock.fromStock')}</span>
          </span>
        </button>
      )}
      {tiles.filter((x) => x.offer).map(tile)}
      {offers.length > 0 && (
        <button type="button" className="shop-tile shop-all" onClick={() => (haptic('selection'), onAll())} data-shop-all>
          <span className="shop-tile-name">
            <span>{t('partCard.all', { n: offers.length })}</span>
            <IconChevronRight size={15} stroke={2.4} aria-hidden />
          </span>
        </button>
      )}
      {tiles.filter((x) => !x.offer).map(tile)}
      <SupplierPicker
        opened={picker}
        onClose={() => setPicker(false)}
        list={suppliers}
        make={make}
        top={stock && !stock.on ? <StockRow onPick={() => (setPicker(false), stock.tap())} /> : undefined}
        onPick={(id) => (setPicker(false), onFind(id, tiles.find((x) => x.supplierId === id)))}
      />
      <SheetFor value={card}>{(s, o) => <SupplierSheet opened={o} supplier={s} onClose={() => setCard(null)} />}</SheetFor>
    </div>
  );
}

export interface PartCardProps {
  cost?: number;
  onCost: (c: number | undefined) => void;
  price?: number;
  onPrice: (p: number | undefined) => void;
  /** Typed by hand and replaced by a shop's: said under the field, a tap puts it back. */
  was: ShopWas;
  onBack: (what: 'cost' | 'price') => void;
  /** The cost the AI put from a supplier's answer, until it is changed by hand. */
  costAi: boolean;
  mode: VatMode;
  usualMode: VatMode;
  onMode: (m: VatMode) => void;
  rate: number;
  qty: number;
  onQty: (n: number) => void;
  /** Its quantity opened other than one: in sight, not in «Ещё». */
  qtyTop: boolean;
  off?: LineOff;
  onOff: (o: LineOff | undefined) => void;
  figures: LineFigures;
  noBuyVat: boolean;
  onNoBuyVat: (v: boolean) => void;
  detail: string;
  onDetail: (d: string) => void;
  partNumber: string;
  onPartNumber: (n: string) => void;
  /** The customer's own part: no price of ours, no shop. */
  own: boolean;
  onOwn: (v: boolean) => void;
  car: Pick<Vehicle, 'vin' | 'make' | 'model' | 'year'>;
}

/** What is paid and what the customer pays, each typed per one; what it comes to. */
export function PartMoney(p: PartCardProps) {
  const { t } = useTranslation();
  const lang = useLang();
  const per = t('job.hist.each');
  const each = p.qty !== 1 ? per.replace(/ /g, '\u00a0') : '';
  const vatOn = p.mode !== 'none' && p.rate > 0;
  const left = p.figures.profit?.fils;
  const field = (what: 'cost' | 'price', word: string, say: string) => {
    const was = p.was[what];
    return (
      <label className="ios-row svc-row" data-sum={what}>
        <span className="svc-row-name">
          <span className="svc-row-word">
            {word}
            {what === 'cost' && p.costAi && <AiMark size={13} label={t('ai.costByAi')} />}
          </span>
          {was !== undefined ? (
            <button type="button" className="svc-row-sub part-was" onClick={(e) => (e.preventDefault(), haptic('selection'), p.onBack(what))} data-was={what}>
              <span className="tnum">{t('partCard.was', { sum: formatAed(was, lang, false) })}</span>
              <b>{t('partCard.back')}</b>
            </button>
          ) : (
            say && <span className="svc-row-sub">{say}</span>
          )}
        </span>
        <span className="svc-field" data-wide>
          <MoneyInput bare label={undefined} ariaLabel={`${word} ${per}`} value={p[what]} onChange={what === 'cost' ? p.onCost : p.onPrice} />
        </span>
      </label>
    );
  };
  return (
    <div className="ios-group price-block svc-money part-money" data-part-money data-kind="cost">
      {field('cost', t('price.cost'), each)}
      {field('price', t('price.sell'), [each, p.mode === 'incl' && t('price.withVat')].filter(Boolean).join(' · '))}
      {p.qtyTop && <QtyRow qty={p.qty} onQty={p.onQty} />}
      <PriceResults
        f={p.figures}
        costs
        rate={p.rate}
        vatOn={vatOn}
        noBuyVat={p.noBuyVat}
        brief
        words={{
          cost: t(vatOn && !p.noBuyVat ? 'svcCard.resPaid' : 'partCard.pays'),
          client: t(vatOn ? 'svcCard.resClient' : 'partCard.client'),
          left: left === undefined || left > 0 ? t('svcCard.resLeft') : t(left < 0 ? 'partCard.loss' : 'partCard.noProfit'),
        }}
      />
    </div>
  );
}

function QtyRow({ qty, onQty }: { qty: number; onQty: (n: number) => void }) {
  const { t } = useTranslation();
  return (
    <div className="ios-row svc-row" data-sum="qty">
      <span className="svc-row-word">{t('qi.qty')}</span>
      <QtyStepper value={qty} onChange={onQty} label={t('qi.qty')} />
    </div>
  );
}

function OwnRow({ own, onOwn }: { own: boolean; onOwn: (v: boolean) => void }) {
  const { t } = useTranslation();
  return (
    <div className="ios-row part-own-row" data-customer-part>
      <span className="label">{t('job.customerPart')}</span>
      <Switch checked={own} onChange={(e) => (haptic('selection'), onOwn(e.currentTarget.checked))} aria-label={t('job.customerPart')} />
    </div>
  );
}

/** «Ещё»: its number with the catalogues by it, how many, the VAT, the discount, the customer's own part, the warranty; what is set is said. */
export function PartMore(p: PartCardProps) {
  const { t } = useTranslation();
  const lang = useLang();
  const [open, setOpen] = useState(false);
  const off = cleanOff(p.off);
  const no = p.partNumber.trim();
  const qtyIn = !p.qtyTop;
  const set = [
    no && `№ ${no}`,
    qtyIn && p.qty !== 1 && `× ${p.qty}`,
    !p.own && p.mode !== p.usualMode && t(`item.vatPill.${p.mode}`, { rate: p.rate }),
    !p.own && off && offLabel(off, lang),
  ].filter(Boolean);
  return (
    <>
      {/* the customer's own: in sight — it is why there is no price */}
      {p.own && (
        <div className="ios-group">
          <OwnRow own onOwn={p.onOwn} />
        </div>
      )}
      <div className="ios-group svc-more part-more" data-part-more>
        <button type="button" className="ios-row svc-more-row" aria-expanded={open} onClick={() => (haptic('selection'), setOpen((o) => !o))} data-open={open || undefined}>
          <span className="svc-row-word">{t('svcCard.more')}</span>
          <span className="svc-more-hint" data-set={set.length > 0 || undefined}>
            {set.length ? set.join(' · ') : qtyIn ? t('partCard.moreHint', { n: p.qty }) : t('partCard.moreHintOne')}
          </span>
          <IconChevronDown size={18} stroke={2.2} className="line-opt-more" aria-hidden />
        </button>
        <Fold open={open} lazy>
          {/* the catalogue number, for the request and for finding the part again: looked up on Yandex by the globe, the catalogues under it */}
          <label className="ios-row line-no">
            <span className="line-no-sign" aria-hidden>
              №
            </span>
            <TextInput
              aria-label={t('qi.partNo')}
              placeholder={t('qi.partNoHint')}
              value={p.partNumber}
              onChange={(e) => p.onPartNumber(e.currentTarget.value)}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              enterKeyHint="done"
              rightSection={no ? <YandexButton number={p.partNumber} size={44} /> : undefined}
              rightSectionPointerEvents="all"
              rightSectionWidth={no ? 44 : undefined}
            />
          </label>
          <VinCatalogsRow car={p.car} fold />
          {qtyIn && <QtyRow qty={p.qty} onQty={p.onQty} />}
          {!p.own && p.rate > 0 && (
            <div className="ios-row svc-opt" data-line-vat-ways>
              <VatSegment mode={p.mode} onMode={p.onMode} rate={p.rate} />
            </div>
          )}
          {/* v1.87 (note #65): the seller charged no VAT on the cost */}
          {!p.own && p.mode !== 'none' && p.rate > 0 && (
            <div className="ios-row part-own-row">
              <span className="label">{t('partCard.buyVat')}</span>
              <Switch checked={!p.noBuyVat} onChange={(e) => (haptic('selection'), p.onNoBuyVat(!e.currentTarget.checked))} aria-label={t('qi.buyVatAria')} data-buy-vat />
            </div>
          )}
          {!p.own && (
            <>
              <div className="ios-row svc-opt">
                <span className="svc-opt-word">{t('lineOff.title')}</span>
                <LineOffChips value={p.off} onChange={p.onOff} />
              </div>
              <LineOffAmount value={p.off} onChange={p.onOff} />
            </>
          )}
          <div className="ios-row svc-opt">
            <span className="svc-opt-word">{t('detail.group.warranty')}</span>
            <DetailChips className="svc-opt-chips" group="warranty" detail={p.detail} onDetail={p.onDetail} />
          </div>
          {!p.own && <OwnRow own={false} onOwn={p.onOwn} />}
        </Fold>
      </div>
    </>
  );
}
