type Ear = ((ev: any) => unknown) | { handleEvent(ev: any): unknown };

/** `addEventListener` and the rest, as much as the app's services ask of the page. */
export function earsOf() {
  const ears = new Map<string, Set<Ear>>();
  return {
    addEventListener(type: string, fn: Ear | null, o?: boolean | { once?: boolean }) {
      if (!fn) return;
      const once = typeof o === 'object' && o.once;
      const own: Ear = once ? (ev: unknown) => (ears.get(type)?.delete(own), typeof fn === 'function' ? fn(ev) : fn.handleEvent(ev)) : fn;
      if (!ears.has(type)) ears.set(type, new Set());
      ears.get(type)!.add(own);
    },
    removeEventListener(type: string, fn: Ear | null) {
      if (fn) ears.get(type)?.delete(fn);
    },
    dispatchEvent(ev: { type: string }) {
      for (const fn of [...(ears.get(ev.type) ?? [])]) {
        try {
          if (typeof fn === 'function') fn(ev);
          else fn.handleEvent(ev);
        } catch (e) {
          console.error(e);
        }
      }
      return true;
    },
  };
}

export class PlainEvent {
  constructor(
    readonly type: string,
    init: object = {},
  ) {
    Object.assign(this, init);
  }
}
