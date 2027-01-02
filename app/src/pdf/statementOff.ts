import type { StatementView } from './statementPage';

/*
 * A statement drawn off the page (v1.170, note №17: «приложения сильно на пару минут зависает, прежде чем могу отправить напоминание»).
 * A company's statement with every invoice after it is a hundred pages and more: half a minute of work, and drawn on the page — the whole
 * app stood still for it. One at a time; the worker is let go after each (its fonts and pages with it). Where there is no worker, or it
 * fails — on the page, as before.
 */
/**
 * The worker says it is alive every second or two (`beat`); silent for this many of the page's own 5-second turns (they do not turn while the
 * phone holds the app in the background) — it is gone (an iPhone short of memory ends one without a word): another one, then the page.
 */
const SILENT_TURNS = 12;

let queue: Promise<unknown> = Promise.resolve();

export function drawOff(view: StatementView): Promise<Blob> {
  const run = queue
    .then(async () => {
      const first = await inWorker(view);
      return first === 'gone' ? inWorker(view) : first;
    })
    .then(async (blob) => (blob instanceof Blob ? blob : (await import('./statementPage')).drawStatement(view)));
  queue = run.catch(() => undefined);
  return run;
}

/** Drawn in a worker; `failed` — it cannot be made or said no; `gone` — it fell silent. */
function inWorker(view: StatementView): Promise<Blob | 'failed' | 'gone'> {
  if (typeof Worker === 'undefined') return Promise.resolve('failed');
  return new Promise((resolve) => {
    let w: Worker | undefined;
    let silent = 0;
    const turns = setInterval(() => ++silent > SILENT_TURNS && end('gone'), 5000);
    const end = (r: Blob | 'failed' | 'gone') => {
      clearInterval(turns);
      w?.terminate();
      resolve(r);
    };
    try {
      w = new Worker(new URL('./statement.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<{ blob?: Blob; failed?: string; beat?: true }>) => (e.data.beat ? (silent = 0) : end(e.data.blob ?? 'failed'));
      w.onerror = () => end('failed');
      w.postMessage(view);
    } catch {
      end('failed');
    }
  });
}
