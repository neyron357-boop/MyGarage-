import type { BlobPort } from '../db/idb/clone';

/*
 * Blob and File of this app. React Native's own keep the bytes on the native side, give them only later and do not know bytes made
 * here; these hold them — or know where to read them from: a photo of the database is read when it is looked at, not with its record.
 */
type Part = AppBlob | ArrayBuffer | ArrayBufferView | string;

const viewOf = (p: ArrayBuffer | ArrayBufferView) => (ArrayBuffer.isView(p) ? new Uint8Array(p.buffer, p.byteOffset, p.byteLength) : new Uint8Array(p));

export class AppBlob {
  readonly size: number;
  readonly type: string;
  /** @internal */ _read: (from: number, to: number) => Uint8Array;
  /** @internal A part of another: of which, and from where (handover.ts sends on what follows it). */ _of?: { whole: AppBlob; at: number };

  constructor(parts: Iterable<Part> = [], o: { type?: string } = {}) {
    const all = [...parts].map((p) => (p instanceof AppBlob ? p.bytesNow() : typeof p === 'string' ? new TextEncoder().encode(p) : viewOf(p)));
    // Always bytes of its own: what they were made of may change after.
    const whole = new Uint8Array(all.reduce((n, a) => n + a.length, 0));
    let at = 0;
    for (const a of all) (whole.set(a, at), (at += a.length));
    this.size = whole.length;
    this.type = (o.type ?? '').toLowerCase();
    this._read = (from, to) => whole.subarray(from, to);
  }

  /** Bytes read when they are asked for. */
  static later(read: (from: number, to: number) => Uint8Array, size: number, type: string): AppBlob {
    const b = new AppBlob([], { type });
    return Object.assign(b, { size, _read: read });
  }

  /** @internal — not to be changed: it may be the Blob's own memory. */
  bytesNow(): Uint8Array {
    return this._read(0, this.size);
  }
  async bytes(): Promise<Uint8Array> {
    return this.bytesNow().slice();
  }
  async arrayBuffer(): Promise<ArrayBuffer> {
    return this.bytesNow().slice().buffer as ArrayBuffer;
  }
  async text(): Promise<string> {
    return new TextDecoder().decode(this.bytesNow());
  }
  slice(from = 0, to = this.size, type = ''): AppBlob {
    const at = (n: number) => (n < 0 ? Math.max(0, this.size + n) : Math.min(n, this.size));
    const a = at(from);
    const size = Math.max(0, at(to) - a);
    // (only its own part is read: a video goes to the server by parts)
    const part = AppBlob.later((x, y) => (y > x ? this._read(a + x, a + y) : new Uint8Array(0)), size, type.toLowerCase());
    return Object.assign(part, { _of: { whole: this._of?.whole ?? this, at: (this._of?.at ?? 0) + a } });
  }
  get [Symbol.toStringTag]() {
    return 'Blob';
  }
}

export class AppFile extends AppBlob {
  readonly name: string;
  readonly lastModified: number;
  constructor(parts: Iterable<Part>, name: string, o: { type?: string; lastModified?: number } = {}) {
    super(parts, o);
    this.name = name;
    this.lastModified = o.lastModified ?? Date.now();
  }
  get [Symbol.toStringTag]() {
    return 'File';
  }
}

export function base64(bytes: Uint8Array): string {
  let s = '';
  // By pieces: a call with a photo's every byte as an argument is more than the stack holds.
  for (let i = 0; i < bytes.length; i += 0x3000) s += btoa(String.fromCharCode(...bytes.subarray(i, i + 0x3000)));
  return s;
}

type Ear = ((ev: { target: AppFileReader }) => unknown) | null;

/** What the app uses of FileReader: a Blob as a data URL, as text, as bytes. */
export class AppFileReader {
  result: string | ArrayBuffer | null = null;
  error: unknown = null;
  onload: Ear = null;
  onerror: Ear = null;
  onloadend: Ear = null;
  private go(b: AppBlob, as: (bytes: Uint8Array) => string | ArrayBuffer) {
    setTimeout(() => {
      try {
        this.result = as(b.bytesNow());
        this.onload?.({ target: this });
      } catch (e) {
        this.error = e;
        this.onerror?.({ target: this });
      }
      this.onloadend?.({ target: this });
    }, 0);
  }
  readAsDataURL(b: AppBlob) {
    this.go(b, (x) => `data:${b.type || 'application/octet-stream'};base64,${base64(x)}`);
  }
  readAsText(b: AppBlob) {
    this.go(b, (x) => new TextDecoder().decode(x));
  }
  readAsArrayBuffer(b: AppBlob) {
    this.go(b, (x) => x.slice().buffer as ArrayBuffer);
  }
}

/** For the database: a Blob it gives reads its bytes from SQLite only when somebody asks. */
export const appBlobs: BlobPort = {
  is: (v): v is AppBlob => v instanceof AppBlob,
  read: async (b) => (b as AppBlob).bytesNow(),
  make(load, { type, size, name, lastModified }) {
    if (name === undefined) return AppBlob.later(load, size, type);
    return Object.assign(new AppFile([], name, { type, lastModified }), { size, _read: load });
  },
};
