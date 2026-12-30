import { CryptoDigestAlgorithm, digest } from 'expo-crypto';
import { subtleOf } from './subtle';

/** Given only now, Dexie loaded (subtle.ts): install.ts, before it, puts `crypto` without it. */
Object.assign(globalThis.crypto, { subtle: subtleOf((data) => digest(CryptoDigestAlgorithm.SHA256, data as Uint8Array<ArrayBuffer>)) });
