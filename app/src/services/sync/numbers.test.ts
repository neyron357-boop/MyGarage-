import 'fake-indexeddb/auto';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../../db/db';
import { addItem } from '../estimate';
import { approveAll } from '../flow';
import { quickInvoice } from '../money';
import { checkIn } from '../orders';
import { ensureSeed } from '../seed';
import { resetSyncState, setSyncConfig, setSyncState, syncState, type SyncConfig } from './config';
import { jobMadeHere, jobsSure, jobUnsure, takeKeptNumber, topUpNumbers } from './numbers';
import { dubaiDate } from '../../domain/dates';

/*
 * Job numbers without the server (v0.84.2, sync/numbers.ts) — the guard that keeps two devices cut off from the server
 * from giving two customers the same invoice number. Until now nothing tested it: the server's side is in
 * server/test/numbers.test.mjs, this is the device's — which jobs are a guess, the numbers kept for it, and the invoice
 * that takes one. No server runs here: `fetch` plays it (offline, or `/api/sync/numbers`). Made-up plates and jobs.
 */

const SERVER = 'http://127.0.0.1:9';
const cfg: SyncConfig = { url: SERVER, token: 'device-key', deviceId: 'dev-phone', deviceName: 'Phone', pairedAt: '2026-12-16T08:00:00.000Z' };

/** What the fake server is asked: the path and method of every call. */
let asked: { path: string; method: string; headers: Record<string, string> }[] = [];
/** The numbers the fake server keeps for this device; `null` — an older server (404); `'down'` — not reached. */
let serverNumbers: unknown[] | null | 'down' = 'down';

function fakeServer() {
  asked = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input).replace(SERVER, '');
    asked.push({ path, method: init?.method ?? 'GET', headers: (init?.headers ?? {}) as Record<string, string> });
    if (path === '/api/sync/numbers' && serverNumbers !== 'down') {
      if (serverNumbers === null) return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
      return new Response(JSON.stringify({ numbers: serverNumbers }), { status: 200 });
    }
    // Everything else — the server is not there (the tunnel down): a sync fails at once.
    throw new TypeError('offline');
  });
}

const job = () =>
  checkIn({
    plate: { emirate: 'DXB', code: 'K', number: String(Math.floor(Math.random() * 90000) + 10000) },
    make: 'Toyota',
    model: 'Corolla',
    name: '',
    phone: '',
    docLanguage: 'en',
    complaint: '',
    arrivedNow: true,
  });

const invoiceable = async () => {
  const o = await job();
  await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Oil change', unitPriceFils: 10000 });
  await approveAll(o.id);
  return o;
};

const year = dubaiDate().slice(0, 4);

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  serverNumbers = 'down';
  fakeServer();
  setSyncConfig(cfg);
  resetSyncState();
});

afterAll(() => {
  // Not connected: no sync tried again after the file.
  setSyncConfig(null);
  vi.unstubAllGlobals();
});

describe('which jobs are a guess', () => {
  it('not connected to a server: nothing is a guess — the device numbers jobs itself, as before v0.40', async () => {
    setSyncConfig(null);
    const o = await job();
    expect(jobUnsure(o.id)).toBe(false);
    expect(syncState().unsure ?? []).toEqual([]);
  });

  it('a job made here while connected is a guess until the server has it; said twice — kept once', async () => {
    const o = await job();
    expect(jobUnsure(o.id)).toBe(true);
    jobMadeHere(o.id);
    expect(syncState().unsure).toEqual([o.id]);
  });

  it('the server has them: only those stop being a guess; nothing to say — the state is not written', () => {
    for (const id of ['a', 'b', 'c']) jobMadeHere(id);
    jobsSure(['b', 'x']);
    expect(syncState().unsure).toEqual(['a', 'c']);
    const before = syncState();
    jobsSure([]);
    jobsSure(['x']);
    expect(syncState()).toBe(before);
  });

  it('kept for the last 200 jobs — the oldest guesses go first', () => {
    for (let i = 0; i < 205; i++) jobMadeHere(`job-${i}`);
    const unsure = syncState().unsure!;
    expect(unsure).toHaveLength(200);
    expect(unsure[0]).toBe('job-5');
    expect(unsure.at(-1)).toBe('job-204');
  });
});

describe('the numbers kept for this device', () => {
  it('the lowest first, each once; none left — undefined', async () => {
    setSyncState({ numbers: [362, 363] });
    expect(await takeKeptNumber()).toBe(362);
    expect(await takeKeptNumber()).toBe(363);
    expect(await takeKeptNumber()).toBeUndefined();
    expect(syncState().numbers).toEqual([]);
  });

  it('one a job here has already (the server numbered all jobs again since) is passed over', async () => {
    const o = await job();
    setSyncState({ numbers: [o.number, o.number + 5] });
    expect(await takeKeptNumber()).toBe(o.number + 5);
  });

  it('two invoices at the same moment never take the same number', async () => {
    setSyncState({ numbers: [362, 363, 364] });
    const got = await Promise.all([takeKeptNumber(), takeKeptNumber(), takeKeptNumber()]);
    expect(new Set(got).size).toBe(3);
    expect(got.sort((x, y) => x! - y!)).toEqual([362, 363, 364]);
  });
});

describe('topped up from the server', () => {
  it('two or more still kept: the server is not asked', async () => {
    setSyncState({ numbers: [362, 363] });
    await topUpNumbers(cfg);
    expect(asked).toEqual([]);
  });

  it('few left: asked with the device key; what the server keeps, in order — less any a job here has taken meanwhile', async () => {
    const o = await job();
    setSyncState({ numbers: [363] });
    // The server answers everything it keeps for this device: the one left, new ones — and one a job here took while
    // the server was not told yet (and something that is not a number at all).
    serverNumbers = [o.number, 365, 363, null, 'x', 364];
    await topUpNumbers(cfg);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ path: '/api/sync/numbers', method: 'POST' });
    expect(asked[0].headers).toMatchObject({ Authorization: 'Bearer device-key', 'X-Sync': '2' });
    expect(syncState().numbers).toEqual([363, 364, 365]);
  });

  it('the server not reached: the numbers stay as they were, asked again at the next sync', async () => {
    setSyncState({ numbers: [363] });
    await topUpNumbers(cfg);
    expect(syncState().numbers).toEqual([363]);
    await topUpNumbers(cfg);
    expect(asked).toHaveLength(2);
  });
});

describe('the invoice of a job whose number is a guess (sureJobNumber in services/money.ts)', () => {
  it('cut off from the server: it takes a number kept for this device — the job and its invoice — and says so in its history', async () => {
    const o = await invoiceable();
    expect(jobUnsure(o.id)).toBe(true);
    setSyncState({ numbers: [362, 363, 364] });
    const inv = await quickInvoice(o.id);
    expect(inv.number).toBe(`INV-${year}-362`);
    expect((await db.orders.get(o.id))!.number).toBe(362);
    const renumbered = (await db.events.where('orderId').equals(o.id).toArray()).filter((e) => e.type === 'renumbered');
    expect(renumbered.map((e) => e.payload)).toEqual([{ from: o.number, to: 362, kept: true }]);
    expect(jobUnsure(o.id)).toBe(false);
    expect(syncState().numbers).toEqual([363, 364]);
  });

  it('two jobs invoiced at once, both cut off: two different kept numbers — never one number for two customers', async () => {
    const a = await invoiceable();
    const b = await invoiceable();
    setSyncState({ numbers: [362, 363, 364] });
    const [ia, ib] = await Promise.all([quickInvoice(a.id), quickInvoice(b.id)]);
    expect(ia.number).not.toBe(ib.number);
    expect([ia.number, ib.number].sort()).toEqual([`INV-${year}-362`, `INV-${year}-363`]);
  });

  it('the server already has the job: its number is the server’s — the kept numbers are not touched', async () => {
    const o = await invoiceable();
    jobsSure([o.id]);
    setSyncState({ numbers: [362, 363] });
    const inv = await quickInvoice(o.id);
    expect(inv.number).toBe(`INV-${year}-${o.number}`);
    expect(syncState().numbers).toEqual([362, 363]);
  });

  it('no number kept (an older server, never in touch since): the invoice keeps the job’s own number', async () => {
    const o = await invoiceable();
    const inv = await quickInvoice(o.id);
    expect(inv.number).toBe(`INV-${year}-${o.number}`);
    expect((await db.orders.get(o.id))!.number).toBe(o.number);
  });
});

describe('an older server without kept numbers', () => {
  // Last in the file: the device remembers the refusal for the module's life (it is set to the past at the end).
  it('404: not asked again for 10 minutes, then asked again', async () => {
    const real = Date.now();
    const at = vi.spyOn(Date, 'now');
    try {
      serverNumbers = null;
      at.mockReturnValue(real - 20 * 60_000);
      await topUpNumbers(cfg);
      expect(asked).toHaveLength(1);
      at.mockReturnValue(real - 19 * 60_000);
      await topUpNumbers(cfg);
      expect(asked).toHaveLength(1);
      expect(syncState().numbers ?? []).toEqual([]);
      // The server updated meanwhile: after 10 minutes it is asked, and its numbers are kept.
      serverNumbers = [370, 371, 372];
      at.mockReturnValue(real - 9 * 60_000);
      await topUpNumbers(cfg);
      expect(asked).toHaveLength(2);
      expect(syncState().numbers).toEqual([370, 371, 372]);
    } finally {
      at.mockRestore();
    }
  });
});
