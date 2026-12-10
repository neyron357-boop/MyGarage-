import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { formatAed } from '../../domain/money';
import type { OrderItem } from '../../domain/types';
import { useLang } from '../../ui/hooks';

/*
 * How the app priced its labour charge by the price list (v1.66, domain/labourRates.ts): each work — its pieces, «рядом» when it
 * shares the taking apart, what it adds; the parts the list does not know — by the history; the kind of car. In «+ Цена» of the
 * labour charge, and as the words of its mark on the job («по прайсу»).
 */

type Guess = NonNullable<OrderItem['labourGuess']>;

/** One line of words (the mark's title on the PC). */
export function labourHowText(g: Guess, t: TFunction, lang: 'ru' | 'en'): string {
  const works = (g.works ?? []).map((w) => `${t(`labourList.work.${w.id}`)}${w.n > 1 ? ` ${t('labourList.pieces', { n: w.n })}` : ''}${w.shared ? ` (${t('labourList.shared')})` : ''} — ${formatAed(w.fils, lang, false)}`);
  if (g.other) works.push(`${t('labourList.other')} — ${formatAed(g.other, lang, false)}`);
  return `${t('labourList.byListTitle')}${g.cls ? ` · ${t(`labourList.cls.${g.cls}`)}` : ''}: ${works.join('; ')}`;
}

/** The breakdown under the price (the labour charge's «+ Цена»). */
export function LabourHow({ g }: { g: Guess }) {
  const { t } = useTranslation();
  const lang = useLang();
  if (g.basis !== 'list' || !g.works?.length) return null;
  const rounded = g.fils - (g.works.reduce((s, w) => s + w.fils, 0) + (g.other ?? 0) - (g.bulk ?? 0));
  return (
    <div className="price-hints labour-how" data-labour-how>
      <span className="price-hints-title">
        {t('labourList.how')}
        {g.cls ? ` · ${t(`labourList.cls.${g.cls}`)}` : ''}
      </span>
      {g.works.map((w) => (
        <div key={w.id} className="labour-how-row" data-work={w.id}>
          <span className="labour-how-name">
            {t(`labourList.work.${w.id}`)}
            {w.n > 1 && <span className="labour-how-note"> {t('labourList.pieces', { n: w.n })}</span>}
            {w.shared && <span className="labour-how-note"> · {t('labourList.shared')}</span>}
          </span>
          <span className="labour-how-sum tnum">{formatAed(w.fils, lang, false)}</span>
        </div>
      ))}
      {!!g.other && (
        <div className="labour-how-row" data-work="other">
          <span className="labour-how-name">{t('labourList.other')}</span>
          <span className="labour-how-sum tnum">{formatAed(g.other, lang, false)}</span>
        </div>
      )}
      {!!g.bulk && (
        <div className="labour-how-row" data-work="bulk">
          <span className="labour-how-name">{t('labourList.bulk')}</span>
          <span className="labour-how-sum tnum">−{formatAed(g.bulk, lang, false)}</span>
        </div>
      )}
      {/* As the garage writes its labour (10 AED under 150, 50 from 150): the rows add up to the price. */}
      {!!rounded && (
        <div className="labour-how-row" data-work="round">
          <span className="labour-how-name">{t('labourList.rounded')}</span>
          <span className="labour-how-sum tnum">
            {rounded < 0 ? '−' : '+'}
            {formatAed(Math.abs(rounded), lang, false)}
          </span>
        </div>
      )}
    </div>
  );
}
