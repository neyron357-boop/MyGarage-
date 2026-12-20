import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { evenIfDbLost } from '../ui/dbLost';
import { filesNotSent } from './media';
import { addNote, GARAGE_NOTES } from './notes';
import { ensureSeed } from './seed';
import { setSyncConfig } from './sync/config';

/*
 * v1.100.2 (20/12, the owner: «мульти фото в истории…»; «если связи нет, фотография не сохраняется, пропадает»): a shot of the
 * notes' camera is kept even when the iPhone dropped the app's database under it, and a note says its file is not on the
 * garage's server yet.
 */

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
});
afterEach(() => setSyncConfig(null));

const lost = () => Object.assign(new Error('Connection to Indexed Database server lost. Refresh the page to try again'), { name: 'UnknownError' });
const photo = () => new File([new Uint8Array(64)], 'shot.jpg', { type: 'image/jpeg' });

describe('a shot kept even when the database is lost (evenIfDbLost)', () => {
  it('the database lost under the page: opened again in place, the shot written once more — kept', async () => {
    let tries = 0;
    const note = await evenIfDbLost(async () => {
      tries++;
      if (tries === 1) {
        // as WebKit after the background: the connection gone, the write refused
        db.close();
        throw lost();
      }
      return addNote(GARAGE_NOTES, { photo: photo() });
    });
    expect(tries).toBe(2);
    expect(db.isOpen()).toBe(true);
    expect((await db.notes.get(note.id))?.kind).toBe('photo');
    expect(await db.mediaBlobs.get(note.mediaId!)).toBeTruthy();
  });

  it('any other error is the save’s own — not written again', async () => {
    let tries = 0;
    await expect(
      evenIfDbLost(async () => {
        tries++;
        throw new Error('video_too_large');
      }),
    ).rejects.toThrow('video_too_large');
    expect(tries).toBe(1);
  });
});

describe('a note’s file not on the server yet (filesNotSent)', () => {
  it('no server — nothing waits; with one — the new photo waits until its preview and card are there, a video until it is', async () => {
    const p = await addNote(GARAGE_NOTES, { photo: photo() });
    const v = await addNote(GARAGE_NOTES, { video: new File([new Uint8Array(32)], 'v.mp4', { type: 'video/mp4' }) });
    const t = await addNote(GARAGE_NOTES, { text: 'just words' });
    const ids = [p.mediaId!, v.mediaId!];
    expect([...(await filesNotSent(ids))]).toEqual([]);
    setSyncConfig({ url: 'http://garage.test', token: 't', deviceId: 'd', name: 'phone' } as never);
    expect([...(await filesNotSent(ids))].sort()).toEqual([...ids].sort());
    expect(t.mediaId).toBeUndefined();
    await db.mediaBlobs.update(p.mediaId!, { ready: 1 });
    expect([...(await filesNotSent(ids))]).toEqual([v.mediaId]);
    await db.mediaBlobs.update(v.mediaId!, { up: 1 });
    expect([...(await filesNotSent(ids))]).toEqual([]);
  });
});
