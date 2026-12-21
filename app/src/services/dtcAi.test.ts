import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { codesOf, dtcAiOf } from '../domain/dtcAi';
import type { ScanDiag } from '../domain/types';
import { setAiTransport } from './ai';
import { explainDiag, forgetDtcMemory, knownExplains, rowKey } from './dtcAi';

/*
 * v1.104 (the owner: «использовать ИИ мастерской для расшифровки кодов и понятное описания каждой ошибки, но только те которых
 * открываю»): the codes of an opened session explained — one question for the codes this device does not know, each code kept by
 * its make, code and the scanner's words; what the app takes of an answer. Every car and code made up.
 */

const diag = (p: Partial<ScanDiag> = {}): ScanDiag => ({
  id: 'sd_1',
  key: 'sn:1:1',
  hash: 'c'.repeat(64),
  vid: 1,
  sn: '1',
  startedRaw: 'today',
  startedAt: '2026-12-20T08:00:00.000Z',
  receivedAt: '2026-12-20T08:01:00.000Z',
  firstReceivedAt: '2026-12-20T08:01:00.000Z',
  vin: 'JN1AB0000AB000001',
  vehicle: { make: 'NISSAN', model: 'ALTIMA sedan', year: '2010', mileage: '120500' },
  vinInfo: null,
  systems: [
    { id: 1, name: 'Engine', nameId: 'ECM' },
    { id: 2, name: 'Body', nameId: 'BCM' },
  ],
  dtcs: [
    { id: 1, systemId: 1, code: 'P0300', description: 'Random misfire', status: 'CRNT' },
    { id: 2, systemId: 2, code: 'B26E9-00', description: 'Lock fault', status: 'PAST' },
    { id: 3, systemId: 1, code: 'P0300', description: 'Random misfire', status: 'PAST' },
    { id: 4, systemId: 9, code: 'U1000', description: 'CAN comm', status: 'CRNT', unknownSystem: true },
  ],
  ...p,
});

const asked: { path: string; body: Record<string, unknown> }[] = [];
const kept = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });

beforeEach(() => {
  forgetDtcMemory();
  asked.length = 0;
  setAiTransport(async (path, body) => {
    asked.push({ path, body: body as Record<string, unknown> });
    const codes = (body as { codes: { code: string; text: string }[] }).codes;
    return {
      codes: codes.map((c) => ({ code: c.code, text: c.text, title: `Смысл ${c.code}`, meaning: 'Что значит.', causes: ['Одна', ''], check: 'Проверить.', severity: c.code === 'P0300' ? 'high' : 'low', sure: 0.9 })),
      left: 0,
    };
  });
});
afterEach(() => setAiTransport(undefined));

describe('v1.104: the codes of an opened session explained', () => {
  it('each code once, with its unit; the code a system the scanner did not name — without one', () => {
    expect(codesOf(diag())).toEqual([
      { code: 'P0300', text: 'Random misfire', unit: 'Engine' },
      { code: 'B26E9-00', text: 'Lock fault', unit: 'Body' },
      { code: 'U1000', text: 'CAN comm', unit: '' },
    ]);
  });

  it('an answer taken only with a code and a title; its numbers kept in bounds', () => {
    expect(dtcAiOf({ code: 'p0300', title: '' })).toBeUndefined();
    expect(dtcAiOf({ code: 'P0300', title: '  Пропуски  зажигания ', severity: 'weird', sure: 7, causes: ['a', 2, '', 'b', 'c', 'd', 'e'] })).toEqual({
      code: 'P0300',
      title: 'Пропуски зажигания',
      meaning: '',
      causes: ['a', 'b', 'c', 'd'],
      check: '',
      severity: 'medium',
      sure: 1,
    });
  });

  it('one question for what this device does not know; the same codes again — none; a code on another make — asked', async () => {
    const d = diag();
    const r = await explainDiag(d, 'ru');
    expect(asked).toHaveLength(1);
    expect(asked[0].path).toBe('dtc');
    expect(asked[0].body).toMatchObject({ make: 'Nissan', model: 'Altima', year: '2010', lang: 'ru' });
    expect((asked[0].body.codes as unknown[]).length).toBe(3);
    expect(r.got.get(rowKey('P0300', 'Random misfire'))?.severity).toBe('high');
    expect(r.got.get(rowKey('B26E9-00', 'Lock fault'))?.title).toBe('Смысл B26E9-00');
    // the next session of the same car: known at once, no question
    expect(knownExplains(diag({ id: 'sd_2' }), 'ru').size).toBe(3);
    await explainDiag(diag({ id: 'sd_2' }), 'ru');
    expect(asked).toHaveLength(1);
    // a Toyota with the same code — asked (a code means its make's thing); another language — asked
    await explainDiag(diag({ id: 'sd_3', vehicle: { make: 'TOYOTA', model: 'CAMRY' }, dtcs: [d.dtcs[0]] }), 'ru');
    await explainDiag(diag({ id: 'sd_4', dtcs: [d.dtcs[0]] }), 'en');
    expect(asked).toHaveLength(3);
    // kept on the device: a new start knows them
    expect(localStorage.getItem('mygarage.dtcAi.v1')).toContain('B26E9-00');
  });

  it('a session without codes asks nothing; no AI — nothing asked, nothing breaks', async () => {
    await explainDiag(diag({ dtcs: [] }), 'ru');
    expect(asked).toHaveLength(0);
    setAiTransport(undefined);
    const r = await explainDiag(diag({ id: 'sd_9' }), 'ru');
    expect(r.got.size).toBe(0);
  });
});
