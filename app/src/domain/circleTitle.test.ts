import { describe, expect, it } from 'vitest';
import { buildClientPage, storyInput, type PageInput, type StoryAnswer } from './clientPage';
import { circleTitle, cleanTitle, fitsPage, nextUntitled, titleLines, untitledCircles } from './circleTitle';
import type { JobNote, Media, Order, OrderItem, Vehicle } from './types';

/*
 * v1.59 — a round video's title (the owner: «слева видео кружочки, а справа заголовок работы… быстро снимал, а заголовки потом
 * добавлял»). Everything made up.
 */

const line = (i: Partial<OrderItem>): OrderItem =>
  ({ id: i.id ?? 'i', orderId: 'o1', kind: 'part', block: 'A', qty: 1, unit: 'pcs', unitPriceFils: 45000, vatRateBp: 500, approvalState: 'approved', done: false, createdAt: '2026-12-01T07:00:00Z', ...i }) as OrderItem;
const circle = (id: string, at: string, n: Partial<JobNote> = {}): JobNote => ({ id, orderId: 'o1', kind: 'video', mediaId: `m-${id}`, round: true, seconds: 12, createdAt: at, ...n }) as JobNote;

const items = [
  line({ id: 'pads', titleEn: 'FRONT BRAKE PADS', titleRu: 'КОЛОДКИ ПЕРЕДНИЕ', position: 2 }),
  line({ id: 'oil', titleEn: 'ENGINE OIL', position: 1 }),
  line({ id: 'off', kind: 'discount', titleEn: 'Discount' }),
  line({ id: 'labour', kind: 'labor', titleEn: 'LABOR CHARGE: FRONT BRAKE PADS' }),
  line({ id: 'no', titleEn: 'REAR DISCS', approvalState: 'declined' }),
  line({ id: 'draft', titleEn: 'WIPER BLADES', approvalState: 'draft' }),
];

describe('a round video’s title — in the notes', () => {
  it('may be a line of the job: the work and the parts, in their order — not a discount, the labour charge, a line declined', () => {
    expect(titleLines(items).map((i) => i.id)).toEqual(['oil', 'pads', 'draft']);
  });

  it('reads as its line is named now (in the language asked), else as the words kept', () => {
    expect(circleTitle({ titleLine: 'pads', title: 'OLD NAME' }, items, 'en')).toBe('FRONT BRAKE PADS');
    expect(circleTitle({ titleLine: 'pads' }, items, 'ru')).toBe('КОЛОДКИ ПЕРЕДНИЕ');
    expect(circleTitle({ titleLine: 'gone', title: 'FRONT BRAKE PADS' }, items, 'en')).toBe('FRONT BRAKE PADS');
    expect(circleTitle({ title: '  Тормоза   спереди ' }, items, 'en')).toBe('Тормоза   спереди');
    expect(circleTitle({}, items, 'en')).toBeUndefined();
    expect(cleanTitle('  Brake   pads\nchanged  ')).toBe('Brake pads changed');
    expect(cleanTitle('x'.repeat(120))).toHaveLength(80);
  });

  it('recorded first, titled later: one after another, the next after the one just titled, then those before', () => {
    const notes = [
      circle('c3', '2026-12-01T09:00:00Z'),
      circle('c1', '2026-12-01T07:00:00Z'),
      circle('c2', '2026-12-01T08:00:00Z', { title: 'ENGINE OIL', titleLine: 'oil' }),
      circle('c4', '2026-12-01T10:00:00Z'),
      { id: 't', orderId: 'o1', kind: 'text', text: 'hello', createdAt: '2026-12-01T09:30:00Z' } as JobNote,
    ];
    expect(untitledCircles(notes).map((n) => n.id)).toEqual(['c1', 'c3', 'c4']);
    expect(nextUntitled(notes, 'c3')?.id).toBe('c4');
    expect(nextUntitled(notes, 'c4')?.id).toBe('c1');
    expect(nextUntitled(notes, 'c1', new Set(['c3']))?.id).toBe('c4');
    expect(nextUntitled(notes, 'c1', new Set(['c3', 'c4']))).toBeUndefined();
  });

  it('words in Cyrillic letters do not go on a page that is not Russian as they are', () => {
    expect(fitsPage('Замена колодок', 'en')).toBe(false);
    expect(fitsPage('Замена колодок', 'ru')).toBe(true);
    expect(fitsPage('Brake pads replaced', 'en')).toBe(true);
  });
});

describe('a round video’s title — on the customer’s page', () => {
  const car = { id: 'v1', plate: { emirate: 'DXB', code: 'A', number: '12345' }, make: 'Toyota', model: 'Camry', customerId: 'c1', createdAt: '2026-01-01T00:00:00Z' } as unknown as Vehicle;
  const order = { id: 'o1', number: 412, customerId: 'c1', vehicleId: 'v1', stage: 'in_progress', docLanguage: 'en', createdAt: '2026-12-01T06:00:00Z', arrivedAt: '2026-12-01T06:00:00Z' } as Order;
  const media = (id: string): Media => ({ id, ownerType: 'note', ownerId: 'n', slot: 'video', kind: 'video', mime: 'video/mp4', size: 1, sha256: 'x', locked: false, poster: true, createdAt: '2026-12-01T08:00:00Z' }) as Media;
  const notes = [
    circle('c1', '2026-12-01T07:00:00Z', { title: 'FRONT BRAKE PADS', titleLine: 'pads' }),
    circle('c2', '2026-12-01T08:00:00Z', { title: 'Замена масла' }),
    circle('c3', '2026-12-01T09:00:00Z', { title: 'Old pads, worn to the metal' }),
    circle('c4', '2026-12-01T10:00:00Z', { title: 'Pads 300 AED from the supplier' }),
    circle('c5', '2026-12-01T11:00:00Z'),
  ];
  const input = (lang: 'en' | 'ru', stories = new Map<string, StoryAnswer | undefined>()): PageInput => ({
    lang,
    made: '2026-12-04T10:00:00Z',
    garage: { name: 'Test Garage' },
    vehicle: car,
    carPhotos: [],
    visits: [{ order, items, notes, marks: [], actPhotos: [] }],
    media: new Map(notes.map((n) => [n.mediaId!, media(n.mediaId!)])),
    hidden: new Set(),
    stories,
    t: (k) => k,
  });
  const titleOf = (page: ReturnType<typeof buildClientPage>['page'], id: string) => page.media.find((m) => m.id === `m-${id}`);

  it('a line picked — its name as the page names it, and the circle is that line’s', () => {
    const { page } = buildClientPage(input('en'));
    expect(titleOf(page, 'c1')?.title).toBe('FRONT BRAKE PADS');
    expect(page.visits[0].lines.find((l) => l.name === 'FRONT BRAKE PADS')?.media).toContain('m-c1');
    const ru = buildClientPage(input('ru')).page;
    expect(titleOf(ru, 'c1')?.title).toBe('КОЛОДКИ ПЕРЕДНИЕ');
  });

  it('words typed — as they are when they fit the page; in Russian on an English page — the AI’s words of them; money — never', () => {
    const story: StoryAnswer = { summary: 'Brakes and oil.', lines: [], media: [{ n: 2, line: 0, caption: 'Changing the engine oil' }] };
    const { page } = buildClientPage(input('en', new Map([['o1', story]])));
    expect(titleOf(page, 'c2')?.title).toBeUndefined();
    expect(titleOf(page, 'c2')?.caption).toBe('Changing the engine oil');
    expect(titleOf(page, 'c3')?.title).toBe('Old pads, worn to the metal');
    expect(titleOf(page, 'c4')?.title).toBeUndefined();
    expect(JSON.stringify(page)).not.toContain('300 AED');
    expect(titleOf(page, 'c5')?.title).toBeUndefined();
    expect(titleOf(buildClientPage(input('ru')).page, 'c2')?.title).toBe('Замена масла');
  });

  it('the AI is told each circle’s title (it says it in the page’s language)', () => {
    const s = storyInput({ order, items, notes, marks: [], actPhotos: [] }, 'en');
    expect(s?.notes.map((n) => n.text)).toEqual(['FRONT BRAKE PADS', 'Замена масла', 'Old pads, worn to the metal', 'Pads 300 AED from the supplier', '']);
  });
});
