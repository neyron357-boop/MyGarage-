import { db } from '../../../app/src/db/db';
import { addMedia } from '../../../app/src/services/media';
import { changeServerAddress } from '../../../app/src/services/sync/engine';
import { syncState } from '../../../app/src/services/sync/config';
import { AppBlob } from '../platform/blob';
import { gate } from '../platform/handover';
import { settles } from '../platform/install';
import { hidden, ios } from '../platform/ios';
import { report } from './dbCheck';
import { refused } from './onlyLocal';
import { until, type Eyes } from './serverCheck';

/*
 * The app put away while it sends (ci/away.mjs puts it away, stops it, starts it again, and looks at the server): what a person did just
 * before is made here, and it is written down when the app was awake.
 */
const naps: { at: number; s: number; hidden: boolean }[] = [];

export async function awayCheck({ step, port, order }: { step: string; port: number; order: string }, eyes: Eyes) {
  const began = Date.now();
  let last = began;
  // Two ticks far apart: iOS had stopped the app between them.
  setInterval(() => {
    const now = Date.now();
    if (now - last > 4000) naps.push({ at: Math.round((last - began) / 1000), s: Math.round((now - last) / 1000), hidden: hidden() });
    last = now;
    report('awake.json', { step, s: Math.round((now - began) / 1000), hidden: hidden(), left: Math.round(ios.left()), naps, given: gate.given, refused: gate.refused, givenBytes: gate.bytes, pending: syncState().pending, settles, asked: refused });
  }, 1000);

  await changeServerAddress(`http://localhost:${port + 4}`);
  if (step === 'after') return;
  await until('at rest', () => syncState().live && !syncState().busy && !syncState().pending, 60_000);
  const made: Record<string, unknown> = {};
  if (step === 'video') {
    // The key given to iOS and an answer that sends it elsewhere: what comes there (an invented key).
    const to = `http://localhost:${port + 7}/api/media/k/blob`;
    const headers = { Authorization: 'Bearer invented', 'X-Path': '/api/media/k/blob' };
    made.elsewhere = await ios.upload(new AppBlob(['abc']), to, headers, () => undefined).done.then((r) => r.status, (e) => String(e));
  }
  const video = async (size: number) => {
    const bytes = new Uint32Array(size / 4);
    for (let i = 0, x = began >>> 0; i < bytes.length; i++) bytes[i] = x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    const m = await addMedia({ ownerType: 'order', ownerId: order, slot: 'note', kind: 'video', file: new Blob([bytes], { type: 'video/mp4' }) });
    return { id: m.id, sha: m.sha256, size };
  };
  if (step === 'offline') {
    report('away.json', { step: 'at rest' });
    await until('no server', () => !syncState().live, 60_000);
  } else {
    made.video = await video(40 * 1024 * 1024);
    await until('the video on its way', () => gate.given > (step === 'video' ? 1 : 0), 60_000);
  }
  if (step !== 'killed') {
    const m = await addMedia({ ownerType: 'order', ownerId: order, slot: 'front', file: await eyes.photo() });
    made.photo = { id: m.id, sha: m.sha256, size: m.size };
    made.km = began % 900_000;
    await db.orders.update(order, { mileageKm: made.km as number });
  }
  report('away.json', { step, ...made });
}
