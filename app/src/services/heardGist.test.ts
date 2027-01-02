import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const translate = vi.fn();
const queue = vi.fn();
vi.mock('./ai', () => ({ aiOn: () => true, aiTranslate: (...a: unknown[]) => translate(...a) }));
vi.mock('./waOutbox', () => ({ queueWa: (...a: unknown[]) => queue(...a) }));
const { db } = await import('../db/db');
const { gistIn, gistOf } = await import('../domain/heardGist');
const { gistFor, sendWords } = await import('./heardGist');

const at = '2027-01-02T08:00:00.000Z';
const note = async (id: string, heardText: object) => {
  await db.notes.put({ id, orderId: 'o', kind: 'voice', heard: true, createdAt: at, heardText: { at, ...heardText } } as never);
  return (await db.notes.get(id))!;
};
beforeEach(async () => {
  await db.notes.clear();
  translate.mockReset();
  queue.mockReset();
});

describe('v1.169 (№12) — the point of a recorded talk, in the language asked for', () => {
  it('the point, not the talk; a short talk — its words in the language at hand', () => {
    expect(gistOf({ at, brief: 'Заменить масло', text: 'ну короче масло надо' })).toBe('Заменить масло');
    expect(gistIn({ at, brief: 'Заменить масло', text: 'x' }, 'ru')).toBe('Заменить масло');
    expect(gistIn({ at, brief: 'Заменить масло', text: 'change the oil' }, 'en')).toBeUndefined();
    expect(gistIn({ at, text: 'change the oil', translated: 'замените масло' }, 'en')).toBe('change the oil');
    expect(gistIn({ at }, 'en')).toBeUndefined();
  });
  it('translated once and kept; the talk’s point changed — asked anew', async () => {
    translate.mockResolvedValue({ text: 'Change the oil' });
    const n = await note('a', { brief: 'Заменить масло' });
    expect(await gistFor(n, 'en')).toBe('Change the oil');
    const kept = (await db.notes.get('a'))!;
    expect(kept.heardText!.brief).toBe('Заменить масло');
    expect(await gistFor(kept, 'en')).toBe('Change the oil');
    expect(translate).toHaveBeenCalledTimes(1);
    expect(gistIn({ ...kept.heardText!, brief: 'Заменить фильтр' }, 'en')).toBeUndefined();
  });
  it('an answer still in Russian is no translation; by itself it is not asked again at once', async () => {
    translate.mockResolvedValue({ text: 'Заменить масло' });
    const n = await note('b', { brief: 'Заменить масло' });
    expect(await gistFor(n, 'en', true)).toBeUndefined();
    expect(await gistFor(n, 'en', true)).toBeUndefined();
    expect(translate).toHaveBeenCalledTimes(1);
    expect((await db.notes.get('b'))!.heardText!.other).toBeUndefined();
  });
  it('sent as words only — no recording; not taken — said', async () => {
    queue.mockResolvedValueOnce([{ state: 'queued' }]).mockResolvedValueOnce([{ state: 'none' }]);
    await sendWords(' Change the oil ', { chat: '971500000001@c.us', name: 'Ali' });
    expect(queue.mock.calls[0][0][0]).toMatchObject({ chat: '971500000001@c.us', parts: [{ text: 'Change the oil' }] });
    await expect(sendWords('x', { chat: '971500000001@c.us' })).rejects.toThrow();
    await expect(sendWords('  ', { chat: '971500000001@c.us' })).rejects.toThrow();
  });
});
