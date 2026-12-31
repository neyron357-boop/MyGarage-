import { Textarea } from '@mantine/core';
import { IconAlignLeft, IconArrowDown, IconChevronDown, IconShieldCheck } from '@tabler/icons-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DETAIL_CHIPS, detailChips, detailInName, withChip, type DetailGroup } from '../../domain/lineDetail';
import { haptic } from '../../ui/haptics';
import { Fold } from '../../ui/Fold';

/*
 * A line's description in its sheet (v1.19.4, the owner: «описание для каждой детали и позиции — б/у и срок гарантии, копия, не
 * оригинал; сейчас пишу это в названии — неграмотно»): what the part is and its warranty by a tap (one of each), the rest typed;
 * what the name already says of it — «Перенести из названия» (the name left clean). Printed small under the line's name on the
 * quote and the invoice (pdf/garage.tsx `ItemsTable`).
 */
/**
 * The field as tall as its words, `max` lines at most (v1.65): measured a frame after the sheet mounts, not in its opening frame —
 * Mantine's `autosize` (react-textarea-autosize) measured a hidden copy in a layout effect while the sheet's transition mounted it:
 * ~180 ms of forced layout at CPU ×4 on every opening of a line's card. One line needs nothing measured: `rows={1}` is its height.
 */
function useGrow(value: string, max: number) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const box = useRef<{ line: number; pad: number; border: number } | null>(null);
  const first = useRef(true);
  const fit = () => {
    const el = ref.current;
    if (!el) return;
    if (!box.current) {
      const s = getComputedStyle(el);
      box.current = {
        line: parseFloat(s.lineHeight) || 22,
        pad: parseFloat(s.paddingTop) + parseFloat(s.paddingBottom),
        border: parseFloat(s.borderTopWidth) + parseFloat(s.borderBottomWidth),
      };
    }
    const { line, pad, border } = box.current;
    el.style.height = 'auto';
    const want = el.scrollHeight + border;
    const most = line * max + pad + border;
    el.style.height = `${Math.min(want, most)}px`;
    el.style.overflowY = want > most ? 'auto' : 'hidden';
  };
  useLayoutEffect(() => {
    if (!first.current) return fit();
    first.current = false;
    // Empty — one line, nothing to measure.
    if (!value) return;
    const id = requestAnimationFrame(fit);
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  useEffect(() => {
    const again = () => {
      box.current = null;
      if (ref.current?.value) fit();
    };
    addEventListener('resize', again);
    return () => removeEventListener('resize', again);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return ref;
}

/**
 * The description's own row, in the group with the name (v1.44: the whole width for its words — a «Описание» label beside it cut
 * «ORIGINAL · WARRANTY 6 MONTHS» at «6»; its sign and its hint say what the row is; the chips under it, what goes in it). One line, and as many as its
 * words take (three at most) — never cut; it is one line of words still: Enter is «done», a line break pasted is a space.
 */
export function DetailField({ detail, onDetail }: { detail: string; onDetail: (d: string) => void }) {
  const { t } = useTranslation();
  const field = useGrow(detail, 3);
  return (
    <label className="ios-row left field-row detail-row">
      <IconAlignLeft size={18} stroke={1.9} className="detail-sign" aria-hidden />
      <div className="value">
        {/* v1.33: in capitals, as the name — the keyboard types them so, the field shows them so; kept so (`cleanDetail`) */}
        <Textarea
          classNames={{ input: 'detail-input' }}
          aria-label={t('detail.title')}
          placeholder={t('detail.title')}
          value={detail}
          onChange={(e) => onDetail(e.currentTarget.value.replace(/\s*[\r\n]+\s*/g, ' '))}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            e.currentTarget.blur();
          }}
          ref={field}
          rows={1}
          autoComplete="off"
          autoCapitalize="characters"
          enterKeyHint="done"
          data-detail-input
        />
      </div>
    </label>
  );
}

/** Words of the name that are its description («… USED»): a chip under it moves them there (v1.150: on its own — a service's card has its warranty in «Ещё»). */
export function DetailMove({ detail, onDetail, name, onName }: { detail: string; onDetail: (d: string) => void; name: string; onName: (n: string) => void }) {
  const { t } = useTranslation();
  const inName = useMemo(() => detailInName(name), [name]);
  if (!inName) return null;
  return (
    <div className="ios-row detail-move-row">
      <button
        type="button"
        className="chip chip-find line-detail-move"
        onClick={() => {
          haptic('selection');
          onName(inName.name);
          onDetail([inName.detail, ...detail.split(/\s*·\s*/).filter((p) => p && !inName.detail.split(' · ').includes(p.toLocaleUpperCase('en')))].join(' · ').toLocaleUpperCase('en'));
        }}
        data-detail-move
      >
        <IconArrowDown size={15} stroke={2.2} aria-hidden />
        {t('detail.fromName', { words: inName.detail })}
      </button>
    </div>
  );
}

/** One of a group of the description's words by a tap (again — off): what the part is, its warranty. */
export function DetailChips({ group, detail, onDetail, onPicked, className = 'detail-grid' }: { className?: string; group: DetailGroup; detail: string; onDetail: (d: string) => void; onPicked?: () => void }) {
  const { t } = useTranslation();
  const chips = detailChips(detail);
  return (
    <div className={className} data-group={group} role="group" aria-label={t(`detail.group.${group}`)}>
      {DETAIL_CHIPS[group].map((c) => (
        <button
          key={c.key}
          type="button"
          className="chip"
          data-active={chips[group] === c.key}
          aria-pressed={chips[group] === c.key}
          aria-label={t(`detail.chip.${c.key}`)}
          onClick={() => {
            haptic('selection');
            onDetail(withChip(detail, group, chips[group] === c.key ? null : c.key));
            onPicked?.();
          }}
          data-detail-chip={c.key}
        >
          {group === 'warranty' ? t(`detail.short.${c.key}`) : t(`detail.chip.${c.key}`)}
        </button>
      ))}
    </div>
  );
}

/**
 * Under the description, in the same group: the name's words to move, then one row — what the part is (three) and its warranty
 * (v1.44, the part's card on one screen: the five warranties folded behind their chip, which says the one picked — «6 мес»; a
 * warranty is set once, what the part is — every time).
 */
export function DetailRow({ part, detail, onDetail, name, onName }: { part: boolean; detail: string; onDetail: (d: string) => void; name: string; onName: (n: string) => void }) {
  const { t } = useTranslation();
  const [warranty, setWarranty] = useState(false);
  const w = detailChips(detail).warranty;
  return (
    <>
      <DetailMove detail={detail} onDetail={onDetail} name={name} onName={onName} />
      <div className="ios-row detail-pick detail-line" data-line-detail>
        {part && <DetailChips group="kind" detail={detail} onDetail={onDetail} />}
        {/* the warranty: its chip says the one picked; a tap — the five */}
        <button
          type="button"
          className="chip detail-warranty"
          data-active={!!w}
          data-open={warranty || undefined}
          aria-expanded={warranty}
          aria-label={w ? `${t('detail.group.warranty')}: ${t(`detail.short.${w}`)}` : t('detail.group.warranty')}
          onClick={() => (haptic('selection'), setWarranty((o) => !o))}
          data-detail-warranty
        >
          {w ? <IconShieldCheck size={15} stroke={2} aria-hidden /> : null}
          <span className="detail-warranty-word">{w ? t(`detail.short.${w}`) : t('detail.group.warranty')}</span>
          <IconChevronDown size={13} stroke={2.4} className="detail-warranty-more" aria-hidden />
        </button>
      </div>
      <Fold open={warranty} className="detail-warranty-fold">
        <div className="ios-row detail-pick">
          {/* A warranty picked: its row folds back — the chip says it. */}
          <DetailChips group="warranty" detail={detail} onDetail={onDetail} onPicked={() => setWarranty(false)} />
        </div>
      </Fold>
    </>
  );
}
