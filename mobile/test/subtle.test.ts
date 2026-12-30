import { webcrypto } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { subtleOf } from '../src/platform/subtle';
import { networkWatch } from '../src/platform/networkWatch';
import { channelOf, openAddress, readRelay } from '../../app/src/services/sync/relay';
import * as server from '../../server/src/relay.mjs';

const mine = subtleOf(async (d) => webcrypto.subtle.digest('SHA-256', d as Uint8Array<ArrayBuffer>));
const random = (n: number) => webcrypto.getRandomValues(new Uint8Array(n));
const hex = (b: ArrayBuffer | Uint8Array) => Buffer.from(b as ArrayBuffer).toString('hex');
async function as<T>(subtle: unknown, fn: () => Promise<T>): Promise<T> {
  vi.stubGlobal('crypto', { subtle });
  try {
    return await fn();
  } finally {
    vi.unstubAllGlobals();
  }
}

it('HMAC-SHA-256 and AES-256-GCM: the known answers (RFC 4231, the GCM specification), and the same as WebCrypto', async () => {
  const key = await mine.importKey('raw', Buffer.from('Jefe'), { name: 'HMAC', hash: 'SHA-256' });
  expect(hex(await mine.sign('HMAC', key, Buffer.from('what do ya want for nothing?')))).toBe('5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843');
  const zero = await mine.importKey('raw', new Uint8Array(32), 'AES-GCM');
  expect(hex(await mine.decrypt({ name: 'AES-GCM', iv: new Uint8Array(12) }, zero, Buffer.from('cea7403d4d606b6e074ec5d3baf39d18d0d1c8a799996bf0265b98b5d48ab919', 'hex')))).toBe('0'.repeat(32));
  const real = webcrypto.subtle;
  for (let i = 0; i < 200; i++) {
    const [k, iv, about, text] = [random(32), random(12), random(i % 40), random(i * 3)];
    const theirs = await real.importKey('raw', k, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    expect(hex(await mine.sign('HMAC', await mine.importKey('raw', k, { name: 'HMAC', hash: 'SHA-256' }), text))).toBe(hex(await real.sign('HMAC', theirs, text)));
    const how = { name: 'AES-GCM', iv, additionalData: about };
    const sealed = new Uint8Array(await real.encrypt(how, await real.importKey('raw', k, 'AES-GCM', false, ['encrypt']), text));
    const own = await mine.importKey('raw', k, 'AES-GCM');
    expect(hex(await mine.decrypt(how, own, sealed))).toBe(hex(text));
    sealed[i % sealed.length] ^= 1 << i % 8;
    await expect(mine.decrypt(how, own, sealed)).rejects.toThrow();
  }
});

it('what the garage’s server leaves is opened, as the web app opens it; anything else is not', async () => {
  for (let i = 0; i < 20; i++) {
    const token = Buffer.from(random(32)).toString('base64url');
    const theirs = server.channelOf(server.keyHash(token));
    const [ch, web] = [await as(mine, () => channelOf(token)), await as(webcrypto.subtle, () => channelOf(token))];
    expect(ch).toEqual(web);
    expect([ch!.topic, Buffer.from(ch!.key).toString('base64url')]).toEqual([theirs.topic, theirs.key]);
    const text = server.sealAddress(theirs.key, theirs.topic, `https://new-${i}.example`, 1000 + i);
    const open = (key: Uint8Array<ArrayBuffer>, topic: string, what: string) => as(mine, () => openAddress(key, topic, what));
    expect(await open(ch!.key, ch!.topic, text)).toEqual({ u: `https://new-${i}.example`, t: 1000 + i });
    expect(await open(ch!.key, 'another', text)).toBeUndefined();
    expect(await open(random(32), ch!.topic, text)).toBeUndefined();
    const [v, iv, body] = text.split('.');
    const raw = Buffer.from(body, 'base64url');
    raw[(i * 7) % raw.length] ^= 1;
    expect(await open(ch!.key, ch!.topic, [v, iv, raw.toString('base64url')].join('.'))).toBeUndefined();
    expect(await open(ch!.key, ch!.topic, [v, iv, raw.subarray(0, 8).toString('base64url')].join('.'))).toBeUndefined();
  }
});

it('without `subtle` the relay is not asked at all', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  expect(await as(undefined, () => readRelay('http://localhost:1', 'key'))).toBeUndefined();
  expect(fetch).not.toHaveBeenCalled();
});

it('the network as iOS tells it → `online`, `offline`', () => {
  const said: string[] = [];
  const hear = networkWatch((x) => said.push(x));
  hear({ type: 'WIFI', isConnected: true });
  hear({ type: 'WIFI', isConnected: true });
  hear({ type: 'NONE', isConnected: false });
  hear({ type: 'CELLULAR', isConnected: true });
  hear({ type: 'WIFI', isConnected: true });
  expect(said).toEqual(['online', 'offline', 'online', 'online']);
});
