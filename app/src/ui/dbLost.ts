import { db } from '../db/db';

/*
 * The iPhone drops the app's database under it (запись «Диагностики iPhone» 08/12: дважды за день экран сбоя сразу после
 * возврата в приложение — 75 с в фоне и холодный запуск в фоне, ошибка не из знакомых по имени; 07/12 в 18:40 — так же). WebKit
 * после фона говорит «UnknownError: Connection to Indexed Database server lost. Refresh the page to try again» — и ни одно
 * чтение и запись страницы больше не проходят, пока её не откроют заново. Поэтому: такая ошибка — страница открывается заново
 * сама (не чаще раза в 30 с — без петли), а вернувшись в приложение, оно сначала проверяет базу одним лёгким чтением.
 */

const LOST = /Indexed ?Database server lost|database connection is closing|Database has been closed|connection.*(lost|closed)/i;
const NAMES = new Set(['UnknownError', 'DatabaseClosedError']);
const KEY = 'mygarage.dbLost';
const AGAIN_MS = 30_000;

/** The database is gone from under the page (by the error's name or words; Dexie keeps the browser's error in `inner`). */
export function isDbLost(e: unknown, depth = 0): boolean {
  if (!e || typeof e !== 'object' || depth > 3) return false;
  const name = String((e as { name?: unknown }).name ?? '');
  const msg = String((e as { message?: unknown }).message ?? '');
  return NAMES.has(name) || LOST.test(msg) || isDbLost((e as { inner?: unknown }).inner, depth + 1);
}

/** Open the page again (as «Перезагрузить» on the crash screen would); `false` — just did, a loop is not started. */
export function reopenForDb(): boolean {
  try {
    const last = Number(sessionStorage.getItem(KEY) ?? 0);
    if (Date.now() - last < AGAIN_MS) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

/** Away this long — the database is asked once on the way back. */
const AWAY_MS = 20_000;

/** Back in the app after a while: one tiny read; the database lost — the page opens again before a tap meets it. */
export function watchDbOnReturn(): void {
  let hiddenAt = document.visibilityState === 'hidden' ? Date.now() : 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      return;
    }
    if (!hiddenAt || Date.now() - hiddenAt < AWAY_MS) return;
    hiddenAt = 0;
    db.settings
      .limit(1)
      .primaryKeys()
      .catch((e: unknown) => {
        if (isDbLost(e)) reopenForDb();
      });
  });
}
