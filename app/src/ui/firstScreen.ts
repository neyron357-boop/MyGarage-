/*
 * The first screen comes first (v1.108, the speed audit on the garage's own data): what works behind the screens — the sync, the
 * assistant's day, the chats' readers, the to-dos tidied — began the moment the app was drawn and asked the database for eight thousand
 * records in the first second; the board's own answers stood in the same queue, and it came a second later than it could.
 */

/** Still being read: a screen's grey blocks, or nothing drawn yet. */
const waiting = () => !document.querySelector('.screen, .page-shell, .garage-step') || !!document.querySelector('.skeleton');

/** Resolves once the screen the app opened on is there and painted — or after `most` ms, whatever it waits for. */
export function firstScreen(most = 5000): Promise<void> {
  return new Promise((resolve) => {
    const until = performance.now() + most;
    // (a timer, not frames: a page opened hidden draws none)
    const look = () => {
      if (waiting() && performance.now() < until) return void setTimeout(look, 80);
      setTimeout(resolve, 120);
    };
    setTimeout(look, 80);
  });
}
