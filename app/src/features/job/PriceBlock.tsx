import { SegmentedControl } from '@mantine/core';
import { IconCheck, IconChevronDown } from '@tabler/icons-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { LineFigures } from '../../domain/lineFigures';
import { formatAed } from '../../domain/money';
import { roundUps } from '../../domain/priceChoices';
import type { VatMode } from '../../domain/vat';
import { Money, MoneyInput } from '../../ui/components';
import { Fold } from '../../ui/Fold';
import { haptic } from '../../ui/haptics';
import { useLang } from '../../ui/hooks';
import { QtyStepper } from '../../ui/QtyStepper';
import { AiMark } from '../ai/Ai';
import { cleanOff, LineOffAmount, LineOffChips, offLabel, type LineOff } from './LineOff';

/**
 * A sum of ten signs and more («123,456.78»): a point smaller in its field and its markup tile (calm.css `[data-long]`) — whole, not
 * cut (lines 18/12: it lost its last digit on a 390 phone, spilled past its tile on 320).
 */
const long = (fils: number | undefined) => (fils !== undefined && formatAed(fils, undefined, false).length >= 10) || undefined;

/** A chip's press keeps the field's focus (and the keyboard). */
const keep = (e: React.MouseEvent) => e.preventDefault();

/**
 * A line's money — one block for its card (`full`) and «+ Цена» (`quick`) (the line-items rework, 18/12/2026; before, each had its
 * own, and both moved under the finger: the card's columns went from two to three as the cost was typed — the fields shrank from
 * 167 to 111 pt — and «+ Цена» grew from 313 to 585 pt, its field rising with the sheet).
 * A table that never changes its shape: what is typed — the cost and the customer's price, each per one, and how many — over what
 * it comes to: what we pay, what the customer pays, what stays; «—» until it is known. In «+ Цена» between them the choices (the
 * owner's series 5–6): the customer's price at 20 · 30 · 40 %, the round sums with VAT — pale until they can be picked. Under it how
 * VAT is counted and the line's discount — pills, their choices folding open under them (v1.44).
 * The count is `domain/lineFigures.ts`: what stays is with VAT, as the job's profit (v0.22) — said so under its name.
 * A sheet that goes on to the next line makes the block again (`key`): its folds start closed, its field takes the keyboard.
 */
export function PriceBlock(p: {
  look: 'full' | 'quick';
  /** The line has a cost to type: a part, a service (what we pay those who do it). */
  costs: boolean;
  /** Not a part: the cost is what we pay them. */
  pays?: boolean;
  cost?: number;
  onCost: (c: number | undefined) => void;
  price?: number;
  onPrice: (p: number | undefined) => void;
  /** The customer's price at each markup (none — no cost yet); a tap puts it. «+ Цена» only. */
  markups?: { bp: number; at?: number }[];
  /** v1.137: which of them is lit — rounded, two may come to one sum. */
  markupOn?: number;
  onMarkup?: (bp: number, at: number) => void;
  /** The customer's price of one, with VAT — the round sums above it (none — no price yet). «+ Цена» only. */
  roundBase?: number;
  onRound?: (fils: number) => void;
  mode: VatMode;
  onMode: (m: VatMode) => void;
  /** The line's VAT rate, % (for the pill's words). */
  rate: number;
  /** A part's and a service's quantity; work is one. */
  counts: boolean;
  qty: number;
  onQty: (n: number) => void;
  off?: LineOff;
  onOff: (o: LineOff | undefined) => void;
  figures: LineFigures;
  /** The seller charged no VAT on the cost (v1.87) — a tap under what we pay says which. */
  noBuyVat: boolean;
  onNoBuyVat: (v: boolean) => void;
  /** The cost the AI put from a supplier's answer (v0.86), until it is changed by hand. */
  costAi?: boolean;
  /** v1.126 (№144): only read — the same table, its fields and choices as words; «Изменить» in the card's «⋯» makes them fields. */
  read?: boolean;
  /** The field the keyboard comes to as the block is made. */
  focus?: 'cost' | 'price';
}) {
  const { t } = useTranslation();
  const lang = useLang();
  const f = p.figures;
  const [opt, setOpt] = useState<'vat' | 'off' | null>(null);
  const toggle = (o: 'vat' | 'off') => (haptic('selection'), setOpt((x) => (x === o ? null : o)));
  // v1.65: VAT's three ways made once its pill is first opened (a segmented control measures itself as it is made).
  const vatSeen = useRef(false);
  if (opt === 'vat') vatSeen.current = true;
  // …and the discount's chips and amount field once its pill is first opened (v1.95: «+ Цена» came up 17 ms slower at CPU ×4 —
  // e2e/addline.cjs; a discount set already shows them at once).
  const offSeen = useRef(false);
  if (opt === 'off' || p.off) offSeen.current = true;
  const shownOff = cleanOff(p.off);
  const said = (fils: number | undefined) => <span className="pb-read tnum">{fils === undefined ? '—' : formatAed(fils, lang, false)}</span>;
  const vatOn = p.mode !== 'none' && p.rate > 0;
  const each = p.counts ? t('job.hist.each') : '';
  const costWord = p.pays ? t('outsource.cost') : t('price.cost');
  const priceWord = t('price.sell');
  /** What a field is: «за шт. · без VAT» — always said, so a quantity changed does not change it. */
  // Each part whole when a narrow phone wraps it (320: «за шт. · без» / «VAT» before).
  const sub = (vat: string) => [each, vat].filter(Boolean).map((x) => x.replace(/ /g, '\u00a0')).join(' · ');
  const ups = p.roundBase ? roundUps(p.roundBase) : [];
  return (
    <div className="ios-group price-block" data-look={p.look} data-kind={p.costs ? 'cost' : 'price'} data-read={p.read || undefined}>
      <div className="line-sum" role="group" aria-label={t('qi.money')}>
        {/* What is typed: per one, without VAT (the price as the line's prices are typed), and how many. */}
        <div className="pb-row pb-inputs">
          {p.costs && (
            <label className="line-sum-cell" data-sum="cost">
              <span className="line-sum-label">
                <span className="line-sum-word">
                  {costWord}
                  {p.costAi && <AiMark size={13} label={t('ai.costByAi')} />}
                </span>
                <span className="line-sum-sub">{sub(t('qi.sumNoVat'))}</span>
              </span>
              <span className="line-sum-field" data-long={long(p.cost)}>
                {p.read ? said(p.cost) : <MoneyInput bare label={undefined} ariaLabel={[costWord, each].filter(Boolean).join(' ')} value={p.cost} autoFocus={p.focus === 'cost'} onChange={p.onCost} />}
              </span>
            </label>
          )}
          <label className="line-sum-cell" data-sum="price">
            <span className="line-sum-label">
              <span className="line-sum-word">{priceWord}</span>
              <span className="line-sum-sub">{sub(p.mode === 'incl' ? t('price.withVat') : t('qi.sumNoVat'))}</span>
            </span>
            <span className="line-sum-field" data-long={long(p.price)}>
              {p.read ? said(p.price) : <MoneyInput bare label={undefined} ariaLabel={[priceWord, each].filter(Boolean).join(' ')} value={p.price} autoFocus={p.focus === 'price'} onChange={p.onPrice} />}
            </span>
          </label>
          {p.counts ? (
            <div className="line-sum-cell" data-sum="qty">
              <span className="line-sum-label">
                <span className="line-sum-word">{t('qi.qty')}</span>
                <span className="line-sum-sub">{'\u00a0'}</span>
              </span>
              {p.read ? (
                <span className="line-sum-field">
                  <span className="pb-read tnum" data-read-qty>
                    {p.qty}
                  </span>
                </span>
              ) : (
                <QtyStepper value={p.qty} onChange={p.onQty} label={t('qi.qty')} />
              )}
            </div>
          ) : (
            p.costs && <span className="line-sum-cell" aria-hidden />
          )}
        </div>
        {p.look === 'quick' && (
          // The choices (series 5, «Закупка и наценка»; series 6, «Выбираю сам»): there before they can be picked, pale — the rows
          // do not appear under the finger. A tap puts the price; nothing rounds by itself.
          <div className="pb-choices">
            {p.costs && p.markups && (
              <div className="price-chips pb-markups" data-markup-chips>
                {p.markups.map(({ bp, at }) => (
                  <button
                    key={bp}
                    type="button"
                    className="chip pb-markup"
                    disabled={at === undefined}
                    data-active={bp === p.markupOn ? 'true' : undefined}
                    aria-pressed={bp === p.markupOn}
                    onMouseDown={keep}
                    onClick={() => {
                      if (at === undefined) return;
                      haptic('selection');
                      p.onMarkup?.(bp, at);
                    }}
                  >
                    {t('price.markupChip', { n: bp / 100 })}
                    <span className="chip-note tnum" data-long={long(at)}>
                      {at !== undefined ? formatAed(at, lang, false) : '—'}
                    </span>
                  </button>
                ))}
              </div>
            )}
            <div className="price-chips pb-round" data-round-chips role="group" aria-label={t('price.round')}>
              <span className="price-chips-word">{t('price.round')}</span>
              {[0, 1, 2].map((k) => {
                const r = ups[k];
                return (
                  <button key={k} type="button" className="chip tnum pb-round-chip" disabled={!r} onMouseDown={keep} onClick={() => r && (haptic('selection'), p.onRound?.(r))}>
                    {/* a whole sum, grouped as every sum here («1,240», not «1240») */}
                    {r ? formatAed(r, lang, false).replace(/\.00$/, '') : '—'}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <PriceResults f={f} costs={p.costs} pays={p.pays} rate={p.rate} vatOn={vatOn} noBuyVat={p.noBuyVat} onNoBuyVat={p.read ? undefined : p.onNoBuyVat} />
      </div>
      {p.read ? (
        <div className="ios-row line-opts line-opts-read">
          <span>{t(`item.vatPill.${p.mode}`, { rate: p.rate })}</span>
          {shownOff && <span>{`${t('lineOff.title')} ${offLabel(shownOff, lang)}`}</span>}
        </div>
      ) : (
      <>
      <div className="ios-row line-opts">
        {/* VAT: how the price above is counted — said on its pill, the three ways a tap away (v1.06.2: VAT first) */}
        <button type="button" className="chip line-opt" data-open={opt === 'vat' || undefined} aria-expanded={opt === 'vat'} aria-label={`${t('item.vatMode.label')}: ${t(`item.vatPill.${p.mode}`, { rate: p.rate })}`} onMouseDown={keep} onClick={() => toggle('vat')} data-line-vat>
          <span className="line-opt-word">{t(`item.vatPill.${p.mode}`, { rate: p.rate })}</span>
          <IconChevronDown size={13} stroke={2.4} className="line-opt-more" aria-hidden />
        </button>
        <button type="button" className="chip line-opt" data-active={!!shownOff} data-open={opt === 'off' || undefined} aria-expanded={opt === 'off'} aria-label={shownOff ? `${t('lineOff.title')} ${offLabel(shownOff, lang)}` : t('lineOff.title')} onMouseDown={keep} onClick={() => toggle('off')} data-line-off-open>
          <span className="line-opt-word">{shownOff ? offLabel(shownOff, lang) : t('lineOff.title')}</span>
          <IconChevronDown size={13} stroke={2.4} className="line-opt-more" aria-hidden />
        </button>
      </div>
      <Fold open={opt === 'vat'}>
        <div className="ios-row line-opt-row">
          {vatSeen.current && (
            <VatSegment mode={p.mode} onMode={p.onMode} rate={p.rate} />
          )}
        </div>
      </Fold>
      <Fold open={opt === 'off'}>
        {offSeen.current && (
          <>
            <div className="ios-row line-opt-row">
              <LineOffChips value={p.off} onChange={p.onOff} />
            </div>
            <LineOffAmount value={p.off} onChange={p.onOff} />
          </>
        )}
      </Fold>
      </>
      )}
    </div>
  );
}

/** How the line's VAT is counted: on top, inside, none. */
export function VatSegment({ mode, onMode, rate }: { mode: VatMode; onMode: (m: VatMode) => void; rate: number }) {
  const { t } = useTranslation();
  return (
    <SegmentedControl
      fullWidth
      value={mode}
      onChange={(m) => (haptic('selection'), onMode(m as VatMode))}
      aria-label={t('item.vatMode.label')}
      data={(['add', 'incl', 'none'] as const).map((m) => ({ value: m, label: t(`item.vatShort.${m}`, { rate }) }))}
      style={{ flex: 1 }}
    />
  );
}

/**
 * What a line comes to — with VAT, as the job's documents and its profit count it: what we pay, what the customer pays, what stays
 * (v1.150: the service's card has the same three — features/job/ServiceCard.tsx, with its own words for them).
 */
export function PriceResults({
  f,
  costs,
  pays,
  rate,
  vatOn,
  noBuyVat,
  onNoBuyVat,
  words,
  costNote,
  brief,
}: {
  f: LineFigures;
  costs: boolean;
  pays?: boolean;
  rate: number;
  vatOn: boolean;
  noBuyVat: boolean;
  /** The seller's VAT on the cost can be taken off (none — only read). */
  onNoBuyVat?: (v: boolean) => void;
  words?: { cost: string; client: string; left: string };
  /** Under the cost, in place of its VAT. */
  costNote?: string;
  /** v1.160: the three sums alone (a part's card: its VAT and what stays in % are not said twice); nothing stays — in its own colour. */
  brief?: boolean;
}) {
  const { t } = useTranslation();
  const lang = useLang();
  /** A figure's note — there always (a space when it has nothing to say): the row keeps its height. */
  const note = (s?: string) => (brief ? null : <span className="line-sum-note">{s || '\u00a0'}</span>);
  // The seller's VAT pill says it with its sum — as long as that is, its type follows (calm.css: «VAT 2,469.00» was clipped).
  const buyVatText = f.cost ? (noBuyVat ? t('qi.buyVatAdd', { rate }) : t('qi.sumVatShort', { vat: formatAed(f.cost.vat, lang, false) })) : '';
  return (
    <div className="pb-row pb-results">
      {costs && (
        <div className="line-sum-cell line-sum-res" data-sum="paid">
          <span className="pb-res-label">{words?.cost ?? (pays ? t('qi.resPaid') : t('qi.resCost'))}</span>
          <span className="pb-res-value tnum">{f.cost ? <Money fils={f.cost.gross} roll bare /> : '—'}</span>
          {costNote !== undefined ? (
            note(costNote)
          ) : f.cost && vatOn && !onNoBuyVat ? (
            note(noBuyVat ? t('qi.sumNoVat') : buyVatText)
          ) : f.cost && vatOn ? (
            // v1.87 (note #65): the seller's VAT on the cost — added (a tick), or none: a tap says which.
            <button
              type="button"
              className="line-buy-vat"
              data-active={!noBuyVat || undefined}
              aria-pressed={!noBuyVat}
              aria-label={t('qi.buyVatAria')}
              onMouseDown={keep}
              onClick={() => {
                haptic('selection');
                onNoBuyVat?.(!noBuyVat);
              }}
              data-buy-vat
              data-tight={buyVatText.length >= 11 || undefined}
            >
              {!noBuyVat && <IconCheck size={12} stroke={2.6} aria-hidden />}
              <span>{buyVatText}</span>
            </button>
          ) : (
            note(f.cost ? t('qi.sumNoVat') : undefined)
          )}
        </div>
      )}
      <div className="line-sum-cell line-sum-res" data-sum="total">
        <span className="pb-res-label">{words?.client ?? t('qi.resClient')}</span>
        <span className="pb-res-value tnum">{f.client ? <Money fils={f.client.gross} roll bare /> : '—'}</span>
        {note(f.client ? (vatOn ? t('qi.sumVatShort', { vat: formatAed(f.client.vat, lang, false) }) : t('qi.sumNoVat')) : undefined)}
      </div>
      {costs && (
        <div className="line-sum-cell line-sum-res" data-sum="margin" data-tone={f.profit ? (f.profit.fils < 0 ? 'bad' : brief && !f.profit.fils ? 'none' : 'good') : undefined}>
          {/* With VAT, as the job's profit (v0.22) — said, not left to guess: without VAT it is the price over the cost. */}
          <span className="pb-res-label">{words?.left ?? t(pays ? 'qi.resLeft' : 'qi.resMargin')}</span>
          <span className="pb-res-value tnum">{f.profit ? <Money fils={f.profit.fils} signed roll bare /> : '—'}</span>
          {note(f.profit?.pct !== undefined ? t('qi.marginPct', { n: f.profit.pct }) : undefined)}
        </div>
      )}
    </div>
  );
}
