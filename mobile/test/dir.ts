import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** One place for the files of a run (vitest `globalSetup`): a worker is stopped without a word, so it is this that clears after them. */
export default function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'mg-idb-'));
  process.env.MG_IDB_DIR = dir;
  return () => rmSync(dir, { recursive: true, force: true });
}
