/**
 * The iPhone's Lock Screen button that opens the app's camera (v1.121). The phone opens a home-screen web app only at its first
 * screen: the address after «#» is dropped. So the button's shortcut first leaves a word on the relay, then opens the app, and the
 * app, opened, looks for it (services/camButton.ts). Here — what of the relay's answer is such a word, not answered yet.
 */

/** A press older than this is not answered: the app opened later for something else. The relay's clock (`since=`), not the phone's. */
export const PRESS_SECONDS = 60;

/** The relay's answer (a JSON a line): the id of its newest message, unless it is the one answered last. */
export function newPress(answer: string, answered?: string): string | undefined {
  let id: string | undefined;
  let at = -Infinity;
  for (const line of answer.split('\n')) {
    if (!line.trim()) continue;
    try {
      const m = JSON.parse(line) as { id?: unknown; event?: unknown; time?: unknown } | null;
      if (m?.event !== 'message' || typeof m.id !== 'string' || !m.id) continue;
      const time = typeof m.time === 'number' ? m.time : 0;
      if (time >= at) [id, at] = [m.id, time];
    } catch {
      // not a line of the relay's
    }
  }
  return id && id !== answered ? id : undefined;
}
