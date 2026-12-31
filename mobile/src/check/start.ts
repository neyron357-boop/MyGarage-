import { reloadAppAsync } from 'expo';
import { Image } from 'react-native';
import i18n from '../../../app/src/i18n';
import { db } from '../../../app/src/db/db';
import { loadDemoData } from '../../../app/src/services/demo';
import { sha256Hex } from '../../../app/src/services/media';
import { syncConfig, syncState } from '../../../app/src/services/sync/config';
import type { Screens } from '../go';
import { demoPhoto } from '../platform/demoPhotos';
import { onDisk, settles } from '../platform/install';
import { hidden, rest } from '../platform/ios';
import { encodeJpegs, openPicture } from '../platform/jpegEncode';
import { openBase, startServer } from '../server';
import { awayCheck } from './awayCheck';
import { afterRestart, checkFile, CHECKING, dbCheck, report } from './dbCheck';
import { onlyLocal, refused } from './onlyLocal';
import { afterServer, serverCheck, type Eyes } from './serverCheck';

const began = performance.now();
let about: Record<string, unknown> = {};

if (CHECKING) {
  onlyLocal();
  const said = (globalThis as any).ErrorUtils?.getGlobalHandler?.();
  (globalThis as any).ErrorUtils?.setGlobalHandler?.((e: any, fatal?: boolean) => {
    report('error.json', { fatal, name: e?.name, message: e?.message, stack: String(e?.stack ?? '').slice(0, 3000) });
    said?.(e, fatal);
  });
}

/** What the app does before its first screen. A build of CI: the first start checks the database, the next ones open the demo. */
export async function start(): Promise<string> {
  if (CHECKING && !checkFile('check.json').exists) {
    await dbCheck();
    return checkFile('check.json').textSync();
  }
  const lang = i18n.language === 'en' ? 'en' : 'ru';
  await openBase(lang, () => void reloadAppAsync());
  if (CHECKING) {
    about.restart = await afterRestart();
    if (!syncConfig() && !(await db.orders.count())) {
      const t = performance.now();
      await loadDemoData();
      about.demoMs = Math.round(performance.now() - t);
    }
    about.photos = await db.mediaBlobs.count();
  }
  void startServer(lang, { hidden, rest, settle: onDisk });
  if (CHECKING) void withServer();
  return 'ready';
}

/** A picture as big as a camera's, made by iOS of the drawn one; how a file is looked at. */
const eyes: Eyes = {
  photo: async () => {
    const small = await openPicture(await demoPhoto('front', ''));
    const [big] = await encodeJpegs(small, [{ w: 2880, h: 2160, q: 0.95 }]);
    return big;
  },
  sha: async (b) => sha256Hex(b),
  shows: (url) => new Promise((ok, no) => Image.getSize(url, (w, h) => ok([w, h]), no)),
  size: async (b) => {
    const p = await openPicture(b);
    p.close();
    return [p.width, p.height];
  },
};

/** CI has a server of its own beside the simulator (ci/server.mjs) and says its port in `server.txt`: the check; the start after it — what came of it. */
async function withServer() {
  if (checkFile('away.txt').exists) return awayCheck(JSON.parse(checkFile('away.txt').textSync()), eyes);
  if (!checkFile('server.txt').exists) return;
  if (!checkFile('server.json').exists) return serverCheck(Number(checkFile('server.txt').textSync()), 400, (r) => report('server.json', { ...r, settles }), eyes);
  const { left } = JSON.parse(checkFile('server.json').textSync()).about;
  const cursors = { left: left.cursor, kept: syncState().cursor };
  const e = await afterServer(left, eyes.sha).then(() => null, (x) => String(x));
  report('server-after.json', { ok: !e && !refused.length && cursors.kept >= cursors.left, e, refused, cursors, settles });
}

/** CI asks for the screen to photograph by a file: names of the screens over the tabs, one after another. */
export function firstScreen(): (keyof Screens)[] | undefined {
  if (!CHECKING || !checkFile('open.txt').exists) return undefined;
  return checkFile('open.txt').textSync().trim().split(' ').filter(Boolean) as (keyof Screens)[];
}

export function boardShown(jobs: number) {
  if (CHECKING) report('ready.json', { jobs, sinceStartMs: Math.round(performance.now() - began), ...about });
}
