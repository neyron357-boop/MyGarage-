import fs from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { httpError } from './store.mjs';

/*
 * A file that comes in parts (v1.19 the garage's own files; v1.141.1 a file for a WhatsApp chat too — the owner: «почему
 * большие файлы не получается отправить по ватсапу, очень долгая загрузка и не идет»). What came stays, also of a part cut
 * off halfway: the device goes on from where the file ends, it never begins again.
 *
 * One writer a file: a phone gives a part up and sends it anew while the tunnel still brings the old one's last bytes —
 * the older is cut and has ended before the newer looks where the file ends, so the two are never mixed.
 */
export const sizeOf = (file) => fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0;

export function createUploads() {
  const active = new Map();
  /**
   * The request's bytes put on the end of `file`: `{ have }` — how much of it is here; `{ have, moved: true }` — the part
   * does not begin where the file ends, nothing was taken. `whole(file)` — the last part came: run before anybody else
   * may write it, its answer in `done`.
   */
  return async function take(file, req, { at, total, whole }) {
    const before = active.get(file);
    let end;
    const me = { req, ended: new Promise((r) => (end = r)) };
    active.set(file, me);
    try {
      if (before) {
        before.req.destroy();
        await before.ended;
      }
      if (active.get(file) !== me || req.destroyed) throw httpError(499, 'a newer part came');
      // From the beginning: what was here is another try's. A part of nothing only asks how much came.
      if (at === 0 && req.headers['content-length'] !== '0') fs.rmSync(file, { force: true });
      const have = sizeOf(file);
      if (have !== at) {
        req.resume();
        return { have, moved: true };
      }
      if (at + (Number(req.headers['content-length']) || 0) > total) throw httpError(413, 'part too large');
      let size = 0;
      try {
        await pipeline(
          req,
          async function* (source) {
            for await (const chunk of source) {
              size += chunk.length;
              if (at + size > total) throw httpError(413, 'part too large');
              yield chunk;
            }
          },
          fs.createWriteStream(file, { flags: 'a' }),
        );
      } catch (e) {
        // The device went away in the middle: what came is kept (not a fault of the server's — no error in its log). A disk that
        // does not take it is one: said and logged as it is.
        if (!e.status && (e.code === 'ECONNRESET' || e.code === 'ERR_STREAM_PREMATURE_CLOSE' || e.name === 'AbortError')) throw httpError(499, 'cut off');
        throw e;
      }
      const now = at + size;
      return now === total && whole ? { have: now, done: await whole(file) } : { have: now };
    } finally {
      if (active.get(file) === me) active.delete(file);
      end();
    }
  };
}
