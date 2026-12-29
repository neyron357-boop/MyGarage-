import { NoNet, type Reply } from './net';

/*
 * What he said and the garage has not answered yet (v1.133). A command is one or several steps, each with a name of its own (`op`): sent
 * again after a lost answer it is done once — the server keeps what it answered to that name. The commands go one after another, in the
 * order they were given. They live in the phone's storage, so closing the page loses nothing; a step with a photo or a voice in it is too
 * big for it and waits while the page is open.
 */

export type Step = { op: string; do: string } & Record<string, unknown>;
export interface Cmd {
  id: string;
  /** What it is about, in words: «REAR MAIN SEAL». */
  label: string;
  kind: string;
  job?: string;
  /** The parts whose cards say «sending». */
  parts: string[];
  steps: Step[];
  /** What the files became on the server: their step → the file. */
  got: Record<string, string>;
  at: number;
  tries?: number;
}
export interface QueueEvents {
  send: (body: Record<string, unknown>) => Promise<Reply>;
  /** Something of the list changed. */
  change: () => void;
  /** All of a command is done; its last answer. */
  done: (c: Cmd, r: Reply) => void;
  /** The garage said no: it will not be sent again. */
  refused: (c: Cmd, r: Reply) => void;
  /** The visit is over: his PIN first. */
  need: (r: Reply) => void;
}

/** What an answer means for the command: done, later, his PIN, or no. */
export function verdict(r: Reply): 'ok' | 'need' | 'later' | 'no' {
  if (r.status === 200 && r.body.need) return 'need';
  if (r.status === 200 && r.body.ok) return 'ok';
  if (r.status === 429 || r.status === 408) return 'later';
  if (r.status >= 500) return 'later';
  return 'no';
}

/** `@<op>` in a step stands for the file that step sent. */
export function filled(step: Step, got: Record<string, string>): Record<string, unknown> {
  const one = (v: unknown): unknown => (typeof v === 'string' && v.startsWith('@') && got[v.slice(1)] ? got[v.slice(1)] : Array.isArray(v) ? v.map(one) : v);
  return Object.fromEntries(Object.entries(step).map(([k, v]) => [k, one(v)]));
}

const heavy = (c: Cmd) => c.steps.some((s) => typeof s.data === 'string');
const looksRight = (c: unknown): c is Cmd => {
  const x = c as Cmd;
  return !!x && typeof x.id === 'string' && Array.isArray(x.parts) && Array.isArray(x.steps) && x.steps.length > 0 && x.steps.every((s) => typeof s?.op === 'string' && typeof s.do === 'string') && !!x.got;
};
/** A server that answers «error» to the same command time after time: not for ever. */
const MOST = 5;

export function createQueue(key: string, store: { get: (k: string) => string; set: (k: string, v: string | undefined) => void }, on: QueueEvents) {
  let list: Cmd[] = [];
  try {
    const kept: unknown = JSON.parse(store.get(key) || '[]');
    if (Array.isArray(kept)) list = kept.filter(looksRight);
  } catch {
    list = [];
  }
  let running = false;
  /** The last try had no answer: it waits for the connection. */
  let waiting = list.length > 0;

  const save = () => {
    const light = list.filter((c) => !heavy(c));
    store.set(key, light.length ? JSON.stringify(light) : undefined);
  };
  const drop = (c: Cmd) => {
    list = list.filter((x) => x !== c);
    save();
  };

  async function run(): Promise<void> {
    if (running) return;
    running = true;
    try {
      while (list.length) {
        const c = list[0];
        const step = c.steps[0];
        let r: Reply;
        try {
          r = await on.send(filled(step, c.got));
        } catch (e) {
          if (!(e instanceof NoNet)) throw e;
          waiting = true;
          on.change();
          return;
        }
        const v = verdict(r);
        if (v === 'need') {
          waiting = true;
          on.change();
          on.need(r);
          return;
        }
        if (v === 'later') {
          if (r.status >= 500) c.tries = (c.tries ?? 0) + 1;
          if ((c.tries ?? 0) < MOST) {
            waiting = true;
            save();
            on.change();
            return;
          }
        }
        waiting = false;
        if (v !== 'ok') {
          drop(c);
          on.refused(c, r);
          on.change();
          continue;
        }
        if (typeof r.body.media === 'string') c.got[step.op] = r.body.media;
        c.steps = c.steps.slice(1);
        c.tries = 0;
        if (c.steps.length) save();
        else {
          drop(c);
          on.done(c, r);
        }
        on.change();
      }
      waiting = false;
    } finally {
      running = false;
    }
  }

  return {
    list: () => list,
    /** Not sent, and not being sent this second. */
    stuck: () => waiting && list.length > 0,
    of: (part: string) => list.find((c) => c.parts.includes(part)),
    /** Something waits that closing the page would lose. */
    heavy: () => list.some(heavy),
    add(c: Omit<Cmd, 'got' | 'at'>) {
      list = [...list, { ...c, got: {}, at: Date.now() }];
      save();
      on.change();
      return run();
    },
    run,
    clear() {
      list = [];
      waiting = false;
      save();
      on.change();
    },
  };
}
export type Queue = ReturnType<typeof createQueue>;
