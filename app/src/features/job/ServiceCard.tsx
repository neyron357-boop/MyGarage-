import { TextInput } from '@mantine/core';
import { IconChevronDown, IconChevronRight, IconSearch } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { LineFigures } from '../../domain/lineFigures';
import type { LineMaker } from '../../domain/lineMakers';
import { materialsCost, withMaterials, type LineMaterial } from '../../domain/lineMaterials';
import { detailChips } from '../../domain/lineDetail';
import { formatAed } from '../../domain/money';
import { qtyText, roundQty, shelfShort } from '../../domain/shelf';
import type { OrderItem, ShelfRole, Supplier } from '../../domain/types';
import type { VatMode } from '../../domain/vat';
import { waFileSrc } from '../../services/whatsapp';
import { MoneyInput } from '../../ui/components';
import { Fold } from '../../ui/Fold';
import { haptic } from '../../ui/haptics';
import { useLang } from '../../ui/hooks';
import { holdKeyboard } from '../../ui/keyboard';
import { SheetFor } from '../../ui/lazy';
import { PhotoViewer } from '../../ui/PhotoViewer';
import { QtyStepper } from '../../ui/QtyStepper';
import { SupplierSheet } from '../parts/Suppliers';
import { DetailChips } from './LineDetail';
import { cleanOff, LineOffAmount, LineOffChips, offLabel, type LineOff } from './LineOff';
import { SupplierChip, SupplierPicker, useSuppliers } from './PartTools';
import { PriceResults, VatSegment } from './PriceBlock';
import { useQtyWords } from './ShelfUse';

/*
 * A service's card (v1.150, the owner chose №23 «Тот же лист, другой порядок» with №24 «Прямо в «Платим»»): under its name — who does it
 * (the garage itself, the contractors who did this work before with what they took, the search), right over the money it decides; then the
 * oil the garage's own work takes or what we pay outside, the customer's price, what stays; the rare ones in one row, «Ещё».
 */

/** Who does it: «Сами», those who did this work before — each with his last price, the search for anyone else. */
function MakerChips({ outside, value, makers, own, onOwn, onMaker, onNoName }: { outside: boolean; value?: string; makers: LineMaker[]; own: boolean; onOwn: () => void; onMaker: (id: string, m?: LineMaker) => void; onNoName: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const list = useSuppliers(undefined, true);
  const [picker, setPicker] = useState(false);
  const [card, setCard] = useState<Supplier | null>(null);
  const byId = new Map(list.map((s) => [s.id, s]));
  const known = makers.filter((m) => byId.has(m.supplierId));
  const ids = known.map((m) => m.supplierId);
  if (value && byId.has(value) && !ids.includes(value)) ids.unshift(value);
  // Nobody known for this work, and it goes out: the garage's usual contractors, a tap each.
  if (outside && !known.length) for (const s of list.filter((x) => x.service).slice(0, 4)) if (!ids.includes(s.id)) ids.push(s.id);
  const nameless = outside && !value;
  // The one picked is whole in the row (it may have come from the search).
  const row = useRef<HTMLDivElement>(null);
  const shownIn = !!value && byId.has(value);
  useEffect(() => {
    const r = row.current;
    const on = r?.querySelector<HTMLElement>('[data-active="true"]');
    if (!r || !on) return;
    const left = on.getBoundingClientRect().left - r.getBoundingClientRect().left;
    const over = left + on.offsetWidth - (r.clientWidth - 16);
    if (left < 16) r.scrollBy({ left: left - 16, behavior: 'smooth' });
    else if (over > 0) r.scrollBy({ left: Math.min(left - 16, over), behavior: 'smooth' });
  }, [value, shownIn, outside]);
  const price = (id: string) => {
    const fils = known.find((m) => m.supplierId === id)?.costFils;
    return fils ? formatAed(fils, lang, false).replace(/\.00$/, '') : undefined;
  };
  return (
    <div className="ios-row svc-who" role="group" aria-label={t('outsource.who')} data-svc-who>
      <div className="svc-who-names" ref={row}>
        {own && (
          <button type="button" className="chip" data-active={!outside} aria-pressed={!outside} onClick={() => outside && (haptic('selection'), onOwn())} data-who="own">
            {t('svcCard.own')}
          </button>
        )}
        {(nameless || (!known.length && !value)) && (
          <button type="button" className="chip" data-active={nameless} aria-pressed={nameless} onClick={() => !nameless && (haptic('selection'), onNoName())} data-who="outside">
            {t('outsource.title')}
          </button>
        )}
        {ids.map((id) => (
          <SupplierChip key={id} s={byId.get(id)!} on={value === id} note={price(id)} onTap={() => value !== id && (haptic('selection'), onMaker(id, known.find((m) => m.supplierId === id)))} onHold={() => setCard(byId.get(id)!)} />
        ))}
      </div>
      <button
        type="button"
        className="chip svc-who-find"
        onClick={() => {
          holdKeyboard();
          setPicker(true);
        }}
        aria-label={t('suppliers.all')}
      >
        <IconSearch size={18} stroke={2.2} aria-hidden />
      </button>
      <SupplierPicker
        opened={picker}
        onClose={() => setPicker(false)}
        list={list}
        service
        onPick={(id) => {
          setPicker(false);
          if (id !== value) onMaker(id, known.find((m) => m.supplierId === id));
        }}
        onNoName={nameless ? undefined : () => (setPicker(false), onNoName())}
      />
      <SheetFor value={card}>{(s, o) => <SupplierSheet opened={o} supplier={s} onClose={() => setCard(null)} />}</SheetFor>
    </div>
  );
}

/** Litres typed (the line's words do not say them). */
function LitresField({ value, onChange, label }: { value?: number; onChange: (n: number | undefined) => void; label: string }) {
  const [text, setText] = useState(value ? qtyText(value) : '');
  useEffect(() => {
    if ((Number(text.replace(',', '.')) || undefined) !== value) setText(value ? qtyText(value) : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <TextInput
      className="svc-litres"
      aria-label={label}
      inputMode="decimal"
      enterKeyHint="done"
      placeholder="0"
      value={text}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        const v = e.currentTarget.value.replace(/[^\d.,]/g, '');
        setText(v);
        const n = Number(v.replace(',', '.'));
        onChange(n > 0 ? roundQty(n) : undefined);
      }}
      data-own-litres
    />
  );
}

/** One thing its own work takes: «Масло ATF WS / на полке нет, купить … 7 л × 22.00»; a tap on its name — the shelf's sheet. */
function MaterialRow({ m, ready, onCost, onQty, onShelf }: { m: LineMaterial; ready: boolean; onCost: (c: number | undefined) => void; onQty: (n: number | undefined) => void; onShelf?: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const qtyWords = useQtyWords();
  const oil = m.role === 'engineOil' || m.role === 'gearOil';
  const name = m.product ? shelfShort(m.product) : oil && m.grade ? t('svcCard.oil', { grade: m.grade }) : t(`shelf.roles.${m.role}`);
  const sub = !ready
    ? ''
    : m.state === 'shelf'
      ? t('svcCard.onShelf', { n: qtyWords(m.role, m.left ?? 0) })
      : m.state === 'short'
        ? (m.left ?? 0) > 0
          ? t('svcCard.short', { n: qtyWords(m.role, m.left ?? 0) })
          : t('svcCard.noShelf')
        : t(m.state === 'pick' ? 'svcCard.pick' : m.state === 'receipt' ? 'svcCard.receipt' : m.state === 'off' ? 'svcCard.off' : 'svcCard.noShelf');
  const words = (
    <>
      <span className="svc-row-word">
        {name}
        {onShelf && <IconChevronRight size={15} stroke={2.2} aria-hidden />}
      </span>
      <span className="svc-row-sub">{sub || '\u00a0'}</span>
    </>
  );
  return (
    <div className="ios-row svc-row" data-material={m.role} data-state={ready ? m.state : undefined}>
      {onShelf ? (
        <button type="button" className="svc-row-name" onClick={onShelf} data-material-shelf>
          {words}
        </button>
      ) : (
        <span className="svc-row-name">{words}</span>
      )}
      <span className="svc-row-sum">
        <span className="svc-row-qty tnum">
          {m.qtyOpen ? <LitresField value={m.qty} onChange={onQty} label={t('shelf.howMany')} /> : null}
          {m.qtyOpen ? t('shelf.litres', { n: '' }).trim() : qtyWords(m.role, m.qty ?? 1)}
          {' ×'}
        </span>
        {m.costFrom === 'shelf' ? (
          <span className="svc-row-fixed tnum">{formatAed(m.costFils!, lang, false)}</span>
        ) : (
          <span className="svc-field">
            <MoneyInput bare label={undefined} ariaLabel={t('svcCard.each', { what: name })} value={m.costFils} onChange={onCost} />
          </span>
        )}
      </span>
    </div>
  );
}

export interface ServiceCardProps {
  outside: boolean;
  supplierId?: string;
  /** Paid already: whose work it is does not change to the garage's own. */
  paid: boolean;
  makers: LineMaker[];
  onOwn: () => void;
  onMaker: (id: string, m?: LineMaker) => void;
  onNoName: () => void;
  materials: LineMaterial[];
  /** The shelf is read (nothing said of it before). */
  shelfRead: boolean;
  onMaterial: (role: ShelfRole, patch: { qty?: number; costFils?: number }) => void;
  onShelf?: (m: LineMaterial) => void;
  cost?: number;
  onCost: (c: number | undefined) => void;
  price?: number;
  onPrice: (p: number | undefined) => void;
  mode: VatMode;
  /** The garage's usual way to count VAT — not worth a word in «Ещё». */
  usualMode: VatMode;
  onMode: (m: VatMode) => void;
  rate: number;
  /** The rate its materials are bought at, bp. */
  vatRateBp: number;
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
}

export function ServiceMoney(p: ServiceCardProps) {
  const { t } = useTranslation();
  const lang = useLang();
  const materials = p.outside ? [] : p.materials;
  const own = materialsCost(materials, p.vatRateBp);
  const oils = materials.length > 0 && materials.every((m) => m.role === 'engineOil' || m.role === 'gearOil');
  // Not all of it has a price yet: what is known of the cost — said so; what stays — not guessed.
  const counted = p.outside ? p.figures : withMaterials(p.figures, own);
  const f = own && !own.whole ? { client: counted.client, cost: counted.cost } : counted;
  const vatOn = p.mode !== 'none' && p.rate > 0;
  const each = p.qty !== 1 ? t('job.hist.each') : '';
  const sub = (vat: string) => [each, vat].filter(Boolean).join(' · ');
  const costs = p.outside || materials.length > 0;
  return (
    <div className="ios-group price-block svc-money" data-svc-money={p.outside ? 'outside' : 'own'} data-kind={costs ? 'cost' : 'price'}>
      <MakerChips outside={p.outside} value={p.outside ? p.supplierId : undefined} makers={p.makers} own={!p.paid} onOwn={p.onOwn} onMaker={p.onMaker} onNoName={p.onNoName} />
      {p.outside && (
        <label className="ios-row svc-row" data-sum="cost">
          <span className="svc-row-name">
            <span className="svc-row-word">{t('outsource.cost')}</span>
            <span className="svc-row-sub">{sub(t('qi.sumNoVat'))}</span>
          </span>
          <span className="svc-field" data-wide>
            <MoneyInput bare label={undefined} ariaLabel={t('outsource.cost')} value={p.cost} onChange={p.onCost} />
          </span>
        </label>
      )}
      {materials.map((m) => (
        <MaterialRow key={m.role} m={m} ready={p.shelfRead} onCost={(costFils) => p.onMaterial(m.role, { costFils })} onQty={(qty) => p.onMaterial(m.role, { qty })} onShelf={p.onShelf && m.use ? () => p.onShelf!(m) : undefined} />
      ))}
      <label className="ios-row svc-row" data-sum="price">
        <span className="svc-row-name">
          <span className="svc-row-word">{t('price.sell')}</span>
          <span className="svc-row-sub">{sub(p.mode === 'incl' ? t('price.withVat') : t('qi.sumNoVat'))}</span>
        </span>
        <span className="svc-field" data-wide>
          <MoneyInput bare label={undefined} ariaLabel={t('price.sell')} value={p.price} onChange={p.onPrice} />
        </span>
      </label>
      {p.qtyTop && (
        <div className="ios-row svc-row" data-sum="qty">
          <span className="svc-row-word">{t('qi.qty')}</span>
          <QtyStepper value={p.qty} onChange={p.onQty} label={t('qi.qty')} />
        </div>
      )}
      <PriceResults
        f={f}
        costs={costs}
        pays={p.outside}
        rate={p.rate}
        vatOn={vatOn}
        noBuyVat={p.outside && p.noBuyVat}
        onNoBuyVat={p.outside ? p.onNoBuyVat : undefined}
        words={{ cost: t(p.outside ? 'svcCard.resPaid' : oils ? 'svcCard.resOil' : 'svcCard.resCost'), client: t('svcCard.resClient'), left: t('svcCard.resLeft') }}
        costNote={!p.outside && own ? (own.whole ? t('qi.sumVatShort', { vat: formatAed(own.vat, lang, false) }) : t('svcCard.partly')) : undefined}
      />
    </div>
  );
}

/** «Ещё»: its warranty, how VAT is counted, its discount, how many — set rarely; what is set is said on its row. */
export function ServiceMore(p: ServiceCardProps) {
  const { t } = useTranslation();
  const lang = useLang();
  const [open, setOpen] = useState(false);
  const w = detailChips(p.detail).warranty;
  const off = cleanOff(p.off);
  const set = [
    w && t(`detail.chip.${w}`),
    p.mode !== p.usualMode && t(`item.vatPill.${p.mode}`, { rate: p.rate }),
    off && offLabel(off, lang),
    !p.qtyTop && p.qty !== 1 && `× ${qtyText(p.qty)}`,
  ].filter(Boolean);
  return (
    <div className="ios-group svc-more" data-svc-more>
      <button type="button" className="ios-row svc-more-row" aria-expanded={open} onClick={() => (haptic('selection'), setOpen((o) => !o))} data-open={open || undefined}>
        <span className="svc-row-word">{t('svcCard.more')}</span>
        <span className="svc-more-hint" data-set={set.length > 0 || undefined}>
          {set.length ? set.join(' · ') : t('svcCard.moreHint')}
        </span>
        <IconChevronDown size={18} stroke={2.2} className="line-opt-more" aria-hidden />
      </button>
      <Fold open={open} lazy>
        <div className="ios-row svc-opt">
          <span className="svc-opt-word">{t('detail.group.warranty')}</span>
          <DetailChips className="svc-opt-chips" group="warranty" detail={p.detail} onDetail={p.onDetail} />
        </div>
        {p.rate > 0 && (
          <div className="ios-row svc-opt" data-svc-vat>
            <VatSegment mode={p.mode} onMode={p.onMode} rate={p.rate} />
          </div>
        )}
        <div className="ios-row svc-opt">
          <span className="svc-opt-word">{t('lineOff.title')}</span>
          <LineOffChips value={p.off} onChange={p.onOff} />
        </div>
        <LineOffAmount value={p.off} onChange={p.onOff} />
        {!p.qtyTop && (
          <div className="ios-row svc-row" data-sum="qty">
            <span className="svc-row-word">{t('qi.qty')}</span>
            <QtyStepper value={p.qty} onChange={p.onQty} label={t('qi.qty')} />
          </div>
        )}
      </Fold>
    </div>
  );
}

/** The oil's photo the work group sent (v1.80 `fromPhoto`), beside the name of its line; it does not load — the square for the line's own first photo. */
export function GroupPhoto({ from, title, children }: { from: NonNullable<OrderItem['fromPhoto']>; title: string; children: React.ReactNode }) {
  const { t } = useTranslation();
  const src = waFileSrc(from.msg);
  const [bad, setBad] = useState(false);
  const [view, setView] = useState(false);
  if (!src || bad) return <>{children}</>;
  return (
    <>
      <button type="button" className="line-name-photo svc-photo" aria-label={t('photos.add')} onClick={() => setView(true)} data-group-photo>
        <img src={src} alt="" onError={() => setBad(true)} />
      </button>
      {view && <PhotoViewer items={[{ id: from.msg, title, src }]} index={0} onIndex={() => {}} onClose={() => setView(false)} />}
    </>
  );
}
