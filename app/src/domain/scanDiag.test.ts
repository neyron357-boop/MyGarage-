import { describe, expect, it } from 'vitest';
import { cleanUnits, compareDiags, diagCar, dtcState, exactYear, isHistory, mileageKm, mileageOf, normalVin, planLink, scannerOf, statusWords, unitsWithCodes, yearOf } from './scanDiag';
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
