import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetPartSize } from './sync/parts';

/*
 * v1.141.1, the owner: «почему большие файлы не получается отправить по ватсапу, очень долгая загрузка и не идет»: a file for a
 * chat in parts — a break costs a part, the sending is asked for once all of it is there, one message however often asked.
 */
vi.mock('./sync/config', async (real) => ({ ...(await real<typeof import('./sync/config')>()), syncConfig: () => ({ url: 'https://garage.test', token: 't', deviceId: 'd', name: 'phone' }) }));

const wa = await import('./whatsapp');
const MB = 1024 * 1024;
const CHAT = '971500000001@c.us';

const srv = { have: 0, asked: [] as { path: string; at: number; n: number }[], sends: 0, goes: 0, parts: true, lose: (_at: number) => false as boolean, going: 0, dropAnswer: 0, unsure: false, again: [] as (string | null)[], texts: 0, noText: 0 };

class FakeXhr {
  upload: { onprogress?: (e: { loaded: number; total: number; lengthComputable: boolean }) => void; onload?: () => void } = {};
  onload?: () => void;
  onerror?: () => void;
  onabort?: () => void;
  status = 0;
  statusText = '';
  responseText = '';
  private url = new URL('https://x');
  private gone = false;
  open(_m: string, url: string) {
    this.url = new URL(url);
  }
  setRequestHeader() {}
  abort() {
    this.gone = true;
    this.onabort?.();
  }
  send(body: Blob) {
    setTimeout(() => {
      if (this.gone) return;
      const path = this.url.pathname;
      const at = Number(this.url.searchParams.get('at'));
      srv.asked.push({ path, at, n: body.size });
      if (path.endsWith('/part')) {
        if (!srv.parts) return this.end(404, {});
        if (at === 0 && body.size) srv.have = 0;
        if (at !== srv.have) return this.end(200, { ok: true, have: srv.have });
        if (srv.lose(at)) {
          srv.have += Math.floor(body.size / 2);
          return this.onerror?.();
        }
        srv.have += body.size;
        this.upload.onprogress?.({ loaded: body.size, total: body.size, lengthComputable: true });
        this.upload.onload?.();
        return this.end(200, { ok: true, have: srv.have });
      }
      srv.sends++;
      this.end(200, { ok: true, msg: { id: 'true_x_1', chat: CHAT, t: 1, me: true, type: 'video', text: '', ack: 1 } });
    }, 1);
  }
  private end(status: number, body: unknown) {
    this.status = status;
    this.responseText = JSON.stringify(body);
    this.onload?.();
  }
}

const file = (size: number) => new Blob([new Uint8Array(size)], { type: 'video/mp4' });

beforeEach(() => {
  resetPartSize();
  Object.assign(srv, { have: 0, asked: [], sends: 0, goes: 0, parts: true, lose: () => false, going: 0, dropAnswer: 0, unsure: false, again: [], texts: 0, noText: 0 });
  vi.stubGlobal('XMLHttpRequest', FakeXhr);
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(input);
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (url.pathname === '/api/wa/status') return json({ ok: true, available: true, on: true, phase: 'ready', linked: true, state: { phase: 'ready' } });
    if (url.pathname === '/api/wa/file') {
      srv.goes++;
      if (srv.have !== Number(url.searchParams.get('total'))) return json({ ok: false, have: srv.have });
      srv.again.push(url.searchParams.get('again'));
      if (srv.unsure && !url.searchParams.get('again')) return json({ ok: false, unsure: true });
      if (srv.dropAnswer-- > 0) throw new TypeError('network');
      if (srv.going-- > 0) return json({ ok: true, going: true });
      srv.sends = 1;
      return json({ ok: true, msg: { id: 'true_x_2', chat: CHAT, t: 1, me: true, type: 'video', text: '', ack: 1 } });
    }
    if (url.pathname === '/api/wa/send') {
      srv.texts++;
      if (srv.noText-- > 0) throw new TypeError('network');
      return json({ ok: true, msg: { id: 'true_x_3', chat: '971500000002@c.us', t: 2, me: true, type: 'chat', text: 'Hi', ack: 1 } });
    }
    return json({ ok: true });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('a big file to a chat', () => {
  it('ready', async () => {
    await wa.refreshWa();
    expect(wa.waReady()).toBe(true);
  });

  it('in parts, then asked to send while WhatsApp takes it — one message', async () => {
    srv.going = 3;
    const m = await wa.sendWaFile(CHAT, file(9 * MB), { name: 'v.mp4' });
    expect(m.id).toBe('true_x_2');
    expect(srv.have).toBe(9 * MB);
    expect(srv.asked.filter((a) => a.path.endsWith('/part')).length).toBeGreaterThan(1);
    expect(srv.goes).toBe(4);
  });

  it('the line breaks halfway: on from there, the start is not sent again', async () => {
    let n = 0;
    srv.lose = (at) => at > 0 && n++ < 2;
    await wa.sendWaFile(CHAT, file(9 * MB), { name: 'v.mp4' });
    expect(srv.asked.filter((a) => a.at === 0)).toHaveLength(1);
    expect(srv.have).toBe(9 * MB);
  }, 15_000);

  it('the answer lost: asked again, not sent again', async () => {
    srv.dropAnswer = 1;
    const parts = () => srv.asked.length;
    await wa.sendWaFile(CHAT, file(3 * MB), { name: 'v.mp4' });
    expect(srv.goes).toBe(2);
    expect(parts()).toBe(2);
  });

  it('«×» while it goes up: stopped, WhatsApp was never asked', async () => {
    const going = wa.sendWaFile(CHAT, file(9 * MB), { name: 'v.mp4' });
    const end = expect(going).rejects.toMatchObject({ code: 'wa.err.stopped' });
    await new Promise((r) => setTimeout(r, 0));
    const id = [...(wa.waStore().messages[CHAT] ?? [])].reverse().find((m) => m.pending)!.id;
    wa.stopWaUpload(id);
    await end;
    expect(srv.goes).toBe(0);
  });

  it('not known whether it went: said so, not asked by itself; «Повторить» is a new try', async () => {
    srv.unsure = true;
    const e = await wa.sendWaFile(CHAT, file(3 * MB), { name: 'v.mp4', queue: true }).catch((x) => x as { code: string });
    expect(e).toMatchObject({ code: 'wa.err.unsure' });
    const id = [...(wa.waStore().messages[CHAT] ?? [])].reverse().find((m) => m.failed && m.err === 'wa.err.unsure')!.id;
    await wa.retryWa(CHAT, id);
    expect(srv.again[0]).toBeNull();
    expect(srv.again.at(-1)).toBeTruthy();
    expect(srv.goes).toBe(2);
  });

  it('a big file waiting does not hold the words to another chat', async () => {
    let first = true;
    srv.lose = () => (first ? ((first = false), true) : false);
    srv.going = 1e9;
    const big = wa.sendWaFile(CHAT, file(3 * MB), { name: 'v.mp4', queue: true }).catch(() => undefined);
    srv.noText = 1;
    await wa.sendWaText('971500000002@c.us', 'Hi', undefined, { queue: true });
    expect(srv.texts).toBe(2);
    srv.going = 0;
    await big;
  }, 15_000);

  it('a small file goes whole, in one request', async () => {
    await wa.sendWaFile(CHAT, file(300_000), { name: 'a.pdf', doc: true });
    expect(srv.asked.map((a) => a.path)).toEqual(['/api/wa/file']);
  });

  it('a server from before it (404): whole, as it was', async () => {
    srv.parts = false;
    await wa.sendWaFile(CHAT, file(3 * MB), { name: 'v.mp4' });
    expect(srv.asked.at(-1)).toMatchObject({ path: '/api/wa/file', n: 3 * MB });
    expect(srv.sends).toBe(1);
  });
});
