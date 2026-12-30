import { reloadAppAsync } from 'expo';
import i18n from '../../../app/src/i18n';
import { db } from '../../../app/src/db/db';
import { loadDemoData } from '../../../app/src/services/demo';
import { syncConfig } from '../../../app/src/services/sync/config';
import type { Screens } from '../go';
import { openBase, startServer } from '../server';
import { afterRestart, checkFile, CHECKING, dbCheck, report } from './dbCheck';
import { onlyLocal, refused } from './onlyLocal';
import { afterServer, serverCheck } from './serverCheck';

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
  void startServer(lang);
  if (CHECKING) void withServer();
  return 'ready';
}

/** CI has a server of its own beside the simulator (ci/server.mjs) and says its port in `server.txt`: the check; the start after it — what came of it. */
async function withServer() {
  if (!checkFile('server.txt').exists) return;
  if (!checkFile('server.json').exists) return serverCheck(Number(checkFile('server.txt').textSync()), 400, (r) => report('server.json', r));
  const { left } = JSON.parse(checkFile('server.json').textSync()).about;
  const e = await afterServer(left).then(() => null, (x) => String(x));
  report('server-after.json', { ok: !e && !refused.length, e, refused });
}

/** CI asks for the screen to photograph by a file: names of the screens over the tabs, one after another. */
export function firstScreen(): (keyof Screens)[] | undefined {
  if (!CHECKING || !checkFile('open.txt').exists) return undefined;
  return checkFile('open.txt').textSync().trim().split(' ').filter(Boolean) as (keyof Screens)[];
}

export function boardShown(jobs: number) {
  if (CHECKING) report('ready.json', { jobs, sinceStartMs: Math.round(performance.now() - began), ...about });
}
