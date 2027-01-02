import Dexie from 'dexie';
import { db } from '../../db/db';
import { STAMP } from '../../db/syncHooks';
import { inLanes } from '../lanes';
import { hasFile, putFile, SyncError } from './api';
import { stillMine } from './baseMark';
import { setSyncState, syncState, type SyncConfig } from './config';
import { keyOf, strip, synced, type Change } from './engine';
import { sends } from './identity';

/*
 * The garage brought back from a copy (`epoch`, docs/production/server.md): what came after the copy is only on the devices. Everything
 * here is sent again as copies (`c: 1` — the server takes what it has not, nothing over what it has), then the files it answers 404 for;
 * then the new number is remembered. How far it went is kept after every step: a closed app goes on from there.
 */

const PART = 300;
/** What the server alone writes (server/src/partsStore.mjs): a copy of it is not taken from a device — it would come back as deleted. */
const SERVERS_OWN = new Set(['partChecks']);

/** The server's number of this garage's returns, as it says it with any answer. */
export function heardEpoch(epoch: number | undefined): void {
  if (epoch === undefined) return;
  const st = syncState();
  // A first connection: what comes now is this garage as it is.
  if (st.epoch === undefined) return setSyncState({ epoch });
  if (epoch !== st.epoch ? st.again?.epoch !== epoch : !!st.again) setSyncState({ again: epoch === st.epoch ? undefined : { epoch } });
}

/** The records (`send` — the push's own way: in parts, a mechanic's refused ones set aside). */
export async function recordsAgain(send: (changes: Change[]) => Promise<void>): Promise<void> {
  const tables = synced().filter((t) => sends(t.name) && !SERVERS_OWN.has(t.name));
  for (;;) {
    const at = syncState().again;
    if (!at || at.files) return;
    const i = Math.max(0, tables.findIndex((t) => t.name === at.t));
    const table = tables[i];
    const rows = (await table.where(':id').above((table.name === at.t && at.k) || Dexie.minKey).limit(PART).toArray()) as Record<string, unknown>[];
    // What was changed here and not sent yet goes its own way, as a change.
    const copies = rows.filter((r) => !(Number(r[STAMP] ?? 0) > syncState().pushedT));
    if (copies.length) await send(copies.map((r) => ({ t: table.name, k: keyOf(table, r), d: strip(r), c: 1 })));
    // (another return meanwhile: from the beginning)
    if (syncState().again?.epoch !== at.epoch) continue;
    const next = tables[i + 1];
    if (rows.length === PART) setSyncState({ again: { epoch: at.epoch, t: table.name, k: keyOf(table, rows.at(-1)!) } });
    else setSyncState({ again: next ? { epoch: at.epoch, t: next.name } : { epoch: at.epoch, files: true } });
  }
}

/** The files the server has not: of those still here. */
export async function filesAgain(cfg: SyncConfig, lanes: number): Promise<void> {
  for (;;) {
    const at = syncState().again;
    if (!at?.files) return;
    const ids = (await db.mediaBlobs.where(':id').above(at.file ?? Dexie.minKey).limit(60).primaryKeys()) as string[];
    await inLanes(ids, lanes, async (id) => {
      const row = await db.mediaBlobs.get(id);
      // (not sent yet: it goes by itself)
      if (!row || row.up !== 1 || !(await db.media.get(id))) return;
      for (const variant of ['thumb', 'card', 'blob'] as const) {
        const file = row[variant];
        if (!file || (await hasFile(cfg, id, variant))) continue;
        await stillMine();
        try {
          await putFile(cfg, id, variant, file);
        } catch (e) {
          // A file that is not this person's to give: his garage's other devices have it.
          if (!(e instanceof SyncError && e.status === 403 && e.body.code === 'forbidden')) throw e;
        }
      }
    });
    if (syncState().again?.epoch !== at.epoch) continue;
    if (ids.length) setSyncState({ again: { ...at, file: ids.at(-1) } });
    else setSyncState({ epoch: at.epoch, again: undefined });
  }
}
