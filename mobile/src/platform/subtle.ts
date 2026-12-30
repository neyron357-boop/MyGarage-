import 'dexie';
import { gcm } from '@noble/ciphers/aes.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';

/*
 * `crypto.subtle` as much as the app asks of it: SHA-256 (a file's print, the garage's channel) by the system, HMAC-SHA-256 and the opening
 * of AES-256-GCM (the server's new address, app/src/services/sync/relay.ts) by @noble — audited, the same code here and in the tests.
 *
 * Dexie is loaded first, on purpose: loading, it would take the Promise of `subtle` for the engine's own and lose its transactions here.
 */
type Data = ArrayBuffer | ArrayBufferView;
const bytes = (d: Data) => (ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d));
const own = (b: Uint8Array) => b.slice().buffer as ArrayBuffer;
const no = (what: string) => new Error(`crypto.subtle: no ${what} here`);
interface Key {
  name: 'HMAC' | 'AES-GCM';
  raw: Uint8Array;
}

export const subtleOf = (digest: (data: Uint8Array) => Promise<ArrayBuffer>) => ({
  async digest(name: string, data: Data): Promise<ArrayBuffer> {
    if (name !== 'SHA-256') throw no(name);
    return digest(bytes(data));
  },
  async importKey(form: string, raw: Data, how: string | { name: string; hash?: string }): Promise<Key> {
    const name = typeof how === 'string' ? how : how.name;
    if (form !== 'raw' || (name !== 'AES-GCM' && !(name === 'HMAC' && (how as { hash?: string }).hash === 'SHA-256'))) throw no(name);
    return { name, raw: bytes(raw).slice() };
  },
  async sign(how: string, key: Key, data: Data): Promise<ArrayBuffer> {
    if (how !== 'HMAC' || key.name !== how) throw no(how);
    return own(hmac(sha256, key.raw, bytes(data)));
  },
  /** Throws at a wrong key, another topic, a byte changed: the tag is checked before anything is given. */
  async decrypt(how: { name: string; iv: Data; additionalData?: Data }, key: Key, data: Data): Promise<ArrayBuffer> {
    if (how.name !== 'AES-GCM' || key.name !== how.name) throw no(how.name);
    return own(gcm(key.raw, bytes(how.iv), how.additionalData && bytes(how.additionalData)).decrypt(bytes(data)));
  },
});
