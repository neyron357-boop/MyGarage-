import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { dubaiDate } from '../domain/dates';
import { aiDownOf, aiFixPartName, onAiDown, onAiNotice, setAiTransport, type AiNotice } from './ai';
import { aiTrust, flushAiTrust, pendingAiTrust, setTrustTransport, type TrustCounts } from './aiTrust';
import { addItem, updateItem } from './estimate';
import { checkIn } from './orders';
import { ensureSeed } from './seed';
import { SyncError } from './sync/api';

/*
 * v1.48 (the AI audit, package 1): how the garage takes the AI's work is counted — taken, undone, edited by hand (У1) — and sent to
 * its server as numbers; the AI silent for a cause a person can put right is said once a day (У4).
 */

let sent: { day: string; kinds: TrustCounts[string] }[] = [];
const notices: AiNotice[] = [];
let stop: () => void;
const today = () => dubaiDate();

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
  // What earlier tests counted goes first.
  setTrustTransport(async () => undefined);
  await flushAiTrust();
  sent = [];
  setTrustTransport(async (day, kinds) => void sent.push({ day, kinds: JSON.parse(JSON.stringify(kinds)) }));
  notices.length = 0;
  stop = onAiNotice((n) => notices.push(n));
});
afterEach(() => {
  setAiTransport(undefined);
  setTrustTransport(undefined);
  stop();
});

async function job() {
  return checkIn({ plate: { emirate: 'DXB', code: 'K', number: String(10000 + Math.floor(Math.random() * 89999)) }, make: 'Toyota', model: 'Corolla', name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
}

describe('the AI’s work counted (У1)', () => {
  it('counts by kind on its Dubai day and sends only numbers; what went is forgotten here', async () => {
    aiTrust('name', 'taken');
    aiTrust('name', 'undone');
    aiTrust('lines', 'taken', 3);
    expect(pendingAiTrust()[today()]).toEqual({ name: { taken: 1, undone: 1 }, lines: { taken: 3 } });
    expect(await flushAiTrust()).toBe(5);
    expect(sent).toEqual([{ day: today(), kinds: { name: { taken: 1, undone: 1 }, lines: { taken: 3 } } }]);
    expect(pendingAiTrust()).toEqual({});
  });

  it('keeps what the server did not take, and what was counted while sending', async () => {
    aiTrust('vin', 'taken');
    setTrustTransport(async () => {
      throw new SyncError(0, 'offline');
    });
    expect(await flushAiTrust()).toBe(0);
    expect(pendingAiTrust()[today()]).toEqual({ vin: { taken: 1 } });
    setTrustTransport(async (day, kinds) => {
      sent.push({ day, kinds: JSON.parse(JSON.stringify(kinds)) });
      // counted while the first count was on its way
      aiTrust('vin', 'taken');
    });
    await flushAiTrust();
    expect(sent).toEqual([{ day: today(), kinds: { vin: { taken: 1 } } }]);
    expect(pendingAiTrust()[today()]).toEqual({ vin: { taken: 1 } });
  });

  it('a name the AI put right: taken; «Отменить» — undone; changed by hand — edited', async () => {
    const o = await job();
    setAiTransport(async () => ({ fixed: 'флюгер карбюратора', english: 'CARBURETTOR VANE', isPart: true, kind: 'part', kindSure: 1, confidence: 0.9 }));
    const a = await addItem(o.id, { kind: 'part', block: 'A', titleRu: 'флюгер карбюратора', qty: 1, unitPriceFils: 0 });
    expect(await aiFixPartName(a.id)).toBe(true);
    expect(pendingAiTrust()[today()]?.name).toEqual({ taken: 1 });
    await notices.find((n) => n.kind === 'name')!.undo();
    expect(pendingAiTrust()[today()]?.name).toEqual({ taken: 1, undone: 1 });
    // Another line: the AI's name kept, then typed over by hand.
    setAiTransport(async () => ({ fixed: 'помпа водяная', english: 'WATER PUMP', isPart: true, kind: 'part', kindSure: 1, confidence: 0.9 }));
    const b = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'watre pmup', qty: 1, unitPriceFils: 0 });
    setAiTransport(async () => ({ fixed: 'WATER PUMP', english: 'WATER PUMP', isPart: true, kind: 'part', kindSure: 1, confidence: 0.9 }));
    expect(await aiFixPartName(b.id)).toBe(true);
    expect((await db.items.get(b.id))!.titleEn).toBe('WATER PUMP');
    await updateItem(b.id, { titleEn: 'WATER PUMP ASSY' });
    expect(pendingAiTrust()[today()]?.name).toEqual({ taken: 2, undone: 1, edited: 1 });
  });

  it('a cost the AI read off a supplier’s answer, typed over by hand — edited; a cost typed by hand on its own — nothing', async () => {
    const o = await job();
    const a = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BRAKE PADS', qty: 1, unitPriceFils: 0 });
    await db.items.update(a.id, { costPriceFils: 15000, costAi: true });
    await updateItem(a.id, { costPriceFils: 16000 });
    expect(pendingAiTrust()[today()]?.reply).toEqual({ edited: 1 });
    await updateItem(a.id, { costPriceFils: 17000 });
    expect(pendingAiTrust()[today()]?.reply).toEqual({ edited: 1 });
  });
});

describe('the AI silent (У4)', () => {
  it('names only what a person can put right; the network and a busy model stay quiet', () => {
    expect(aiDownOf(new SyncError(429, 'gemini gemini-3.5-flash-lite: 429 Resource has been exhausted'))).toBe('quota');
    expect(aiDownOf(new SyncError(400, 'gemini gemini-3.5-flash-lite: 400 API key not valid'))).toBe('key');
    expect(aiDownOf(new SyncError(503, 'ai off'))).toBe('off');
    // the device asking too often — the app's own loop, not Gemini's limit
    expect(aiDownOf(new SyncError(429, 'too many AI questions, wait a minute'))).toBeUndefined();
    expect(aiDownOf(new SyncError(502, 'gemini gemini-3.5-flash-lite: 503 overloaded'))).toBeUndefined();
    expect(aiDownOf(new SyncError(0, 'offline'))).toBeUndefined();
    expect(aiDownOf(new Error('no server'))).toBeUndefined();
  });

  it('is said once a day for each cause; «no key» only on a device where the AI once answered', async () => {
    const said: string[] = [];
    const off = onAiDown((why) => said.push(why));
    const o = await job();
    const a = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'zzqx widget', qty: 1, unitPriceFils: 0 });
    setAiTransport(async () => {
      throw new SyncError(429, 'gemini gemini-3.5-flash-lite: 429 quota');
    });
    await aiFixPartName(a.id);
    await aiFixPartName(a.id);
    setAiTransport(async () => {
      throw new SyncError(503, 'ai off');
    });
    await aiFixPartName(a.id);
    off();
    expect(said).toEqual(['quota']);
  });
});
