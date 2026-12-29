import { describe, expect, it } from 'vitest';
import { cleanUnits, codesInRow, compareDiags, diagCar, dtcState, earlierOf, exactYear, isHistory, mileageKm, mileageOf, normalVin, planLink, scannerOf, statusKey, statusWords, unitsWithCodes, yearOf } from './scanDiag';
import type { ScanDiag } from './types';

// Made-up sessions shaped like LAUNCH's own (the real databases never enter the repo).
const diag = (p: Partial<ScanDiag> = {}): ScanDiag => ({
  id: 'sd_1',
  key: 'sn:1:t',
  hash: 'a'.repeat(64),
  vid: 1,
  sn: '1',
  startedRaw: '01/12/2026 10:00:00 AM',
  startedAt: '2026-12-01T10:00:00+04:00',
  receivedAt: '2026-12-01T06:01:00.000Z',
  firstReceivedAt: '2026-12-01T06:01:00.000Z',
  vin: 'JN1AB0000AB000001',
  vehicle: {},
  vinInfo: null,
  systems: [{ id: 10, name: 'Engine', nameId: 'ECM' }, { id: 11, name: 'ABS', nameId: 'ABS' }],
  dtcs: [],
  ...p,
});

describe('scanner diagnostics', () => {
  it('VIN, mileage and year as LAUNCH writes them', () => {
    expect(normalVin(' jn1ab0000ab000001 ')).toBe('JN1AB0000AB000001');
    expect(normalVin('ABC123')).toBeUndefined();
    expect(normalVin('JN1AB0000AB00000I')).toBeUndefined();
    expect(mileageOf('16777215').doubt).toBe('noReading');
    expect(mileageOf('0').doubt).toBe('zero');
    expect(mileageOf('').doubt).toBe('empty');
    expect(mileageKm(mileageOf('120500', 'unknown'))).toBeUndefined();
    expect(mileageKm(mileageOf('120500', 'km'))).toBe(120500);
    expect(mileageKm(mileageOf('100', 'mi'))).toBe(161);
    expect(yearOf('2010.11')).toMatchObject({ kind: 'month', from: 2010 });
    expect(yearOf('2019.08-')).toMatchObject({ kind: 'from', from: 2019 });
    expect(exactYear(yearOf('2018 - 2020'))).toBeUndefined();
    expect(exactYear(yearOf('2016'))).toBe(2016);
    expect(dtcState('0')).toBe('unknown');
    expect(dtcState('')).toBe('unknown');
    expect(dtcState('Not Run Since DTC Cleared')).toBe('unknown');
    expect(dtcState('CRNT')).toBe('active');
  });

  it('compares by unit and code: gone only where the unit was checked again', () => {
    const before = diag({
      dtcs: [
        { id: 1, systemId: 10, code: 'P0300', description: 'Misfire', status: 'CRNT' },
        { id: 2, systemId: 11, code: 'C1234', description: 'Sensor', status: 'stored' },
        { id: 3, systemId: 10, code: 'P0171', description: 'Lean', status: 'CRNT' },
      ],
    });
    const after = diag({
      id: 'sd_2',
      systems: [{ id: 20, name: 'Engine', nameId: 'ECM' }],
      dtcs: [
        { id: 4, systemId: 20, code: 'P0300', description: 'Misfire', status: 'CRNT' },
        { id: 5, systemId: 20, code: 'P0420', description: 'Catalyst', status: 'CRNT' },
      ],
    });
    const c = compareDiags(before, after);
    expect(c.persistent.map((x) => x.code)).toEqual(['P0300']);
    expect(c.new.map((x) => x.code)).toEqual(['P0420']);
    expect(c.noLongerDetected.map((x) => x.code)).toEqual(['P0171']);
    expect(c.notTested.map((x) => x.code)).toEqual(['C1234']);
    expect(c.unitsNotTested.map((s) => s.name)).toEqual(['ABS']);
  });

  it('links a fresh one to the only open job; several jobs — a choice; no card — a draft; history — only the car', () => {
    const prefs = scannerOf();
    const cars = [{ id: 'v1', vin: 'JN1AB0000AB000001' }];
    expect(planLink(diag(), cars, [{ id: 'o1', vehicleId: 'v1' }], prefs)).toEqual({ kind: 'job', vehicleId: 'v1', orderId: 'o1' });
    expect(planLink(diag(), cars, [{ id: 'o1', vehicleId: 'v1' }, { id: 'o2', vehicleId: 'v1' }], prefs).kind).toBe('choose');
    expect(planLink(diag(), [], [], prefs).kind).toBe('newCar');
    expect(planLink(diag({ vin: undefined }), cars, [], prefs).kind).toBe('none');
    expect(planLink(diag(), [...cars, { id: 'v2', vin: 'JN1AB0000AB000001' }], [], prefs).kind).toBe('none');
    const old = diag({ startedAt: '2025-01-01T10:00:00+04:00' });
    expect(isHistory(old)).toBe(true);
    expect(planLink(old, cars, [{ id: 'o1', vehicleId: 'v1' }], prefs)).toEqual({ kind: 'car', vehicleId: 'v1' });
    expect(scannerOf().autoJob).toBe(false);
  });

  it('v1.103: the car in the catalogue’s words, the units with codes first, LAUNCH’s "0" not a status', () => {
    expect(diagCar(diag({ vehicle: { make: 'NISSAN', model: 'ALTIMA sedan', year: '2010' } }))).toMatchObject({ make: 'Nissan', model: 'Altima', name: 'Nissan Altima', year: '2010' });
    expect(diagCar(diag({ vehicle: { make: 'LANDROVER', model: 'NEW RANGE ROVER(L405)', year: '2016' } })).name).toBe('Land Rover Range Rover');
    expect(diagCar(diag({ vehicle: { make: 'TOYOTA', model: '', year: '2018 - 2020' } }))).toMatchObject({ name: 'Toyota', year: '2018–2020' });
    const d = diag({ dtcs: [{ id: 1, systemId: 11, code: 'C1104', status: '' }, { id: 2, systemId: 99, code: 'U0100', status: '0', unknownSystem: true }] });
    expect(unitsWithCodes(d).map((u) => u.unit?.name ?? '?')).toEqual(['ABS', '?']);
    expect(cleanUnits(d).map((s) => s.name)).toEqual(['Engine']);
    expect(statusWords('0')).toBe('');
    expect(statusWords('Not Run Since\nDTC Cleared')).toBe('Not Run Since · DTC Cleared');
  });
});

describe('v1.105: the comparison of a car’s scans', () => {
  // Shaped like a real Nissan of the garage (made-up VIN and words): 28 codes in 7 units, then the same 7 units read again — 7 left.
  const UNITS = ['f9000003', 'f9000004', 'f9000001', 'f9000009', 'f9000014', 'f9000005', 'f9000002'];
  const units = (base: number) => UNITS.map((nameId, i) => ({ id: base + i, nameId, name: `Unit ${nameId}` }));
  const STAT = ['PAST', 'CRNT', '0', ''];
  const first = (() => {
    const dtcs = [];
    for (let n = 0; n < 28; n++) dtcs.push({ id: n, systemId: 100 + (n % 7), code: `B2${String(n).padStart(3, '0')}-00`, description: `Fault ${n}`, status: STAT[n % 4] });
    return diag({ id: 'n1', vin: 'JN1AB0000AB000777', systems: units(100), dtcs, startedAt: '2026-12-20T07:22:38-08:00' });
  })();
  const keep = [1, 5, 9, 12, 16, 19, 27];
  const second = diag({
    id: 'n2',
    vin: 'JN1AB0000AB000777',
    startedAt: '2026-12-20T08:03:04-08:00',
    systems: units(200),
    dtcs: keep.map((n, i) => ({ ...first.dtcs[n], id: 100 + i, systemId: 200 + (n % 7) })),
  });

  it('the Nissan: 28 then 7 — 0 new, 7 repeating, 21 not detected again (not a repair), nothing untested', () => {
    const c = compareDiags(first, second);
    expect([c.new.length, c.persistent.length, c.returned.length, c.statusChanged.length, c.noLongerDetected.length, c.notTested.length, c.unitsNotTested.length, c.firstRead.length]).toEqual([0, 7, 0, 0, 21, 0, 0, 0]);
  });

  it('a unit not read again — its codes not tested, never «gone»; a code in a unit the earlier scan did not read — not «new»', () => {
    const partial = diag({ id: 'n3', vin: second.vin, startedAt: '2026-12-20T09:00:00-08:00', systems: [{ id: 300, nameId: 'f9000004', name: 'BCM' }], dtcs: [{ id: 1, systemId: 300, code: 'B2001-00', description: 'Fault 1', status: 'CRNT' }] });
    const c = compareDiags(second, partial);
    expect(c.persistent.map((x) => x.code)).toEqual(['B2001-00']);
    expect(c.noLongerDetected).toEqual([]);
    expect(c.notTested.length).toBe(6);
    expect(c.unitsNotTested.length).toBe(6);
    const back = compareDiags(partial, second);
    expect(back.firstRead.length).toBe(6);
    expect(back.new).toEqual([]);
  });

  it('«returned»: gone in the earlier scan where its unit was read, in an older one, here again', () => {
    const third = diag({ id: 'n4', vin: second.vin, startedAt: '2026-12-20T10:00:00-08:00', systems: units(400), dtcs: [{ ...first.dtcs[0], systemId: 400 }, { id: 9, systemId: 401, code: 'B2999-00', description: 'New one', status: 'CRNT' }] });
    const c = compareDiags(second, third, [first, second]);
    expect(c.returned.map((x) => x.code)).toEqual(['B2000-00']);
    expect(c.new.map((x) => x.code)).toEqual(['B2999-00']);
    // without the older scans it is only «new»
    expect(compareDiags(second, third).new.length).toBe(2);
  });

  it('a status changes only when both are said and differ; "", "0", «Not Run…» — unsaid; a code twice in a unit — once', () => {
    const a = diag({ id: 's1', dtcs: [{ id: 1, systemId: 10, code: 'P0101', status: 'PAST' }, { id: 2, systemId: 10, code: 'P0102', status: '0' }, { id: 3, systemId: 10, code: 'P0103', status: 'CRNT' }, { id: 4, systemId: 10, code: 'P0103', status: 'CRNT' }] });
    const b = diag({ id: 's2', startedAt: '2026-12-02T10:00:00+04:00', dtcs: [{ id: 1, systemId: 10, code: 'P0101', status: 'CRNT' }, { id: 2, systemId: 10, code: 'P0102', status: '' }, { id: 3, systemId: 10, code: 'p0103 ', status: ' crnt' }] });
    const c = compareDiags(a, b);
    expect(c.statusChanged.map((x) => [x.after.code, x.before.status, x.after.status])).toEqual([['P0101', 'PAST', 'CRNT']]);
    expect(c.persistent.map((x) => x.code?.trim().toUpperCase())).toEqual(['P0102', 'P0103']);
    expect(statusKey('Not Run Since DTC Cleared')).toBe('');
  });

  it('the earlier scans: only the same VIN, the nearest first; no VIN — none', () => {
    const other = diag({ id: 'x', vin: 'WDB0000000A000002', startedAt: '2026-12-20T07:00:00-08:00' });
    expect(earlierOf(second, [first, second, other]).map((d) => d.id)).toEqual(['n1']);
    expect(earlierOf(first, [first, second])).toEqual([]);
    expect(earlierOf(diag({ vin: null }), [first])).toEqual([]);
  });
});

describe('v1.105: a code listed twice in one unit', () => {
  it('is one code with both statuses, in any order the same', () => {
    const a = diag({ id: 'h1', dtcs: [{ id: 1, systemId: 10, code: 'P2714', status: 'Current|AT' }, { id: 2, systemId: 10, code: 'P2714', status: 'Temporary|AT' }] });
    const b = diag({ id: 'h2', startedAt: '2026-12-02T10:00:00+04:00', dtcs: [{ id: 1, systemId: 10, code: 'P2714', status: 'Temporary|AT' }, { id: 2, systemId: 10, code: 'P2714', status: 'Current|AT' }] });
    const c = compareDiags(a, b);
    expect([c.persistent.length, c.statusChanged.length]).toEqual([1, 0]);
    expect(c.persistent[0].status).toBe('Current|AT · Temporary|AT');
    expect(dtcState(c.persistent[0].status)).toBe('active');
  });
});

describe('v1.135 (№159): the codes named in a row of the list', () => {
  it('each once, those on now first, the rest counted; none — an empty row', () => {
    const d = diag({ dtcs: ['History', 'CRNT', 'Permanent', 'PAST', 'crnt'].map((status, i) => ({ id: i, systemId: 10, code: ['P0171', 'P0300', 'p0420 ', 'C1104', 'P0300'][i], status })) });
    expect(codesInRow(d, 8)).toEqual({ codes: ['P0300', 'P0420', 'P0171', 'C1104'], more: 0 });
    expect(codesInRow(d, 3)).toEqual({ codes: ['P0300', 'P0420', 'P0171'], more: 1 });
    expect(codesInRow(diag(), 8)).toEqual({ codes: [], more: 0 });
    // the session is not reordered
    expect(d.dtcs[0].code).toBe('P0171');
  });
});
