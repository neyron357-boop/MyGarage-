import { db } from '../../../app/src/db/db';
import { loadDemoData } from '../../../app/src/services/demo';
import { ensureSeed } from '../../../app/src/services/seed';
import type { Screens } from '../go';
import { afterRestart, checkFile, CHECKING, dbCheck, report } from './dbCheck';

const began = performance.now();
let about: Record<string, unknown> = {};

if (CHECKING) {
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
  await ensureSeed();
  if (CHECKING) {
    about.restart = await afterRestart();
    if (!(await db.orders.count())) {
      const t = performance.now();
      await loadDemoData();
      about.demoMs = Math.round(performance.now() - t);
    }
    about.photos = await db.mediaBlobs.count();
  }
  return 'ready';
}

/** CI asks for the screen to photograph by a file: names of the screens over the tabs, one after another. */
export function firstScreen(): (keyof Screens)[] | undefined {
  if (!CHECKING || !checkFile('open.txt').exists) return undefined;
  return checkFile('open.txt').textSync().trim().split(' ').filter(Boolean) as (keyof Screens)[];
}

export function boardShown(jobs: number) {
  if (CHECKING) report('ready.json', { jobs, sinceStartMs: Math.round(performance.now() - began), ...about });
}
