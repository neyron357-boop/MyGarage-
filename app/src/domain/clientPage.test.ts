import { describe, expect, it } from 'vitest';
import { buildClientPage, clientSafe, clientState, storyInput, type PageInput, type StoryAnswer, type VisitInput } from './clientPage';
import type { Customer, DamageMark, JobNote, Media, Order, OrderItem, Vehicle } from './types';

const car = { id: 'v1', plate: { emirate: 'DXB', code: 'A', number: '12345' }, plateSearch: 'A12345', make: 'Toyota', model: 'Camry', year: 2021, vin: 'JTNB11HK0J1234567', color: 'White', customerId: 'c1', createdAt: '2026-01-01T00:00:00Z' } as unknown as Vehicle;
const customer = { id: 'c1', name: 'Ahmed Ali', phone: '+971501234567', type: 'individual', docLanguage: 'en' } as unknown as Customer;
const order = (o: Partial<Order>): Order => ({ id: 'o1', number: 412, customerId: 'c1', vehicleId: 'v1', stage: 'closed', outcome: 'completed', complaint: 'Noise from the front brakes', docLanguage: 'en', createdAt: '2026-12-01T06:00:00Z', arrivedAt: '2026-12-01T06:00:00Z', closedAt: '2026-12-02T10:00:00Z', ...o }) as Order;
const line = (i: Partial<OrderItem>): OrderItem =>
  ({ id: i.id ?? 'i', orderId: 'o1', kind: 'part', block: 'A', qty: 1, unit: 'pcs', unitPriceFils: 45000, vatRateBp: 500, approvalState: 'approved', done: true, createdAt: '2026-12-01T07:00:00Z', ...i }) as OrderItem;
const media = (id: string, m: Partial<Media> = {}): Media => ({ id, ownerType: 'note', ownerId: 'n', slot: 'photo', kind: 'photo', mime: 'image/jpeg', size: 1, sha256: 'x', locked: false, createdAt: '2026-12-01T08:00:00Z', ...m }) as Media;
const note = (n: Partial<JobNote>): JobNote => ({ id: n.id ?? 'n', orderId: 'o1', kind: 'text', createdAt: '2026-12-01T08:00:00Z', ...n }) as JobNote;

function input(visit: Partial<VisitInput> = {}, more: Partial<PageInput> = {}): PageInput {
  const items = visit.items ?? [
    line({ id: 'pads', titleEn: 'FRONT BRAKE PADS', detail: 'Genuine', costPriceFils: 30000, supplierId: 's1', brand: 'BOSCH', partNumber: '04465-33471', mediaIds: ['m-line'] }),
    line({ id: 'draft', titleEn: 'WIPER BLADES', approvalState: 'draft', done: false }),
    line({ id: 'unsure', titleEn: 'CABIN FILTER', approvalState: 'draft', unconfirmed: true, done: false }),
    line({ id: 'no', titleEn: 'REAR DISCS', approvalState: 'declined', done: false }),
    line({ id: 'off', kind: 'discount', titleEn: 'Discount', approvalState: 'approved' }),
    line({ id: 'labour', kind: 'labor', titleEn: 'LABOR CHARGE: FRONT BRAKE PADS' }),
    line({ id: 'align', kind: 'labor', titleEn: 'WHEEL ALIGNMENT' }),
  ];
  const notes = visit.notes ?? [
    note({ id: 'n1', text: 'Pads down to 2 mm, supplier Ahmed gave 300 AED', createdAt: '2026-12-01T07:30:00Z' }),
    note({ id: 'n2', kind: 'photo', mediaId: 'm-note', createdAt: '2026-12-01T07:31:00Z' }),
    note({ id: 'n3', kind: 'video', mediaId: 'm-circle', round: true, seconds: 4, createdAt: '2026-12-01T07:32:00Z' }),
    note({ id: 'n4', kind: 'voice', mediaId: 'm-voice', createdAt: '2026-12-01T07:33:00Z' }),
    note({ id: 'n5', text: 'Shop: pads 120', said: { by: 'supplier', who: 'Parts LLC', msg: 'x' }, createdAt: '2026-12-01T07:34:00Z' }),
    note({ id: 'n6', kind: 'photo', mediaId: 'm-receipt', createdAt: '2026-12-01T07:35:00Z' }),
  ];
  const marks = visit.marks ?? [{ id: 'd1', inspectionId: 'in1', view: 'front', x: 0.5, y: 0.6, type: 'scratch', part: 'bumperFront', mediaId: 'm-mark', at: '2026-12-01T06:10:00Z' } as DamageMark];
  const all = [
    media('m-line', { ownerType: 'item' }),
    media('m-note'),
    media('m-circle', { kind: 'video', mime: 'video/mp4', poster: true }),
    media('m-voice', { kind: 'audio', mime: 'audio/mp4' }),
    media('m-receipt'),
    media('m-mark', { ownerType: 'inspection', slot: 'damage' }),
    media('m-front', { ownerType: 'inspection', slot: 'front', createdAt: '2026-12-01T06:05:00Z' }),
    media('m-mulkiya', { ownerType: 'inspection', slot: 'mulkiya' }),
    media('m-cover', { ownerType: 'vehicle', slot: 'cover', createdAt: '2026-11-01T00:00:00Z' }),
    media('m-vin', { ownerType: 'vehicle', slot: 'vin' }),
  ];
  return {
    lang: 'en',
    made: '2026-12-04T10:00:00Z',
    garage: { name: 'Test Garage', phone: '+97140000000' },
    customer,
    vehicle: car,
    carPhotos: [all.find((m) => m.id === 'm-cover')!, all.find((m) => m.id === 'm-vin')!],
    cover: 'm-cover',
    visits: [{ order: order({}), items, notes, marks, actPhotos: [all.find((m) => m.id === 'm-front')!, all.find((m) => m.id === 'm-mulkiya')!], km: 84500, ...visit }],
    media: new Map(all.map((m) => [m.id, m])),
    hidden: new Set(['m-receipt']),
    stories: new Map(),
    t: (k) => k,
    ...more,
  };
}

describe('the customer’s page of their car (v1.46)', () => {
  it('holds the lines the customer was told of — never a price, a cost, a supplier, a brand or a part number', () => {
    const { page } = buildClientPage(input());
    const v = page.visits[0];
    expect(v.lines.map((l) => l.name)).toEqual(['FRONT BRAKE PADS', 'WHEEL ALIGNMENT']);
    expect(v.lines[0]).toMatchObject({ detail: 'GENUINE', kind: 'part', state: 'done' });
    const json = JSON.stringify(page);
    for (const secret of ['45000', '30000', 'supplier', 'BOSCH', '04465', 'Parts LLC', '300 AED', 'Pads down', '+971501234567', 'unitPrice', 'cost']) expect(json).not.toContain(secret);
  });

  it('shows the car’s photos, the lines’, the points’, the check-in’s and the manager’s — not the VIN plate, the Mulkiya, a voice note or a hidden one', () => {
    const { page, media } = buildClientPage(input());
    expect(new Set(media)).toEqual(new Set(['m-line', 'm-note', 'm-circle', 'm-mark', 'm-front', 'm-cover']));
    expect(page.car.cover).toBe('m-cover');
    expect(page.media.find((m) => m.id === 'm-circle')).toMatchObject({ kind: 'video', round: true, visit: 'o1', poster: true, secs: 4 });
    expect(page.visits[0].lines[0].media).toEqual(['m-line']);
    expect(page.visits[0].marks[0]).toMatchObject({ n: 1, partWords: 'carPart.bumperFront', typeWords: 'damage.type.scratch', media: ['m-mark'] });
  });

  it('a cover that is the Mulkiya is never the page’s photo', () => {
    const { page } = buildClientPage(input({}, { cover: 'm-mulkiya', carPhotos: [] }));
    expect(page.car.cover).not.toBe('m-mulkiya');
    expect(page.media.some((m) => m.id === 'm-mulkiya')).toBe(false);
  });

  it('the AI’s words go on the lines and the photos — those that speak of money or suppliers never', () => {
    const story: StoryAnswer = {
      summary: 'We replaced the worn front brake pads and aligned the wheels.',
      lines: [
        { n: 1, text: 'New pads so the car stops safely.' },
        { n: 2, text: 'Cheaper than the dealer, cost 120 AED.' },
      ],
      media: [
        { n: 2, line: 1, caption: 'The old pads, worn down' },
        { n: 3, line: 0, caption: 'Supplier invoice' },
      ],
    };
    const { page } = buildClientPage(input({}, { stories: new Map([['o1', story]]) }));
    const v = page.visits[0];
    expect(v.summary).toBe(story.summary);
    expect(v.lines[0].text).toBe('New pads so the car stops safely.');
    expect(v.lines[1].text).toBeUndefined();
    expect(v.lines[0].media).toEqual(['m-line', 'm-note']);
    expect(page.media.find((m) => m.id === 'm-note')?.caption).toBe('The old pads, worn down');
    expect(page.media.find((m) => m.id === 'm-circle')?.caption).toBeUndefined();
    expect(v.media).toContain('m-circle');
  });

  it('tells the AI the lines and the manager’s own notes — not a supplier’s words, not a voice', () => {
    const s = storyInput(input().visits[0], 'en')!;
    expect(s.lines.map((l) => l.name)).toEqual(['FRONT BRAKE PADS', 'WHEEL ALIGNMENT']);
    expect(s.notes.map((n) => n.kind)).toEqual(['text', 'photo', 'video', 'photo']);
    expect(JSON.stringify(s)).not.toContain('Parts LLC');
    expect(JSON.stringify(s)).not.toContain('30000');
  });

  it('the visit’s state in the customer’s words', () => {
    expect(clientState(order({ stage: 'booked' }), [])).toBe('booked');
    expect(clientState(order({ stage: 'diagnostics' }), [])).toBe('in');
    expect(clientState(order({ stage: 'awaiting_approval' }), [line({ approvalState: 'pending', done: false })])).toBe('wait');
    // v1.52: the stage «ждём запчасти» alone is not said — only the manager's «Стоит · Деталь едет».
    expect(clientState(order({ stage: 'awaiting_parts' }), [line({ done: false })])).toBe('work');
    expect(clientState(order({ stage: 'awaiting_parts', hold: { reason: 'part', at: '2026-12-01T09:00:00Z', on: 'work' } }), [line({ done: false })])).toBe('parts');
    expect(clientState(order({ stage: 'in_progress' }), [line({ done: false })])).toBe('work');
    expect(clientState(order({ stage: 'ready' }), [])).toBe('ready');
    expect(clientState(order({ stage: 'delivered' }), [])).toBe('done');
  });

  it('the assistant’s facts are the page’s — no money in them', () => {
    const { page } = buildClientPage(input());
    expect(page.brief).toContain('Toyota Camry 2021');
    expect(page.brief).toContain('FRONT BRAKE PADS (GENUINE) — done');
    expect(page.brief).toContain('84500 km');
    expect(page.brief).not.toMatch(/AED|45000|30000|supplier|BOSCH/i);
  });

  it('v1.46.2: what happened, minute by minute — the steps, the parts, a line done, the photos; never a line not told', () => {
    const events = [
      { id: 'e1', orderId: 'o1', at: '2026-12-01T06:20:00Z', type: 'stage', payload: { from: 'intake', to: 'diagnostics' } },
      { id: 'e2', orderId: 'o1', at: '2026-12-01T07:40:00Z', type: 'procurement', payload: { itemId: 'pads', status: 'ordered' } },
      { id: 'e3', orderId: 'o1', at: '2026-12-01T09:00:00Z', type: 'procurement', payload: { itemId: 'pads', status: 'received' } },
      { id: 'e4', orderId: 'o1', at: '2026-12-01T09:10:00Z', type: 'stage', payload: { from: 'awaiting_parts', to: 'in_progress' } },
      { id: 'e5', orderId: 'o1', at: '2026-12-01T10:00:00Z', type: 'done', payload: { itemId: 'pads' } },
      { id: 'e6', orderId: 'o1', at: '2026-12-01T10:05:00Z', type: 'done', payload: { itemId: 'draft' } },
      { id: 'e7', orderId: 'o1', at: '2026-12-01T11:00:00Z', type: 'stage', payload: { from: 'in_progress', to: 'ready' } },
      { id: 'e8', orderId: 'o1', at: '2026-12-01T11:30:00Z', type: 'stage', payload: { from: 'ready', to: 'in_progress', backward: true } },
    ] as never[];
    const { page } = buildClientPage(input({ events, versions: [{ sentAt: '2026-12-01T07:00:00Z' }], decisions: [{ decision: 'approve', decidedAt: '2026-12-01T07:20:00Z' }, { decision: 'approve', decidedAt: '2026-12-01T07:21:00Z' }] }));
    const kinds = page.visits[0].events.map((e) => e.kind + (e.n ? `:${e.n}` : '') + (e.name ? `=${e.name}` : ''));
    // v1.52.1 (С4): no «запчасти заказаны / получены» — the garage does not keep them.
    expect(kinds).toEqual(['in', 'photos:1', 'marks:1', 'check', 'quote', 'agreed:2', 'media:1', 'circle:1', 'work', 'done=FRONT BRAKE PADS', 'ready']);
    expect(JSON.stringify(page.visits[0].events)).not.toContain('WIPER');
  });

  it('v1.46.2: the report of a visit — the checks (the test drive with its km), the team, the rating; no warranty (v1.46.4)', () => {
    const o = order({ deliveredAt: '2026-12-02T10:00:00Z', stage: 'delivered', qcChecks: { test_drive: true, no_leaks: true, washed: false }, testDriveStartKm: 84500, testDriveEndKm: 84506 });
    const notes = [note({ id: 'rate:o1', text: '★★★★★', rating: { stars: 5, text: 'Great' } })];
    const { page } = buildClientPage(input({ order: o, notes, team: [{ name: 'Ali', role: 'Mechanic' }] }, { t: (k) => (k.startsWith('qc.') ? k.slice(3).toUpperCase() : k) }));
    const v = page.visits[0];
    expect(v.checks).toEqual(['TEST_DRIVE · 6 km', 'NO_LEAKS']);
    expect(v.testKm).toBeUndefined();
    // The owner (v1.46.4): «убрать гарантии на работы» — not on the page, not told to the assistant.
    expect(JSON.stringify(page)).not.toMatch(/warrant/i);
    expect(v.team).toEqual([{ name: 'Ali', role: 'Mechanic' }]);
    expect(v.rating).toBe(5);
    // The rating is the customer's word, not the manager's: never told to the AI.
    expect(storyInput({ ...input({ order: o, notes }).visits[0] }, 'en')?.notes ?? []).toEqual([]);
  });

  it('keeps the AI’s safe words only', () => {
    expect(clientSafe('Replaced the pads')).toBe('Replaced the pads');
    for (const s of ['Price 450', 'cost us 30', 'Поставщик дал', 'оплата наличными', '120 AED', 'AED 90']) expect(clientSafe(s)).toBeUndefined();
  });
});
