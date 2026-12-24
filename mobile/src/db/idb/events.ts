/** The events of IndexedDB: a request tells its transaction, the transaction its database. No DOM is needed — Hermes has none. */

const ours = new WeakSet<object>();
/** An error the standard has a name for (not, say, one of SQLite itself). */
export const isDomError = (e: unknown): e is Error => typeof e === 'object' && e !== null && ours.has(e);

export function domError(name: string, message: string): Error {
  const Dom = (globalThis as { DOMException?: new (message: string, name: string) => Error }).DOMException;
  let e: Error;
  if (typeof Dom === 'function') e = new Dom(message, name);
  else Object.defineProperty((e = new Error(message)), 'name', { value: name, configurable: true });
  ours.add(e);
  return e;
}

type Listener = ((ev: IdbEvent) => unknown) | { handleEvent(ev: IdbEvent): unknown };

export class IdbEvent {
  target: Target | null = null;
  currentTarget: Target | null = null;
  defaultPrevented = false;
  stopped = false;
  stoppedNow = false;
  /** A listener threw: the transaction is to be aborted (as the standard has it). */
  threw = false;
  readonly timeStamp = Date.now();
  constructor(
    readonly type: string,
    readonly bubbles = false,
    readonly cancelable = false,
  ) {}
  preventDefault() {
    if (this.cancelable) this.defaultPrevented = true;
  }
  stopPropagation() {
    this.stopped = true;
  }
  stopImmediatePropagation() {
    this.stopped = this.stoppedNow = true;
  }
}

export class IdbVersionChangeEvent extends IdbEvent {
  constructor(
    type: string,
    readonly oldVersion: number,
    readonly newVersion: number | null,
  ) {
    super(type);
  }
}

export class Target {
  private heard: { type: string; fn: Listener; capture: boolean; once: boolean }[] = [];
  /** Who hears after this one. */
  protected get parent(): Target | null {
    return null;
  }

  addEventListener(type: string, fn: Listener | null, options?: boolean | { capture?: boolean; once?: boolean }) {
    if (!fn) return;
    const capture = typeof options === 'object' ? !!options.capture : !!options;
    if (this.heard.some((h) => h.type === type && h.fn === fn && h.capture === capture)) return;
    this.heard.push({ type, fn, capture, once: typeof options === 'object' && !!options.once });
  }

  removeEventListener(type: string, fn: Listener | null, options?: boolean | { capture?: boolean }) {
    const capture = typeof options === 'object' ? !!options.capture : !!options;
    this.heard = this.heard.filter((h) => !(h.type === type && h.fn === fn && h.capture === capture));
  }

  dispatchEvent(ev: IdbEvent): boolean {
    ev.target = this;
    const path: Target[] = [];
    for (let t = this.parent; t; t = t.parent) path.push(t);
    for (let i = path.length - 1; i >= 0 && !ev.stopped; i--) path[i].hear(ev, true);
    if (!ev.stopped) this.hear(ev, true);
    if (!ev.stopped) this.hear(ev, false);
    if (ev.bubbles) for (let i = 0; i < path.length && !ev.stopped; i++) path[i].hear(ev, false);
    ev.currentTarget = null;
    return !ev.defaultPrevented;
  }

  private hear(ev: IdbEvent, capture: boolean) {
    ev.currentTarget = this;
    const call = (fn: Listener) => {
      try {
        if (typeof fn === 'function') fn.call(this, ev);
        else fn.handleEvent(ev);
      } catch (e) {
        ev.threw = true;
        report(e);
      }
    };
    if (!capture) {
      const on = (this as unknown as Record<string, unknown>)[`on${ev.type}`];
      if (typeof on === 'function') call(on as Listener);
    }
    for (const h of [...this.heard]) {
      if (ev.stoppedNow) return;
      if (h.type !== ev.type || h.capture !== capture || !this.heard.includes(h)) continue;
      if (h.once) this.heard = this.heard.filter((x) => x !== h);
      call(h.fn);
    }
  }
}

/** A listener's own error is nobody's to catch: it goes where uncaught errors go, and the queue goes on. */
function report(e: unknown) {
  setTimeout(() => {
    throw e;
  }, 0);
}
