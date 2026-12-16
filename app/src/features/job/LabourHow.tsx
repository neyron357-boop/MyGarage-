import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { formatAed } from '../../domain/money';
import { dubaiDate, formatDate } from '../../domain/dates';
import type { LikeJob } from '../../domain/labourLearn';
import { LABOUR_RULES } from '../../domain/labourRates';
import type { OrderItem } from '../../domain/types';
import { labourBefore } from '../../services/labourLine';
import { useLang } from '../../ui/hooks';

/*
 * How the app priced its labour charge by the price list (v1.66, domain/labourRates.ts): each work — its pieces, «рядом» when it
 * shares the taking apart, what it adds; the parts the list does not know — by the history; the kind of car. In «+ Цена» of the
 * labour charge, and as the words of its mark on the job («по прайсу»). v1.85: «уже снято» — taken apart for another work of the job,
 * «заодно» — of another place of the car; the AI's word for what the list does not know; under it, what the garage charged for this
 * work before (`LabourBefore`) — the price and its proof side by side.
 */

type Guess = NonNullable<OrderItem['labourGuess']>;
type Work = NonNullable<Guess['works']>[number];

/** Why a work adds less than its price: «рядом», «уже снято», «заодно». */
const whyLess = (w: Work, t: TFunction): string => (w.taken ? t('labourList.taken') : w.shared ? t('labourList.shared') : w.apart ? t('labourList.apart') : '');

/** What the mark of the price says: by the list, with the AI's word in it, the AI's alone. */
export const labourByWords = (g: Guess, t: TFunction): string => (g.basis !== 'list' ? t('job.byHistory') : !g.ai ? t('labourList.byList') : g.works?.length ? t('labourList.byAi') : t('labourList.byAiAlone'));

/** One line of words (the mark's title on the PC). */
export function labourHowText(g: Guess, t: TFunction, lang: 'ru' | 'en'): string {
  const works = (g.works ?? []).map((w) => `${t(`labourList.work.${w.id}`)}${w.n > 1 ? ` ${t('labourList.pieces', { n: w.n })}` : ''}${whyLess(w, t) ? ` (${whyLess(w, t)})` : ''} — ${formatAed(w.fils, lang, false)}`);
  if (g.other) works.push(`${t(g.ai ? 'labourList.otherAi' : 'labourList.other')} — ${formatAed(g.other, lang, false)}`);
  return `${t('labourList.byListTitle')}${g.cls ? ` · ${t(`labourList.cls.${g.cls}`)}` : ''}: ${works.join('; ')}`;
}

/** The breakdown under the price (the labour charge's «+ Цена»). */
export function LabourHow({ g }: { g: Guess }) {
  const { t } = useTranslation();
  const lang = useLang();
  if (g.basis !== 'list' || !(g.works?.length || g.other)) return null;
  const works = g.works ?? [];
  const sum = works.reduce((s, w) => s + w.fils, 0) + (g.other ?? 0) - (g.bulk ?? 0);
  const rounded = g.fils - sum;
  const least = g.fils === LABOUR_RULES.least && sum < LABOUR_RULES.least;
  return (
    <div className="price-hints labour-how" data-labour-how>
      <span className="price-hints-title">
        {t('labourList.how')}
        {g.cls ? ` · ${t(`labourList.cls.${g.cls}`)}` : ''}
      </span>
      {works.map((w) => (
        <div key={w.id} className="labour-how-row" data-work={w.id}>
          <span className="labour-how-name">
            {t(`labourList.work.${w.id}`)}
            {w.n > 1 && <span className="labour-how-note"> {t('labourList.pieces', { n: w.n })}</span>}
            {!!whyLess(w, t) && <span className="labour-how-note"> · {whyLess(w, t)}</span>}
          </span>
          <span className="labour-how-sum tnum">{formatAed(w.fils, lang, false)}</span>
        </div>
      ))}
      {!!g.other && (
        <div className="labour-how-row" data-work="other">
          <span className="labour-how-name">{t(g.ai ? 'labourList.otherAi' : 'labourList.other')}</span>
          <span className="labour-how-sum tnum">{formatAed(g.other, lang, false)}</span>
        </div>
      )}
      {!!g.bulk && (
        <div className="labour-how-row" data-work="bulk">
          <span className="labour-how-name">{t('labourList.bulk')}</span>
          <span className="labour-how-sum tnum">−{formatAed(g.bulk, lang, false)}</span>
        </div>
      )}
      {/* As the garage writes its labour (whole 50s, never under 100): the rows add up to the price. */}
      {!!rounded && (
        <div className="labour-how-row" data-work="round">
          <span className="labour-how-name">{t(least ? 'labourList.least' : 'labourList.rounded')}</span>
          <span className="labour-how-sum tnum">
            {rounded < 0 ? '−' : '+'}
            {formatAed(Math.abs(rounded), lang, false)}
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * What the garage charged for this work before, on this kind of car (v1.85, the owner 16/12: «при замене колодок приложение вставило
 * 200 — это точная цена была, даже механик неправильно сказал 150»): up to four jobs, the same works first. Read once the sheet has
 * come up (the garage's history is thousands of lines).
 */
export function LabourBefore({ itemId }: { itemId: string }) {
  const { t } = useTranslation();
  const lang = useLang();
  const [jobs, setJobs] = useState<LikeJob[]>([]);
  useEffect(() => {
    let live = true;
    const wait = setTimeout(() => void labourBefore(itemId).then((x) => live && setJobs(x), () => undefined), 450);
    return () => {
      live = false;
      clearTimeout(wait);
    };
  }, [itemId]);
  if (!jobs.length) return null;
  // The same works — only them; none — the nearest: its main work done with others.
  const same = jobs.filter((j) => j.same);
  const year = dubaiDate().slice(0, 4);
  return (
    <div className="price-hints labour-how fade-enter" data-labour-before>
      <span className="price-hints-title">{t(same.length ? 'labourList.before' : 'labourList.beforeLike')}</span>
      {(same.length ? same : jobs.slice(0, 3)).map((j) => (
        <div key={j.orderId} className="labour-how-row" data-before={j.no}>
          <span className="labour-how-name">
            {`№${j.no}`}
            <span className="labour-how-note">
              {' · '}
              {[formatDate(j.at).slice(0, j.at.slice(0, 4) === year ? 5 : 10), j.car].filter(Boolean).join(' · ')}
            </span>
          </span>
          <span className="labour-how-sum tnum">{formatAed(j.net, lang, false)}</span>
        </div>
      ))}
    </div>
  );
}
