import 'fake-indexeddb/auto';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Order } from '../../domain/types';
import { Cloud, Device, from, PASSWORD, type Mods, type Page } from './cloudHelp';

/*
 * The app and the commercial server (docs/production/server.md), end to end but for the screens (those — e2e/cloud.cjs): the base on a
 * device is one garage's, one person's, one role's; nothing of one goes under the other's key; a garage brought back from a copy gets
 * what it lost from the devices; suspended, signed out, a mechanic's.
 */
const cloud = new Cloud();
const AT = '2026-12-20T08:00:00.000Z';
const job = (id: string, n: number, more: Partial<Order> = {}) => ({ id, number: n, customerId: 'c1', vehicleId: 'v1', stage: 'in_progress', outcome: 'in_progress', createdAt: AT, updatedAt: AT, ...more }) as Order;
/** Every address asked of by anything here. */
const asked: string[] = [];
const real = globalThis.fetch;
/** Something done with a request before or after it goes (a slow line, a window opened meanwhile). */
let between: ((url: string, init?: RequestInit) => Promise<void> | void) | undefined;

beforeAll(async () => {
  await cloud.start();
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    asked.push(url);
    const res = await real(input, { ...init, headers: { ...(init?.headers as Record<string, string>), ...from() } });
    await between?.(url, init);
    return res;
  });
}, 30_000);
afterAll(async () => {
  vi.unstubAllGlobals();
  await cloud.end();
});

const register = (page: Page, garageName: string, login: string) =>
  page.do(async (m) => {
    const p = await m.account.registerGarage(cloud.url, { garageName, country: 'KZ', name: `Owner of ${garageName}`, login, password: PASSWORD, device: 'iPhone' });
    expect(await m.account.wayOf(p, true)).toEqual({ how: 'send' });
    await m.first.createGarage({ name: garageName, country: 'KZ', phone: '' });
    await m.account.enter(p, 'send');
    return p.account!;
  });
/** Signs in on this page as the sheet does (ConnectSheet.tsx); the page opened after it. */
async function login(page: Page, name: string): Promise<{ page: Page; way: Awaited<ReturnType<Mods['account']['wayOf']>> }> {
  const way = await page.do(async (m) => {
    const r = await m.account.signIn(cloud.url, { login: name, password: PASSWORD, device: 'iPhone' });
    if (!('pairing' in r)) throw new Error('a choice');
    const w = await m.account.wayOf(r.pairing, true);
    await m.account.enter(r.pairing, w.how === 'same' ? 'same' : w.how === 'send' ? 'send' : 'take');
    return w;
  });
  return { page: page.moved ? await page.device.open() : page, way };
}
const invite = async (page: Page, role: 'admin' | 'mechanic') => (await page.do((m) => m.account.team.invite(role))).code;
const join = async (code: string, name: string): Promise<Page> => {
  const page = await new Device().open();
  await page.do(async (m) => {
    const p = await m.account.joinGarage(cloud.url, { code, name, login: name, password: PASSWORD, device: 'Android' });
    expect((await m.account.wayOf(p, true)).how).toBe('take');
    await m.account.enter(p, 'take');
  });
  const opened = await page.device.open();
  await opened.sync();
  return opened;
};
/** What a garage has on the server, as its owner's other device would take it. */
const kept = async (page: Page) =>
  page.do(async (m) => {
    const out = new Map<string, Record<string, unknown> | null>();
    for (let since = 0; ; ) {
      const r = await m.api.callJson<{ changes: { t: string; k: string; d: Record<string, unknown> | null }[]; cursor: number; more: boolean }>(m.config.syncConfig()!, `/api/sync/pull?since=${since}&limit=1000&own=1`);
      for (const c of r.changes) out.set(`${c.t} ${c.k}`, c.d);
      if (!r.more) return out;
      since = r.cursor;
    }
  });
const until = async (ok: () => unknown, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) if (await ok()) return;
  throw new Error('not in time');
};

describe('one device, two garages with the same ids', () => {
  let a: Page;
  let b: Page;
  beforeAll(async () => {
    a = await new Device().open();
    b = await new Device().open();
    await register(a, 'First Auto', 'first.owner');
    await register(b, 'Second Auto', 'second.owner');
    for (const [page, n, what] of [[a, 401, 'FIRST'], [b, 401, 'SECOND']] as const)
      await page.do(async (m) => {
        await m.db.db.orders.add(job('o1', n, { complaint: what }));
        await m.engine.syncNow();
      });
  }, 30_000);

  it('the server is known by its answer; what a code is for is said before it is used', async () => {
    await a.do(async (m) => {
      expect(await m.account.serverInfo(cloud.url)).toEqual({ cloud: true, signup: true });
      const { code } = await m.account.team.invite('mechanic');
      expect(await m.account.codeFor(cloud.url, code)).toMatchObject({ kind: 'member', role: 'mechanic', garage: 'First Auto' });
      await expect(m.account.codeFor(cloud.url, '000000000000')).rejects.toMatchObject({ status: 403, body: { code: 'wrong_code' } });
    });
  });

  it('a garage made from the first step: its name and country here and on the server, the base — its owner’s', async () => {
    expect(await a.do((m) => m.settings.getSettings())).toMatchObject({ name: 'First Auto', country: 'KZ' });
    expect((await kept(a)).get('settings main')).toMatchObject({ name: 'First Auto' });
    expect(await a.do(async (m) => m.identity.accountNow())).toMatchObject({ garageName: 'First Auto', role: 'owner', login: 'first.owner' });
    expect(await a.do((m) => m.first.firstStep())).toBeUndefined();
  });

  it('signing in to the other with unsent work: how much is said, then nothing of the first is left, nothing of it is in the second', async () => {
    await a.do(async (m) => {
      await m.db.db.orders.add(job('unsent', 402, { complaint: 'FIRST UNSENT' }));
      await m.db.db.orders.update('o1', { complaint: 'FIRST CHANGED' });
      localStorage.setItem('mygarage.newOrderDraft', 'a draft of the first');
      localStorage.setItem('mygarage.wa.outbox', '[]');
      localStorage.setItem('mygarage.lang', 'en');
      await m.db.db.mediaBlobs.add({ id: 'photo', blob: new Blob(['x']) } as never);
    });
    const install = await a.do(async () => localStorage.getItem('mygarage.install'));
    const r = await login(a, 'second.owner');
    expect(r.way).toEqual({ how: 'other', unsent: 3 });
    // The window of before is good for nothing any more.
    await expect(a.do((m) => m.db.db.orders.add(job('late', 403)))).rejects.toThrow();
    expect(await a.do(async (m) => [m.config.staleWindow(), (await m.engine.syncNow(), m.config.syncState().cursor)])).toMatchObject([true, expect.any(Number)]);
    a = r.page;
    await a.sync();
    await a.do(async (m) => {
      expect((await m.db.db.orders.toArray()).map((o) => [o.id, o.complaint])).toEqual([['o1', 'SECOND']]);
      expect(await m.db.db.mediaBlobs.count()).toBe(0);
      expect(await m.settings.getSettings()).toMatchObject({ name: 'Second Auto' });
      expect([localStorage.getItem('mygarage.newOrderDraft'), localStorage.getItem('mygarage.wa.outbox'), localStorage.getItem('mygarage.lang'), localStorage.getItem('mygarage.install')]).toEqual([null, null, 'en', install]);
      expect(m.identity.accountNow()).toMatchObject({ garageName: 'Second Auto' });
    });
    const second = await kept(b);
    expect([...second.keys()].filter((k) => k.startsWith('orders '))).toEqual(['orders o1']);
    expect(second.get('orders o1')).toMatchObject({ complaint: 'SECOND' });
  });

  it('back in the first: what it has there, without what was given up', async () => {
    a = (await login(a, 'first.owner')).page;
    await a.sync();
    expect(await a.do(async (m) => (await m.db.db.orders.toArray()).map((o) => o.complaint))).toEqual(['FIRST']);
  });

  it('signing out leaves nothing of the garage on the device: a new one starts there', async () => {
    await a.do(async (m) => {
      const was = m.config.syncConfig()!;
      await m.account.signOut();
      expect((await real(`${cloud.url}/api/status`, { headers: { Authorization: `Bearer ${was.token}` } })).status).toBe(401);
    });
    a = await a.device.open();
    await a.do(async (m) => {
      expect([m.config.syncConfig(), m.identity.accountNow(), await m.db.db.orders.count()]).toEqual([null, undefined, 0]);
      expect(m.config.deviceKv.keys().some((k) => /second|first/i.test(localStorage.getItem(k) ?? ''))).toBe(false);
    });
    a = (await login(a, 'first.owner')).page;
    await a.sync();
  });
});

describe('a mechanic the first to come after the return', () => {
  it('his work on a job the server has lost waits for it; nothing of his is thrown away, sent before or not', async () => {
    const owner = await new Device().open();
    const { garage } = await register(owner, 'Early Auto', 'early.owner');
    await owner.do((m) => m.db.db.orders.add(job('before', 1401)));
    await owner.sync();
    const mech = await join(await invite(owner, 'mechanic'), 'early.mech');
    const folder = path.join(cloud.dir, 'garages', garage, 'Резервные копии');
    // (a copy with his phone in it: the one of the day made anew when the server begins)
    await cloud.stop();
    fs.rmSync(folder, { recursive: true, force: true });
    await cloud.start();
    await until(() => fs.existsSync(folder) && fs.readdirSync(folder).some((f) => f.endsWith('.db')), 40_000);

    await owner.do(async (m) => {
      await m.db.db.orders.add(job('new', 1402));
      await m.db.db.items.add({ id: 'line', orderId: 'new', kind: 'labor', titleEn: 'WORK', qty: 1, unitPriceFils: 5000, approvalState: 'approved', done: false, createdAt: AT } as never);
    });
    await owner.sync();
    await mech.sync();
    // Sent, and never taken by the owner: after the return it is on his phone alone.
    await mech.do((m) => m.db.db.notes.add({ id: 'sent', orderId: 'new', kind: 'text', text: 'SENT NOTE', createdAt: AT }));
    await mech.sync();

    await cloud.stop();
    await cloud.cli('restore', garage);
    await cloud.start();

    await mech.do(async (m) => {
      const work = await import('../mechanicWork');
      await m.db.db.notes.add({ id: 'good', orderId: 'new', kind: 'text', text: 'GOOD NOTE', createdAt: AT });
      await work.markWork('line', true);
      await work.moveWork('new');
    });
    let st = await mech.sync();
    expect([st.lastError, st.refused, st.epoch]).toEqual([undefined, undefined, 1]);
    expect(st.pending).toBeGreaterThan(0);
    await mech.do(async (m) => {
      const d = m.db.db;
      expect([await d.orders.count(), (await d.items.get('line'))?.done, await d.notes.count()]).toEqual([2, true, 2]);
    });
    // (nothing new has come: not asked over and over)
    const pushes = asked.filter((u) => u.endsWith('/push')).length;
    await mech.sync();
    expect(asked.filter((u) => u.endsWith('/push')).length).toBe(pushes);

    await owner.sync();
    st = await mech.sync();
    expect([st.lastError, st.refused, st.pending, st.apart]).toEqual([undefined, undefined, 0, undefined]);
    const all = await kept(owner);
    expect(all.get('notes good')).toMatchObject({ text: 'GOOD NOTE' });
    expect(all.get('notes sent')).toMatchObject({ text: 'SENT NOTE' });
    expect(all.get('items line')).toMatchObject({ done: true, unitPriceFils: 5000 });
    expect(all.get('orders new')).toMatchObject({ stage: 'quality_check' });
  }, 90_000);
});

describe('two windows, and a change on its way while the base is handed over', () => {
  it('the answer to the first garage’s push is not taken by the second’s base; nothing of the second goes under the first’s key', async () => {
    const other = await new Device().open();
    await register(other, 'Third Auto', 'third.owner');
    await other.do(async (m) => {
      await m.db.db.orders.add(job('theirs', 501, { complaint: 'THIRD' }));
      await m.engine.syncNow();
    });
    const one = await new Device().open();
    await register(one, 'Fourth Auto', 'fourth.owner');
    await one.sync();
    const two = await one.device.open();
    const firstKey = await one.do(async (m) => m.config.syncConfig()!.token);
    await one.do((m) => m.db.db.orders.add(job('mine', 601, { complaint: 'FOURTH' })));
    const pushes: string[] = [];
    let fresh: Page | undefined;
    between = async (url, init) => {
      const key = new Headers(init?.headers).get('Authorization')?.slice(7);
      if (!url.endsWith('/api/via') && !url.endsWith('/api/sync/push')) return;
      const body = String(init?.body ?? '');
      if (!body.includes('"changes"')) return;
      pushes.push(`${key === firstKey ? 'first' : 'other'} ${body}`);
      if (fresh || key !== firstKey) return;
      // The push is at the server; before its answer comes back, the other window signs in to another garage.
      fresh = (await login(two, 'third.owner')).page;
      await fresh.sync();
    };
    const state = await one.do(async (m) => {
      await m.engine.syncNow();
      // (and tried again, as the timer would)
      await m.engine.syncNow();
      return [m.config.staleWindow(), await m.db.db.orders.update('theirs', { complaint: 'SPOILT' }).catch(() => 'refused')];
    });
    between = undefined;
    expect(state).toEqual([true, 'refused']);
    expect(pushes.some((p) => p.startsWith('first') && p.includes('FOURTH'))).toBe(true);
    expect(pushes.some((p) => p.startsWith('first') && /THIRD|SPOILT/.test(p))).toBe(false);
    expect(pushes.some((p) => p.startsWith('other') && p.includes('FOURTH'))).toBe(false);
    await fresh!.do(async (m) => {
      expect((await m.db.db.orders.toArray()).map((o) => [o.id, o.complaint])).toEqual([['theirs', 'THIRD']]);
      // (its own place in the third garage, not the one the old window had)
      expect(m.config.syncState()).toMatchObject({ refill: false });
      expect(m.identity.accountNow()?.garageName).toBe('Third Auto');
    });
    expect([...(await kept(other)).keys()].filter((k) => k.startsWith('orders '))).toEqual(['orders theirs']);
  }, 30_000);

  it('closed in the middle of it: the next start hands it over from the beginning', async () => {
    const page = await new Device().open();
    await register(page, 'Fifth Auto', 'fifth.owner');
    await page.do((m) => m.db.db.orders.add(job('fifth', 701)));
    await page.do(async (m) => {
      // (closed between the two words: the base’s mark not written yet)
      const was = localStorage.getItem('mygarage.base');
      await m.account.signOut();
      localStorage.setItem('mygarage.base', was ?? '');
      if (was === null) localStorage.removeItem('mygarage.base');
    });
    const next = await page.device.open();
    expect(await next.do(async (m) => [await m.db.db.orders.count(), m.config.syncConfig(), m.config.staleWindow()])).toEqual([0, null, false]);
  });
});

describe('signed out by the server', () => {
  it('it stops, keeps what has not gone, and sends it once the same person is in again', async () => {
    const owner = await new Device().open();
    await register(owner, 'Sixth Auto', 'sixth.owner');
    await owner.sync();
    const admin = await join(await invite(owner, 'admin'), 'sixth.admin');
    const device = (await owner.do((m) => m.account.team.devices())).find((d) => d.name === 'Android')!;
    await owner.do((m) => m.account.team.cutDevice(device.id));
    await admin.do((m) => m.db.db.orders.add(job('offline', 801, { complaint: 'KEPT' })));
    expect((await admin.sync()).lastError).toBe('revoked');
    const before = asked.length;
    await admin.sync();
    expect(asked.length, 'nothing is asked any more').toBe(before);
    expect(await admin.do((m) => m.engine.pendingCount())).toBe(1);
    const r = await login(admin, 'sixth.admin');
    expect(r.way).toEqual({ how: 'same' });
    await until(async () => (await kept(owner)).has('orders offline'));
    expect((await admin.sync()).lastError).toBeUndefined();

    // Another role — another device: what it held goes, all is taken anew.
    const me = (await owner.do((m) => m.account.team.members())).find((x) => x.login === 'sixth.admin')!;
    await owner.do((m) => m.account.team.setRole(me.id, 'mechanic'));
    expect((await admin.sync()).lastError).toBe('revoked');
    const low = await login(admin, 'sixth.admin');
    expect(low.way).toEqual({ how: 'other', unsent: 0 });
    await low.page.sync();
    expect(await low.page.do(async (m) => [m.identity.isMechanic(), await m.db.db.orders.count(), await m.db.db.expenseCategories.count(), (await m.db.db.settings.get('main'))?.vatRateBp])).toEqual([true, 1, 0, undefined]);
  }, 30_000);
});

describe('a garage that is set up already', () => {
  /** Its tax number, address and lists as its owner left them — no job in it yet. */
  const setUp = async (name: string, who: string) => {
    const page = await new Device().open();
    await register(page, name, who);
    await page.do(async (m) => {
      await m.settings.saveSettings({ trn: 'TRN-KEPT', address: 'Street 1' });
      const c = await m.db.db.expenseCategories.toCollection().first();
      await m.db.db.expenseCategories.update(c!.id, { nameRu: 'RENAMED' });
    });
    await page.sync();
    return page;
  };
  const same = async (page: Page, count: number) => {
    const all = await kept(page);
    expect(all.get('settings main')).toMatchObject({ trn: 'TRN-KEPT', address: 'Street 1' });
    const cats = [...all].filter(([k, d]) => k.startsWith('expenseCategories ') && d);
    expect([cats.length, cats.some(([, d]) => d!.nameRu === 'RENAMED')]).toEqual([count, true]);
  };
  const catsOf = async (page: Page) => page.do((m) => m.db.db.expenseCategories.count());

  it('made once more from another device by the same words: it is taken, nothing starter goes over it', async () => {
    const one = await setUp('Twice Auto', 'twice.owner');
    const n = await catsOf(one);
    let two = await new Device().open();
    await two.do(async (m) => {
      const p = await m.account.registerGarage(cloud.url, { garageName: 'Twice Auto', country: 'KZ', name: 'Owner of Twice Auto', login: 'twice.owner', password: PASSWORD, device: 'iPhone' });
      expect(p.fresh).toBe(false);
      expect(await m.account.wayOf(p, true)).toEqual({ how: 'take' });
      await m.account.enter(p, 'take');
    });
    two = await two.device.open();
    await two.sync();
    expect(await two.do((m) => m.settings.getSettings())).toMatchObject({ trn: 'TRN-KEPT' });
    await same(one, n);
    await one.sync();
    expect(await one.do((m) => m.settings.getSettings())).toMatchObject({ trn: 'TRN-KEPT' });
  }, 30_000);

  it('signed in to with work of one’s own on the device: asked, never sent over it by itself', async () => {
    const one = await setUp('Third Time Auto', 'third.time');
    const n = await catsOf(one);
    const two = await new Device().open();
    await two.do(async (m) => {
      await m.db.db.customers.add({ id: 'local', name: 'Local', phone: '', createdAt: AT } as never);
      const r = await m.account.signIn(cloud.url, { login: 'third.time', password: PASSWORD, device: 'iPhone' });
      if (!('pairing' in r)) throw new Error('a choice');
      expect((await m.account.wayOf(r.pairing, true)).how).toBe('ask');
      // (sent all the same — the lists and the settings stay out of it)
      await m.account.enter(r.pairing, 'send');
    });
    await two.sync();
    await same(one, n);
    expect((await kept(one)).get('customers local')).toMatchObject({ name: 'Local' });
  }, 30_000);

  it('the answer to the first try lost: the same device again makes it as if for the first time', async () => {
    const page = await new Device().open();
    const words = { garageName: 'Lost Auto', country: 'KZ', name: 'Owner', login: 'lost.owner', password: PASSWORD, device: 'iPhone' };
    await page.do(async (m) => {
      await m.account.registerGarage(cloud.url, words);
      const p = await m.account.registerGarage(cloud.url, words);
      expect([p.fresh, (await m.account.wayOf(p, true)).how]).toEqual([true, 'send']);
    });
  });
});

describe('the app killed: its localStorage comes back older than its base', () => {
  const snap = (page: Page) => page.do(async () => Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => [localStorage.key(i)!, localStorage.getItem(localStorage.key(i)!)!])));
  const putBack = (page: Page, was: Record<string, string>) =>
    page.do(async () => {
      localStorage.clear();
      for (const [k, v] of Object.entries(was)) localStorage.setItem(k, v);
    });
  const made = async (name: string, who: string) => {
    const page = await new Device().open();
    await register(page, name, who);
    await page.do(async (m) => {
      await m.settings.saveSettings({ trn: 'TRN-KEPT' });
      await m.db.db.orders.add(job('kept', 3001, { complaint: `OF ${name}` }));
    });
    await page.sync();
    return page;
  };

  it('after «Выйти»: signed out all the same; the same person in again gets all of it, the garage’s settings are as they were', async () => {
    let page = await made('Kill Auto', 'kill.owner');
    const watcher = (await login(await new Device().open(), 'kill.owner')).page;
    const cats = await page.do((m) => m.db.db.expenseCategories.count());
    const was = await snap(page);
    await page.do((m) => m.account.signOut());
    // (killed before the wipe, after it, and once more after a start: each time the storage is the old one)
    for (let i = 0; i < 3; i++) {
      await putBack(page, was);
      page = await page.device.open();
      expect(await page.do(async (m) => [m.identity.accountNow(), m.config.syncConfig(), await m.db.db.orders.count(), m.config.staleWindow()])).toEqual([undefined, null, 0, false]);
    }
    const r = await login(page, 'kill.owner');
    expect(r.way).toEqual({ how: 'take' });
    await r.page.sync();
    expect(await r.page.do((m) => m.db.db.orders.count())).toBe(1);
    const all = await kept(watcher);
    expect(all.get('settings main')).toMatchObject({ trn: 'TRN-KEPT' });
    expect([...all].filter(([k, d]) => k.startsWith('expenseCategories ') && d).length).toBe(cats);
  }, 30_000);

  it('after a move to another garage: that one’s, whatever the storage says; what was done there since goes to it', async () => {
    const other = await made('Other Kill Auto', 'other.kill');
    let page = await made('First Kill Auto', 'first.kill');
    const was = await snap(page);
    page = (await login(page, 'other.kill')).page;
    await page.sync();
    await page.do((m) => m.db.db.orders.add(job('since', 3002, { complaint: 'DONE SINCE' })));
    await putBack(page, was);
    page = await page.device.open();
    await page.sync();
    await page.do(async (m) => {
      expect(m.identity.accountNow()?.garageName).toBe('Other Kill Auto');
      expect((await m.db.db.orders.toArray()).map((o) => o.complaint).sort()).toEqual(['DONE SINCE', 'OF Other Kill Auto']);
    });
    expect((await kept(other)).get('orders since')).toMatchObject({ complaint: 'DONE SINCE' });
  }, 30_000);

  it('the storage gone altogether: whose the base is, is known — nothing of it goes to another garage', async () => {
    let page = await made('Gone Auto', 'gone.owner');
    await putBack(page, {});
    // (in the window still open)
    await page.do(async (m) => {
      const r = await m.account.signIn(cloud.url, { login: 'gone.owner', password: PASSWORD, device: 'iPhone' });
      expect('pairing' in r && (await m.account.wayOf(r.pairing, true)).how).toBe('same');
    });
    page = await page.device.open();
    expect(await page.do(async (m) => m.identity.accountNow()?.garageName)).toBe('Gone Auto');
    const empty = await new Device().open();
    await register(empty, 'Empty Auto', 'empty.owner');
    const r = await login(page, 'empty.owner');
    expect(r.way.how).toBe('other');
    await r.page.sync();
    expect([...(await kept(empty)).keys()].filter((k) => k.startsWith('orders '))).toEqual([]);
  }, 30_000);

  it('a mark nobody wrote whose it is: the base is taken anew, and the app does not open again for ever', async () => {
    let page = await made('Mark Auto', 'mark.owner');
    await page.do(async () => void (await (await import('./baseMark')).writeBase({ now: 'somebody' })));
    page = await page.device.open();
    await page.sync();
    await page.do((m) => m.db.db.orders.update('kept', { complaint: 'EDITED' }));
    const st = await page.sync();
    expect([page.moved, st.pending, st.lastError]).toEqual([false, 0, undefined]);
    expect((await kept(page)).get('orders kept')).toMatchObject({ complaint: 'EDITED' });
  }, 30_000);
});

describe('from a garage’s own server to this one', () => {
  it('a photo whose original is on the old server alone is told of and marked; its small ones go', async () => {
    const page = await new Device().open();
    await page.do(async (m) => {
      const d = m.db.db;
      await d.orders.add(job('o1', 3101));
      const img = (s: string) => new Blob([s], { type: 'image/jpeg' });
      for (const [id, row] of [['old', { up: 1, thumb: img('t'), card: img('c') }], ['here', { up: 1, thumb: img('t'), card: img('c'), blob: img('whole') }]] as const) {
        await d.media.add({ id, ownerType: 'order', ownerId: 'o1', slot: 'photo', kind: 'photo', mime: 'image/jpeg', size: 1, sha256: id, locked: false, createdAt: AT });
        await d.mediaBlobs.add({ id, ...row } as never);
      }
      expect(await m.account.originalsAway()).toBe(1);
    });
    await register(page, 'Moved Auto', 'moved.owner');
    const st = await page.sync();
    expect([st.pending, st.uploaded]).toEqual([0, 1]);
    await page.do(async (m) => {
      const cfg = m.config.syncConfig()!;
      const has = (id: string, v: 'blob' | 'thumb' | 'card') => m.api.hasFile(cfg, id, v);
      expect([await has('old', 'thumb'), await has('old', 'card'), await has('old', 'blob'), await has('here', 'blob')]).toEqual([true, true, false, true]);
      expect(await m.db.db.mediaBlobs.filter((r) => !!r.lost).primaryKeys()).toEqual(['old']);
    });
    expect((await kept(page)).has('media old')).toBe(true);
  }, 30_000);
});

describe('suspended', () => {
  it('a word of the old key that comes after the person is in again is not of the new one', async () => {
    const owner = await new Device().open();
    await register(owner, 'Late Auto', 'late.owner');
    await owner.sync();
    await owner.do(async (m) => {
      const old = m.config.syncConfig()!.token;
      await m.api.callJson(m.config.syncConfig()!, '/api/account/logout', { method: 'POST', body: {} });
      let first = true;
      between = async (url, init) => {
        if (!first || !url.endsWith('/push') && !url.endsWith('/api/via') || new Headers(init?.headers).get('Authorization') !== `Bearer ${old}`) return;
        first = false;
        const r = await m.account.signIn(cloud.url, { login: 'late.owner', password: PASSWORD, device: 'iPhone' });
        if ('pairing' in r) void m.account.enter(r.pairing, 'same');
        await until(() => m.config.syncConfig()!.token !== old);
      };
      await m.db.db.orders.add(job('late', 3201));
      await m.engine.syncNow();
      between = undefined;
      await until(async () => (await m.engine.pendingCount()) === 0);
      expect(first).toBe(false);
      expect(m.config.syncState().lastError).toBeUndefined();
    });
    expect((await kept(owner)).has('orders late')).toBe(true);
  }, 30_000);

  it('suspended before he signs in: known at once, not after the first write refused', async () => {
    const owner = await new Device().open();
    const { garage } = await register(owner, 'Asleep Auto', 'asleep.owner');
    await owner.sync();
    await cloud.cli('suspend', garage);
    const { page } = await login(await new Device().open(), 'asleep.owner');
    expect(await page.do(async (m) => m.config.syncState().suspended)).toBe(true);
    expect((await page.sync()).suspended).toBe(true);
    await cloud.cli('resume', garage);
    await page.do((m) => m.account.team.me());
    expect(await page.do(async (m) => m.config.syncState().suspended)).toBeUndefined();
  }, 30_000);

  it('reads on, keeps its own changes and says so; goes on by itself when the garage is active again', async () => {
    const owner = await new Device().open();
    const { garage } = await register(owner, 'Seventh Auto', 'seventh.owner');
    await owner.sync();
    const admin = await join(await invite(owner, 'admin'), 'seventh.admin');
    await admin.do((m) => m.db.db.orders.add(job('from-admin', 901)));
    await admin.sync();
    await cloud.cli('suspend', garage);
    await owner.do((m) => m.db.db.orders.add(job('waits', 902)));
    let st = await owner.sync();
    expect(st).toMatchObject({ suspended: true, pending: 1 });
    expect(st.lastError).toBeUndefined();
    expect(await owner.do((m) => m.db.db.orders.get('from-admin')), 'reading goes on').toBeTruthy();
    const tried = asked.filter((u) => u.endsWith('/push')).length;
    await owner.sync();
    expect(asked.filter((u) => u.endsWith('/push')).length, 'not sent over and over').toBe(tried);
    await cloud.cli('resume', garage);
    st = await owner.sync();
    expect(st.suspended).toBeUndefined();
    expect(st.pending).toBe(0);
    expect((await kept(owner)).has('orders waits')).toBe(true);
  }, 30_000);
});

describe('a mechanic’s device', () => {
  let owner: Page;
  let mech: Page;
  beforeAll(async () => {
    owner = await new Device().open();
    await register(owner, 'Eighth Auto', 'eighth.owner');
    await owner.do(async (m) => {
      const d = m.db.db;
      await d.customers.add({ id: 'c1', name: 'SECRET CUSTOMER', phone: '+77010000001', createdAt: AT } as never);
      await d.vehicles.add({ id: 'v1', make: 'Nissan', model: 'Patrol', plate: { emirate: 'DXB', code: 'A', number: '1' }, customerId: 'c1', createdAt: AT } as never);
      await d.orders.bulkAdd([job('o1', 1001), job('o2', 1002, { stage: 'diagnostics' })]);
      await d.items.add({ id: 'i1', orderId: 'o1', kind: 'part', titleEn: 'PADS', qty: 1, unitPriceFils: 777777, costPriceFils: 555555, approvalState: 'approved', done: false, createdAt: AT } as never);
      await d.notes.add({ id: 'n0', orderId: 'o1', kind: 'text', text: 'check the left side', createdAt: AT });
    });
    await owner.sync();
    mech = await join(await invite(owner, 'mechanic'), 'eighth.mech');
  }, 30_000);

  it('holds the work and no money, customer, or starter list', async () => {
    await mech.do(async (m) => {
      let all = '';
      for (const t of m.db.db.tables) all += JSON.stringify(await t.toArray());
      expect(all).toContain('PADS');
      expect(all).not.toMatch(/777777|555555|SECRET|7010000|Fils/);
      expect([await m.db.db.customers.count(), await m.db.db.expenseCategories.count(), await m.db.db.jobTemplates.count()]).toEqual([0, 0, 0]);
    });
  });

  it('his step, a line done, a note reach the garage; the prices there are as they were', async () => {
    await mech.do(async (m) => {
      const work = await import('../mechanicWork');
      const { addNote } = await import('../notes');
      await work.moveWork('o2').catch(() => undefined);
      await work.markWork('i1', true);
      expect((await work.moveWork('o1')).to).toBe('quality_check');
      await addNote('o1', { text: 'left pad was worn' });
      expect(m.identity.isMechanic()).toBe(true);
    });
    const st = await mech.sync();
    expect([st.lastError, st.refused, st.pending]).toEqual([undefined, undefined, 0]);
    const all = await kept(owner);
    expect(all.get('orders o1')).toMatchObject({ stage: 'quality_check', customerId: 'c1' });
    expect(all.get('orders o2')).toMatchObject({ stage: 'diagnostics' });
    expect(all.get('items i1')).toMatchObject({ done: true, unitPriceFils: 777777, costPriceFils: 555555 });
    expect([...all.values()].some((d) => d?.text === 'left pad was worn' && String(d.byUser).startsWith('u'))).toBe(true);
  });

  it('back into work after the check found a fault; «Отменить» of it — the check again', async () => {
    let undo: (() => Promise<void>) | undefined;
    const stage = async () => (await kept(owner)).get('orders o1');
    await mech.do(async () => {
      const work = await import('../mechanicWork');
      await work.moveWork('o1');
      await work.moveWork('o1', true);
    });
    await mech.sync();
    expect(await stage()).toMatchObject({ stage: 'in_progress' });
    expect((await stage())!.readyAt).toBeUndefined();
    await mech.do(async () => {
      const work = await import('../mechanicWork');
      await work.moveWork('o1');
      ({ undo } = await work.moveWork('o1', true));
      await undo();
    });
    await mech.sync();
    expect(await stage()).toMatchObject({ stage: 'quality_check' });
  });

  it('what the server refuses is put back and told of; the rest goes on', async () => {
    await mech.do(async (m) => {
      const d = m.db.db;
      await d.items.delete('i1');
      await d.orders.add(job('made', 1003));
      await d.notes.add({ id: 'good', orderId: 'o1', kind: 'text', text: 'after the refused ones', createdAt: AT });
      // (what no screen of his writes: not even sent)
      await d.expenses.add({ id: 'e1', amountFils: 1 } as never);
    });
    const st = await mech.sync();
    expect(st).toMatchObject({ refused: 2, pending: 0 });
    expect(st.lastError).toBeUndefined();
    await mech.do(async (m) => {
      expect(await m.db.db.items.get('i1')).toMatchObject({ titleEn: 'PADS', done: true });
      expect(await m.db.db.orders.get('made')).toBeUndefined();
    });
    const all = await kept(owner);
    expect([all.has('notes good'), all.has('orders made'), all.get('items i1')?.done, all.has('expenses e1')]).toEqual([true, false, true, false]);
    expect((await mech.sync()).refused).toBe(2);
  });
});

describe('brought back from a copy', () => {
  it('everything made after the copy comes back from the devices, files too; a closed app goes on from where it was', async () => {
    const owner = await new Device().open();
    const { garage } = await register(owner, 'Ninth Auto', 'ninth.owner');
    await owner.do((m) => m.db.db.orders.add(job('before', 1101, { complaint: 'AS IT WAS' })));
    await owner.sync();
    const mech = await join(await invite(owner, 'mechanic'), 'ninth.mech');
    const folder = path.join(cloud.dir, 'garages', garage);
    const copies = () => (fs.existsSync(path.join(folder, 'Резервные копии')) ? fs.readdirSync(path.join(folder, 'Резервные копии')).filter((f) => f.endsWith('.db')) : []);
    await until(() => copies().length, 60_000);

    await owner.do(async (m) => {
      const d = m.db.db;
      await d.orders.bulkAdd(Array.from({ length: 700 }, (_, i) => job(`after-${String(i).padStart(3, '0')}`, 1200 + i)));
      await d.orders.update('before', { complaint: 'CHANGED LATER' });
      await d.transaction('rw', d.media, d.mediaBlobs, async () => {
        await d.media.add({ id: 'shot', ownerType: 'order', ownerId: 'before', slot: 'photo', kind: 'photo', mime: 'image/jpeg', size: 3, sha256: 'x', locked: false, createdAt: AT });
        await d.mediaBlobs.add({ id: 'shot', blob: new Blob(['abc'], { type: 'image/jpeg' }), thumb: new Blob(['a'], { type: 'image/jpeg' }) } as never);
      });
    });
    await owner.sync();
    await mech.do((m) => m.db.db.notes.add({ id: 'his', orderId: 'before', kind: 'text', text: 'mine after the copy', createdAt: AT }));
    await mech.sync();
    expect((await owner.sync()).epoch).toBe(0);
    expect((await kept(owner)).has('notes his')).toBe(true);

    await cloud.stop();
    await cloud.cli('restore', garage);
    fs.rmSync(path.join(folder, 'Фото'), { recursive: true, force: true });
    for (const f of fs.readdirSync(folder, { recursive: true }) as string[]) if (/shot/.test(f) && fs.statSync(path.join(folder, f)).isFile()) fs.rmSync(path.join(folder, f));
    await cloud.start();

    // (what the server alone writes — the parts' confirmations: not sent, or it would come back as deleted)
    await owner.do(async (m) => {
      await m.engine.applyChanges([{ t: 'partChecks', k: 'check', d: { id: 'check', orderId: 'before' } }]);
    });
    // (made while it was away, not sent: a change as any other)
    await owner.do((m) => m.db.db.orders.add(job('offline', 2001)));
    // Closed in the middle: after the first part of it went.
    let parts = 0;
    between = (_url, init) => {
      if (String(init?.body ?? '').includes('"c":1') && ++parts === 2) throw new Error('the app was closed');
    };
    await owner.sync();
    between = undefined;
    const half = await owner.do(async (m) => m.config.syncState());
    expect(half.epoch).toBe(0);
    expect(half.again).toMatchObject({ epoch: 1 });
    const sentBefore = asked.length;
    const again = await owner.device.open();
    const st = await again.sync();
    expect(st.lastError).toBeUndefined();
    expect([st.epoch, st.again]).toEqual([1, undefined]);
    expect(asked.length).toBeGreaterThan(sentBefore);
    await mech.sync();

    const all = await kept(again);
    expect([...all.keys()].filter((k) => k.startsWith('orders after-')).length).toBe(700);
    expect(all.has('orders offline')).toBe(true);
    expect(all.has('media shot')).toBe(true);
    expect(all.get('notes his')).toMatchObject({ text: 'mine after the copy' });
    // (nothing is written over what the copy has)
    expect(all.get('orders before')).toMatchObject({ complaint: 'AS IT WAS' });
    for (const v of ['blob', 'thumb'] as const) expect(await again.do((m) => m.api.hasFile(m.config.syncConfig()!, 'shot', v))).toBe(true);
    expect(all.has('partChecks check')).toBe(false);
    expect(await again.do((m) => m.db.db.table('partChecks').get('check'))).toBeTruthy();
    // Once: the next time nothing is sent again.
    const pushes = asked.filter((u) => u.endsWith('/push')).length;
    await again.sync();
    expect(asked.filter((u) => u.endsWith('/push')).length).toBe(pushes);
  }, 120_000);
});

describe('links', () => {
  it('a customer’s, an owner’s and a mechanic’s link made in one garage open that one alone', async () => {
    const open = async (name: string, who: string) => {
      const page = await new Device().open();
      await register(page, name, who);
      await page.do(async (m) => {
        await m.db.db.orders.add(job('o1', 1301));
        await m.db.db.employees.put({ id: 'e1', name: 'Timur', role: 'mechanic', active: true, monthlySalaryFils: 0 });
      });
      await page.sync();
      return page;
    };
    const post = async (at: string, body: object) => {
      const r = await real(`${cloud.url}${at}`, { method: 'POST', body: JSON.stringify(body) });
      return { status: r.status, text: await r.text() };
    };
    const [x, y] = [await open('Tenth Auto', 'tenth.owner'), await open('Eleventh Auto', 'eleventh.owner')];
    const made = [];
    for (const [page, name] of [[x, 'Tenth Auto'], [y, 'Eleventh Auto']] as const)
      made.push(
        await page.do(async (m) => {
          const cfg = m.config.syncConfig()!;
          const ask = <T>(at: string, body: object) => m.api.callJson<T>(cfg, at, { method: 'POST', body });
          const id = `carlink${name.slice(0, 3).toLowerCase()}`;
          await ask('/api/client/page', { id, page: { garage: { name }, car: { title: 'Same car' } }, media: [] });
          const owner = (await ask<{ link: { key: string } }>('/api/owner', { do: 'make' })).link.key;
          const mechanic = (await ask<{ link: { key: string } }>('/api/parts', { do: 'myLink', employee: 'e1', op: 'operation-1' })).link.key;
          return { id, owner, mechanic };
        }),
      );
    for (const [i, name, other] of [[0, 'Tenth Auto', 'Eleventh Auto'], [1, 'Eleventh Auto', 'Tenth Auto']] as const) {
      const c = await (await real(`${cloud.url}/api/c/${made[i].id}`)).text();
      expect(c).toContain(name);
      expect(c).not.toContain(other);
      const feed = await post('/api/o', { k: made[i].owner, v: 'copy-0001', do: 'feed' });
      expect(feed.status).toBe(200);
      expect(feed.text).not.toContain(other);
      expect((await post('/api/m', { k: made[i].mechanic, do: 'view' })).text).toContain('newpin');
    }
    expect(new Set([...made.map((l) => l.owner), ...made.map((l) => l.mechanic)]).size).toBe(4);
  }, 30_000);
});

it('nobody but the commercial server was ever asked: no relay, no server on this computer', async () => {
  const page = await new Device().open();
  await register(page, 'Twelfth Auto', 'twelfth.owner');
  await page.do(async (m) => {
    expect(await m.engine.findServer(true)).toBe(false);
    expect(await m.engine.findNearServer()).toBe(false);
  });
  expect(asked.length).toBeGreaterThan(50);
  expect(asked.filter((u) => !u.startsWith(`${cloud.url}/api/`))).toEqual([]);
});
