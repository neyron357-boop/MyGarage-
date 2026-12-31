import { describe, expect, it } from 'vitest';
import {
  boughtRoles,
  cansOf,
  gradeOf,
  intervalOf,
  needsOf,
  packOf,
  planJob,
  roleOf,
  shelfCost,
  shelfLeft,
  shelfName,
  shelfPace,
  shelfShort,
  usesAtInvoice,
  type ShelfPast,
} from './shelf';
import type { OrderItem, StockMove, StockPart } from './types';

// Made-up products, lines and cars (no shelf or job of the garage's).
const line = (titleEn: string, extra: Partial<OrderItem> = {}): OrderItem =>
  ({ id: titleEn, orderId: 'o1', kind: 'labor', block: 'A', titleEn, qty: 1, unit: 'pcs', unitPriceFils: 30000, vatRateBp: 500, approvalState: 'approved', done: false, ...extra }) as OrderItem;
const part = (id: string, extra: Partial<StockPart> = {}): StockPart => ({ id, name: id, qty: 0, createdAt: '2026-11-01T08:00:00Z', ...extra });
const ultra = part('ULTRA', { name: 'SAMPLELUBE ULTRA 5W-30 4L', role: 'engineOil', brand: 'SAMPLELUBE', grade: '5W-30', packL: 4 });
const classic = part('CLASSIC', { name: 'SAMPLELUBE CLASSIC 10W-40 4L', role: 'engineOil', brand: 'SAMPLELUBE', grade: '10W-40', packL: 4 });
const filterA = part('SF-7741', { name: 'OIL FILTER SF-7741', role: 'oilFilter', brand: 'SAMPLEFILT', partNumber: 'SF-7741', make: 'Toyota', model: 'Corolla' });
const filterB = part('SF-1000', { name: 'OIL FILTER SF-1000', role: 'oilFilter', brand: 'SAMPLEFILT', partNumber: 'SF-1000', make: 'Nissan', model: 'Patrol' });
const past = (id: string, extra: Partial<ShelfPast>): ShelfPast => ({ role: 'engineOil', id, qty: 4, at: '2026-11-20T10:00:00Z', words: 'ENGINE OIL CHANGE + FILTER (10K)', ...extra });

describe('v1.79: what a product is, by its name', () => {
  it('a role — filters first («OIL FILTER» is not an oil)', () => {
    expect(roleOf('SAMPLELUBE ULTRA 5W-30 4L')).toBe('engineOil');
    expect(roleOf('OIL FILTER SF-7741')).toBe('oilFilter');
    expect(roleOf('AC FILTER')).toBe('cabinFilter');
    expect(roleOf('AIR FILTER ELEMENT')).toBe('airFilter');
    expect(roleOf('FUEL FILTER')).toBe('fuelFilter');
    expect(roleOf('ATF D-III 1L')).toBe('gearOil');
    expect(roleOf('GEAR OIL 75W-90')).toBe('gearOil');
    expect(roleOf('COOLANT GREEN 4L')).toBe('coolant');
    expect(roleOf('BRAKE FLUID DOT 4')).toBe('brakeFluid');
    expect(roleOf('Моторное масло 5W-40')).toBe('engineOil');
    expect(roleOf('FRONT BUMPER')).toBeUndefined();
    expect(roleOf('ENGINE FLUSH ADDITIVE')).toBeUndefined();
  });
  it('a grade, a can, an interval — as printed', () => {
    expect(gradeOf('5w30')).toBe('5W-30');
    expect(gradeOf('SAE 10W-40')).toBe('10W-40');
    expect(gradeOf('75W90')).toBe('75W-90');
    expect(gradeOf('OIL FILTER')).toBeUndefined();
    expect(packOf('5W-30 4L')).toBe(4);
    expect(packOf('ATF 1 LITRE')).toBe(1);
    expect(packOf('COOLANT 5 LTR')).toBe(5);
    expect(packOf('4 x 4 Litres')).toBe(4);
    expect(packOf('OIL FILTER 90915')).toBeUndefined();
    expect(intervalOf('ENGINE OIL CHANGE + FILTER (10K)')).toBe('10k');
    expect(intervalOf('OIL SERVICE 5000 KM')).toBe('5k');
    expect(intervalOf('ENGINE OIL CHANGE')).toBeUndefined();
  });
  it('v1.150: a fluid told by its kind, not by its thickness', () => {
    for (const [text, grade] of [
      ['7LTR ATF WS', 'ATF WS'], ['TOYOTA ATF WS 4L', 'ATF WS'], ['ATF SP-IV', 'ATF SP-IV'], ['SP4 5LTR', 'ATF SP-IV'], ['ATF SP-IV M', 'ATF SP-IV-M'], ['SP III 1L', 'ATF SP-III'],
      ['DEXRON VI', 'DEXRON VI'], ['DEXRON-6 1L', 'DEXRON VI'], ['ATF D-III 1L', 'DEXRON III'], ['DEXRON IIIH', 'DEXRON III'], ['MERCON LV', 'MERCON LV'], ['ATF TYPE T-IV', 'ATF T-IV'],
      ['BRAKE FLUID DOT4', 'DOT 4'], ['DOT 5.1', 'DOT 5.1'], ['4LTR CVT FLUID NS-3', 'CVT NS-3'], ['NISSAN MATIC S', 'ATF MATIC-S'], ['HONDA ATF DW-1', 'ATF DW-1'], ['COOLANT G12+ 1L', 'G12+'], ['80W-90', '80W-90'],
    ]) expect(gradeOf(text), text).toBe(grade);
    // a thickness is a thickness, whatever its class says; words of no grade
    expect(gradeOf('0W-20 API SP 4L')).toBe('0W-20');
    for (const text of ['ENGINE OIL API SP', 'ATF 4L', 'ATF CHANGE', 'GEAR OIL CHANGE', 'COOLANT GREEN 4L', 'CVT FLUID 4L', '']) expect(gradeOf(text), text).toBeUndefined();
    expect(shelfShort(part('w', { name: 'TOYOTA ATF WS 4L', role: 'gearOil' }))).toBe('TOYOTA ATF WS');
    expect(shelfShort(part('w', { name: 'TOYOTA ATF WS 4L', role: 'gearOil', brand: 'TOYOTA', grade: 'ATF WS' }))).toBe('TOYOTA ATF WS');
  });
  it('a name as the shelf shows it, and in a few words', () => {
    expect(shelfName({ name: 'ULTRA 5W-30 4L', brand: 'SAMPLELUBE' })).toBe('SAMPLELUBE ULTRA 5W-30 4L');
    expect(shelfName({ name: 'SAMPLELUBE ULTRA 5W-30 4L', brand: 'SAMPLELUBE' })).toBe('SAMPLELUBE ULTRA 5W-30 4L');
    expect(shelfShort(ultra)).toBe('SAMPLELUBE 5W-30');
    expect(shelfShort(filterA)).toBe('SAMPLEFILT SF-7741');
  });
});

describe('v1.79: what a job line takes off the shelf', () => {
  it('the garage\'s oil change — the engine oil and its filter', () => {
    const l = line('ENGINE OIL CHANGE + FILTER (10K)');
    expect(needsOf(l, [l]).map((n) => n.role)).toEqual(['engineOil', 'oilFilter']);
  });
  it('without the filter — when the line says so, or when the job has it as a line of its own', () => {
    const noFilter = line('ENGINE OIL CHANGE WITHOUT FILTER');
    expect(needsOf(noFilter, [noFilter]).map((n) => n.role)).toEqual(['engineOil']);
    const change = line('ENGINE OIL CHANGE');
    const filter = line('OIL FILTER', { kind: 'part', qty: 1 });
    expect(needsOf(change, [change, filter]).map((n) => n.role)).toEqual(['engineOil']);
    expect(needsOf(filter, [change, filter])).toEqual([{ role: 'oilFilter', qty: 1 }]);
  });
  it('not an oil change: an oil cooler, a seal, a leak, the gearbox', () => {
    for (const t of ['OIL COOLER REPLACE', 'ENGINE OIL LEAK CHECK', 'OIL PAN GASKET', 'OIL FILTER HOUSING'])
      expect(needsOf(line(t), [line(t)]).filter((n) => n.role === 'engineOil')).toEqual([]);
    const atf = line('ATF CHANGE');
    expect(needsOf(atf, [atf]).map((n) => n.role)).toEqual(['gearOil']);
  });
  it('the labour charge, the customer\'s own part, a part bought for the job, a follow-up — nothing', () => {
    const labour = line('LABOR CHARGE: ENGINE OIL');
    expect(needsOf(labour, [labour])).toEqual([]);
    const own = line('ENGINE OIL 5W-30', { kind: 'part', customerSupplied: true });
    expect(needsOf(own, [own])).toEqual([]);
    const bought = line('OIL FILTER', { kind: 'part', supplierId: 's1' });
    expect(needsOf(bought, [bought])).toEqual([]);
  });
  it('litres a line says itself — its own', () => {
    const l = line('ENGINE OIL 5W-30', { kind: 'part', unit: 'l', qty: 4.5 });
    expect(needsOf(l, [l])).toEqual([{ role: 'engineOil', qty: 4.5 }]);
  });
});

describe('v1.79: which product and how much (planJob)', () => {
  const change = line('ENGINE OIL CHANGE + FILTER (10K)');
  const corolla = { vehicleId: 'v1', make: 'Toyota', model: 'Corolla' };
  it('this car\'s last oil and litres first', () => {
    const plan = planJob([change], corolla, [ultra, classic, filterA, filterB], [past('CLASSIC', { vehicleId: 'v1', qty: 4.2 }), past('ULTRA', { vehicleId: 'v9', make: 'Toyota', model: 'Corolla', at: '2026-12-01T10:00:00Z' })]);
    const oil = plan.find((u) => u.role === 'engineOil')!;
    expect(oil).toMatchObject({ id: 'CLASSIC', from: 'car', qty: 4.2, litres: 'car' });
  });
  it('the model\'s, when this car is new to the garage — its litres remembered by the model', () => {
    const plan = planJob([change], { vehicleId: 'v2', make: 'Toyota', model: 'Corolla' }, [ultra, classic], [past('ULTRA', { vehicleId: 'v9', make: 'Toyota', model: 'Corolla', qty: 3.8 })]);
    expect(plan.find((u) => u.role === 'engineOil')).toMatchObject({ id: 'ULTRA', from: 'model', qty: 3.8, litres: 'model' });
  });
  it('the oil that goes with the same interval, else the only one; litres unknown — one can, asked', () => {
    const plan = planJob([change], { vehicleId: 'v3', make: 'Kia', model: 'Rio' }, [ultra, classic], [past('ULTRA', { words: 'OIL CHANGE 10K' }), past('CLASSIC', { words: 'OIL CHANGE 5K' })]);
    expect(plan.find((u) => u.role === 'engineOil')).toMatchObject({ id: 'ULTRA', from: 'usual', qty: 4, litres: 'pack' });
    const only = planJob([change], { vehicleId: 'v3' }, [classic], []);
    expect(only.find((u) => u.role === 'engineOil')).toMatchObject({ id: 'CLASSIC', from: 'only' });
  });
  it('v1.80: the description off the oil\'s photo («4LTR 5W30») — its grade picks the oil, its litres are the line\'s', () => {
    const photo = line('CHANGE OIL & FILTER (10K KILOMETERS)', { detail: '4LTR 5W30' });
    const plan = planJob([photo], { vehicleId: 'v3' }, [ultra, classic, filterA], []);
    expect(plan.find((u) => u.role === 'engineOil')).toMatchObject({ id: 'ULTRA', qty: 4, litres: 'line' });
    // the filter is still the car's (none made for a car not known)
    expect(plan.find((u) => u.role === 'oilFilter')).toMatchObject({ from: 'none' });
  });
  it('two oils and nothing known — none: the manager picks at «Готово»', () => {
    const plan = planJob([change], { vehicleId: 'v3' }, [ultra, classic], []);
    expect(plan.find((u) => u.role === 'engineOil')).toMatchObject({ from: 'none' });
    expect(plan.find((u) => u.role === 'engineOil')!.id).toBeUndefined();
  });
  it('a filter — the one made for this car (its make and model)', () => {
    const plan = planJob([change], corolla, [ultra, filterA, filterB], []);
    expect(plan.find((u) => u.role === 'oilFilter')).toMatchObject({ id: 'SF-7741', from: 'fit', qty: 1 });
  });
  it('a role the garage does not keep — nothing planned for it', () => {
    const plan = planJob([change], corolla, [filterA], []);
    expect(plan.map((u) => u.role)).toEqual(['oilFilter']);
  });
  it('the manager\'s word stays: a product by hand, «не с полки»', () => {
    const byHand = line('ENGINE OIL CHANGE + FILTER (10K)', { shelf: [{ role: 'engineOil', id: 'ULTRA', qty: 5, by: 'hand' }, { role: 'oilFilter', qty: 0, by: 'hand' }] });
    const plan = planJob([byHand], corolla, [ultra, classic, filterA], [past('CLASSIC', { vehicleId: 'v1' })]);
    expect(plan.find((u) => u.role === 'engineOil')).toMatchObject({ id: 'ULTRA', qty: 5, from: 'hand' });
    expect(plan.find((u) => u.role === 'oilFilter')).toMatchObject({ off: true, from: 'hand' });
  });
  it('refused or cancelled lines plan nothing', () => {
    const refused = line('ENGINE OIL CHANGE', { approvalState: 'declined' });
    expect(planJob([refused], corolla, [ultra], [])).toEqual([]);
  });
  it('at the invoice: each planned use with a product goes out at that moment; «не с полки» kept without a product', () => {
    const plan = planJob([change], corolla, [ultra, filterA], []);
    const uses = usesAtInvoice(plan, change.id, '2026-12-14T09:00:00Z');
    expect(uses).toEqual([
      { role: 'engineOil', id: 'ULTRA', qty: 4, by: 'app', out: '2026-12-14T09:00:00Z' },
      { role: 'oilFilter', id: 'SF-7741', qty: 1, by: 'app', out: '2026-12-14T09:00:00Z' },
    ]);
  });
});

describe('v1.150: only the oil the line asks for', () => {
  const hypoid = part('80W90', { name: 'SAMPLELUBE GEAR OIL 80W-90 4L', role: 'gearOil', brand: 'SAMPLELUBE', grade: '80W-90', packL: 4 });
  const ws = part('WS', { name: 'SAMPLELUBE ATF WS 4L', role: 'gearOil', brand: 'SAMPLELUBE', packL: 4 });
  const dex = part('DEX', { name: 'SAMPLELUBE ATF D-III 1L', role: 'gearOil', brand: 'SAMPLELUBE', packL: 1 });
  const plain = part('PLAIN', { name: 'SAMPLELUBE ATF 1L', role: 'gearOil', packL: 1 });
  const wants = line('GEAR OIL CHANGE', { detail: '7LTR ATF WS' });
  const car = { vehicleId: 'v1', make: 'Toyota', model: 'Corolla' };
  const gearPast = (id: string, extra: Partial<ShelfPast> = {}) => past(id, { role: 'gearOil', vehicleId: 'v1', words: 'GEAR OIL CHANGE', ...extra });
  it('ATF WS and only a gear oil 80W-90 on the shelf — nothing offered, nothing off it at the invoice', () => {
    const plan = planJob([wants], car, [hypoid], [gearPast('80W90')]);
    expect(plan).toEqual([]);
    expect(usesAtInvoice(plan, wants.id, '2026-12-31T09:00:00Z')).toEqual([]);
    expect(planJob([wants], car, [hypoid, dex], [])).toEqual([]);
  });
  it('the very one — taken; one whose grade is not known — asked, not guessed', () => {
    expect(planJob([wants], car, [hypoid, dex, ws], [])).toMatchObject([{ id: 'WS', from: 'only', qty: 7 }]);
    const asked = planJob([wants], car, [hypoid, plain], []);
    expect(asked).toMatchObject([{ from: 'none', qty: 7 }]);
    expect(asked[0].id).toBeUndefined();
    expect(usesAtInvoice(asked, wants.id, '2026-12-31T09:00:00Z')).toEqual([]);
  });
  it('a gear oil whose grade nobody said: this car or its model had it, else asked — not the only one, not the usual one', () => {
    const bare = line('GEAR OIL CHANGE');
    expect(planJob([bare], car, [hypoid], [])).toMatchObject([{ from: 'none' }]);
    expect(planJob([bare], { vehicleId: 'v9', make: 'Kia', model: 'Rio' }, [hypoid], [gearPast('80W90')])).toMatchObject([{ from: 'none' }]);
    expect(planJob([bare], car, [hypoid, ws], [gearPast('WS')])).toMatchObject([{ id: 'WS', from: 'car' }]);
    // «ATF CHANGE» — never the gear oil, though this car had it once
    expect(planJob([line('ATF CHANGE')], car, [hypoid, ws], [gearPast('80W90')])).toMatchObject([{ from: 'none' }]);
  });
  it('a use taken for a line of another grade teaches nothing', () => {
    expect(planJob([line('GEAR OIL CHANGE')], car, [hypoid, ws], [gearPast('80W90', { words: 'GEAR OIL CHANGE / 7LTR ATF WS' })])).toMatchObject([{ from: 'none' }]);
  });
  it('an engine oil of another thickness is not it either; another role’s grade in the same line says nothing of this one', () => {
    const thin = line('ENGINE OIL CHANGE WITHOUT FILTER', { detail: '4LTR 0W20' });
    expect(planJob([thin], car, [ultra, classic], [])).toEqual([]);
    const dot = part('DOT', { name: 'SAMPLELUBE DOT 4 1L', role: 'brakeFluid', packL: 1 });
    const both = line('OIL CHANGE 5W30 WITHOUT FILTER & BRAKE FLUID');
    expect(planJob([both], car, [ultra, classic, dot], []).map((u) => u.id)).toEqual(['ULTRA', 'DOT']);
    expect(planJob([line('BRAKE FLUID DOT 5.1')], car, [dot], [])).toEqual([]);
  });
});

describe('v1.79: what is left and how fast it goes', () => {
  const moves = (list: [string, number][]): StockMove[] => list.map(([stockId, qty], k) => ({ id: `m${k}`, stockId, qty, why: 'in', at: '2026-12-01T10:00:00Z', createdAt: '2026-12-01T10:00:00Z' }));
  it('what came less what the invoices took; a refused line gives it back; never below nothing', () => {
    const took = (qty: number, approvalState: OrderItem['approvalState'] = 'approved') => ({ approvalState, shelf: [{ role: 'engineOil' as const, id: 'ULTRA', qty, by: 'app' as const, out: '2026-12-02T10:00:00Z' }] });
    expect(shelfLeft(ultra, [took(4), took(4.5)], moves([['ULTRA', 20]]))).toBe(11.5);
    expect(shelfLeft(ultra, [took(4), took(4.5, 'declined')], moves([['ULTRA', 20]]))).toBe(16);
    // a use not yet out (no invoice) is not taken
    expect(shelfLeft(ultra, [{ approvalState: 'approved', shelf: [{ role: 'engineOil', id: 'ULTRA', qty: 4, by: 'app' }] }], moves([['ULTRA', 8]]))).toBe(8);
    expect(shelfLeft(ultra, [took(30)], moves([['ULTRA', 8]]))).toBe(0);
    // a count: the difference to what the app said, as a move
    expect(shelfLeft(ultra, [took(4)], moves([['ULTRA', 20], ['ULTRA', -1.5]]))).toBe(14.5);
  });
  it('whole cans and the open one', () => {
    expect(cansOf(14.5, 4)).toEqual({ cans: 3, rest: 2.5 });
    expect(cansOf(8, 4)).toEqual({ cans: 2, rest: 0 });
    expect(cansOf(3, undefined)).toBeUndefined();
  });
  it('the pace — the last four weeks; the least — a week of use, or set by hand; low under it', () => {
    const now = '2026-12-14T12:00:00Z';
    const uses = [4, 4, 4, 4, 4, 4, 4].map((qty, k) => ({ qty, at: `2026-12-${String(1 + k * 2).padStart(2, '0')}T10:00:00Z` }));
    const p = shelfPace(ultra, 40, uses, now);
    expect(p.perDay).toBeCloseTo(1, 1);
    expect(p.least).toBe(7);
    expect(p.low).toBe(false);
    expect(shelfPace(ultra, 6, uses, now).low).toBe(true);
    expect(shelfPace({ ...ultra, minQty: 20 }, 16, uses, now)).toMatchObject({ least: 20, byHand: true, low: true });
    // not used — no automatic least, low only when empty
    expect(shelfPace(ultra, 3, [], now)).toMatchObject({ perDay: 0, byHand: false, low: false });
    expect(shelfPace(ultra, 0, [], now).low).toBe(true);
    // filters: a week of use in whole pieces
    expect(shelfPace(filterA, 10, [{ qty: 1, at: '2026-12-10T10:00:00Z' }, { qty: 1, at: '2026-12-12T10:00:00Z' }], now).least).toBe(1);
  });
});

describe('v1.140 (№27): bought for the job — not off the shelf as well', () => {
  const change = line('ENGINE OIL CHANGE + FILTER');
  const roles = (i: OrderItem, lines: OrderItem[] = [i], bought?: Set<'engineOil' | 'oilFilter'>) => needsOf(i, lines, bought).map((n) => n.role);
  it('a line with a purchase price of its own, or handed out, takes nothing; picked by hand — still does', () => {
    expect(roles(change)).toEqual(['engineOil', 'oilFilter']);
    expect(roles({ ...change, costPriceFils: 9000 })).toEqual([]);
    expect(roles({ ...change, outsource: { state: 'out' } } as OrderItem)).toEqual([]);
    expect(roles(line('OIL FILTER', { kind: 'part', costPriceFils: 1200 }))).toEqual([]);
    const off = { ...change, costPriceFils: 9000, shelf: [{ role: 'engineOil' as const, qty: 0, by: 'hand' as const }] };
    expect(planJob([off], { make: 'Toyota', model: 'Corolla' }, [ultra, filterA], []).map((u) => [u.role, u.off])).toEqual([['engineOil', true]]);
    const picked = { ...change, costPriceFils: 9000, shelf: [{ role: 'engineOil' as const, id: 'ULTRA', qty: 4, by: 'hand' as const }] };
    expect(planJob([picked], {}, [ultra], []).map((u) => [u.role, u.id, u.qty])).toEqual([['engineOil', 'ULTRA', 4]]);
  });
  it('the customer’s own oil beside the change, or one off «Взять» — the change takes only the rest', () => {
    const own = line('ENGINE OIL 5W-30', { kind: 'part', customerSupplied: true });
    expect(roles(change, [change, own])).toEqual(['oilFilter']);
    const taken = line('OIL FILTER', { kind: 'part', fromStock: { id: 's', qty: 1, at: '2026-12-01T10:00:00Z' } });
    expect(roles(change, [change, taken])).toEqual(['engineOil']);
  });
  it('a receipt on the job with the oil — not taken; one that went onto the shelf, or cancelled — as before', () => {
    const e = { id: 'e1', note: '', lines: [{ name: 'SAMPLELUBE ENGINE OIL 5W-30 4L', qty: 1 }], receiptMediaId: 'm' };
    expect([...boughtRoles([e], new Map())]).toEqual(['engineOil']);
    // its other line on the shelf — the oil is still the job's
    expect([...boughtRoles([e], new Map([['e1', new Set(['oilFilter' as const])]]))]).toEqual(['engineOil']);
    for (const name of ['ENGINE OIL COOLER GASKET', 'ENGINE OIL SEAL', 'COOLANT HOSE', 'GEAR OIL SEAL', 'OIL FILTER HOUSING', 'BRAKE FLUID RESERVOIR', 'ATF FILTER', 'CVT BELT', 'ATF SOLENOID', 'COOLANT THERMOSTAT', 'AIR FILTER HOSE', 'TRANSMISSION OIL FILTER']) expect([name, boughtRoles([{ ...e, lines: [{ name, qty: 1 }] }], new Map()).size]).toEqual([name, 0]);
    for (const [name, role] of [['ENGINE OIL 5W-30 4L BOTTLE', 'engineOil'], ['BRAKE FLUID 500ML BOTTLE', 'brakeFluid'], ['ATF D-III 1L', 'gearOil'], ['AIR FILTER ELEMENT', 'airFilter'], ['OIL FILTER SF-7741', 'oilFilter']]) expect([name, ...boughtRoles([{ ...e, lines: [{ name: name!, qty: 1 }] }], new Map())]).toEqual([name, role]);
    expect(boughtRoles([e], new Map([['e1', new Set(['engineOil' as const])]])).size).toBe(0);
    expect(boughtRoles([{ ...e, voidedAt: 'x' }], new Map()).size).toBe(0);
    expect(roles(change, [change], new Set(['engineOil']))).toEqual(['oilFilter']);
  });
  it('what it cost, with VAT: the price when it went, else today’s; not gone yet, given back, or in the line’s own price — nothing', () => {
    const used = (over: Partial<OrderItem> = {}, u: object = {}) => ({ ...change, shelf: [{ role: 'engineOil' as const, id: 'ULTRA', qty: 4, by: 'app' as const, out: '2026-12-01T10:00:00Z', costFils: 2000, ...u }], ...over });
    expect(shelfCost(used(), new Map([['ULTRA', 9999]]))).toBe(8400);
    expect(shelfCost(used({}, { costFils: undefined }), new Map([['ULTRA', 2500]]))).toBe(10500);
    expect(shelfCost(used({}, { costFils: undefined }))).toBe(0);
    expect(shelfCost(used({}, { out: undefined }))).toBe(0);
    expect(shelfCost(used({ approvalState: 'declined' }))).toBe(0);
    expect(shelfCost(used({ costPriceFils: 5000 }))).toBe(0);
    // a receipt of the job bought it after all — in that receipt; picked by hand — its own
    expect(shelfCost(used(), undefined, new Set(['engineOil']))).toBe(0);
    expect(shelfCost(used({}, { by: 'hand' }), undefined, new Set(['engineOil']))).toBe(8400);
  });
});
