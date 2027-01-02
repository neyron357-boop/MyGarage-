import 'fake-indexeddb/auto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { forgetLastNow } from '../domain/dates';
import { fold, nameParts, partLines, partTitle, spokenLines, type Story } from '../video/story';
import { addDebtPayment, payCredit } from './debts';
import { addItem } from './estimate';
import { approveAll, leaveOnDebt } from './flow';
import { dayStory, shopName, stepOf, tidy } from './dayVideo';
import { addCashMovement, addExpense, addPayment, closeCashDay, quickInvoice } from './money';
import { addIncome } from './ledger';
import { voucherAtOnce } from '../domain/ledger';
import { addVoucher } from './vouchers';
import { loadTrailData } from './moneyTrail';
import { bundleAmountDue, checkIn, loadOrderBundle } from './orders';
import { dayPlan, trailPlan } from './ownerVideo';
import { ensureSeed } from './seed';
import { daysWord, trailStory } from './trailVideo';

/* The owner's video off the money book (v1.142): an invented garage. */

vi.mock('./dayReport', async (real) => ({ ...(await real<typeof import('./dayReport')>()), pictureOf: async (m: { id: string }) => (m.id.startsWith('lost') ? undefined : `pic:${m.id}`) }));

const at = (iso: string) => vi.setSystemTime(new Date(`${iso}:00+04:00`));
const cat = async (code: string) => (await db.expenseCategories.where('code').equals(code).first())!.id;
beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(async () => {
  forgetLastNow();
  at('2027-03-01T08:00');
  db.close();
  setDb(new GarageDB(`video-${uid()}`));
  await ensureSeed();
  await db.settings.update('main', { cashStartFils: 100_000 });
});
afterEach(() => vi.restoreAllMocks());

const job = (number: string, make: string, model: string, name: string) => checkIn({ plate: { emirate: 'DXB', code: 'A', number }, make, model, name, phone: `050 111 ${number.slice(0, 4)}`, docLanguage: 'en', complaint: '', arrivedNow: true });
/** The end is what the start and the lines of the sum make — and the last step's balance. */
function adds(s: Story) {
  const signed = s.sums.reduce((n, r) => n + (r.tone === 'out' ? -r.fils : r.fils), 0);
  expect(signed).toBe(s.endFils);
  const last = [...s.steps].reverse().find((x) => x.cashFils !== undefined);
  if (last) expect(last.cashFils).toBe(s.endFils);
}

describe('the day', () => {
  it('each money is a step with what is left; the sum adds up; the count’s difference is in it', async () => {
    at('2027-03-02T10:00');
    const a = await job('11111', 'NISSAN', 'Patrol', 'Ahmed Saleh');
    await addPayment(a.id, { amountFils: 300_000, method: 'cash', kind: 'prepayment' });
    at('2027-03-02T11:00');
    await addPayment(a.id, { amountFils: 50_000, method: 'card', kind: 'payment' });
    at('2027-03-02T12:00');
    await addExpense({ date: '2027-03-02', categoryId: await cat('parts'), amountFils: 120_050, vatFils: 0, method: 'cash', vendor: 'STAR SPARES AUTO SPARE PARTS TRADING LLC', orderId: a.id });
    at('2027-03-02T13:00');
    await addCashMovement({ direction: 'out', amountFils: 80_000, reason: 'collection', note: 'to the owner' });
    at('2027-03-02T20:00');
    await closeCashDay(199_000, 'a coin short');
    const { story: s } = await dayStory('2027-03-02');
    expect(s.outro).toContain('Besides the cash, 500 dirhams came in.');
    expect((await dayPlan('2027-03-02')).caption).toContain('Cash in +3,000.00 · out −2,000.50\nCard: +500.00\n*Left in cash: 1,990.00*');
    expect(s.steps.map((x) => x.kind)).toEqual(['in', 'in', 'out', 'out', 'count']);
    expect(s.steps.map((x) => x.cashFils)).toEqual([400_000, undefined, 279_950, 199_950, 199_000]);
    adds(s);
    expect(s.notes[0]).toContain('+500.00');
    expect(s.steps[2].sub).toBe('Nissan Patrol · Dubai A 11111 · Star Spares');
    expect(spokenLines(s)).toHaveLength(7);
    expect(spokenLines(s).join(' ')).toContain('10 short');
  });
  it('the video is the same as long as the day is', async () => {
    at('2027-03-02T10:00');
    expect((await dayPlan('2027-03-02')).empty).toBe(true);
    const a = await job('11111', 'Nissan', 'Patrol', 'Ahmed Saleh');
    await addPayment(a.id, { amountFils: 300_000, method: 'cash', kind: 'prepayment' });
    const one = await dayPlan('2027-03-02');
    expect(one.empty).toBe(false);
    expect((await dayPlan('2027-03-02')).mark).toBe(one.mark);
    await addExpense({ date: '2027-03-02', categoryId: await cat('parts'), amountFils: 1000, vatFils: 0, method: 'cash' });
    expect((await dayPlan('2027-03-02')).mark).not.toBe(one.mark);
  });
  it('a refund and money put into the box are not «the customer paid»', async () => {
    at('2027-03-02T10:00');
    const a = await job('11111', 'Nissan', 'Patrol', 'Ahmed Saleh');
    await addPayment(a.id, { amountFils: 300_000, method: 'cash', kind: 'prepayment' });
    at('2027-03-02T10:30');
    await addPayment(a.id, { amountFils: 100_000, method: 'cash', kind: 'refund' });
    at('2027-03-02T11:00');
    await addCashMovement({ direction: 'in', amountFils: 20_000, reason: 'adjustment', note: 'change' });
    at('2027-03-02T12:00');
    await addCashMovement({ direction: 'in', amountFils: 5000, reason: 'collection', note: 'back from the owner' });
    const { story: s } = await dayStory('2027-03-02');
    expect(s.steps[3].say).toBe('50 dirhams were put into the cash box.');
    at('2027-03-02T13:00');
    await addCashMovement({ direction: 'out', amountFils: 3000, reason: 'other', note: 'small things' });
    await addExpense({ date: '2027-03-02', categoryId: await cat('debts'), amountFils: 4000, vatFils: 0, method: 'cash', vendor: 'Star Spares' });
    const later = (await dayStory('2027-03-02')).story.steps.slice(4).map((x) => x.say);
    expect(later[0]).toBe('30 dirhams were taken out of the cash box.');
    expect(later[1]).toBe('40 dirhams went on a debt to Star Spares.');
    expect(s.steps[1].say).toBe('1,000 dirhams were given back to Ahmed Saleh for the Nissan Patrol.');
    expect(s.steps[2].say).toBe('200 dirhams were put into the cash box, a correction.');
    adds(s);
  });
});

describe('the car, and what a sum is made of', () => {
  it('a money of a car has its name, plate and photo of that visit; without a photo — the plate', async () => {
    at('2027-03-02T10:00');
    const a = await job('11111', 'Nissan', 'Patrol', 'Ahmed Saleh');
    const b = await job('11112', 'Toyota', 'Camry', 'Yusuf Karimov');
    await db.media.add({ id: 'cover1', ownerType: 'vehicle', ownerId: a.vehicleId, slot: 'cover', kind: 'photo', mime: 'image/jpeg', size: 4, sha256: 'c1', locked: false, createdAt: '2027-03-02T06:00:00Z' } as never);
    await db.mediaBlobs.add({ id: 'cover1', blob: new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: 'image/jpeg' }) } as never);
    await addPayment(a.id, { amountFils: 300_000, method: 'cash', kind: 'prepayment' });
    at('2027-03-02T11:00');
    await addExpense({ date: '2027-03-02', categoryId: await cat('parts'), amountFils: 9000, vatFils: 0, method: 'cash', vendor: 'STAR SPARES TRADING LLC', orderId: b.id, lines: [{ name: 'OIL PUMP', qty: 1 }, { name: 'GASKET', qty: 2 }] as never });
    const plan = await dayPlan('2027-03-02');
    const { story: s, missing } = await dayStory('2027-03-02');
    expect(missing).toBe(0);
    expect(s.steps[0].car).toMatchObject({ name: 'Nissan Patrol', plate: { emirate: 'DXB', code: 'A', number: '11111' } });
    expect(s.steps[0].car!.photo).toMatch(/^data:image\/jpeg/);
    expect(s.steps[1]).toMatchObject({ who: 'Star Spares', brief: 'Oil pump +1' });
    expect(s.steps[1].car!.photo).toBeUndefined();
    // another photo of the car — another video
    await db.media.update('cover1', { createdAt: '2027-03-02T06:01:00Z' });
    expect((await dayPlan('2027-03-02')).mark).toBe(plan.mark);
    await db.media.delete('cover1');
    expect((await dayPlan('2027-03-02')).mark).not.toBe(plan.mark);
  });
  it('a day of many small ones: every one of them is under its sum, with its car', async () => {
    at('2027-03-02T09:00');
    const a = await job('11111', 'Nissan', 'Patrol', 'Ahmed Saleh');
    const parts = await cat('parts');
    for (let i = 0; i < 26; i++) {
      at(`2027-03-02T10:${String(i + 10)}`);
      await addExpense({ date: '2027-03-02', categoryId: parts, amountFils: 1000 + i, vatFils: 0, method: 'cash', orderId: i % 2 ? a.id : undefined, lines: [{ name: `Part ${i}`, qty: 1 }] as never });
    }
    const { story: s } = await dayStory('2027-03-02');
    expect(s.steps).toHaveLength(20);
    const lines = s.steps.flatMap((x) => (x.many ? partLines(x) : [{ step: x, fils: x.fils, title: x.brief ?? '', kind: 'out' as const }]));
    expect(lines.map((l) => [l.title, l.fils, l.step!.car?.plate?.number])).toEqual(Array.from({ length: 26 }, (_, i) => [`Part ${i}`, 1000 + i, i % 2 ? '11111' : undefined]));
    adds(s);
  });
});

describe('a line under a sum says what the money was', () => {
  it('not the manager’s remark, not a paper’s number; a debt is a debt', async () => {
    at('2027-03-02T09:00');
    const parts = await cat('parts');
    await addCashMovement({ direction: 'out', amountFils: 8000, reason: 'collection', note: 'evening' });
    await addExpense({ date: '2027-03-02', categoryId: await cat('rent'), amountFils: 5000, vatFils: 0, method: 'cash', note: 'December' });
    await addExpense({ date: '2027-03-02', categoryId: parts, amountFils: 900, vatFils: 0, method: 'cash', note: '#INV-10482' });
    await addExpense({ date: '2027-03-02', categoryId: parts, amountFils: 700, vatFils: 0, method: 'cash', note: 'radiator' });
    await addExpense({ date: '2027-03-02', categoryId: await cat('debts'), amountFils: 2600, vatFils: 0, method: 'cash', note: 'last part', lines: [{ name: 'Oil pump', qty: 1 }] as never });
    const { story: s } = await dayStory('2027-03-02');
    const [one] = fold(s.steps, 1);
    const titles = partLines(one).map((l) => l.title);
    expect(titles).toEqual(['Cash handed to the owner', 'Rent', 'Parts', 'Radiator', 'Debt: oil pump']);
    for (const [note, title] of [['oil filter, inv #70417', 'Oil filter'], ['radiator (inv #77)', 'Radiator'], ['invoice #10482', 'Parts'], ['#70417', 'Parts'], ['2 hoses', '2 hoses']]) {
      await addExpense({ date: '2027-03-02', categoryId: parts, amountFils: 100, vatFils: 0, method: 'cash', note });
      const day = (await dayStory('2027-03-02')).story;
      expect(partLines(fold(day.steps, 1)[0]).at(-1)!.title).toBe(title);
    }
    // the AI's «Parts» is better than a remark, not than what was bought
    expect(partLines(nameParts(one, (p) => ({ title: p.brief === 'Radiator' ? p.title : 'Oil pump' })))[3].title).toBe(s.steps[3].title);
  });
  it('a customer’s debt for one job is that car’s money, in the day and in its own video', async () => {
    at('2027-03-01T10:00');
    const a = await job('11111', 'Nissan', 'Patrol', 'Ahmed Saleh');
    await addItem(a.id, { kind: 'labor', block: 'A', titleEn: 'AC SERVICE', unitPriceFils: 50_000 });
    await approveAll(a.id);
    await quickInvoice(a.id);
    const due = bundleAmountDue((await loadOrderBundle(a.id))!);
    await leaveOnDebt(a.id, { amountFils: due, dueDate: '2027-03-15', signature: new Blob(['s'], { type: 'image/png' }) });
    at('2027-03-02T10:00');
    await addDebtPayment({ customerId: (await db.orders.get(a.id))!.customerId, amountFils: due, method: 'cash', orderId: a.id });
    const { story: s } = await dayStory('2027-03-02');
    expect(s.steps[0].car?.plate?.number).toBe('11111');
    const inc = (await db.incomes.toArray())[0];
    const t = await trailStory((await loadTrailData({ source: 'income', id: inc.id }, '2027-03-02'))!);
    expect(t.story.steps[0].car?.plate?.number).toBe('11111');
  });
  it('another photo of the car — another video of its money', async () => {
    at('2027-03-02T10:00');
    const a = await job('11111', 'Nissan', 'Patrol', 'Ahmed Saleh');
    const p = await addPayment(a.id, { amountFils: 300_000, method: 'cash', kind: 'prepayment' });
    const ref = { source: 'payment' as const, id: p.id };
    const was = (await trailPlan(ref, '2027-03-02'))!.mark;
    expect((await trailPlan(ref, '2027-03-02'))!.mark).toBe(was);
    await db.media.add({ id: 'cover2', ownerType: 'vehicle', ownerId: a.vehicleId, slot: 'cover', kind: 'photo', mime: 'image/jpeg', size: 4, sha256: 'c2', locked: false, createdAt: '2027-03-02T06:00:00Z' } as never);
    expect((await trailPlan(ref, '2027-03-02'))!.mark).not.toBe(was);
  });
});

describe('v1.171: what was taken on credit', () => {
  it('the day: after the money, no money of it; paid the same day — said; a day of credits alone is a day too', async () => {
    at('2027-03-02T10:00');
    const a = await job('11111', 'Nissan', 'Patrol', 'Ahmed Saleh');
    const parts = await cat('parts');
    const one = await addExpense({ date: '2027-03-02', categoryId: parts, amountFils: 50_000, vatFils: 0, method: 'credit', vendor: 'Star Spares', orderId: a.id, lines: [{ name: 'Radiator', qty: 1 }] as never });
    await addExpense({ date: '2027-03-02', categoryId: parts, amountFils: 20_000, vatFils: 0, method: 'credit', vendor: 'Moon Motors' });
    const plan = await dayPlan('2027-03-02');
    expect(plan.empty).toBe(false);
    expect(plan.caption).toContain('Taken on credit: 700.00\nThe garage owes: 700.00');
    at('2027-03-02T12:00');
    await payCredit(one.id, { amountFils: 30_000, method: 'cash' });
    const { story: s } = await dayStory('2027-03-02');
    expect(s.steps.map((x) => [x.kind, x.fils, x.owed])).toEqual([['out', 30_000, undefined], ['credit', 50_000, 20_000], ['credit', 20_000, 20_000]]);
    expect(s.steps[0].tag).toBe('Debt');
    expect(s.steps[0].say).toBe('300 dirhams were paid to Star Spares for what was taken on credit for the Nissan Patrol.');
    expect(s.steps[1].cashFils).toBeUndefined();
    expect(s.steps[1].car?.plate?.number).toBe('11111');
    adds(s);
    const said = spokenLines(s);
    expect(said[2]).toBe('Now, what was taken on credit. Taken on credit from Star Spares, parts for the Nissan Patrol: 500 dirhams. 200 dirhams of it are still to be paid.');
    expect(said[3]).toContain('It is not paid yet.');
    expect(said.at(-1)).toContain('On credit, 700 dirhams were taken. The garage owes 400 dirhams in all.');
    // another day: what is owed in all is of today
    at('2027-03-05T10:00');
    expect((await dayStory('2027-03-02')).story.owes).toEqual([{ label: 'Taken on credit', fils: 70_000, tone: 'we' }]);
  });
  it('bought at one place, owed to a person — both named; paid from money kept at the shop — no credit', () => {
    const e = { source: 'expense', id: 'x', kind: 'out', purse: 'credit', amountFils: 30_000, leftFils: 30_000, date: '2027-03-02', category: 'p', vendor: 'Omar Khan', owedTo: 'Omar Khan', shop: 'Moon Motors' } as never;
    const s = stepOf({ e, docs: [] }, { orders: new Map(), vehicles: new Map(), customers: new Map(), cats: [{ id: 'p', code: 'parts' }] } as never, { car: () => '', label: () => 'Parts' } as never, new Map());
    expect([s.who, s.say]).toEqual(['Moon Motors · owed to Omar Khan', 'Taken on credit from Moon Motors, parts: 300 dirhams, owed to Omar Khan.']);
    const v = (date: string) => voucherAtOnce({ ...(e as object), vouchers: [{ date, fils: 30_000, of: 'v' }] } as never);
    // a payment of it is named a debt among several too
    expect(partTitle({ ...s, kind: 'out', tag: 'Debt · This car', named: 'Oil pump' })).toBe('Debt: oil pump');
    expect([v('2027-03-02'), v('2027-03-05'), voucherAtOnce(e)]).toEqual([true, false, false]);
  });
  it('many of them — in five steps at most, each has its line, never in one sum with money', async () => {
    const parts = await cat('parts');
    for (let i = 0; i < 24; i++) {
      at(`2027-03-02T10:${i + 10}`);
      await addExpense({ date: '2027-03-02', categoryId: parts, amountFils: 1000 + i, vatFils: 0, method: i % 2 ? 'credit' : 'outside' });
    }
    const { story: s } = await dayStory('2027-03-02');
    const credits = s.steps.filter((x) => x.kind === 'credit');
    expect(credits).toHaveLength(5);
    expect(s.steps.length).toBeLessThanOrEqual(20);
    expect(credits.reduce((n, x) => n + x.fils, 0)).toBe(12 * 1000 + 144);
    expect(credits.flatMap((x) => (x.many ? partLines(x).map((l) => l.kind) : [x.kind])).every((kind) => kind === 'credit')).toBe(true);
    expect(s.steps.filter((x) => x.kind !== 'credit').flatMap((x) => x.many?.parts ?? [x]).some((x) => x.kind === 'credit')).toBe(false);
  });
  it('one money: what was taken since, as it stood on the last day; of before — only what this car still owes', async () => {
    at('2027-03-01T10:00');
    const a = await job('11111', 'Nissan', 'Patrol', 'Ahmed Saleh');
    const parts = await cat('parts');
    const buy = (amountFils: number, orderId?: string) => addExpense({ date: '2027-03-01', categoryId: parts, amountFils, vatFils: 0, method: 'credit', vendor: 'Star Spares', orderId });
    await buy(1000, a.id);
    await buy(2000);
    at('2027-03-02T10:00');
    const p = await addPayment(a.id, { amountFils: 300_000, method: 'cash', kind: 'prepayment' });
    const x = await addExpense({ date: '2027-03-02', categoryId: parts, amountFils: 4000, vatFils: 0, method: 'credit', vendor: 'Moon Motors' });
    const ref = { source: 'payment' as const, id: p.id };
    const was = (await trailPlan(ref, '2027-03-02'))!;
    expect(was.caption).toContain('Taken on credit: 50.00 · not paid: 50.00');
    at('2027-03-04T10:00');
    await payCredit(x.id, { amountFils: 4000, method: 'cash' });
    const then = (await trailStory((await loadTrailData(ref, '2027-03-02'))!)).story;
    expect(then.steps.filter((q) => q.kind === 'credit').map((q) => [q.fils, q.owed, q.tag])).toEqual([[1000, 1000, 'This car'], [4000, 4000, undefined]]);
    const s = (await trailStory((await loadTrailData(ref, '2027-03-04'))!)).story;
    expect(s.steps.filter((q) => q.kind === 'credit').map((q) => q.owed)).toEqual([1000, 0]);
    expect(s.owes!.map((o) => o.fils)).toEqual([5000, 1000]);
    adds(s);
  });
});

describe('said as it is', () => {
  it('cash below zero', async () => {
    const parts = await cat('parts');
    await addExpense({ date: '2027-03-01', categoryId: parts, amountFils: 150_000, vatFils: 0, method: 'cash' });
    at('2027-03-02T12:00');
    await addExpense({ date: '2027-03-02', categoryId: parts, amountFils: 20_000, vatFils: 0, method: 'cash' });
    const { story: s } = await dayStory('2027-03-02');
    expect(s.intro).toContain('started with minus 500 dirhams');
    expect(s.outro).toContain('minus 700 dirhams are left in cash');
    adds(s);
  });
  it('a customer’s money the owner took; other money of a job is not from the customer; money left at a shop is no debt', async () => {
    at('2027-03-02T10:00');
    const a = await job('11111', 'Nissan', 'Patrol', 'Ahmed Saleh');
    await addPayment(a.id, { amountFils: 70_000, method: 'outside', kind: 'prepayment' });
    at('2027-03-02T11:00');
    await addIncome({ date: '2027-03-02', category: 'other', amountFils: 20_000, method: 'cash', orderId: a.id, note: 'the shop gave it back' });
    at('2027-03-02T12:00');
    await addVoucher({ to: { kind: 'seller', name: 'STAR SPARES TRADING LLC' }, amountFils: 50_000, method: 'cash' });
    const { story: s } = await dayStory('2027-03-02');
    expect(s.steps[0].say).toBe('Ahmed Saleh paid 700 dirhams to the owner directly for the Nissan Patrol.');
    expect(s.steps[0].facts).not.toContain('paid by the owner');
    expect(s.steps[1].say + s.steps[1].sub + s.steps[1].facts).not.toContain('Ahmed');
    expect(s.steps[1].say).toContain('for the Nissan Patrol');
    expect(s.steps[2]).toMatchObject({ title: 'Left at a shop', say: '500 dirhams were left with Star Spares for later purchases.' });
    expect(s.steps[2].tag).toBeUndefined();
    expect(s.went).toEqual([{ label: 'Left at shops', fils: 50_000 }]);
  });
  it('a photo that could not be had is counted; three at most are shown', async () => {
    at('2027-03-02T10:00');
    const e = await addExpense({ date: '2027-03-02', categoryId: await cat('parts'), amountFils: 20_000, vatFils: 0, method: 'cash' });
    for (const id of ['a', 'lost-b', 'c', 'd']) await db.media.add({ id: `${id}`, ownerType: 'expense', ownerId: e.id, kind: 'photo', slot: 'receipt', createdAt: `2027-03-02T0${1 + ['a', 'lost-b', 'c', 'd'].indexOf(id)}:00:00.000Z` } as never);
    const { story: s, missing } = await dayStory('2027-03-02');
    expect(s.steps[0].docs).toEqual(['pic:a', 'pic:c']);
    expect(missing).toBe(1);
  });
});

describe('one money that came in', () => {
  async function garage(method: 'cash' | 'card' = 'cash') {
    const parts = await cat('parts');
    at('2027-03-01T09:00');
    const old = await addExpense({ date: '2027-03-01', categoryId: parts, amountFils: 26_000, vatFils: 0, method: 'credit', vendor: 'Moon Motors', lines: [{ name: 'OIL PUMP', qty: 1 }] });
    at('2027-03-02T10:00');
    const a = await job('11111', 'Toyota', 'Camry', 'Ahmed Saleh');
    at('2027-03-02T11:00');
    const p = await addPayment(a.id, { amountFils: 310_000, method, kind: 'prepayment' });
    at('2027-03-02T12:00');
    await addExpense({ date: '2027-03-02', categoryId: parts, amountFils: 145_000, vatFils: 0, method, vendor: 'Star Spares', orderId: a.id });
    await addExpense({ date: '2027-03-02', categoryId: parts, amountFils: 64_000, vatFils: 0, method: 'credit', vendor: 'Moon Motors', orderId: a.id });
    at('2027-03-03T12:00');
    await payCredit(old.id, { amountFils: 26_000, method });
    return { p, a, parts };
  }
  it('begins with the money itself, then where it went, the days said; this car’s is marked; still owed for it — at the end', async () => {
    const { p } = await garage();
    const { story: s } = await trailStory((await loadTrailData({ source: 'payment', id: p.id }))!);
    expect(s.steps.map((x) => [x.kind, x.fils, x.cashFils])).toEqual([['in', 310_000, 410_000], ['out', 145_000, 265_000], ['out', 26_000, 239_000], ['credit', 64_000, undefined]]);
    adds(s);
    expect(s.steps.map((x) => x.when)).toEqual([undefined, undefined, 'Wednesday 3 March', 'Now, what was taken on credit']);
    expect(s.steps[1].tag).toBe('This car');
    expect(s.steps[2].facts).toContain('OIL PUMP');
    expect(s.notes).toEqual([]);
    expect(s.owes!.map((o) => [o.label, o.fils])).toEqual([['Taken on credit', 64_000], ['Not paid, this car', 64_000]]);
    expect(s.intro).toContain('There were 1,000 dirhams in cash before it.');
    expect(s.outro).toContain('On credit, 640 dirhams were taken, and nothing of it is paid yet. It is all for this car.');
    expect(s.date).toBe('2 – 3 March 2027');
  });
  it('a card’s money: counted from itself, never below zero, not called cash', async () => {
    const { p, parts } = await garage('card');
    at('2027-03-04T12:00');
    await addExpense({ date: '2027-03-04', categoryId: parts, amountFils: 200_000, vatFils: 0, method: 'card', vendor: 'Star Spares' });
    const { story: s } = await trailStory((await loadTrailData({ source: 'payment', id: p.id }))!);
    expect(s.steps.filter((x) => x.kind !== 'credit').at(-1)).toMatchObject({ cashFils: 0, earlier: 61_000 });
    expect(s.outro).toContain('610 of that came from earlier money');
    adds(s);
    expect(spokenLines(s).join(' ')).not.toMatch(/in cash/);
    expect(s.notes.at(-1)).toContain('not the bank balance');
  });
  it('a month of movements — twenty steps, the balance still the book’s, the money itself first', async () => {
    const { p, parts } = await garage();
    for (let i = 0; i < 45; i++) {
      at(`2027-03-${String(4 + Math.floor(i / 5)).padStart(2, '0')}T1${i % 5}:00`);
      await addExpense({ date: `2027-03-${String(4 + Math.floor(i / 5)).padStart(2, '0')}`, categoryId: parts, amountFils: 500 + i * 37, vatFils: 0, method: 'cash' });
    }
    const { story: s } = await trailStory((await loadTrailData({ source: 'payment', id: p.id }))!);
    expect(s.steps).toHaveLength(20);
    expect(s.steps[0].fils).toBe(310_000);
    adds(s);
    expect(s.steps[0].when).toBeUndefined();
    let now = s.steps[0].days![1];
    for (const x of s.steps.slice(1)) {
      expect(!!x.when).toBe(x.days![0] !== now || x.days![1] !== now);
      now = x.days![1];
    }
  });
  it('another last day — another video', async () => {
    const { p } = await garage();
    const ref = { source: 'payment' as const, id: p.id };
    const now = (await trailPlan(ref))!;
    expect((await trailPlan(ref))!.mark).toBe(now.mark);
    expect((await trailPlan(ref, '2027-03-02'))!.mark).not.toBe(now.mark);
    expect(await trailPlan({ source: 'payment', id: 'none' })).toBeUndefined();
  });
});

it('names as they are called', () => {
  expect(['STAR SPARES AUTO SPARE PARTS TRADING LLC', 'MOON MOTORS USED & NEW SPARE PARTS TR. L.L.C', 'Dubai Auto Gallery', 'Gulf Car Wash', 'FIRST CAR RENTAL', 'Emirates Auto Spare Parts LLC', 'Star Parts (Branch 2)'].map(shopName)).toEqual(['Star Spares', 'Moon Motors', 'Dubai Auto Gallery', 'Gulf Car Wash', 'First CAR Rental', 'Emirates Auto Spare Parts', 'Star']);
  expect(tidy('NISSAN PATROL')).toBe('Nissan Patrol');
  expect(daysWord('2026-12-30', '2027-01-02')).toBe('30 December 2026 – 2 January 2027');
  expect(daysWord('2026-11-30', '2026-12-02')).toBe('30 November – 2 December 2026');
});
