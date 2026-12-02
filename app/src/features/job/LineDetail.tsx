import { TextInput } from '@mantine/core';
import { IconArrowDown } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { DETAIL_CHIPS, detailChips, detailInName, withChip, type DetailGroup } from '../../domain/lineDetail';
import { haptic } from '../../ui/haptics';

/*
 * A line's description in its sheet (v1.19.4, the owner: «описание для каждой детали и позиции — б/у и срок гарантии, копия, не
 * оригинал; сейчас пишу это в названии — неграмотно»): what the part is and its warranty by a tap (one of each), the rest typed;
 * what the name already says of it — «Перенести из названия» (the name left clean). Printed small under the line's name on the
 * quote and the invoice (pdf/garage.tsx `ItemsTable`).
 */
/** The description's own row, in the group with the name and the number (as the iPhone's settings rows). */
export function DetailField({ detail, onDetail }: { detail: string; onDetail: (d: string) => void }) {
  const { t } = useTranslation();
  return (
    <label className="ios-row field-row">
      <span className="label">{t('detail.title')}</span>
      <div className="value">
        {/* v1.33: in capitals, as the name — the keyboard types them so, the field shows them so; kept so (`cleanDetail`) */}
        <TextInput classNames={{ input: 'detail-input' }} aria-label={t('detail.title')} placeholder={t('detail.add')} value={detail} onChange={(e) => onDetail(e.currentTarget.value)} autoComplete="off" autoCapitalize="characters" enterKeyHint="done" data-detail-input />
      </div>
    </label>
  );
}

/**
 * Under the description, in the same group (v1.22.2, the owner's design pass of 01/12: eight chips in three rows outside the group
 * took more of the sheet than the prices — «Цена клиенту» was pushed to its bottom edge): the name's words to move, then a row for
 * what the part is (three) and a row for its warranty (five, short words — «Гарантия» says the rest), each of equal width.
 */
export function DetailRow({ detail, onDetail, name, onName }: { detail: string; onDetail: (d: string) => void; name: string; onName: (n: string) => void }) {
  const { t } = useTranslation();
  const chips = detailChips(detail);
  const inName = detailInName(name);
  const toggle = (g: DetailGroup, key: string) => {
    haptic('selection');
    onDetail(withChip(detail, g, chips[g] === key ? null : key));
  };
  const grid = (g: DetailGroup) => (
    <div className="detail-grid" data-group={g} role="group" aria-label={t(`detail.group.${g}`)}>
      {DETAIL_CHIPS[g].map((c) => (
        <button key={c.key} type="button" className="chip" data-active={chips[g] === c.key} aria-pressed={chips[g] === c.key} aria-label={t(`detail.chip.${c.key}`)} onClick={() => toggle(g, c.key)} data-detail-chip={c.key}>
          {g === 'warranty' ? t(`detail.short.${c.key}`) : t(`detail.chip.${c.key}`)}
        </button>
      ))}
    </div>
  );
  return (
    <>
      {inName && (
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
      )}
      <div className="ios-row detail-pick" data-line-detail>
        {grid('kind')}
      </div>
      <div className="ios-row detail-pick">
        <span className="detail-cap">{t('detail.group.warranty')}</span>
        {grid('warranty')}
      </div>
    </>
  );
}
