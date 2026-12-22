import 'fake-indexeddb/auto';
import { liveQuery } from 'dexie';
import { expect, it } from 'vitest';
import { db } from '../db/db';
import { ensureSeed } from './seed';
import { loadFinance, saveOwner, type FinanceData } from './finance';

// v1.109: a wait before its first read took the live read of «Money Tracker» out of Dexie's hearing — the open page stood as it was.
it('the page of the tracker hears what is saved while it is open', async () => {
  await db.open();
  await ensureSeed();
  const seen: FinanceData[] = [];
  const sub = liveQuery(() => loadFinance()).subscribe((d) => void seen.push(d));
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 20));
    return ok();
  };
  expect(await until(() => seen.length > 0)).toBe(true);
  expect(seen.at(-1)!.owner.decided).toBeFalsy();
  await saveOwner({ name: 'Invented', categories: [] });
  expect(await until(() => !!seen.at(-1)!.owner.decided)).toBe(true);
  sub.unsubscribe();
});
