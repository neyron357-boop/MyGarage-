import { describe, expect, it } from 'vitest';
import { diagInput, diagSummaryOf, inputHash, mileageWords, noPartNumbers, partPercent, wordsOver } from './diagSummary';
import { mileageOf } from './scanDiag';
import type { ScanDiag } from './types';

/*
 * v1.105 — the AI Diagnostic Summary: what the AI is asked (the car, the VIN, the mileage or «unknown», every code with its status as
 * LAUNCH wrote it, the comparison) and what the app takes of its answer. Made-up sessions and answers only.
 */

const diag = (p: Partial<ScanDiag> = {}): ScanDiag => ({
  id: 'd2',
  key: 'sn:2:t',
  hash: 'c'.repeat(64),
  vid: 2,
  startedAt: '2026-12-20T08:03:04-08:00',
  receivedAt: '2026-12-20T16:04:00.000Z',
  vin: 'JN1AB0000AB000777',
  vehicle: { make: 'NISSAN', model: 'ALTIMA sedan', year: '2014', mileage: '16777215' },
  vinInfo: null,
  systems: [{ id: 1, nameId: 'bcm', name: 'BCM' }, { id: 2, nameId: 'ecm', name: 'ECM' }],
  dtcs: [
    { id: 1, systemId: 1, code: 'B26E9-00', description: 'Lock Fault', status: 'CRNT' },
    { id: 2, systemId: 2, code: 'P2101', description: 'ETC Fnctn', status: '0' },
    { id: 3, systemId: 2, code: 'P2101', description: 'ETC Fnctn', status: '' },
  ],
  ...p,
});

const before = diag({
  id: 'd1',
  vid: 1,
  startedAt: '2026-12-20T07:22:38-08:00',
  dtcs: [
    { id: 1, systemId: 1, code: 'B26E9-00', description: 'Lock Fault', status: 'CRNT' },
    { id: 2, systemId: 2, code: 'P2101', description: 'ETC Fnctn', status: '0' },
    { id: 3, systemId: 1, code: 'B2562-00', description: 'Low Voltage', status: 'PAST' },
  ],
});

describe('v1.105: what the AI is asked', () => {
  it('the car, the VIN, an unreadable mileage as «unknown», each code once with its status as written and the comparison', () => {
    const x = diagInput(diag(), [before, diag()], 'unknown');
    expect(x.car).toBe('2014 Nissan Altima');
    expect(x.vin).toBe('JN1AB0000AB000777');
    expect(x.mileage).toBe('unknown');
    expect(x.codes.map((c) => [c.key, c.code, c.unit, c.status, c.state, c.seenBefore])).toEqual([
      ['c1', 'B26E9-00', 'BCM', 'CRNT', 'active', 1],
      ['c2', 'P2101', 'ECM', '0', 'unknown', 1],
    ]);
    expect(x.comparison).toMatchObject({ persistent: ['c1', 'c2'], new: [], notDetectedAgain: [{ code: 'B2562-00', unit: 'BCM' }], unitsNotChecked: [] });
    expect(x.history).toHaveLength(1);
    // the first scan of a car — no comparison; no VIN — «unknown» and none
    expect(diagInput(before, [before, diag()], 'unknown').comparison).toBeNull();
    expect(diagInput(diag({ vin: null }), [before], 'unknown')).toMatchObject({ vin: 'unknown', comparison: null, history: [] });
    // the same session — the same input (the device's and the server's keys)
    expect(inputHash(diagInput(diag(), [before], 'unknown'))).toBe(inputHash(diagInput(diag(), [diag(), before], 'unknown')));
    expect(inputHash(diagInput(diag(), [before], 'km'))).toBe(inputHash(diagInput(diag(), [before], 'km')));
  });

  it('the mileage with its unit or unknown — never a number the scanner did not read', () => {
    expect(mileageWords(mileageOf('402954', 'km'))).toBe('402954 km');
    expect(mileageWords(mileageOf('402954', 'unknown'))).toBe('402954 (unit unknown)');
    expect(mileageWords(mileageOf('0', 'km'))).toBe('unknown');
    expect(mileageWords(mileageOf('16777215', 'mi'))).toBe('unknown');
  });
});

describe('v1.105: what the app takes of the answer', () => {
  it('a scan never «cleared», «fixed» or «proves»: such a sentence is left out of the overall words', () => {
    const s = diagSummaryOf({ headline: 'Throttle faults remain after prior low voltage codes cleared.', picture: 'The throttle reports a fault. The earlier codes were cleared. Это доказывает скачок напряжения.', dynamics: '21 codes were not reported again. This confirms the voltage is fine.', next: 'Clear the codes and scan again.' }, ['c1'])!;
    expect(s.headline).toBe('The throttle reports a fault.');
    expect(s.picture).toBe('The throttle reports a fault.');
    expect(s.dynamics).toBe('21 codes were not reported again.');
    expect(s.next).toBe('Clear the codes and scan again.');
  });

  const keys = ['c1', 'c2', 'c3'];
  const part = (p: Record<string, unknown>) => ({ name: 'Steering lock unit', codes: ['c1'], confidence: 70, basis: 'strong', status: 'mayReplace', why: 'w', alternatives: [], checks: [], ...p });

  it('codes only of the session, each once; a part number never; a part twice — once; nothing at all — none', () => {
    const s = diagSummaryOf(
      {
        headline: 'Lock fault',
        causes: [{ title: 'Low voltage', codes: ['c1', 'c1', 'c9', 7], why: 'w', likelihood: 'weird' }],
        links: [{ codes: ['c1'], how: 'one code is no link' }, { codes: ['c1', 'c2'], how: 'same supply' }],
        checks: [{ what: 'Test the battery', codes: ['c1'], area: 'battery' }, { what: '', area: 'x' }],
        parts: [part({ name: 'Steering lock unit 28500-3TA0A' }), part({ name: 'steering  LOCK unit' }), part({ name: 'Throttle body (16119-JA00A)', codes: ['c2'], status: 'checkFirst' }), part({ name: '' })],
      },
      keys,
    )!;
    expect(s.causes[0]).toMatchObject({ codes: ['c1'], likelihood: 'medium' });
    expect(s.links).toHaveLength(1);
    expect(s.checks).toHaveLength(1);
    expect(s.parts.map((p) => p.name)).toEqual(['Steering lock unit', 'Throttle body']);
    expect(diagSummaryOf({ headline: '', parts: [] }, keys)).toBeUndefined();
    expect(diagSummaryOf('nonsense', keys)).toBeUndefined();
    // a key in the words — its code
    expect(diagSummaryOf({ headline: 'The ABS fault c2 follows c1; c12 is none', links: [{ codes: ['c1', 'c2'], how: 'c2 after c1' }] }, new Map([['c1', 'P2101'], ['c2', 'C1131']]))).toMatchObject({ headline: 'The ABS fault C1131 follows P2101; c12 is none', links: [{ codes: ['c1', 'c2'], how: 'C1131 after P2101' }] });
  });

  it('«Возможна замена» only on a strong basis from 50 %; no code — «Недостаточно данных»; a weak percentage — N/A', () => {
    const s = diagSummaryOf({ headline: 'h', parts: [part({}), part({ name: 'A', basis: 'some' }), part({ name: 'B', confidence: 40 }), part({ name: 'C', codes: ['c9'] }), part({ name: 'D', basis: 'weak', status: 'checkFirst', confidence: 80 }), part({ name: 'E', confidence: 250 })] }, keys)!;
    expect(s.parts.map((p) => p.status)).toEqual(['mayReplace', 'checkFirst', 'checkFirst', 'noData', 'checkFirst', 'mayReplace']);
    expect(s.parts.map(partPercent)).toEqual([70, 70, 40, null, null, 100]);
    expect(partPercent({ ...s.parts[0], confidence: 25 })).toBeNull();
  });

  it('part numbers out, fault codes and year ranges kept', () => {
    expect(noPartNumbers('Steering lock 28500-3TA0A, see 04465-02220 or 06430-T7J-H00')).toBe('Steering lock, see or');
    expect(noPartNumbers('Codes B26E9-00 and U1000-00 for 2015-2018 models, P0300')).toBe('Codes B26E9-00 and U1000-00 for 2015-2018 models, P0300');
    expect(noPartNumbers('call 0501234567')).toBe('call');
  });

  it('a translation lays only its words over the source: codes, verdicts and numbers stay', () => {
    const src = { headline: 'Lock fault', causes: [{ title: 'Low voltage', codes: ['c1'], why: 'w', likelihood: 'high' }], parts: [part({ alternatives: ['Low voltage', 'Wiring'] })] };
    const tr = { headline: 'Ошибка замка', causes: [{ title: 'Низкое напряжение', codes: ['c3'], why: '', likelihood: 'low' }], parts: [{ name: 'Блок замка руля', codes: [], confidence: 1, basis: 'weak', status: 'noData', alternatives: ['Низкое напряжение'] }] };
    const s = diagSummaryOf(wordsOver(src, tr), keys)!;
    expect(s.headline).toBe('Ошибка замка');
    expect(s.causes[0]).toMatchObject({ title: 'Низкое напряжение', codes: ['c1'], why: 'w', likelihood: 'high' });
    expect(s.parts[0]).toMatchObject({ name: 'Блок замка руля', codes: ['c1'], confidence: 70, status: 'mayReplace', alternatives: ['Низкое напряжение', 'Wiring'] });
  });
});
