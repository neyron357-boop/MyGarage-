import { onDataChanged, syncNow } from '../../app/src/services/sync/engine';
import { syncConfig, syncState } from '../../app/src/services/sync/config';

/*
 * The app put away: what was begun is finished — the records and the small files in the half a minute iOS gives (platform/ios.ts), the rest
 * by iOS itself (platform/handover.ts). And what a person wrote is on the disk itself within a moment, not only at the next sync.
 */
export interface Life {
  hidden(): boolean;
  /** Nothing is left to do: iOS may stop the app. */
  rest(): void;
  /** The database is on the disk itself (true), or could not be put there just now. */
  settle(): boolean;
}
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function watchAway(life: Life) {
  let soon: ReturnType<typeof setTimeout> | undefined;
  const settle = (tries = 5) => {
    clearTimeout(soon);
    soon = undefined;
    if (!life.settle() && tries) soon = setTimeout(() => settle(tries - 1), 300);
  };
  // After the last of an action's writes: no server may have them yet, and SQLite's log alone does not outlive a battery gone.
  onDataChanged(() => {
    soon ??= setTimeout(settle, 400);
  });

  let going = false;
  document.addEventListener('visibilitychange', () => {
    if (!life.hidden()) return;
    settle();
    if (!going) void leave();
  });
  async function leave() {
    going = true;
    try {
      // Twice nothing to send: a photo just taken may still be made smaller. While iOS has a file the app sleeps here, and goes on from here.
      for (let quiet = 0; quiet < 2 && life.hidden(); ) {
        if (!syncConfig() || syncState().lastError === 'revoked') break;
        await syncNow();
        quiet = syncState().pending || syncState().held?.length ? 0 : quiet + 1;
        await wait(quiet ? 1000 : 3000);
      }
      if (life.hidden()) settle();
    } finally {
      going = false;
      if (life.hidden()) life.rest();
    }
  }
}
