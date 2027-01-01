import type { AppBlob } from './blob';

/*
 * The app's files on their way to the garage's server (app/src/services/sync/api.ts `putFile`) go on when the app is put away. The syncing
 * itself is not touched: this stands in `fetch` and answers it as the server would.
 *
 *   · a small one (a photo, its card) goes as ever — the half a minute iOS gives an app put away is enough; not enough, or no network —
 *     it is given to iOS;
 *   · a big one is iOS's from the start (a background URLSession: what is begun on the screen goes on at full speed after it; what is begun
 *     behind it iOS puts off as it likes): not the part asked for but all the rest of the file.
 *
 * Whoever sends, where to go on from is said by the server: it keeps what came of a request cut off and takes nothing out of its place.
 * Do not weaken: a request from the very beginning (`at=0`) throws away what the server has, and iOS repeats a request that broke by
 * itself — so only a short one ever begins there, and only when the server has said it has nothing.
 */
export const BIG = 2 * 1024 * 1024;
export const FIRST = 256 * 1024;
/** The garage's tunnel takes no request over 100 MB. */
const MOST = 80 * 1024 * 1024;
/** Seconds before the end of the app's time when what is still on its way is given to iOS. */
const LATE = 6;
const STALLED = 60_000;

export interface Upload {
  done: Promise<{ status: number; body: string }>;
  cancel(): void;
}
export interface Ios {
  hidden(): boolean;
  /** Seconds the app put away still has. */
  left(): number;
  /** Told when the app is on the screen again. */
  onFront(fn: () => void): () => void;
  /** The bytes given to iOS: it sends them whatever becomes of the app; `moved` — some went. */
  upload(bytes: AppBlob, url: string, headers: Record<string, string>, moved: () => void): Upload;
}
/** A check lets nothing out of this computer (check/onlyLocal.ts); iOS's uploads do not go through `fetch`. And how many were given to it. */
export const gate = { ok: (_url: string): boolean => true, given: 0, refused: 0, bytes: 0 };

interface Put {
  id: string;
  whole: AppBlob;
  /** Where the asked part begins; none — the file is asked to go whole. */
  at?: number;
  size: number;
  headers: Record<string, string>;
  /** The address of a part. */
  to(at: number): { url: string; headers: Record<string, string> };
}
type Said = { status: number; body: string };

const PATH = /^(\/api\/media\/[^/?]+\/(?:blob|card|thumb))(?:\?at=(\d+)&total=(\d+))?$/;
const offline = () => new TypeError('Network request failed');
/** The server's answer as the syncing reads it (api.ts, route.ts). */
const answer = ({ status, body }: Said) =>
  ({ ok: status >= 200 && status < 300, status, statusText: '', headers: { get: (n: string) => (n.toLowerCase() === 'x-via-ok' ? '1' : null) }, json: async () => JSON.parse(body), text: async () => body }) as unknown as Response;

/** A file of the garage's being put, whichever of the server's two ways (sync/route.ts); anything else — none of this one's business. */
function readPut(to: unknown, init: RequestInit): Put | undefined {
  if (init.method !== 'PUT' || typeof to !== 'string') return undefined;
  const headers = (init.headers ?? {}) as Record<string, string>;
  const via = headers['X-Path'];
  const u = new URL(to);
  const m = PATH.exec(via ?? u.pathname + u.search);
  const body = init.body as unknown as AppBlob;
  if (!m || typeof body?._read !== 'function' || !body.size) return undefined;
  const whole = body._of?.whole ?? body;
  const at = m[2] === undefined ? undefined : Number(m[2]);
  // Not a part of the file as it lies here: goes as it is.
  if (at === undefined ? body._of && body.size !== whole.size : (body._of?.at ?? 0) !== at || whole.size !== Number(m[3])) return undefined;
  const { 'X-Size': _, ...rest } = headers;
  const part = (n: number) => `${m[1]}?at=${n}&total=${whole.size}`;
  return { id: m[1], whole, at, size: body.size, headers, to: (n) => (via ? { url: to, headers: { ...rest, 'X-Path': part(n) } } : { url: u.origin + part(n), headers: rest }) };
}

export function carrying(own: typeof fetch, ios: Ios): typeof fetch {
  /** Addresses that sent the app on to another one. iOS follows such an answer behind the app without asking, the device's key with it: nothing is given to iOS there. */
  const astray = new Set<string>();
  const plain: typeof fetch = async (to, init) => {
    const res = await own(to, init);
    if (typeof to === 'string') astray[res.redirected ? 'add' : 'delete'](new URL(to).origin);
    return res;
  };
  const late = () => ios.hidden() && ios.left() < LATE;

  /** iOS's own sending does not work now (its service is down): until then big files go as every other, by their parts. */
  let without = 0;

  /** By iOS. `null` — taken back: begun behind the screen it would go at iOS's leisure, and the app is in front again. */
  async function byIos(url: string, headers: Record<string, string>, bytes: AppBlob): Promise<Said | null> {
    if (!gate.ok(url) || astray.has(new URL(url).origin)) throw offline();
    let at = Date.now();
    let tick = at;
    let back = false;
    const from = at;
    let went = false;
    let given = true;
    gate.given++;
    gate.bytes += bytes.size;
    const up = ios.upload(bytes, url, headers, () => {
      at = Date.now();
      went = true;
    });
    const off = ios.hidden()
      ? ios.onFront(() => {
          back = true;
          up.cancel();
        })
      : undefined;
    // Nothing goes though the app looks on: given up, the syncing finds out why (a new address). Time asleep is not counted.
    const watch = setInterval(() => {
      const now = Date.now();
      if (ios.hidden() || now - tick > 15_000) at = now;
      tick = now;
      if (now - at > STALLED) {
        given = false;
        up.cancel();
      }
    }, 5000);
    try {
      return await up.done;
    } catch {
      if (back) return null;
      if (given && !went && Date.now() - from < 5000) {
        gate.refused++;
        without = Date.now() + STALLED;
      }
      throw offline();
    } finally {
      off?.();
      clearInterval(watch);
    }
  }

  /** A short request: the app's own while it has the time, iOS's after that or without a network. */
  async function short(url: string, init: RequestInit, bytes: AppBlob): Promise<Response> {
    for (;;) {
      if (!late()) {
        const ctl = new AbortController();
        const stop = () => ctl.abort();
        if (init.signal?.aborted) stop();
        init.signal?.addEventListener('abort', stop);
        const watch = setInterval(() => late() && stop(), 1000);
        try {
          return await plain(url, { ...init, signal: ctl.signal });
        } catch (e) {
          if (!ios.hidden()) throw e;
        } finally {
          clearInterval(watch);
          init.signal?.removeEventListener('abort', stop);
        }
      }
      const said = await byIos(url, init.headers as Record<string, string>, bytes);
      if (said) return answer(said);
    }
  }

  /** One request of a big file; `null` — taken back from iOS. */
  async function part(p: Put, at: number, size: number, how: 'short' | 'ios'): Promise<Said | null> {
    const { url, headers } = p.to(at);
    const bytes = p.whole.slice(at, at + size, p.whole.type);
    if (how === 'ios') return byIos(url, headers, bytes);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), Math.max(STALLED, size / 50));
    try {
      const res = await short(url, { method: 'PUT', headers, body: bytes as unknown as BodyInit, signal: ctl.signal, cache: 'no-store' }, bytes);
      return { status: res.status, body: await res.text() };
    } finally {
      clearTimeout(timer);
    }
  }

  /** What the server has of the file: asked by its second byte alone — out of place, or rightly there; never the beginning anew. */
  const ask = async (p: Put): Promise<Said> => (await part(p, 1, 1, 'short'))!;
  const read = (r: Said): { size?: number; have?: number } => {
    try {
      return JSON.parse(r.body);
    } catch {
      return {};
    }
  };

  /** Files this run of the app has begun: of the others the server is asked first — the app before may have sent some of it, or all. */
  const begun = new Set<string>();

  async function big(p: Put): Promise<Response> {
    const total = p.whole.size;
    let at = p.at ?? 0;
    for (let still = 0; ; ) {
      let r: Said | null;
      if (!begun.has(p.id)) {
        r = await ask(p);
        if (r.status === 409 && !read(r).have) {
          const { url, headers } = p.to(0);
          const there = await plain(url.replace(/\?.*$/, ''), { method: 'HEAD', cache: 'no-store', headers: headers['X-Path'] ? { ...headers, 'X-Path': p.id } : headers });
          if (there.ok && Number(there.headers.get('Content-Length')) === total) r = { status: 200, body: JSON.stringify({ ok: true, size: total }) };
        }
        if (r.status === 409 || r.status === 200) begun.add(p.id);
      } else {
        const byParts = () => part(p, at, p.at === undefined ? BIG : p.size, 'short');
        if (!at) r = await part(p, 0, FIRST, 'short');
        else if (Date.now() < without) r = await byParts();
        else
          r = await part(p, at, MOST, 'ios').catch((e) => {
            if (Date.now() < without) return byParts();
            throw e;
          });
        r ??= await ask(p);
      }
      const { size, have } = read(r);
      // A part was asked for: the syncing goes on from the answer. The whole file — here, to its end.
      if (p.at !== undefined || size !== undefined || !Number.isSafeInteger(have) || (r.status !== 200 && r.status !== 409)) return answer(r);
      if (have! > at) still = 0;
      else if (++still > 12) throw offline();
      at = have!;
    }
  }

  return async (to, init = {}) => {
    const p = readPut(to, init);
    if (!p) return plain(to, init);
    if (p.whole.size > BIG) return big(p);
    return short(to as string, init, init.body as unknown as AppBlob);
  };
}
