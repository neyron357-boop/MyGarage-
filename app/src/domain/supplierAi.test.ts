import { describe, expect, it } from 'vitest';
import { AI_RULES_TOP, aiCanWeigh, aiCarLine, aiLine, aiShortlist, partKinds, REGULAR_BUYS, withAiPicks, type AiPicks } from './supplierAi';
import { knowOf, rankForJob, supplierUse, withSaidNo, type BoughtLine, type Ranked } from './supplierRank';
import type { Supplier } from './types';

const NOW = '2026-12-04T08:00:00.000Z';
const sup = (id: string, extra: Partial<Supplier> = {}): Supplier => ({ id, name: id, phone: '+971500000000', createdAt: '2026-01-01T00:00:00.000Z', ...extra });
const line = (supplierId: string, orderId: string, title: string, make = 'Toyota', model?: string): BoughtLine => ({ supplierId, orderId, title, name: title, make, model, at: '2026-11-01T08:00:00.000Z' });
const picks = (...list: [string, number, string][]): AiPicks => new Map(list.map(([id, fit, why], n) => [id, { fit, why, n }]));
const ids = (r: Ranked[]) => r.map((x) => x.supplier.id);

const job = { make: 'Toyota', model: 'Corolla', parts: [{ name: 'RADIATOR', title: 'RADIATOR' }], onJob: new Set<string>() };

describe('the AI picks the suppliers of a request (v1.47)', () => {
  it('its picks first, in its order; the rest as the rules put them', () => {
    const history = [line('main', 'o1', 'RADIATOR', 'Toyota', 'Corolla')];
    const list = [sup('main'), sup('rad', { name: 'SHARJAH RADIATORS LLC' }), sup('general', { name: 'AL NOOR AUTO SPARE PARTS' }), sup('lexus', { makes: ['Lexus'] })];
    const ranked = rankForJob(list, supplierUse(history), history, job, NOW);
    expect(ids(ranked)[0]).toBe('main');
    const r = withAiPicks(ranked, picks(['rad', 0.92, 'радиаторы'], ['main', 0.9, 'продавал этот радиатор']));
    expect(ids(r).slice(0, 2)).toEqual(['rad', 'main']);
    expect(r[0].why[0]).toEqual({ kind: 'ai', words: 'радиаторы', fit: 0.92 });
    // the others keep the rules' order, no AI reason
    expect(ids(r).slice(2)).toEqual(ids(ranked).filter((id) => id !== 'rad' && id !== 'main'));
    expect(r.slice(2).every((x) => !x.why.some((w) => w.kind === 'ai'))).toBe(true);
  });

  it('a pick it is not sure of (below 0.4) is not taken; nothing picked — the rules’ list as it was', () => {
    const ranked = rankForJob([sup('a'), sup('b', { reliability: 5 })], supplierUse([]), [], job, NOW);
    expect(withAiPicks(ranked, picks(['a', 0.3, 'может быть']))).toBe(ranked);
    expect(withAiPicks(ranked, undefined)).toBe(ranked);
    expect(ids(withAiPicks(ranked, picks(['a', 0.3, 'x'], ['b', 0.5, 'y'])))).toEqual(['b', 'a']);
  });

  it('never raised: «Не отвечает», «нет в наличии» lately, a shop of other countries only', () => {
    const list = [sup('silent', { mark: 'silent' }), sup('korean', { name: 'KOREAN AUTO PARTS' }), sup('saidNo'), sup('plain')];
    let ranked = rankForJob(list, supplierUse([]), [], job, NOW);
    ranked = withSaidNo(ranked, new Map([['saidNo', { part: 'RADIATOR', at: '2026-12-03T08:00:00.000Z' }]]));
    expect(ranked.filter((r) => !aiCanWeigh(r)).map((r) => r.supplier.id).sort()).toEqual(['korean', 'saidNo', 'silent']);
    const r = withAiPicks(ranked, picks(['silent', 1, 'x'], ['korean', 1, 'x'], ['saidNo', 1, 'x'], ['plain', 0.6, 'y']));
    expect(ids(r)[0]).toBe('plain');
    expect(ids(r).at(-1)).toBe('silent');
    expect(r.filter((x) => x.why.some((w) => w.kind === 'ai')).map((x) => x.supplier.id)).toEqual(['plain']);
  });

  it('the short list: the rules’ best, then those whose own words speak of this car or these parts — none it may not weigh', () => {
    const many = Array.from({ length: AI_RULES_TOP + 10 }, (_, k) => sup(`s${k}`, { reliability: 5 }));
    const list = [...many, sup('rad', { name: 'CITY RADIATOR WORKSHOP' }), sup('toy', { name: 'GULF TOYOTA PARTS' }), sup('body', { name: 'BUMPER CENTER' }), sup('off', { mark: 'off', name: 'TOYOTA RADIATOR' })];
    const ranked = rankForJob(list, supplierUse([]), [], job, NOW);
    const short = aiShortlist(ranked, { make: 'Toyota', model: 'Corolla', parts: ['RADIATOR'] });
    const got = ids(short);
    expect(got).toContain('rad');
    expect(got).toContain('toy');
    expect(got).not.toContain('body');
    expect(got).not.toContain('off');
    expect(got.length).toBeLessThanOrEqual(AI_RULES_TOP + 20);
    // «MG» as a word, not inside another
    const mg = rankForJob([...many, sup('smg', { name: 'SMG TRADING' }), sup('mg', { name: 'MG PARTS' })], supplierUse([]), [], { ...job, make: 'MG', model: 'ZS' }, NOW);
    const s2 = ids(aiShortlist(mg, { make: 'MG', parts: ['HEADLIGHT'] }));
    expect(s2).toContain('mg');
    expect(s2).not.toContain('smg');
  });

  it('a supplier told in one line of facts, the strongest first (v1.47.2, chosen on the garage’s real requests): its mark, what it sold for this car, its WhatsApp, then makes, countries, what it sells', () => {
    const history = [line('a', 'o1', 'RADIATOR', 'Toyota', 'Corolla'), line('a', 'o2', 'CONDENSER', 'Toyota')];
    const know = new Map([
      [
        'a',
        knowOf({ turns: [{ t: Date.parse(NOW) - 5 * 86_400_000, r: 12, p: 1, mk: ['Toyota'] }, { t: Date.parse(NOW) - 4 * 86_400_000, r: 20, na: 1, mk: ['Toyota'] }] } as never, NOW, ['Toyota', 'Lexus'])!,
      ],
    ]);
    const ranked = rankForJob([sup('a', { name: 'AL "NOOR" RADIATORS', mark: 'good', condition: 'both' })], supplierUse(history), history, job, NOW, know);
    const text = aiLine(ranked[0], { make: 'Toyota' });
    expect(text).toMatch(/^"AL 'NOOR' RADIATORS"/);
    expect(text).toContain('marked good by the manager');
    expect(text).toContain('sold this part (RADIATOR) for this very car model');
    // a regular only from ten purchases or eight requests priced
    expect(text).not.toContain('REGULAR');
    expect(text).toContain('makes: Toyota, Lexus');
    expect(text).toContain('parts of Japanese cars');
    expect(text).toContain('sells: ac & cooling');
    expect(text).toContain('new and used parts');
    expect(text).toContain('bought from it 2 times (2 for this make)');
    expect(text).toMatch(/WhatsApp: answered 2 of 2 requests, 1 with a price, in ~\d+ min, often says "not available"/);
    // what it sold and how it answers — before its makes and what it sells
    expect(text.indexOf('sold this part')).toBeLessThan(text.indexOf('makes:'));
    expect(text.indexOf('WhatsApp:')).toBeLessThan(text.indexOf('makes:'));
    expect(aiCarLine({ make: 'toyota', model: 'Corolla', year: 2019 })).toBe('2019 Toyota Corolla (a Japanese car)');
    expect(aiCarLine({})).toBe('');
    expect(partKinds(['FRONT BUMPER', 'RADIATOR'])).toEqual(['body', 'ac']);
  });

  it('v1.47.2: a regular of the garage said first; a different part of the same kind said so; often silent said', () => {
    const many = Array.from({ length: REGULAR_BUYS }, (_, k) => line('reg', `o${k}`, 'ENGINE MOUNT', 'Nissan'));
    const quietKnow = knowOf({ turns: [0, 1, 2, 3].map((d) => ({ t: Date.parse(NOW) - (10 + d) * 86_400_000 })) } as never, NOW)!;
    const ranked = rankForJob([sup('reg', { name: 'GULF AUTO PARTS' }), sup('quiet')], supplierUse(many), many, { ...job, parts: [{ name: 'FRONT SHOCK MOUNT', title: 'FRONT SHOCK MOUNT' }] }, NOW, new Map([['quiet', quietKnow]]));
    const reg = aiLine(ranked.find((r) => r.supplier.id === 'reg')!, { make: 'Toyota' });
    expect(reg).toMatch(/^"GULF AUTO PARTS" · REGULAR supplier of the garage · /);
    expect(reg).toContain('the garage bought from it 10 times');
    expect(reg).not.toContain('for this make)');
    const quiet = aiLine(ranked.find((r) => r.supplier.id === 'quiet')!, { make: 'Toyota' });
    expect(quiet).toContain('WhatsApp: answered 0 of 4 requests, 0 with a price, often silent');
  });
});
