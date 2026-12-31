import { Button } from '@mantine/core';
import { useLiveQuery } from 'dexie-react-hooks';
import type { ReactNode } from 'react';
import { db } from '../../db/db';
import { NBSP } from '../../domain/nbsp';
import { shortSupplier } from '../../domain/suppliers';
import type { OrderItem } from '../../domain/types';

/*
 * The headings of a job's lines (v1.152, the owner's №19: «По частям», domain/lineParts.ts): «Согласовано», «Ждёт клиента», «Новое» —
 * how many lines and their sum under the name, the part's one step at the right. They say what the marks before every line said (v1.52)
 * and what the state rows under the lines said; the rows are the lines alone.
 */

export type PartTone = 'green' | 'orange' | 'grape' | 'red' | 'gray';

export function PartHead({ part, away, name, tone, facts, note, action }: {
  part: string;
  /** Its lines are on another tab (v1.154.1): the heading alone. */
  away?: boolean;
  name: string;
  tone: PartTone;
  /** Short facts, each kept whole («2 строки», «714.00», «5 д»). */
  facts: (string | false | undefined)[];
  /** What goes on in this part now («ждём владельца · 2 ч») — a line of its own. */
  note?: ReactNode;
  action?: { label: string; onClick: () => void; loading?: boolean; tone?: PartTone; 'data-act': string };
}) {
  const list = facts.filter((x): x is string => !!x);
  return (
    <div className="part-head" data-part={part} data-away={away || undefined}>
      <div className="part-head-words">
        <h3 className="part-head-name" style={{ '--c': `var(--mantine-color-${tone}-light-color)` } as React.CSSProperties}>
          {name}
        </h3>
        {list.length > 0 && (
          <span className="part-head-facts tnum">
            {list.map((f, k) => (
              <span key={k} className="part-head-fact">
                {f.replace(/ /g, NBSP)}
              </span>
            ))}
          </span>
        )}
        {note}
      </div>
      {action && (
        <Button variant="light" color={action.tone ?? 'gray'} loading={action.loading} onClick={action.onClick} className="part-head-act" data-part-act={action['data-act']}>
          {action.label}
        </Button>
      )}
    </div>
  );
}

/** Who does the job's work outside (v1.152, the owner's №22: «отдал — кому?»): each contractor's short name, by his id. */
export function useDoers(items: OrderItem[] | undefined): ReadonlyMap<string, string> {
  const ids = [...new Set((items ?? []).flatMap((i) => (i.outsource?.supplierId ? [i.outsource.supplierId] : [])))].sort();
  return useLiveQuery(async () => new Map((await db.suppliers.bulkGet(ids)).flatMap((s) => (s ? [[s.id, shortSupplier(s.name)] as const] : []))), [ids.join('|')]) ?? NO_DOERS;
}
const NO_DOERS: ReadonlyMap<string, string> = new Map();
