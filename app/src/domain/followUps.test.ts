import { describe, expect, it } from 'vitest';
import type { HistJob, HistLine, PriceContext } from './linePrices';
import type { Order, OrderItem } from './types';
import {
  discAxles,
  followFils,
  followHistPrice,
  followOfLine,
  followScopes,
  followSteps,
  followTitle,
  followUnknown,
  followWants,
  lineNeeds,
  needsAlignment,
  opensAc,
  opensEngine,
  padsAxles,
  type FollowScope,
} from './followUps';

/*
 * v1.76 — the owner 14/12: «позиции, которые связаны с рулевым управлением… после их снятия обязательно нужна… alignment… часто его
 * забываю… сумма фиксированная, 100 дирхамов»; «если я указываю колодки… диск скимминг… на каждый диск… передние колодки — 2 диска по
 * 30 дирхамов, 60». Every name made up.
 */
const t = (s: string) => ` ${s.toUpperCase()} `;
let n = 0;
const line = (titleEn: string, over: Partial<OrderItem> = {}): OrderItem => ({
  id: `i${++n}`,
  orderId: 'o1',
  kind: 'part',
  block: 'A',
  qty: 1,
  unit: 'pcs',
  unitPriceFils: 0,
  vatRateBp: 500,
  approvalState: 'draft',
  done: false,
  createdAt: '2026-12-14T08:00:00.000Z',
  titleEn,
  ...over,
});
const scope = (items: OrderItem[]): FollowScope => followScopes({} as Order, items)[0];
const wants = (...titles: (string | OrderItem)[]) => followWants(scope(titles.map((x) => (typeof x === 'string' ? line(x) : x))));

describe('what takes the wheels’ geometry apart — an alignment after it', () => {
  it('the steering: tie rods and their ends, rack ends, links and arms of the steering, the rack, a knuckle — any language', () => {
    for (const s of ['TIE ROD END', 'OUTER TIE ROD END LH', 'INNER TIE ROD', 'TIE ROD END LEFT & RIGHT', 'RACK END', 'DRAG LINK', 'CENTER LINK', 'IDLER ARM', 'PITMAN ARM', 'STEERING RACK', 'STEERING BOX', 'RACK BOOT', 'STEERING KNUCKLE', 'наконечник рулевой тяги', 'рулевая тяга', 'рулевая рейка'])
      expect(needsAlignment(t(s)), s).toBe(true);
  });
  it('the suspension’s arms and joints, a front strut and its mount, a front spring', () => {
    for (const s of ['LOWER ARM', 'FRONT LOWER CONTROL ARM RH', 'UPPER ARM', 'BALL JOINT', 'LOWER ARM BUSH', 'TRAILING ARM', 'REAR LOWER ARM', 'FRONT SHOCK ABSORBER', 'SHOCK ABSORBER', 'FRONT STRUT MOUNT', 'FRONT COIL SPRING', 'рычаг передний нижний', 'шаровая опора', 'сайлентблок', 'амортизатор передний', 'стойка передняя'])
      expect(needsAlignment(t(s)), s).toBe(true);
  });
  it('not a stabilizer’s link or bush, a rear shock, a wheel bearing, an axle, a check, a gear lever, a gas strut', () => {
    for (const s of ['LINK ROD', 'FRONT LINK ROD LEFT AND RIGHT', 'STABILIZER LINK', 'D BUSH', 'REAR SHOCK ABSORBER', 'WHEEL BEARING', 'CV AXLE', 'TIE ROD END CHECK', 'STEERING CHECK', 'BONNET GAS STRUT', 'CLOCK SPRING', 'ENGINE MOUNT', 'стойка стабилизатора', 'амортизатор задний', 'рычаг КПП', 'WIPER ARM', 'POWER STEERING OIL', 'BRAKE PADS'])
      expect(needsAlignment(t(s)), s).toBe(false);
  });
});

describe('new pads on old discs — two discs an axle skimmed (30 AED each)', () => {
  it('the axle a line says; none said — the front (as the garage writes them)', () => {
    expect(padsAxles(t('FRONT BRAKE PADS'))).toEqual(['front']);
    expect(padsAxles(t('BRAKE PADS'))).toEqual(['front']);
    expect(padsAxles(t('REAR BRAKE PADS'))).toEqual(['rear']);
    expect(padsAxles(t('BRAKE PADS FRONT & REAR'))).toEqual(['front', 'rear']);
    expect(padsAxles(t('колодки задние'))).toEqual(['rear']);
    expect(padsAxles(t('REAR BRAKE SHOES'))).toEqual([]);
    expect(padsAxles(t('колодки задние барабанные'))).toEqual([]);
    expect(padsAxles(t('ENGINE MOUNT PAD'))).toEqual([]);
    expect(padsAxles(t('BRAKE PADS CHECK'))).toEqual([]);
  });
  it('the owner’s example: front pads — two discs; front and rear — four', () => {
    expect(wants('FRONT BRAKE PADS')).toEqual([{ id: 'skim', qty: 2, causes: ['FRONT BRAKE PADS'] }]);
    expect(wants('FRONT BRAKE PADS', 'REAR BRAKE PADS').find((w) => w.id === 'skim')?.qty).toBe(4);
    expect(wants('BRAKE PADS F&R').find((w) => w.id === 'skim')?.qty).toBe(4);
  });
  it('new discs on an axle — that axle is not skimmed; «DISC PADS» are pads', () => {
    expect(wants('FRONT BRAKE PADS', 'FRONT BRAKE DISCS')).toEqual([]);
    expect(wants('FRONT BRAKE PADS & DISCS')).toEqual([]);
    expect(wants('FRONT DISC PADS')).toEqual([{ id: 'skim', qty: 2, causes: ['FRONT DISC PADS'] }]);
    expect(wants('FRONT BRAKE PADS', 'REAR BRAKE PADS', 'FRONT BRAKE DISC').find((w) => w.id === 'skim')).toMatchObject({ qty: 2, causes: ['REAR BRAKE PADS'] });
    // discs with no axle said: the pads’ own axle when only the rear has pads
    expect(wants('REAR BRAKE PADS', 'BRAKE DISC')).toEqual([]);
    expect(discAxles(t('CLUTCH DISC'))).toBeUndefined();
    expect(discAxles(t('DISC SKIMMING'))).toBeUndefined();
  });
});

describe('the AC’s circuit opened — its gas filled again', () => {
  it('a compressor, condenser, evaporator, valve, drier, AC pipe — not its clutch, fan, filter or a check', () => {
    for (const s of ['AC COMPRESSOR', 'COMPRESSOR', 'CONDENSER', 'EVAPORATOR', 'EXPANSION VALVE', 'RECEIVER DRIER', 'AC PIPE', 'AC HOSE', 'компрессор кондиционера', 'испаритель']) expect(opensAc(t(s)), s).toBe(true);
    for (const s of ['AC COMPRESSOR CLUTCH', 'CONDENSER FAN', 'AC FILTER', 'AIR SUSPENSION COMPRESSOR', 'AC BLOWER', 'AC LEAK TEST', 'COMPRESSOR OIL']) expect(opensAc(t(s)), s).toBe(false);
  });
});

describe('a job’s services (followWants · followSteps)', () => {
  it('a tie rod end — one alignment, whatever else is there', () => {
    expect(wants('TIE ROD END LH', 'TIE ROD END RH', 'LOWER ARM')).toEqual([{ id: 'align', qty: 1, causes: ['TIE ROD END LH', 'TIE ROD END RH', 'LOWER ARM'] }]);
    expect(wants('ENGINE OIL', 'OIL FILTER', 'WHEEL BEARING')).toEqual([]);
  });
  it('the labour charge, a service of these rules, a discount, the app’s own line — bring nothing', () => {
    expect(wants(line('LABOR CHARGE: TIE ROD END', { kind: 'labor' }))).toEqual([]);
    expect(wants(line('WHEEL ALIGNMENT', { kind: 'labor' }))).toEqual([]);
    expect(wants(line('5% OFF', { kind: 'discount' }))).toEqual([]);
  });
  it('lines refused, cancelled, archived bring nothing', () => {
    expect(wants(line('TIE ROD END', { approvalState: 'declined' }), line('BRAKE PADS', { unconfirmed: true }))).toEqual([]);
  });
  it('the owner’s switches and the job’s «taken off» — not wanted', () => {
    const s = scope([line('TIE ROD END'), line('FRONT BRAKE PADS')]);
    expect(followWants(s, { own: { align: { off: true } } }).map((w) => w.id)).toEqual(['skim']);
    expect(followWants(s, { off: ['skim'] }).map((w) => w.id)).toEqual(['align']);
  });
  it('steps: add what is missing; a service typed (or refused) by hand stays the person’s; the app’s own follows its parts', () => {
    const items = [line('TIE ROD END'), line('FRONT BRAKE PADS')];
    const s = scope(items);
    expect(followSteps(s, followWants(s)).map((x) => x.do)).toEqual(['add', 'add']);
    // typed by hand, refused by the customer — nothing added
    const typed = scope([...items, line('ALIGNMENT', { kind: 'labor', approvalState: 'declined' }), line('BRAKE DISC SKIMMING', { kind: 'labor' })]);
    expect(followSteps(typed, followWants(typed))).toEqual([]);
    // the app's own skimming of two discs — rear pads come: four
    const own = line('DISC SKIMMING', { kind: 'labor', qty: 2, unitPriceFils: 3000, follow: { id: 'skim', for: ['FRONT BRAKE PADS'], qty: 2, fils: 3000 } });
    const more = scope([line('FRONT BRAKE PADS'), line('REAR BRAKE PADS'), own]);
    expect(followSteps(more, followWants(more))).toMatchObject([{ do: 'qty', id: own.id, want: { qty: 4 } }]);
    // the pads gone — it goes; its price typed by hand — it stays
    const gone = scope([line('ENGINE OIL'), own]);
    expect(followSteps(gone, followWants(gone))).toMatchObject([{ do: 'off', id: own.id }]);
    const typedPrice = scope([line('ENGINE OIL'), { ...own, unitPriceFils: 2500 }]);
    expect(followSteps(typedPrice, followWants(typedPrice))).toEqual([]);
    // refused by the customer — there; not added again
    const refused = scope([line('FRONT BRAKE PADS'), { ...own, approvalState: 'declined' as const }]);
    expect(followSteps(refused, followWants(refused))).toEqual([]);
  });
  it('options (v1.45) — each its own; the job’s parts (v1.56) — one alignment over all its groups; never the recommendations', () => {
    const groups = [{ id: 'g1', name: '' }, { id: 'g2', name: '' }, { id: 'g3', name: '', advice: true as const }];
    const items = [line('TIE ROD END', { group: 'g1' }), line('TIE ROD END', { group: 'g2', unconfirmed: 'group' }), line('BRAKE PADS', { group: 'g3', unconfirmed: 'group' })];
    const choice = followScopes({ lineGroups: groups, groupOn: 'g1' } as Order, items);
    expect(choice.map((s) => followWants(s).map((w) => `${w.id}:${w.group}`))).toEqual([['align:g1'], ['align:g2']]);
    const parts = followScopes({ lineGroups: groups, groupOn: 'g1', groupsAre: 'parts' } as Order, items);
    expect(parts.map((s) => followWants(s).map((w) => `${w.id}:${w.group}`))).toEqual([['align:g1']]);
  });
});

describe('the garage’s AI — only lines the rules do not know; its word kept for the name asked', () => {
  it('a known part (a wheel bearing, oil) or a cause is not asked about; an unknown name is, once', () => {
    const odd = line('TRAK ROD ASSY');
    const items = [line('WHEEL BEARING'), line('ENGINE OIL'), line('TIE ROD END'), odd, line('LABOUR CHARGES', { kind: 'labor' })];
    expect(followUnknown(items).map((i) => i.titleEn)).toEqual(['TRAK ROD ASSY']);
    const said = { ...odd, followAi: { name: 'TRAK ROD ASSY', needs: ['align' as const] } };
    expect(followUnknown([said])).toEqual([]);
    expect(lineNeeds(said)).toMatchObject({ align: true, ai: ['align'] });
    expect(wants(said)).toEqual([{ id: 'align', qty: 1, causes: ['TRAK ROD ASSY'], ai: true }]);
    // renamed since — the old word is not read
    expect(lineNeeds({ ...said, titleEn: 'ENGINE MOUNT' }).align).toBe(false);
  });
});

describe('a line taken off by hand — which service (not again on that job)', () => {
  it('the app’s own, or a service typed', () => {
    expect(followOfLine(line('X', { follow: { id: 'acGas', for: [], qty: 1, fils: 0 } }))).toBe('acGas');
    expect(followOfLine(line('WHEEL ALIGNMENT', { kind: 'labor' }))).toBe('align');
    expect(followOfLine(line('FRONT DISC SKIMMING', { kind: 'labor' }))).toBe('skim');
    expect(followOfLine(line('TIE ROD END'))).toBeUndefined();
  });
});

describe('its name and price', () => {
  it('the garage’s own name, without a side or a count; none — the rule’s', () => {
    const h = (titleEn: string) => ({ kind: 'labor', titleEn });
    expect(followTitle('skim', [h('DISC SKIMMING'), h('FRONT DISC SKIMMING'), h('DISC SKIMMING 2 PCS'), h('BRAKE DISC SKIMMING'), h('DISC SKIMMING')])).toBe('DISC SKIMMING');
    expect(followTitle('align', [h('ALIGNMENT'), h('ALIGNMENT'), h('WHEEL ALIGNMENT')])).toBe('ALIGNMENT');
    expect(followTitle('acGas', [])).toBe('AC GAS REFILL');
  });
  it('the owner’s fixed prices: 100 AED, 30 AED a disc; the gas — none (the history’s); his own over them', () => {
    expect(followFils('align')).toBe(10_000);
    expect(followFils('skim')).toBe(3_000);
    expect(followFils('acGas')).toBeUndefined();
    expect(followFils('align', { align: { fils: 12_000 } })).toBe(12_000);
    expect(followFils('acGas', { acGas: { fils: 15_000 } })).toBe(15_000);
  });
  it('the gas by the nearest car (as a service, v1.73)', () => {
    const jobs = new Map<string, HistJob>([
      ['a', { vehicleId: 'v1', customerId: 'c1', make: 'Toyota', model: 'Camry' }],
      ['b', { vehicleId: 'v2', customerId: 'c2', make: 'Nissan', model: 'Patrol' }],
    ]);
    const l = (orderId: string, titleEn: string, aed: number): HistLine => ({ orderId, kind: 'labor', titleEn, unitPriceFils: aed * 100, approvalState: 'approved', createdAt: '2026-12-01T08:00:00.000Z' });
    const ctx: PriceContext = { lang: 'en', orderId: 'now', vehicleId: 'v9', customerId: 'c9', make: 'Toyota', model: 'Camry' };
    expect(followHistPrice('acGas', [l('b', 'AC GAS REFILL', 250), l('a', 'AC GAS', 180)], jobs, ctx, '2026-12-14')).toMatchObject({ fils: 18_000, from: 'model', car: 'Camry' });
    expect(followHistPrice('acGas', [l('b', 'AC GAS REFILL', 250)], jobs, ctx, '2026-12-14')).toBeUndefined();
  });
});

/* v1.107 — the owner 22/12: «если в заказе позиции для overhaul engine — сразу чтобы приложение добавляло machine shop за 450». */
describe('the engine opened — the machine shop', () => {
  it('its insides and an overhaul said, in any words the garage uses', () => {
    for (const s of ['ENGINE OVERHAUL', 'OVERHAUL ENGINE', 'ENGINE OVERHAUL KIT', 'ENGINE GASKET KIT', 'FULL GASKET SET', 'PISTONS', 'PISTON RING 50', 'CONNECTING ROD BEARING 12PCS', 'CON ROD BEARING', 'MAIN BEARING', 'ENGINE VALVE SEALS', 'VALVE SEAL', 'VALVE GUIDE', 'HEAD GASKET', 'CYLINDER HEAD GASKET', 'ENGINE BEARINGS', 'капремонт двигателя', 'поршневые кольца', 'прокладка ГБЦ', 'коренные вкладыши'])
      expect(opensEngine(t(s)), s).toBe(true);
  });
  it('not what only sounds like it: a caliper’s piston, a valve cover’s gasket, a gearbox overhaul, a check, a used engine', () => {
    for (const s of ['BRAKE CALIPER PISTON', 'CALIPER PISTON KIT', 'VALVE COVER GASKET', 'CYLINDER HEAD COVER GASKET', 'COMPLETE GEAR OVERHAULING INCLUDING ALL CONSUMABLES', 'OVERHAUL FRONT DRUM BRAKES', 'ENGINE CHECK', 'USED ENGINE', 'ENGINE MOUNT', 'ENGINE OIL', 'CRANKSHAFT SENSOR', 'CRANKSHAFT SEAL', 'OIL PAN GASKET', 'WHEEL BEARING', 'FENDER LINER', 'EXHAUST MANIFOLD GASKET', 'GASKET KIT'])
      expect(opensEngine(t(s)), s).toBe(false);
  });
  it('once a job at 450, however many parts; not beside one typed by hand; the owner’s price', () => {
    expect(wants('ENGINE GASKET KIT', 'PISTON RING', 'PISTONS')).toEqual([{ id: 'machine', qty: 1, causes: ['ENGINE GASKET KIT', 'PISTON RING', 'PISTONS'], group: undefined }]);
    expect(followFils('machine')).toBe(45_000);
    expect(followFils('machine', { machine: { fils: 40_000 } })).toBe(40_000);
    const typed = scope([line('ENGINE GASKET KIT'), line('MACHINE SHOP', { kind: 'labor' })]);
    expect(followSteps(typed, followWants(typed))).toEqual([]);
  });
  it('a labour charge the manager named so brings it; one the app named by the parts does not', () => {
    expect(wants(line('LABOUR CHARGES: OVERHAUL ENGINE', { kind: 'labor', ownName: true })).map((w) => w.id)).toEqual(['machine']);
    expect(wants(line('LABOUR CHARGES: OVERHAUL ENGINE', { kind: 'labor' }))).toEqual([]);
  });
  it('a head planed is the machine shop, not the discs’ skimming', () => {
    expect(followOfLine(line('CYLINDER HEAD SKIMMING', { kind: 'labor' }))).toBe('machine');
    expect(followOfLine(line('MACHINE SHOP', { kind: 'labor' }))).toBe('machine');
    expect(followOfLine(line('DISC SKIMMING', { kind: 'labor' }))).toBe('skim');
    expect(followOfLine(line('DISC MACHINING', { kind: 'labor' }))).toBe('skim');
  });
});
