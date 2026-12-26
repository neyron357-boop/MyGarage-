import { IconAlignLeft, IconWand } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { db } from '../../db/db';
import { formatDate } from '../../domain/dates';
import { useScreenLiveQuery } from '../../ui/hooks';
import { YandexButton } from '../ai/Ai';

/*
 * A line's card only read (v1.126, the owner's note №144): what its fields say, as words in the same places — nothing under a finger can
 * change it. Its money is `PriceBlock` with `read`; «⋯» → «Изменить» gives the fields back.
 */

/** What it is: its name, a part's number (looked up as ever), its description. */
export function LineRead({ title, partNumber, detail, follow }: { title: string; partNumber: string; detail: string; follow?: string }) {
  return (
    <div className="ios-group" data-line-read>
      <div className="ios-row left line-name">
        <div className="line-name-col">
          <span className="line-title-read">{title}</span>
          {partNumber.trim() && (
            <span className="line-no line-no-read">
              <span className="line-no-sign" aria-hidden>
                №
              </span>
              <span className="tnum">{partNumber}</span>
              <YandexButton number={partNumber} size={28} />
            </span>
          )}
        </div>
      </div>
      {detail && (
        <div className="ios-row left line-read-row">
          <IconAlignLeft size={18} stroke={1.9} className="detail-sign" aria-hidden />
          <span className="line-read-detail">{detail}</span>
        </div>
      )}
      {follow && (
        <div className="ios-row left line-read-row">
          <IconWand size={18} stroke={1.9} className="detail-sign" aria-hidden />
          <span>{follow}</span>
        </div>
      )}
    </div>
  );
}

/** Who does it, who sells it, whose the part is — what is known only. */
export function LineFacts({ who, supplier, customers, outside }: { who?: string; supplier?: string; customers?: boolean; outside?: { who?: string; back?: string } }) {
  const { t } = useTranslation();
  const person = useScreenLiveQuery(async () => (who ? (await db.employees.get(who))?.name : undefined), [who]);
  const rows = [
    supplier && { k: 'supplier', label: t('job.supplier'), value: supplier },
    customers && { k: 'own', label: t('job.customerPart'), value: '✓' },
    person && { k: 'who', label: t('job.who'), value: person },
    outside?.who && { k: 'outside', label: t('outsource.title'), value: outside.who },
    outside?.back && { k: 'back', label: t('outsource.back'), value: formatDate(outside.back) },
  ].filter((x): x is { k: string; label: string; value: string } => !!x);
  if (!rows.length) return null;
  return (
    <div className="ios-group" data-line-facts>
      {rows.map((r) => (
        <div key={r.k} className="ios-row line-fact" data-fact={r.k}>
          <span className="label">{r.label}</span>
          <span className="line-fact-value">{r.value}</span>
        </div>
      ))}
    </div>
  );
}
