import type Dexie from 'dexie';
import type { MoneyLogRow } from '../domain/types';
import { isMuted, isRemote } from './syncHooks';

/*
 * The change log of money records (v1.96, the owner: «вести журнал изменений финансовых записей»): every money record added,
 * changed or deleted on this device — the fields that matter, before and after — is written to `moneyLog` once the change is
 * saved (a transaction that failed leaves nothing). Changes that came from the server are not written again (the device that
 * made them did); a demo, a copy brought back and an import (`muteLocalWrites`) are not changes of records. A cash movement
 * that belongs to a payment, an income, an expense or a payment of a credit follows it and is not written on its own.
 * Nothing is ever taken out of the log.
 */

const FIELDS: Record<string, readonly string[]> = {
  payments: ['orderId', 'kind', 'method', 'amountFils', 'receivedAt', 'reference'],
  incomes: ['date', 'category', 'method', 'amountFils', 'orderId', 'customerId', 'note', 'voidedAt'],
  expenses: ['date', 'categoryId', 'method', 'amountFils', 'vatFils', 'vendor', 'supplierId', 'lenderId', 'owedSupplierId', 'owedName', 'orderId', 'note', 'voidedAt'],
  creditPayments: ['expenseId', 'date', 'method', 'amountFils', 'note', 'voidedAt'],
  cashMovements: ['at', 'direction', 'amountFils', 'reason', 'note'],
  cashClosings: ['date', 'expectedFils', 'actualFils', 'diffFils', 'comment'],
  salaryPayments: ['employeeId', 'kind', 'month', 'amountFils'],
  moneyTags: ['type', 'funds', 'advance', 'why'],
  settings: ['owner', 'cashStartFils', 'cardStartFils'],
};

/** The field that says when a record of money was written down in the app. */
const WRITTEN: Record<string, string> = { payments: 'writtenAt', incomes: 'createdAt', expenses: 'createdAt', creditPayments: 'paidAt', cashMovements: 'writtenAt', cashClosings: 'closedAt' };

/** The clock a record keeps by itself: `writtenAt` is written beside it only once that one is moved (a new day). */
const CLOCK: Record<string, (r: Record<string, unknown>) => unknown> = { payments: (r) => r.typedAt ?? r.receivedAt, cashMovements: (r) => r.at };

/**
 * When a money record was written down never changes (v1.115, the owner's note №136: «время записи должно оставаться неизменённым,
 * фиксированным»): whatever else of it is changed here — its day, sum, way — this field stays as it was, whoever asks. (A record
 * brought by the server is taken as it is: it was held to the same on its device. And «Отменить» of a new day may take the field off
 * again, v1.154.1: only with the record's own clock back at that very moment.)
 */
export function fixWritten(db: Dexie) {
  for (const [name, field] of Object.entries(WRITTEN)) {
    const table = db.tables.find((t) => t.name === name);
    table?.hook('updating', function (mods, _key, obj, trans) {
      const was = (obj as Record<string, unknown> | undefined)?.[field];
      if (was === undefined || !(field in mods) || (mods as Record<string, unknown>)[field] === was || isRemote(trans)) return undefined;
      if ((mods as Record<string, unknown>)[field] === undefined && CLOCK[name]?.({ ...obj, ...mods }) === was) return undefined;
      return { [field]: was };
    });
  }
}

const own = (table: string, obj: Record<string, unknown>) => table !== 'cashMovements' || !(obj.paymentId || obj.incomeId || obj.expenseId || obj.creditPaymentId);

function pick(obj: Record<string, unknown> | undefined, fields: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!obj) return out;
  for (const f of fields) if (obj[f] !== undefined) out[f] = obj[f];
  return out;
}

const logId = () => {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === 'function') return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
};

type Root = { __mgLog?: MoneyLogRow[]; parent?: Root | null; on?: (ev: string, fn: () => void) => void };
const pending = new Set<Promise<unknown>>();

/** Every change of money written so far is in the log (tests; a report made right after a change). */
export async function moneyLogSettled(): Promise<void> {
  while (pending.size) await Promise.all([...pending]);
}

export function installMoneyLog(db: Dexie) {
  const put = (trans: unknown, row: Omit<MoneyLogRow, 'id' | 'at'>) => {
    if (!trans || isRemote(trans) || isMuted()) return;
    let root = trans as Root;
    while (root.parent) root = root.parent;
    if (!root.__mgLog) {
      const list: MoneyLogRow[] = [];
      root.__mgLog = list;
      root.on?.('complete', () => {
        const p: Promise<unknown> = db
          .table('moneyLog')
          .bulkAdd(list)
          .catch(() => undefined)
          .finally((): void => void pending.delete(p));
        pending.add(p);
      });
    }
    root.__mgLog.push({ id: logId(), at: new Date().toISOString(), ...row });
  };
  for (const [name, fields] of Object.entries(FIELDS)) {
    const table = db.tables.find((t) => t.name === name);
    if (!table) continue;
    table.hook('creating', function (key, obj, trans) {
      const rec = obj as Record<string, unknown>;
      if (!own(name, rec)) return;
      const recId = String(key ?? rec.id ?? '');
      put(trans, { rec: `${name}:${recId}`, table: name, recId, act: 'add', now: pick(rec, fields) });
    });
    table.hook('updating', function (mods, key, obj, trans) {
      const was = obj as Record<string, unknown>;
      if (!own(name, was)) return;
      const after = { ...was, ...(mods as Record<string, unknown>) };
      for (const [k, v] of Object.entries(mods as Record<string, unknown>)) if (v === undefined) delete after[k];
      const before = pick(was, fields);
      const now = pick(after, fields);
      const changed = [...new Set([...Object.keys(before), ...Object.keys(now)])].filter((f) => JSON.stringify(before[f]) !== JSON.stringify(now[f]));
      if (!changed.length) return;
      const recId = String(key);
      put(trans, {
        rec: `${name}:${recId}`,
        table: name,
        recId,
        act: 'edit',
        was: Object.fromEntries(changed.map((f) => [f, before[f] ?? null])),
        now: Object.fromEntries(changed.map((f) => [f, now[f] ?? null])),
      });
    });
    table.hook('deleting', function (key, obj, trans) {
      const rec = obj as Record<string, unknown>;
      if (!rec || !own(name, rec)) return;
      const recId = String(key);
      put(trans, { rec: `${name}:${recId}`, table: name, recId, act: 'delete', was: pick(rec, fields) });
    });
  }
}
