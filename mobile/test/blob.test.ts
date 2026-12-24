import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { openNodeSqlite } from '../src/db/idb/driverNode';
import { IdbFactory } from '../src/db/idb/idb';
import { AppBlob, AppFile, AppFileReader, appBlobs, base64 } from '../src/platform/blob';

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

test('a Blob of the iPhone: its parts, its slices, its text', async () => {
  const src = new Uint8Array([1, 2, 3]);
  const b = new AppBlob([src, new Uint8Array([4]).buffer, 'жé', new AppBlob(['!'])], { type: 'Image/JPEG' });
  src[0] = 9;
  expect([b.size, b.type, String(b)]).toEqual([9, 'image/jpeg', '[object Blob]']);
  expect([...new Uint8Array(await b.arrayBuffer())]).toEqual([1, 2, 3, 4, 208, 182, 195, 169, 33]);
  expect(await b.slice(4, -1).text()).toBe('жé');
  expect([b.slice(7, 2).size, b.slice(-1).size, b.slice(0, 99).size]).toEqual([0, 1, 9]);
  (await b.bytes())[0] = 77;
  expect((await b.bytes())[0]).toBe(1);
});

test('FileReader gives a data URL, a large one whole', async () => {
  const bytes = Uint8Array.from({ length: 100_001 }, (_, i) => (i * 7) & 255);
  expect(base64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
  const r = new AppFileReader();
  const done = new Promise((ok) => (r.onload = ok));
  r.readAsDataURL(new AppBlob([bytes], { type: 'image/png' }));
  await done;
  expect(r.result).toBe(`data:image/png;base64,${Buffer.from(bytes).toString('base64')}`);
});

test('a photo is read from the database when asked for, and outlives its record', async () => {
  dirs.push(mkdtempSync(join(tmpdir(), 'mg-blob-')));
  const sql = openNodeSqlite(join(dirs[0], 'a.db'));
  let reads = 0;
  const counted = { ...sql, prepare: (text: string) => {
    const st = sql.prepare(text);
    return text.startsWith('SELECT bytes') ? { ...st, all: (p: never[]) => (reads++, st.all(p)) } : st;
  } };
  const idb = new IdbFactory(counted, { blobs: appBlobs }) as any;
  const ask = (r: any) => new Promise<any>((ok, no) => ((r.onsuccess = () => ok(r.result)), (r.onerror = () => no(r.error))));
  const open = idb.open('x', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('m', { keyPath: 'id' });
  const db = await ask(open);
  const st = (mode = 'readonly') => db.transaction('m', mode).objectStore('m');
  const over = (s: any) => new Promise((ok) => (s.transaction.oncomplete = ok));
  let s = st('readwrite');
  s.put({ id: 1, a: new AppBlob(['first'], { type: 'text/plain' }), b: new AppFile(['second'], 'b.txt', { lastModified: 5 }) });
  await over(s);

  const row = await ask(st().get(1));
  const twin = await ask(st().get(1));
  expect([row.a.size, row.a.type, row.b.name, row.b.lastModified, row.b instanceof AppFile, reads]).toEqual([5, 'text/plain', 'b.txt', 5, true, 0]);
  expect(await row.a.text()).toBe('first');
  expect(reads).toBe(1);

  s = st('readwrite');
  s.put({ id: 1, a: new AppBlob(['other']), b: row.b });
  await over(s);
  expect([await row.a.text(), await twin.a.text(), await row.b.text()]).toEqual(['first', 'first', 'second']);
  s = st('readwrite');
  s.clear();
  await over(s);
  expect([await row.a.text(), await twin.b.text()]).toEqual(['first', 'second']);
  s = st('readwrite');
  s.put(row);
  await over(s);
  expect(await (await ask(st().get(1))).b.text()).toBe('second');
  db.close();
  sql.close();
});
