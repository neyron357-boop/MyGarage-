/*
 * v1.169 (№13, the owner: «проверь, из-за чего такая задержка»): a message's send that got no answer for a few seconds is asked once
 * more by the other road (the tunnel instead of this computer's own address) — until then it waited 80 s for the first and only then
 * asked again («Проверяю, ушло ли»). Only for a call the server takes once whatever times it comes: the same key — the same message
 * (server/whatsapp/once.mjs).
 *
 * The first good answer is the answer. A refusal counts only when the other road has said its word too: the two may have met different
 * ends, and «не ушло» of a message that went is the worst of them. Both failed — the second's reason (it asked last), unless that road
 * is not there at all.
 */
export const HEDGE_MS = 6000;

export function hedged<T>(ask: (again: boolean, signal: AbortSignal) => Promise<T>, opts: { after?: number; /** The second road answered, the first still silent. */ stuck?: () => void; /** This failure says the road is not there (nothing was asked by it). */ absent?: (e: unknown) => boolean } = {}): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const ctls = [new AbortController(), new AbortController()];
    const open = [false, false];
    let over = false;
    const why: unknown[] = [];
    const end = (done: () => void) => {
      over = true;
      clearTimeout(again);
      done();
    };
    const go = (i: 0 | 1) => {
      open[i] = true;
      ask(i === 1, ctls[i].signal).then(
        (r) => {
          open[i] = false;
          if (over) return;
          end(() => resolve(r));
          const other = i ? 0 : 1;
          if (!open[other]) return;
          // the other one: a moment more (both may be one send's answer), then let go
          setTimeout(() => {
            if (!open[other]) return;
            ctls[other].abort();
            if (other === 0) opts.stuck?.();
          }, 2000);
        },
        (e) => {
          open[i] = false;
          if (over) return;
          why[i] = e;
          // (the other still asked: waited for — its own time limit ends it)
          if (!open[i ? 0 : 1]) end(() => reject(1 in why && !(0 in why && opts.absent?.(why[1])) ? why[1] : why[0]));
        },
      );
    };
    const again = setTimeout(() => !over && open[0] && go(1), opts.after ?? HEDGE_MS);
    go(0);
  });
}
