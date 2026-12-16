import 'fake-indexeddb/auto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../../db/db';
import { ensureSeed } from '../seed';
import { resetSyncState, setSyncConfig, setSyncState, syncState } from './config';
import { applyChanges } from './engine';

/*
 * Other devices' changes written here (sync/engine.ts `applyChanges`) — the rules that keep the garage's data from being
 * lost or overwritten, pinned one by one without a server (sync.test.ts runs the real one, where a push before every
 * pull hides most of them: the server never sends a device its own records back). Made-up drivers and numbers.
 */

const SENT_ALL = Number.MAX_SAFE_INTEGER;
const drivers = () => db.table('drivers');
const tombs = async () => (await db.syncTombs.toArray()).map((t) => `${t.t}/${t.k}`);

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  setSyncConfig({ url: 'http://127.0.0.1:9', token: 't', deviceId: 'dev', deviceName: 'Phone', pairedAt: '2026-12-16T08:00:00.000Z' });
  resetSyncState({ initialDone: true });
});

afterAll(() => setSyncConfig(null));

describe('a record changed here and not sent yet', () => {
  it('another device’s version does not overwrite it — this device’s goes up next', async () => {
    await drivers().add({ id: 'd1', name: 'TYPED HERE', phone: '' });
    // (pushedT 0: nothing sent yet.)
    await applyChanges([{ t: 'drivers', k: 'd1', d: { id: 'd1', name: 'FROM THE PC', phone: '' } }]);
    expect((await drivers().get('d1')).name).toBe('TYPED HERE');
  });

  it('sent already: the other device’s newer version is taken, as the server’s (stamp 0 — not sent back)', async () => {
    await drivers().add({ id: 'd1', name: 'TYPED HERE', phone: '' });
    setSyncState({ pushedT: SENT_ALL });
    await applyChanges([{ t: 'drivers', k: 'd1', d: { id: 'd1', name: 'FROM THE PC', phone: '' } }]);
    expect(await drivers().get('d1')).toEqual({ id: 'd1', name: 'FROM THE PC', phone: '', _t: 0 });
  });
});

describe('deletions', () => {
  it('deleted on another device: gone here too — and no tombstone of this device’s own (it would go back up)', async () => {
    await drivers().add({ id: 'd1', name: 'MADE UP', phone: '' });
    setSyncState({ pushedT: SENT_ALL });
    await applyChanges([{ t: 'drivers', k: 'd1', d: null }]);
    expect(await drivers().get('d1')).toBeUndefined();
    await new Promise((r) => setTimeout(r, 20));
    expect(await tombs()).toEqual([]);
  });

  it('deleted here and not sent yet: another device’s version does not bring it back', async () => {
    await applyChanges([{ t: 'drivers', k: 'd1', d: { id: 'd1', name: 'MADE UP', phone: '' } }]);
    await drivers().delete('d1');
    await new Promise((r) => setTimeout(r, 20));
    expect(await tombs()).toEqual(['drivers/d1']);
    await applyChanges([{ t: 'drivers', k: 'd1', d: { id: 'd1', name: 'RENAMED ELSEWHERE', phone: '' } }]);
    expect(await drivers().get('d1')).toBeUndefined();
  });

  it('a change from the server writes no tombstone and no stamp — the hooks leave it alone', async () => {
    await applyChanges([{ t: 'drivers', k: 'd1', d: { id: 'd1', name: 'MADE UP', phone: '' } }]);
    expect((await drivers().get('d1'))._t).toBe(0);
    expect(await tombs()).toEqual([]);
  });
});

describe('job numbers only go up', () => {
  it('a lower number from the server does not take this device’s higher one back (sent already)', async () => {
    await db.counters.put({ name: 'order', value: 1500 });
    setSyncState({ pushedT: SENT_ALL });
    await applyChanges([{ t: 'counters', k: 'order', d: { name: 'order', value: 1001 } }]);
    expect((await db.counters.get('order'))!.value).toBe(1500);
  });

  it('a higher one is taken', async () => {
    await db.counters.put({ name: 'order', value: 1500 });
    setSyncState({ pushedT: SENT_ALL });
    await applyChanges([{ t: 'counters', k: 'order', d: { name: 'order', value: 1600 } }]);
    expect((await db.counters.get('order'))!.value).toBe(1600);
  });

  it('the main device’s own numbers (`reset`): taken as they are, lower too — `reset` not kept, the numbers kept for this device asked anew', async () => {
    await db.counters.put({ name: 'order', value: 1500 });
    setSyncState({ pushedT: SENT_ALL, numbers: [1501, 1502] });
    await applyChanges([{ t: 'counters', k: 'order', d: { name: 'order', value: 1001, reset: true } }]);
    expect(await db.counters.get('order')).toEqual({ name: 'order', value: 1001, _t: 0 });
    expect(syncState().numbers).toEqual([]);
  });
});

describe('what the server sends that this app does not have', () => {
  it('a table this version does not know is passed over — the changes after it still go in', async () => {
    await applyChanges([
      { t: 'tableFromALaterVersion', k: 'x1', d: { id: 'x1' } },
      { t: 'drivers', k: 'd1', d: { id: 'd1', name: 'MADE UP', phone: '' } },
    ]);
    expect((await drivers().get('d1')).name).toBe('MADE UP');
  });
});
