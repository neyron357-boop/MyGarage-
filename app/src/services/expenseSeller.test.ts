import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { dubaiDate } from '../domain/dates';
import { knowsPaper, paperMarks } from '../domain/receipt';
import { setExpenseSeller, undoExpenseSeller } from './expenseSeller';
import { buildMoneyWorkbook } from '../domain/moneySheet';
import { shopBeside } from '../domain/debts';
import { noteBesides } from '../domain/ledger';
import { loadCreditors } from './debts';
import { updateEntry } from './entries';
import { owedNames, owedOf, sellerName, setOwedTo, undoOwedTo } from './lenders';
import { loadLedger, setOpeningBalances } from './ledger';
import { addExpense } from './money';
import { importMoneyPlan, moneySheetOfBook, planMoneyImport } from './moneySheet';
import { ensureSeed } from './seed';

// Made-up sellers and numbers: no real supplier, TRN or paper here.
const cat = async (code: string) => (await db.expenseCategories.where('code').equals(code).first())!.id;
/** As if it had been written down at that moment: the record made anew — the moment itself never changes (v1.115, db/moneyLog.ts fixWritten). */
const writtenOn = async (id: string, createdAt: string) => {
  const e = (await db.expenses.get(id))!;
  await db.expenses.delete(id);
  await db.expenses.add({ ...e, createdAt });
};
const supplier = async (name: string, notes?: string, createdAt = new Date().toISOString()) => {
  const id = uid();
  await db.suppliers.add({ id, name, notes, createdAt });
  return id;
};

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  await setOpeningBalances(100_000, 0);
});

describe('a paper’s marks in a supplier’s notes', () => {
  it('the TRN and the e-mail come apart from the rest, each line kept a line', () => {
    expect(paperMarks('TRN 100111222333003 · sales@example-parts.ae')).toEqual({ marks: ['TRN 100111222333003', 'sales@example-parts.ae'], rest: '' });
    expect(paperMarks('Ask for Ravi\nTRN 1001 1122 2333 003 · open till 9')).toEqual({ marks: ['TRN 1001 1122 2333 003'], rest: 'Ask for Ravi\nopen till 9' });
    expect(paperMarks(undefined)).toEqual({ marks: [], rest: '' });
    expect(knowsPaper('TRN: 100 111 222 333 003')).toBe(true);
    expect(knowsPaper('Ask for Ravi')).toBe(false);
  });
});

describe('the seller of an expense put right by hand (v1.26.1, ZIP 02/12 #32)', () => {
  it('a receipt’s misread seller: the right one is the seller, gets the paper’s marks, the wrong one goes off the lists; «Отменить» puts it all back', async () => {
    const right = await supplier('Example Spare Parts LLC', undefined, '2026-01-01T00:00:00.000Z');
    // The scan added the misread one with the paper's TRN, and the expense under it, in the same moment.
    const wrong = await supplier('EXAMPLE SPAIR PARTZ', 'TRN 100111222333003');
    const e = await addExpense({ date: dubaiDate(), categoryId: await cat('parts'), amountFils: 50_000, vatFils: 0, vendor: 'EXAMPLE SPAIR PARTZ', supplierId: wrong, method: 'card' });
    const back = (await setExpenseSeller(e.id, right))!;
    const now = (await db.expenses.get(e.id))!;
    expect([now.supplierId, now.vendor]).toEqual([right, 'Example Spare Parts LLC']);
    expect((await db.suppliers.get(right))!.notes).toBe('TRN 100111222333003');
    expect((await db.suppliers.get(wrong))!.notes).toBeUndefined();
    expect((await db.suppliers.get(wrong))!.archivedAt).toBeTruthy();
    // The same one again — nothing.
    expect(await setExpenseSeller(e.id, right)).toBeUndefined();
    await undoExpenseSeller(back);
    const was = (await db.expenses.get(e.id))!;
    expect([was.supplierId, was.vendor]).toEqual([wrong, 'EXAMPLE SPAIR PARTZ']);
    expect((await db.suppliers.get(right))!.notes).toBeUndefined();
    expect((await db.suppliers.get(wrong))!.notes).toBe('TRN 100111222333003');
    expect((await db.suppliers.get(wrong))!.archivedAt).toBeUndefined();
  });

  it('a supplier of the base from before: only the expense changes — his notes stay, he stays on the lists', async () => {
    const old = await supplier('Old Parts Trading', 'TRN 100999888777003', '2026-01-01T00:00:00.000Z');
    const other = await supplier('Other Parts', undefined, '2026-01-01T00:00:00.000Z');
    const e = await addExpense({ date: dubaiDate(), categoryId: await cat('parts'), amountFils: 20_000, vatFils: 0, vendor: 'Old Parts Trading', supplierId: old, method: 'cash' });
    await setExpenseSeller(e.id, other);
    expect([(await db.suppliers.get(old))!.notes, (await db.suppliers.get(old))!.archivedAt]).toEqual(['TRN 100999888777003', undefined]);
    expect((await db.suppliers.get(other))!.notes).toBeUndefined();
  });

  it('the misread one with something else of the garage’s stays on the lists; the right one with a TRN of his own keeps only his', async () => {
    const right = await supplier('Right Parts', 'TRN 100555444333003', '2026-01-01T00:00:00.000Z');
    const wrong = await supplier('Rite Partz', 'TRN 100111222333003');
    const e = await addExpense({ date: dubaiDate(), categoryId: await cat('parts'), amountFils: 10_000, vatFils: 0, vendor: 'Rite Partz', supplierId: wrong, method: 'card' });
    await addExpense({ date: dubaiDate(), categoryId: await cat('parts'), amountFils: 5_000, vatFils: 0, vendor: 'Rite Partz', supplierId: wrong, method: 'card' });
    await setExpenseSeller(e.id, right);
    expect((await db.suppliers.get(right))!.notes).toBe('TRN 100555444333003');
    expect([(await db.suppliers.get(wrong))!.notes, (await db.suppliers.get(wrong))!.archivedAt]).toEqual(['TRN 100111222333003', undefined]);
  });

  it('no supplier: the seller is taken off the expense', async () => {
    const s = await supplier('Some Parts', undefined, '2026-01-01T00:00:00.000Z');
    const e = await addExpense({ date: dubaiDate(), categoryId: await cat('parts'), amountFils: 10_000, vatFils: 0, vendor: 'Some Parts', supplierId: s, method: 'cash' });
    const back = (await setExpenseSeller(e.id, undefined))!;
    expect(back.now).toBeUndefined();
    const now = (await db.expenses.get(e.id))!;
    expect([now.supplierId, now.vendor]).toEqual([undefined, undefined]);
  });

  it('on credit, a misread seller put right takes the debt with him: the garage never owed that reading', async () => {
    const wrong = await supplier('Misread Name', undefined, new Date().toISOString());
    const right = await supplier('Real Name Parts', undefined, '2026-01-01T00:00:00.000Z');
    const e = await addExpense({ date: dubaiDate(), categoryId: await cat('parts'), amountFils: 10_000, vatFils: 0, vendor: 'Misread Name', supplierId: wrong, method: 'credit', scanned: true });
    await setExpenseSeller(e.id, right);
    const now = (await db.expenses.get(e.id))!;
    expect([now.supplierId, now.vendor, now.owedSupplierId, now.owedName]).toEqual([right, 'Real Name Parts', undefined, undefined]);
    expect((await owedOf(e.id))!.to!.name).toBe('Real Name Parts');
  });
});

describe('the shop and the one owed are two (v1.111, the owner’s note №127: «привозит один магазин, а за него платить другой человек, а мы должны этому человеку»)', () => {
  const OLD = '2026-01-01T00:00:00.000Z';
  const credit = async (x: Partial<Parameters<typeof addExpense>[0]> = {}) => addExpense({ date: dubaiDate(), categoryId: await cat('parts'), amountFils: 30_000, vatFils: 0, method: 'credit', ...x });

  it('picked with the expense: the shop stays the seller, the payer is owed — in «Мы должны», the book and the money sheet', async () => {
    const shop = await supplier('Al Noor Auto', undefined, OLD);
    const payer = await supplier('AHMAD', undefined, OLD);
    const e = await credit({ vendor: 'Al Noor Auto', supplierId: shop, note: 'pads', owedTo: { kind: 'supplier', id: payer, name: 'AHMAD' } });
    expect([e.supplierId, e.vendor, e.owedSupplierId, e.owedName, e.lenderId]).toEqual([shop, 'Al Noor Auto', payer, 'AHMAD', undefined]);
    const { creditors } = await loadCreditors();
    expect(creditors.map((c) => [c.name, c.supplier?.id, c.leftFils, c.credits[0].expense.vendor])).toEqual([['AHMAD', payer, 30_000, 'Al Noor Auto']]);
    const book = (await loadLedger()).entries.find((x) => x.id === e.id)!;
    expect([book.vendor, book.owedTo, book.note]).toEqual(['Al Noor Auto', 'AHMAD', 'Al Noor Auto · pads']);
    expect((await moneySheetOfBook()).rows[0].notes).toBe('Owed to AHMAD — Bought from Al Noor Auto — pads');
    expect([...(await owedNames([e]))]).toEqual([[e.id, 'AHMAD']]);
    // Paid in cash later (the way changed): nobody is owed, the shop is the seller.
    await updateEntry({ source: 'expense', id: e.id }, { method: 'cash' });
    const cash = (await loadLedger()).entries.find((x) => x.id === e.id)!;
    expect([cash.vendor, cash.owedTo]).toEqual(['Al Noor Auto', undefined]);
    expect((await owedNames([(await db.expenses.get(e.id))!])).size).toBe(0);
  });

  it('the shop itself picked as owed — nothing more is kept; in parts — only the part on credit is owed to the payer', async () => {
    const shop = await supplier('Al Noor Auto', undefined, OLD);
    const payer = await supplier('AHMAD', undefined, OLD);
    const own = await credit({ vendor: 'Al Noor Auto', supplierId: shop, owedTo: { kind: 'supplier', id: shop, name: 'Al Noor Auto' } });
    expect([own.supplierId, own.owedSupplierId, own.owedName]).toEqual([shop, undefined, undefined]);
    // (the seller written by its name, the supplier of that name picked — the same one)
    const named = await credit({ vendor: 'AL NOOR AUTO L.L.C', owedTo: { kind: 'supplier', id: shop, name: 'Al Noor Auto' } });
    expect([named.vendor, named.owedSupplierId]).toEqual(['AL NOOR AUTO L.L.C', undefined]);
    const first = await credit({ vendor: 'Al Noor Auto', supplierId: shop, owedTo: { kind: 'supplier', id: payer, name: 'AHMAD' }, parts: [{ method: 'cash', amountFils: 10_000 }, { method: 'credit', amountFils: 20_000 }] });
    const parts = await db.expenses.filter((x) => x.splitId === first.splitId).toArray();
    expect(parts.map((x) => [x.method, x.supplierId, x.owedSupplierId]).sort()).toEqual([['cash', shop, undefined], ['credit', shop, payer]]);
  });

  it('nobody said where: he is owed, no shop is made up; said later — the debt stays his; both with «Отменить»', async () => {
    const shop = await supplier('Al Noor Auto', undefined, OLD);
    const payer = await supplier('AHMAD', undefined, OLD);
    const e = await credit({ owedTo: { kind: 'supplier', id: payer, name: 'AHMAD' } });
    expect([e.supplierId, e.vendor, e.owedSupplierId]).toEqual([undefined, undefined, payer]);
    const back = (await setExpenseSeller(e.id, shop))!;
    let now = (await db.expenses.get(e.id))!;
    expect([now.supplierId, now.vendor, now.owedSupplierId]).toEqual([shop, 'Al Noor Auto', payer]);
    await undoExpenseSeller(back);
    now = (await db.expenses.get(e.id))!;
    expect([now.supplierId, now.vendor, now.owedSupplierId]).toEqual([undefined, undefined, payer]);
    // Whom it is owed to, changed and taken back.
    await setExpenseSeller(e.id, shop);
    const owed = await setOwedTo(e.id, { kind: 'supplier', id: shop, name: 'Al Noor Auto' });
    expect((await db.expenses.get(e.id))!.owedSupplierId).toBeUndefined();
    await undoOwedTo(owed);
    now = (await db.expenses.get(e.id))!;
    expect([now.supplierId, now.owedSupplierId, now.owedName]).toEqual([shop, payer, 'AHMAD']);
  });

  it('one recorded the old way — the payer as the shop: the right shop picked, the debt stays with the payer; he is not taken off the lists', async () => {
    const shop = await supplier('Al Noor Auto', undefined, OLD);
    const payer = await supplier('AHMAD', undefined, OLD);
    const e = await credit({ vendor: 'AHMAD', supplierId: payer });
    const back = (await setExpenseSeller(e.id, shop))!;
    const now = (await db.expenses.get(e.id))!;
    expect([now.supplierId, now.vendor, now.owedSupplierId, now.owedName]).toEqual([shop, 'Al Noor Auto', payer, 'AHMAD']);
    expect((await loadCreditors()).creditors.map((c) => c.name)).toEqual(['AHMAD']);
    expect((await db.suppliers.get(payer))!.archivedAt).toBeUndefined();
    await undoExpenseSeller(back);
    expect((await db.expenses.get(e.id))!.owedSupplierId).toBeUndefined();
    // The payer picked as the shop after all: one and the same again.
    await setExpenseSeller(e.id, shop);
    await setExpenseSeller(e.id, payer);
    expect([(await db.expenses.get(e.id))!.supplierId, (await db.expenses.get(e.id))!.owedSupplierId]).toEqual([payer, undefined]);
  });

  it('a seller known only by his name owed for another shop: the shop stays', async () => {
    const shop = await supplier('Al Noor Auto', undefined, OLD);
    const e = await credit({ vendor: 'Al Noor Auto', supplierId: shop, owedTo: { kind: 'seller', name: 'Corner Shop' } });
    expect([e.supplierId, e.vendor, e.owedSupplierId, e.owedName]).toEqual([shop, 'Al Noor Auto', undefined, 'Corner Shop']);
    expect((await loadCreditors()).creditors.map((c) => [c.key, c.name])).toEqual([['v:cornershop', 'Corner Shop']]);
  });

  it('out to the money sheet and back into an empty book: the shop and the one owed each in their place, and nothing doubles', async () => {
    const shop = await supplier('Al Noor Auto', undefined, OLD);
    const payer = await supplier('AHMAD', undefined, OLD);
    await credit({ vendor: 'Al Noor Auto', supplierId: shop, note: 'pads', owedTo: { kind: 'supplier', id: payer, name: 'AHMAD' } });
    await credit({ vendor: 'Al Noor Auto', supplierId: shop, amountFils: 5_000 });
    const bytes = buildMoneyWorkbook(await moneySheetOfBook());
    await db.expenses.clear();
    expect(await importMoneyPlan(await planMoneyImport(bytes))).toBe(2);
    const list = (await db.expenses.toArray()).sort((a, b) => b.amountFils - a.amountFils);
    expect(list.map((x) => [x.amountFils, x.supplierId, x.vendor, x.owedSupplierId, x.note])).toEqual([
      [30_000, shop, 'Al Noor Auto', payer, 'pads'],
      [5_000, shop, 'Al Noor Auto', undefined, undefined],
    ]);
    expect((await planMoneyImport(bytes)).rows).toHaveLength(0);
  });

  it('a payer made by hand a moment before the expense is not a misreading: the shop put right, he stays owed and in the base', async () => {
    const shop = await supplier('Al Noor Auto', undefined, OLD);
    const payer = await supplier('AHMAD');
    const e = await credit({ vendor: 'AHMAD', supplierId: payer });
    const back = (await setExpenseSeller(e.id, shop))!;
    expect((await owedOf(e.id))!.to!.name).toBe('AHMAD');
    expect(back.archived).toBeUndefined();
    expect((await db.suppliers.get(payer))!.archivedAt).toBeUndefined();
    // Off a scan he is owed too, when the shop picked is another: a reading taken for the seller goes, one the garage owes does not.
    expect((await loadCreditors()).creditors.map((c) => c.name)).toEqual(['AHMAD']);
  });

  it('an old credit — the shop by its name on the paper, the payer in the shop’s place: another one owed, or the shop itself', async () => {
    const payer = await supplier('AHMAD', undefined, OLD);
    const omar = await supplier('OMAR TYRES', undefined, OLD);
    const e = await credit({ vendor: 'Corner Shop', supplierId: payer });
    const at = async () => {
      const x = (await db.expenses.get(e.id))!;
      return [(await owedOf(e.id))!.seller?.name, (await owedOf(e.id))!.to?.name, await sellerName(x), (await loadCreditors()).creditors.map((c) => c.name).join()];
    };
    await writtenOn(e.id, '2026-12-20T08:00:00.000Z');
    expect(await at()).toEqual(['Corner Shop', 'AHMAD', 'Corner Shop', 'AHMAD']);
    for (const [pick, name] of [
      [{ kind: 'seller', name: 'Corner Shop' }, 'Corner Shop'],
      [{ kind: 'supplier', id: omar, name: 'OMAR TYRES' }, 'OMAR TYRES'],
      [{ kind: 'new', name: 'Rashid' }, 'Rashid'],
    ] as const) {
      const back = await setOwedTo(e.id, pick);
      expect(await at()).toEqual(['Corner Shop', name, 'Corner Shop', name]);
      await undoOwedTo(back);
      expect(await at()).toEqual(['Corner Shop', 'AHMAD', 'Corner Shop', 'AHMAD']);
    }
  });

  it('a scan taken for another supplier of the base: the shop put right takes the debt with him, and nobody of the base is taken off', async () => {
    const wrong = await supplier('Noor Al Madina Spares', undefined, OLD);
    const right = await supplier('Al Noor Auto', undefined, OLD);
    const e = await credit({ vendor: 'Noor Al Madina Spares', supplierId: wrong, scanned: true });
    await writtenOn(e.id, '2027-01-05T08:00:00.000Z');
    const back = (await setExpenseSeller(e.id, right))!;
    expect((await loadCreditors()).creditors.map((c) => c.name)).toEqual(['Al Noor Auto']);
    expect((await db.suppliers.get(wrong))!.archivedAt).toBeUndefined();
    await undoExpenseSeller(back);
    expect((await loadCreditors()).creditors.map((c) => c.name)).toEqual(['Noor Al Madina Spares']);
  });

  it('a supplier called another way since is still one: no «bought from … · owed to …», his old name not beside the new', async () => {
    const shop = await supplier('Star Spares', undefined, OLD);
    const e = await credit({ vendor: 'Star Spares', supplierId: shop, note: 'pads' });
    await writtenOn(e.id, '2027-01-05T08:00:00.000Z');
    await db.suppliers.update(shop, { name: 'Gulf Radiators LLC' });
    const book = (await loadLedger()).entries.find((x) => x.id === e.id)!;
    expect([book.owedTo, book.shop, noteBesides(book)]).toEqual(['Gulf Radiators LLC', undefined, 'pads']);
    const c = (await loadCreditors()).creditors[0];
    expect([c.name, shopBeside(c.credits[0].expense, c)]).toEqual(['Gulf Radiators LLC', undefined]);
    expect((await owedNames([(await db.expenses.get(e.id))!])).size).toBe(0);
    // An older one: by a word of his own in both names, or the base put into English.
    await writtenOn(e.id, '2026-12-01T08:00:00.000Z');
    for (const [was, name] of [['Star Spares', 'Sharjah Star Auto Parts'], ['النور لقطع الغيار', 'Al Noor Auto Spare Parts']]) {
      await db.expenses.update(e.id, { vendor: was });
      await db.suppliers.update(shop, { name });
      expect([(await loadLedger()).entries.find((x) => x.id === e.id)!.shop, (await owedNames([(await db.expenses.get(e.id))!])).size]).toEqual([undefined, 0]);
    }
  });

  it('a credit written before v1.111 with the shop’s name on its paper and the payer picked: the shop is that name, he is owed — everywhere', async () => {
    const shop = await supplier('Al Noor Auto', undefined, OLD);
    const payer = await supplier('AHMAD', undefined, OLD);
    const e = await credit({ vendor: 'Al Noor Auto', supplierId: payer, note: 'pads' });
    await writtenOn(e.id, '2026-12-20T08:00:00.000Z');
    const old = (await db.expenses.get(e.id))!;
    const book = (await loadLedger()).entries.find((x) => x.id === e.id)!;
    expect([book.owedTo, book.shop]).toEqual(['AHMAD', 'Al Noor Auto']);
    expect([...(await owedNames([old]))]).toEqual([[e.id, 'AHMAD']]);
    expect(await sellerName(old)).toBe('Al Noor Auto');
    // «AHMAD» picked as the shop himself: one again. The right shop of the base picked: he stays owed.
    const back = (await setExpenseSeller(e.id, payer))!;
    expect([(await owedOf(e.id))!.to!.name, (await owedOf(e.id))!.seller!.name, (await db.expenses.get(e.id))!.vendor]).toEqual(['AHMAD', 'AHMAD', 'AHMAD']);
    await undoExpenseSeller(back);
    await setExpenseSeller(e.id, shop);
    expect([(await owedOf(e.id))!.to!.name, (await owedOf(e.id))!.seller!.name]).toEqual(['AHMAD', 'Al Noor Auto']);
    // The same names written since v1.111 are one party: nothing is guessed.
    const now = await credit({ vendor: 'Al Noor Auto', supplierId: payer, amountFils: 1_000 });
    await writtenOn(now.id, '2027-01-05T08:00:00.000Z');
    expect((await loadLedger()).entries.find((x) => x.id === now.id)!.shop).toBeUndefined();
  });

  it('a shop the base does not know, a dash in the note: the money sheet brings back both the shop and the one owed', async () => {
    const payer = await supplier('AHMAD', undefined, OLD);
    await credit({ vendor: 'Corner Shop', note: 'pads — front', owedTo: { kind: 'supplier', id: payer, name: 'AHMAD' } });
    const bytes = buildMoneyWorkbook(await moneySheetOfBook());
    await db.expenses.clear();
    await importMoneyPlan(await planMoneyImport(bytes));
    const [x] = await db.expenses.toArray();
    expect([x.supplierId, x.vendor, x.owedSupplierId, x.note]).toEqual([undefined, 'Corner Shop', payer, 'pads — front']);
  });
});
