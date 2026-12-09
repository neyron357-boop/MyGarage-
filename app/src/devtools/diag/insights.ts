import { ISSUE_KINDS, type DiagEnv, type DiagEvent, type Insights, type IssueKind, type Signal, type SignalKind } from './schema';

/*
 * What a recording means (v2) — the moments the person most likely felt, found in the events alone (a pure function: the
 * same events, the same answer; the tests play each moment). Made at «Стоп» into the file and shown in the section; read
 * again on a computer by `scripts/diag-read.cjs`. Each signal: when, what, how bad (1 — noticed, 2 — annoying, 3 — the
 * person was stopped), on which screen and sheet, on what control. A mark of the person's own carries what was found in
 * the 10 s before it.
 *
 * v1.42 («Смена»): a whole day is up to 500 000 events — every question is asked of the events of its own kind, near its
 * moment (a binary search into the time-ordered list), never of the whole recording again: 300 000 events are read in
 * about a second. Also read: what the look of the screens got wrong (look.ts), the app busy by itself (the watchdog), the
 * starts after the iPhone closed the app, the page over the day; and the day by the hour and by place.
 */

const MAX_SIGNALS = 5000;
const MAX_DESIGN = 300;
const MAX_PLACES = 40;
const KB_PX = 120;
const PHONES = new Set(['iPhone', 'iPad', 'Android']);
const DUBAI_MS = 4 * 3_600_000;
const HOUR = 3_600_000;
const MOTION = ['touch', 'scroll', 'panel', 'keyboard', 'typing'];

/** How bad each finding of the look is (look.ts). An empty screen and a field under the keyboard stop the person. */
const ISSUE_SEV: Record<IssueKind, 1 | 2 | 3> = {
  blank: 3,
  underKeyboard: 3,
  covered: 2,
  offscreen: 2,
  overflowX: 2,
  clipped: 2,
  overlap: 2,
  brokenImage: 2,
  clippedLines: 1,
  spill: 1,
  smallTarget: 1,
  tinyText: 1,
  offScale: 1,
  offWeight: 1,
};
const ISSUES = new Set<string>(ISSUE_KINDS);

type E = DiagEvent;
type Timed = { t: number };
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const strs = (v: unknown): string[] | null => (Array.isArray(v) && v.every((x) => typeof x === 'string') && v.length ? (v as string[]) : null);
const nums = (xs: (number | null)[]): number[] => xs.filter((x): x is number => x !== null);

function mid(xs: number[]): number | null {
  if (!xs.length) return null;
  const a = [...xs].sort((x, y) => x - y);
  return Math.round(a[Math.floor(a.length / 2)] * 10) / 10;
}
function pct(xs: number[], p: number): number | null {
  if (!xs.length) return null;
  const a = [...xs].sort((x, y) => x - y);
  return Math.round(a[Math.min(a.length - 1, Math.floor(a.length * p))] * 10) / 10;
}
/** The largest (a loop: a day's list is too long to spread into Math.max). */
function max(xs: number[]): number | null {
  if (!xs.length) return null;
  let m = -Infinity;
  for (const x of xs) if (x > m) m = x;
  return Math.round(m * 10) / 10;
}

/** The first index of a time-ordered list at or after `at`. */
function lo(list: Timed[], at: number): number {
  let a = 0;
  let b = list.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (list[m].t < at) a = m + 1;
    else b = m;
  }
  return a;
}
/** The first index after `at`. */
function hi(list: Timed[], at: number): number {
  let a = 0;
  let b = list.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (list[m].t <= at) a = m + 1;
    else b = m;
  }
  return a;
}
/** The first of a list in [from, to] the test takes (the test holds the exact bounds). */
function first<T extends Timed>(list: T[], from: number, to: number, ok: (x: T) => boolean): T | null {
  for (let i = lo(list, from); i < list.length && list[i].t <= to; i++) if (ok(list[i])) return list[i];
  return null;
}
/** The last of a list in [from, to] the test takes. */
function last<T extends Timed>(list: T[], from: number, to: number, ok: (x: T) => boolean): T | null {
  for (let i = hi(list, to) - 1; i >= 0 && list[i].t >= from; i--) if (ok(list[i])) return list[i];
  return null;
}
const some = <T extends Timed>(list: T[], from: number, to: number, ok: (x: T) => boolean): boolean => first(list, from, to, ok) !== null;
/** What a time-ordered list of moments says at `t` (the last at or before it). */
function valueAt<T>(times: number[], values: T[], t: number, none: T): T {
  let a = 0;
  let b = times.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (times[m] <= t) a = m + 1;
    else b = m;
  }
  return a > 0 ? values[a - 1] : none;
}

/** Where the person was at each moment: the screen in front and the sheet on top. */
function placesOf(events: E[]): { screenAt: (t: number) => string | null; sheetAt: (t: number) => string | null } {
  const sT: number[] = [];
  const sV: string[] = [];
  const hT: number[] = [];
  const hV: (string | null)[] = [];
  const open: { id: string; name: string }[] = [];
  for (const e of events) {
    if (e.e === 'panel.open' && e.kind === 'screen') {
      sT.push(e.t);
      sV.push(str(e.name) ?? 'other');
    }
    if (e.e === 'rec.start' && str(e.screen)) {
      sT.push(e.t);
      sV.push(str(e.screen)!);
    }
    if (e.e === 'panel.open' && e.kind === 'sheet') {
      open.push({ id: str(e.id) ?? '', name: str(e.name) ?? 'sheet' });
      hT.push(e.t);
      hV.push(open[open.length - 1].name);
    }
    if (e.e === 'panel.close' && e.kind === 'sheet') {
      const i = open.findIndex((x) => x.id === e.id);
      if (i >= 0) open.splice(i, 1);
      hT.push(e.t);
      hV.push(open.length ? open[open.length - 1].name : null);
    }
    // The app opened again (v1.42): no sheet is open in a fresh page.
    if (e.e === 'rec.resume') {
      open.length = 0;
      hT.push(e.t);
      hV.push(null);
    }
  }
  return { screenAt: (t) => valueAt<string | null>(sT, sV, t, null), sheetAt: (t) => valueAt<string | null>(hT, hV, t, null) };
}

export function insightsOf(events: E[], env: Partial<DiagEnv> = {}): Insights {
  let ev = events;
  for (let i = 1; i < ev.length; i++)
    if (ev[i].t < ev[i - 1].t) {
      ev = [...events].sort((a, b) => a.t - b.t);
      break;
    }
  const endT = ev.length ? ev[ev.length - 1].t : 0;
  const { screenAt, sheetAt } = placesOf(ev);
  const out: Signal[] = [];
  const add = (t: number, kind: SignalKind, sev: 1 | 2 | 3, extra: Partial<Signal> = {}): Signal => {
    const x: Signal = { t, kind, sev, screen: screenAt(t), sheet: sheetAt(t), ...extra };
    out.push(x);
    return x;
  };

  // Every kind of event in its own time-ordered list (one pass).
  const byName = new Map<string, E[]>();
  for (const e of ev) {
    let l = byName.get(e.e);
    if (!l) byName.set(e.e, (l = []));
    l.push(e);
  }
  const NONE: E[] = [];
  const of = (name: string): E[] => byName.get(name) ?? NONE;
  const downs = of('tap.down');
  const ups = of('tap.up');
  const clicks = of('tap.click');
  const gestures = of('gesture');
  const blurs = of('field.blur');
  const panelOpens = of('panel.open');
  /** Any of these kinds in (from, to]. */
  const anyBetween = (from: number, to: number, names: string[]) => names.some((n) => some(of(n), from, to, (e) => e.t > from));
  // The tap each finger lift belongs to: the last down on the same control before it (one pass).
  const downOf = new Map<E, E>();
  {
    const lastDown = new Map<string, E>();
    for (const e of ev) {
      if (e.e === 'tap.down') lastDown.set(String(e.id ?? null), e);
      else if (e.e === 'tap.up') {
        const d = lastDown.get(String(e.id ?? null));
        if (d) downOf.set(e, d);
      }
    }
  }

  /* ---- the person's own marks ---- */
  const marks = of('mark');

  /* ---- taps ---- */
  // The click a tap ended in (same control, soon after).
  const clickOf = (d: E): E | null => (d.id === null || d.id === undefined ? null : first(clicks, d.t, d.t + 1500, (c) => c.id === d.id));
  const answered = (d: E): boolean => {
    const c = clickOf(d);
    if (c) return num(c.changes) !== 0 || (num(c.firstChange) !== null && num(c.firstChange)! < 300);
    const u = first(ups, d.t, d.t + 2000, (x) => x.id === d.id);
    return !!u && num(u.changes) !== null && num(u.changes)! > 0;
  };

  // Rage: three taps or more within 1.2 s on one spot, some of them unanswered. Not taps in a field that has the cursor
  // already (v1.61.1, the owner's shift of 09/12: three «rage» taps in the message field of WhatsApp were the iPhone's own
  // double and triple tap — a word, the whole text selected, then cut): they select its text.
  const focusEvents = of('field.focus');
  const blurEvents = of('field.blur');
  const hasCursor = (id: string, t: number): boolean => {
    let focusedAt = -Infinity;
    for (const f of focusEvents) if (f.t < t && str(f.id) === id) focusedAt = f.t;
    if (focusedAt === -Infinity) return false;
    return !blurEvents.some((b) => b.t > focusedAt && b.t < t && str(b.id) === id);
  };
  const selecting = (group: E[]): boolean => {
    const id = str(group[0].id);
    return !!id && group.every((d) => d.ctl === 'field' && str(d.id) === id) && hasCursor(id, group[0].t);
  };
  for (let i = 0; i < downs.length; i++) {
    const a = downs[i];
    const ax = num(a.x);
    const ay = num(a.y);
    if (ax === null || ay === null) continue;
    const group = [a];
    let lastJ = i;
    for (let j = i + 1; j < downs.length && downs[j].t - a.t <= 1200; j++) {
      const bx = num(downs[j].x);
      const by = num(downs[j].y);
      if (bx !== null && by !== null && Math.hypot(bx - ax, by - ay) <= 40) {
        group.push(downs[j]);
        lastJ = j;
      }
    }
    if (group.length < 3) continue;
    if (selecting(group)) {
      i = lastJ;
      continue;
    }
    const unanswered = group.filter((d) => !answered(d)).length;
    if (unanswered === 0) continue;
    add(a.t, 'rageTap', group.length >= 4 || unanswered * 2 >= group.length ? 3 : 2, { ctl: str(a.ctl), id: str(a.id), sig: str(a.sig), n: group.length });
    i = lastJ;
  }

  // A control tapped, and nothing at all happened.
  const RESPONSES = ['panel.open', 'panel.close', 'panel.tab', 'field.focus', 'field.blur', 'scroll', 'viewport', 'save.start', 'toast.show', 'wait.start'];
  for (const c of clicks) {
    const ctl = str(c.ctl);
    if (!ctl || ctl === 'keyEnter' || ctl === 'keyEscape' || ctl === 'none') continue;
    if (num(c.changes) !== 0) continue;
    const next = downs[hi(downs, c.t)];
    if (next && next.t - c.t < 400) continue;
    if (anyBetween(c.t, c.t + 1000, RESPONSES)) continue;
    // The tap that ended the recording (or one just before it) cannot be judged: its answer was not recorded.
    if (endT - c.t < 1000) continue;
    // Nor one just before the app went to the background (v1.42: its answer came after the app was back, or never).
    if (some(of('rec.hidden'), c.t, c.t + 1000, () => true)) continue;
    // Nor one that opened the iPhone's own camera or photo picker (v1.56.6, запись 07/12: чип Mulkiya — «ничего» 4 раза, а
    // фото сохранялось через 8–12 с): the page does not change and does not go to the background — the photo saved before
    // the next tap is its answer.
    const after = next ? next.t : endT;
    if (some(of('save.start'), c.t, Math.min(after, c.t + 120_000), (x) => x.table === 'media')) continue;
    add(c.t, 'deadTap', 2, { ctl, id: str(c.id), sig: str(c.sig) });
  }

  // The finger went down and up on a control, still, and the control never took the tap.
  for (const u of ups) {
    const ctl = str(u.ctl);
    if (!ctl || u.cancel || ['none', 'field', 'backdrop'].includes(ctl)) continue;
    if ((num(u.moved) ?? 99) > 10 || (num(u.held) ?? 9999) >= 700) continue;
    const d = downOf.get(u);
    if (d?.disabled) continue;
    const from = d ? d.t : u.t - (num(u.held) ?? 0);
    if (some(clicks, from, u.t + 500, (c) => c.id === u.id)) continue;
    add(u.t, 'noClick', 2, { ctl, id: str(u.id), sig: d ? str(d.sig) : null });
  }

  // A tap on nothing right next to a control: a still, short touch (v1.41.1 — not the start of a scroll or a swipe), whose
  // click did not land on a control after all (the iPhone moves a near tap onto the control nearby: then nothing missed).
  for (let i = 0; i < downs.length; i++) {
    const d = downs[i];
    if (d.ctl !== 'none' || !str(d.near) || (num(d.nearDist) ?? 99) > 16) continue;
    const u = first(ups, d.t, d.t + 3000, (x) => x.ctl === 'none');
    if (u && (u.cancel || (num(u.moved) ?? 0) > 10 || (num(u.held) ?? 0) >= 700)) continue;
    if (some(clicks, d.t, d.t + 500, (c) => !!str(c.ctl) && c.ctl !== 'none' && c.ctl !== 'keyEnter' && c.ctl !== 'keyEscape')) continue;
    const next = downs[i + 1];
    const corrected = !!next && next.t - d.t <= 2500 && next.ctl === d.near;
    add(d.t, 'nearMiss', corrected ? 2 : 1, { ctl: str(d.near), n: num(d.nearDist) });
  }

  // A tap on what could not be used; a read-only field tapped (the keyboard cannot come).
  const seenDisabled = new Map<string, number>();
  const disabledSig = new Map<string, Signal>();
  for (const d of downs) {
    if (d.disabled !== true) continue;
    const key = str(d.id) ?? str(d.sig) ?? 'x';
    const was = seenDisabled.get(key);
    if (was !== undefined && d.t - was < 3000) {
      const s = disabledSig.get(String(d.id ?? null));
      if (s) {
        s.n = (s.n ?? 1) + 1;
        s.sev = 2;
      }
    } else disabledSig.set(String(d.id ?? null), add(d.t, 'disabledTap', 1, { ctl: str(d.ctl), id: str(d.id), sig: str(d.sig), n: 1 }));
    seenDisabled.set(key, d.t);
  }
  let ro: Signal | null = null;
  let roLast = -Infinity;
  for (const d of downs) {
    if (d.ctl !== 'field' || d.ro !== true) continue;
    if (ro && ro.id === d.id && d.t - roLast < 15000) {
      ro.n = (ro.n ?? 1) + 1;
      ro.sev = ro.n >= 3 ? 3 : 2;
    } else ro = add(d.t, 'readOnlyTap', 1, { ctl: 'field', id: str(d.id), n: 1 });
    roLast = d.t;
  }

  // What the finger pressed moved under it — a still, short tap (v1.41.1: a finger that scrolled or slid moved it itself).
  for (const u of ups) {
    const sh = num(u.shift);
    if (sh === null || sh < 8 || u.cancel || (num(u.moved) ?? 0) > 10 || (num(u.held) ?? 0) >= 700) continue;
    add(u.t, 'targetMoved', sh >= 20 ? 2 : 1, { ctl: str(u.ctl), id: str(u.id), n: sh });
  }

  // A tap that the dim of a sheet already going took (v1.41.1, the owner's recording of 03/12: a sheet swiped away, the dim
  // faded — still there, it took the long press on «＋» that came next, and the press did nothing): the dim left the page
  // under the finger, or it was tapped just after its sheet was flung down.
  for (const u of ups) {
    if (u.ctl !== 'backdrop') continue;
    const d = downOf.get(u);
    const at = d ? d.t : u.t - (num(u.held) ?? 0);
    const flung = some(gestures, at - 1500, at, (g) => g.dir === 'down' && !!str(g.sheet));
    if (u.gone || flung) add(at, 'eatenTap', 2, { ctl: 'backdrop', id: str(u.id), ms: num(u.held) });
  }

  /* ---- how soon the screen answered ---- */
  for (const c of clicks) {
    const paint = num(c.paint) ?? (num(c.firstChange) !== null ? num(c.firstChange)! + 16 : null);
    if (paint !== null && paint >= 300) add(c.t, 'slowResponse', paint >= 1500 ? 3 : paint >= 700 ? 2 : 1, { ctl: str(c.ctl), id: str(c.id), sig: str(c.sig), ms: Math.round(paint) });
    const nf = num(c.nextFrame);
    if (nf !== null && nf >= 150) add(c.t, 'busyTap', nf >= 400 ? 3 : 2, { ctl: str(c.ctl), id: str(c.id), sig: str(c.sig), ms: Math.round(nf) });
  }
  for (const s of of('input.slow')) {
    const ms = num(s.ms) ?? 0;
    if (ms >= 200) add(num(s.at) ?? s.t, 'slowInput', ms >= 500 ? 3 : 2, { ctl: str(s.ctl), ms });
  }

  /* ---- smoothness ---- */
  const frames = of('frames');
  for (const f of frames) {
    const worst = num(f.worst) ?? 0;
    const during = Array.isArray(f.during) ? (f.during as string[]) : [];
    const moving = during.some((x) => MOTION.includes(x));
    // v1.41.1: where the worst frame was (a burst may last seconds), and what went on at that frame
    const at = num(f.worstAt) ?? num(f.from) ?? f.t;
    if (worst >= 250) {
      const then = Array.isArray(f.worstDuring) ? (f.worstDuring as string[]) : during;
      add(at, 'freeze', then.some((x) => MOTION.includes(x)) ? 3 : 2, { ms: Math.round(worst), n: num(f.dropped) });
    } else if (moving && (worst >= 50 || (num(f.dropped) ?? 0) >= 4)) add(at, 'jank', worst >= 100 ? 2 : 1, { ms: Math.round(worst), n: num(f.dropped) });
  }
  for (const s of of('shift')) {
    const v = num(s.value) ?? 0;
    if (!s.input && v >= 0.05) add(s.t, 'layoutShift', v >= 0.1 ? 2 : 1, { ctl: str(s.ctl), n: v });
  }
  // v1.42: the app busy by itself — the watchdog saw a timer late while no frames were watched (nothing moved), or while
  // something moved and the frames did not tell it (a burst not seen: then it is a freeze).
  const stalls = of('stall');
  let idleStalls = 0;
  for (const x of stalls) {
    const ms = num(x.ms) ?? 0;
    const during = Array.isArray(x.during) ? (x.during as string[]) : [];
    const at = x.t - ms;
    if (!during.some((d) => MOTION.includes(d))) {
      idleStalls++;
      if (ms >= 400) add(at, 'idleStall', ms >= 2000 ? 3 : ms >= 1000 ? 2 : 1, { ms: Math.round(ms) });
    } else if (!some(frames, at - 1000, x.t + 15000, (f) => (num(f.worst) ?? 0) >= 250 && Math.abs((num(f.worstAt) ?? f.t) - at) <= 1500))
      add(at, 'freeze', ms >= 1000 ? 3 : 2, { ms: Math.round(ms) });
  }

  /* ---- the keyboard ---- */
  const viewports = of('viewport');
  const vT: number[] = [];
  const vC: number[] = [];
  {
    let c = 0;
    for (const v of viewports) {
      c = num(v.cover) ?? c;
      vT.push(v.t);
      vC.push(c);
    }
  }
  const coverAt = (t: number): number => valueAt(vT, vC, t, 0);
  const kbUp: number[] = [];
  const phone = PHONES.has(String(env.device)) && !!env.visualViewport;
  for (const f of of('field.focus')) {
    const type = str(f.type);
    if (!type || type === 'holder' || type === 'select' || f.readOnly === true || f.mode === 'none') continue;
    if (coverAt(f.t) >= KB_PX) continue; // already up
    const came = first(viewports, f.t, f.t + 1500, (v) => v.t > f.t && (num(v.cover) ?? 0) >= KB_PX);
    const blurSoon = first(blurs, f.t, f.t + 300, (b) => b.id === f.id && b.t > f.t && b.t - f.t < 300);
    if (came) {
      const ms = came.t - f.t;
      kbUp.push(ms);
      if (ms >= 700) add(f.t, 'keyboardLate', 1, { ctl: 'field', id: str(f.id), ms: Math.round(ms) });
      continue;
    }
    if (!phone || blurSoon) continue;
    // The field stayed focused a while (a field the keyboard did not come for, not one passed through).
    const kept = !some(blurs, f.t, f.t + 1000, (b) => b.id === f.id && b.t > f.t && b.t - f.t < 1000);
    if (!kept) continue;
    const tapped = some(downs, f.t - 800, f.t, (d) => d.id === f.id);
    // v1.41.1: the sheet is seen a moment after its field took the focus (03/12: the expense sheet after the camera)
    const sheetJustOpened = some(panelOpens, f.t - 1500, f.t + 400, (p) => p.kind === 'sheet');
    const afterTap = num(f.afterTap);
    if (tapped || sheetJustOpened || (afterTap !== null && afterTap <= 800))
      add(f.t, 'noKeyboard', 3, { ctl: 'field', id: str(f.id), ms: num(f.afterHold), n: num(f.framesAfterHold) });
  }
  for (const b of blurs) {
    if (b.to !== 'none') continue;
    // v1.41.1: from outside the page (the keyboard's own «Готово», the phone) — the person put the keyboard away
    if (b.by === 'outside') continue;
    // The finger that took the cursor away: before the blur, or just after it (engines differ in which comes first).
    if (some(downs, b.t - 500, b.t + 100, () => true)) continue;
    if (some(clicks, b.t - 600, b.t, (c) => c.ctl === 'keyEnter' || c.ctl === 'keyEscape')) continue;
    if (['rec.hidden', 'rec.stop'].some((n) => some(of(n), b.t - 600, b.t + 600, (e) => e !== b))) continue;
    if (some(gestures, b.t - 600, b.t + 50, () => true)) continue;
    const typed = some(of('field.typed'), b.t - 50, b.t + 50, (x) => x.id === b.id);
    if (coverAt(b.t - 1) >= KB_PX || typed) add(b.t, 'focusLost', 2, { ctl: 'field', id: str(b.id) });
  }

  /* ---- typing ---- */
  for (const a of of('field.appChange')) {
    const delta = num(a.delta) ?? 0;
    const sinceInput = num(a.sinceInput);
    const afterEnter = num(a.afterEnter);
    const sinceTap = num(a.sinceTap);
    if (delta >= 0 || sinceInput === null || sinceInput > 600) continue;
    if (afterEnter !== null && afterEnter <= 2000) continue;
    if (sinceTap !== null && sinceTap < sinceInput) continue;
    add(a.t, 'lettersLost', 3, { ctl: 'field', id: str(a.id), n: -delta });
  }
  const lags = new Map<string, Signal>();
  for (const l of of('field.lag')) {
    const ms = num(l.ms) ?? 0;
    const key = str(l.id) ?? 'f';
    const sev: 1 | 2 | 3 = ms >= 500 ? 3 : ms >= 200 ? 2 : 1;
    const was = lags.get(key);
    if (was && l.t - was.t < 20000) {
      was.n = (was.n ?? 1) + 1;
      was.ms = Math.max(was.ms ?? 0, ms);
      was.sev = Math.max(was.sev, sev) as 1 | 2 | 3;
    } else lags.set(key, add(l.t, 'letterLag', sev, { ctl: 'field', id: key, ms, n: 1 }));
  }

  /* ---- sheets and screens ---- */
  for (const c of of('panel.close')) {
    if (c.kind !== 'sheet') continue;
    const how = str(c.how);
    const away = how === 'x' || how === 'backdrop' || how === 'back' || how === 'swipe' || how === 'escape';
    // v1.41.1: what the fields still held (typed and deleted again — nothing lost); files before it — the inputs
    const lost = num(c.left) ?? num(c.unsaved) ?? 0;
    if (away && lost > 0) add(c.t, 'typedLost', how === 'x' ? 1 : 2, { sheet: str(c.name), n: lost });
    else if (away && (num(c.ms) ?? 99999) < 1500 && !num(c.taps) && !num(c.typed)) add(c.t, 'quickClose', 1, { sheet: str(c.name), ms: num(c.ms) });
  }
  const screenOpens = panelOpens.filter((p) => p.kind === 'screen');
  for (let i = 0; i + 1 < screenOpens.length; i++) {
    const a = screenOpens[i];
    const b = screenOpens[i + 1];
    if (b.t - a.t > 2000 || a.again) continue;
    const taps: E[] = [];
    for (let k = hi(downs, a.t); k < downs.length && downs[k].t < b.t; k++) taps.push(downs[k]);
    const backed = (taps.length === 1 && taps[0].ctl === 'back') || (taps.length === 0 && some(gestures, a.t, b.t, (g) => g.kind === 'edgeBack' && g.t > a.t));
    if (backed) add(a.t, 'backAgain', 1, { ms: Math.round(b.t - a.t) });
  }
  for (const g of gestures) {
    if (g.kind !== 'edgeBack') continue;
    if (anyBetween(g.t - 50, g.t + 900, ['panel.open', 'panel.close'])) continue;
    add(g.t, 'swipeFailed', 2, { n: num(g.dx) });
  }
  for (const c of clicks) if (c.ctl === 'toastAction') add(c.t, 'undo', 1, { ctl: 'toastAction' });

  /* ---- the page by itself ---- */
  for (const j of of('scroll.jump')) {
    const by = num(j.by) ?? 0;
    if (Math.abs(by) < 60) continue;
    if (some(clicks, j.t - 600, j.t, () => true)) continue;
    // The list followed what the person typed (a search that left fewer rows) — expected, not a jump.
    if (Array.isArray(j.during) && (j.during as unknown[]).includes('typing')) continue;
    add(j.t, 'scrollJump', 2, { n: by });
  }
  const zoomed = viewports.find((v) => Math.abs((num(v.scale) ?? 1) - 1) > 0.01);
  if (zoomed) add(zoomed.t, 'zoom', 2, { n: num(zoomed.scale) });
  for (const x of of('select')) add(x.t, 'selectText', 1);

  /* ---- waits, saves, requests, errors ---- */
  const waitEnds = new Map<string, E>();
  for (const w of of('wait.end')) waitEnds.set(str(w.id) ?? '', w);
  for (const w of of('wait.start')) {
    const end = waitEnds.get(str(w.id) ?? '');
    const ms = end ? (num(end.ms) ?? 0) : endT - w.t;
    if (ms >= 1000) add(w.t, 'longWait', ms >= 8000 ? 3 : ms >= 3000 ? 2 : 1, { ms: Math.round(ms) });
  }
  for (const x of of('save.end')) {
    const ms = num(x.ms) ?? 0;
    if (x.result === 'error') add(x.t, 'saveFailed', 3, { ms });
    else if (ms >= 300) add(x.t, 'slowSave', ms >= 1000 ? 2 : 1, { ms: Math.round(ms) });
  }
  for (const n of of('net')) {
    if (n.fail) add(n.t, 'netFailed', 2, { ms: num(n.ms), n: num(n.status) });
    else if ((num(n.ms) ?? 0) >= 3000 && n.kind !== 'asset' && n.kind !== 'car') add(n.t, 'slowNet', 1, { ms: num(n.ms) });
  }
  for (const n of of('net.offline')) add(n.t, 'offline', 2);
  for (const x of [...of('error.js'), ...of('error.promise')]) add(x.t, 'error', 3);
  for (const x of of('error.load')) add(x.t, 'brokenMedia', 2);
  for (const x of of('error.console')) if (x.level === 'error') add(x.t, 'consoleError', 1, { n: num(x.n) });

  /* ---- stuck: a long stillness with a sheet open, ended by leaving it ---- */
  const acts = ev.filter((e) => e.e === 'tap.down' || e.e === 'gesture' || (e.e === 'tap.click' && e.ctl === 'keyEnter'));
  for (let i = 0; i + 1 < acts.length; i++) {
    const a = acts[i];
    const b = acts[i + 1];
    if (b.t - a.t < 12000 || !sheetAt(a.t + 1)) continue;
    // Not across the app going to the background (v1.42: a sheet left open over a pause in the day).
    if (some(of('rec.hidden'), a.t, b.t, () => true) || some(of('rec.resume'), a.t, b.t, () => true)) continue;
    if (b.e === 'tap.down' && (b.ctl === 'sheetClose' || b.ctl === 'backdrop' || b.ctl === 'back')) add(a.t, 'stuck', 1, { ms: Math.round(b.t - a.t) });
  }

  /* ---- the look of the screens (v1.42, look.ts): one signal a finding; the same finding grouped for the list ---- */
  type Design = NonNullable<Insights['design']>[number] & { sev: number };
  const design = new Map<string, Design>();
  for (const x of of('ui.issue')) {
    const kind = str(x.kind);
    if (!kind || !ISSUES.has(kind)) continue;
    // A text cut with «…» is cut on purpose (only longer than its box): a quieter finding than a text simply cut off.
    const sev = kind === 'clipped' && x.ell === true ? 1 : ISSUE_SEV[kind as IssueKind];
    const sig = str(x.sig);
    const cls = strs(x.cls);
    const key = str(x.key);
    const screen = str(x.screen) ?? screenAt(x.t);
    const sheet = x.sheet === undefined ? sheetAt(x.t) : str(x.sheet);
    add(x.t, kind as SignalKind, sev, { screen, sheet, ctl: str(x.ctl), key, sig, cls, n: num(x.n), ...(x.ell === true ? { ell: true } : {}) });
    const k = `${kind}|${sig ?? cls?.join(' ') ?? key ?? ''}`;
    const d = design.get(k);
    if (d) {
      d.n++;
      if (screen && !d.screens.includes(screen)) d.screens.push(screen);
    } else
      design.set(k, {
        kind,
        sig,
        cls,
        key,
        ctl: str(x.ctl),
        screens: screen ? [screen] : [],
        sheet,
        n: 1,
        t: x.t,
        box: Array.isArray(x.box) ? (x.box as number[]) : null,
        size: num(x.size),
        sev,
      });
  }

  /* ---- starts after the iPhone closed the app; the page over the day (v1.42) ---- */
  const launchMs: number[] = [];
  for (const x of of('rec.resume')) {
    const ms = num(x.fcp) ?? num(x.dom);
    if (ms === null) continue;
    launchMs.push(ms);
    if (ms >= 2500) add(x.t, 'slowLaunch', ms >= 5000 ? 3 : 2, { ms: Math.round(ms) });
  }
  const health = of('health');
  const nodes = nums(health.map((h) => num(h.nodes)));
  // The page growing by itself: the lightest it was in the last third of the day against the first third (where the
  // person stood on a light screen) — a heavy screen at the end is not growth.
  if (nodes.length >= 6) {
    const third = Math.floor(nodes.length / 3);
    const early = Math.min(...nodes.slice(0, third));
    const late = Math.min(...nodes.slice(nodes.length - third));
    if (late >= 2 * early && late - early >= 3000) add(health[health.length - 1].t, 'growingDom', late >= 4 * early ? 3 : 2, { n: late });
  }

  /* ---- which button (v1.41.1) and what it looked like (v1.42): from the tap behind a signal ---- */
  const keyOfId = new Map<string, string>();
  const clsOfId = new Map<string, string[]>();
  for (const d of downs) {
    const id = str(d.id);
    if (!id) continue;
    if (str(d.key)) keyOfId.set(id, d.key as string);
    const cls = strs(d.cls);
    if (cls) clsOfId.set(id, cls);
  }
  for (const x of out) {
    if (!x.id) continue;
    if (!x.key && keyOfId.has(x.id)) x.key = keyOfId.get(x.id);
    if (!x.cls && clsOfId.has(x.id)) x.cls = clsOfId.get(x.id);
  }

  /* ---- marks, with what came before them ---- */
  out.sort((a, b) => a.t - b.t);
  const weightOf = new Map<string, number>();
  const worstOf = new Map<string, number>();
  for (const x of out) {
    weightOf.set(x.kind, (weightOf.get(x.kind) ?? 0) + x.sev);
    worstOf.set(x.kind, Math.max(worstOf.get(x.kind) ?? 0, x.sev));
  }
  const found = out.slice();
  for (const m of marks) {
    const near: Signal[] = [];
    for (let i = lo(found, m.t - 10000); i < found.length && found[i].t <= m.t; i++) near.push(found[i]);
    const before = [...new Set(near.sort((a, b) => b.sev - a.sev || b.t - a.t).map((x) => x.kind))];
    out.push({ t: m.t, kind: 'mark', sev: 3, screen: str(m.screen) ?? screenAt(m.t), sheet: str(m.sheet) ?? sheetAt(m.t), ctl: str(m.lastCtl), before });
  }
  if (marks.length) {
    weightOf.set('mark', 3 * marks.length);
    worstOf.set('mark', 3);
    out.sort((a, b) => a.t - b.t);
  }
  // A day's worth: the marks and the heaviest first if there are too many, then back in time order.
  const signals =
    out.length <= MAX_SIGNALS
      ? out
      : out
          .map((x, i) => [x, i] as const)
          .sort((a, b) => (a[0].kind === 'mark' ? 0 : 1) - (b[0].kind === 'mark' ? 0 : 1) || b[0].sev - a[0].sev || a[1] - b[1])
          .slice(0, MAX_SIGNALS)
          .sort((a, b) => a[1] - b[1])
          .map((x) => x[0]);
  const count: Record<string, number> = {};
  for (const x of out) count[x.kind] = (count[x.kind] ?? 0) + 1;
  // The person's marks first, then the worst felt (a freeze before many small stutters), then how much of it there was.
  const worst = (k: string) => worstOf.get(k) ?? 0;
  const weight = (k: string) => weightOf.get(k) ?? 0;
  const top = Object.keys(count).sort((a, b) => (a === 'mark' ? -1 : b === 'mark' ? 1 : worst(b) - worst(a) || weight(b) - weight(a) || count[b] - count[a]));

  /* ---- the summary ---- */
  // Time on each screen — only while the app was in front (v1.42: a day has hours in the background).
  const screens = new Map<string, { name: string; ms: number; visits: number; taps: number; signals: number }>();
  const screenOf = (name: string) => {
    let x = screens.get(name);
    if (!x) screens.set(name, (x = { name, ms: 0, visits: 0, taps: 0, signals: 0 }));
    return x;
  };
  // The app in front: [from, to] spans (for the screens and the hours).
  const spans: [number, number][] = [];
  {
    let cur: string | null = null;
    let fg = true;
    let since = ev[0]?.t ?? 0;
    let spanFrom: number | null = ev[0]?.t ?? null;
    let prevT = since;
    const flush = (t: number) => {
      if (cur !== null && fg) screenOf(cur).ms += Math.max(0, t - since);
      since = t;
    };
    const close = (t: number) => {
      if (spanFrom !== null && t > spanFrom) spans.push([spanFrom, t]);
      spanFrom = null;
    };
    for (const e of ev) {
      if (e.e === 'rec.start') {
        flush(e.t);
        cur = str(e.screen) ?? 'other';
        screenOf(cur);
      } else if (e.e === 'panel.open' && e.kind === 'screen') {
        flush(e.t);
        cur = str(e.name) ?? 'other';
        screenOf(cur).visits++;
      } else if (e.e === 'rec.hidden') {
        flush(e.t);
        fg = false;
        close(e.t);
      } else if (e.e === 'rec.visible') {
        flush(e.t);
        fg = true;
        spanFrom = e.t;
      } else if (e.e === 'rec.resume') {
        // Closed without a word (no «hidden»): in front up to its last event.
        if (fg) flush(prevT);
        close(prevT);
        since = e.t;
        fg = true;
        spanFrom = e.t;
        cur = null;
      } else if (e.e === 'rec.stop') {
        flush(e.t);
        fg = false;
        close(e.t);
      }
      prevT = e.t;
    }
    flush(endT);
    close(endT);
  }
  for (const d of downs) {
    const x = screens.get(screenAt(d.t) ?? '');
    if (x) x.taps++;
  }
  for (const sg of out) {
    const x = screens.get(sg.screen ?? '');
    if (x) x.signals++;
  }

  const onControls = downs.filter((d) => d.ctl !== 'none' && d.ctl !== 'field');
  const small = onControls.filter((d) => (num(d.w) !== null && num(d.w)! < 44) || (num(d.h) !== null && num(d.h)! < 44)).length;
  const firsts = nums(clicks.map((c) => num(c.firstChange)));
  const paints = nums(clicks.map((c) => num(c.paint)));
  const openLat: number[] = [];
  for (const p of panelOpens) {
    const c = last(clicks, p.t - 1500, p.t, () => true);
    if (c) openLat.push(p.t - c.t);
  }
  // The frames of every segment (v1.42: told at each going to the background and at «Стоп»).
  const sums = of('frames.sum');
  const total = sums.reduce((n, x) => n + (num(x.frames) ?? 0), 0);
  const dropped = sums.reduce((n, x) => n + (num(x.dropped) ?? 0), 0);
  const typed = of('field.typed');
  const saves = of('save.end');
  let opensKb = 0;
  let prev = 0;
  for (const v of viewports) {
    const c = num(v.cover) ?? 0;
    if (prev < KB_PX && c >= KB_PX) opensKb++;
    prev = c;
  }

  // The day by the hour, by the garage's clock (Dubai): time in front, taps, what went wrong, dropped frames, the app busy.
  type Hour = NonNullable<Insights['hours']>[number];
  let hours: Hour[] | undefined;
  const startMs = Date.parse(env.startedAt ?? '');
  if (Number.isFinite(startMs)) {
    const keyOf = (t: number) => Math.floor((startMs + t + DUBAI_MS) / HOUR);
    const byHour = new Map<number, Hour>();
    const hour = (t: number) => {
      const k = keyOf(t);
      let x = byHour.get(k);
      if (!x) byHour.set(k, (x = { h: ((k % 24) + 24) % 24, ms: 0, taps: 0, signals: 0, heavy: 0, dropped: 0, stalls: 0 }));
      return x;
    };
    for (const [a, b] of spans) {
      let t = a;
      while (t < b) {
        const edge = (keyOf(t) + 1) * HOUR - DUBAI_MS - startMs;
        const to = Math.min(b, edge);
        hour(t).ms += to - t;
        t = to > t ? to : b;
      }
    }
    for (const d of downs) hour(d.t).taps++;
    for (const x of out) {
      if (x.kind === 'mark') continue;
      const h = hour(x.t);
      h.signals++;
      if (x.sev === 3) h.heavy++;
    }
    for (const f of frames) hour(f.t).dropped += num(f.dropped) ?? 0;
    for (const x of stalls) hour(x.t).stalls++;
    hours = [...byHour.entries()].sort((a, b) => a[0] - b[0]).map(([, x]) => ({ ...x, ms: Math.round(x.ms) }));
  }

  // Where it went wrong: screen · sheet · control, the heaviest first.
  type Place = NonNullable<Insights['places']>[number];
  const placeMap = new Map<string, Place & { kindW: Map<string, number> }>();
  for (const x of out) {
    if (x.kind === 'mark') continue;
    const k = `${x.screen ?? ''}|${x.sheet ?? ''}|${x.ctl ?? ''}|${x.key ?? ''}`;
    let p = placeMap.get(k);
    if (!p) placeMap.set(k, (p = { screen: x.screen ?? null, sheet: x.sheet ?? null, ctl: x.ctl ?? null, key: x.key ?? null, cls: null, kinds: [], n: 0, weight: 0, kindW: new Map() }));
    p.n++;
    p.weight += x.sev;
    if (!p.cls && x.cls) p.cls = x.cls;
    p.kindW.set(x.kind, (p.kindW.get(x.kind) ?? 0) + x.sev);
  }
  const places = [...placeMap.values()]
    .sort((a, b) => b.weight - a.weight || b.n - a.n)
    .slice(0, MAX_PLACES)
    .map(({ kindW, ...p }) => ({ ...p, kinds: [...kindW.entries()].sort((a, b) => b[1] - a[1]).map((x) => x[0]) }));

  const designList = [...design.values()]
    .sort((a, b) => b.sev - a.sev || b.n - a.n || a.t - b.t)
    .slice(0, MAX_DESIGN)
    .map(({ sev: _sev, ...d }) => d);

  const heaps = nums(health.map((h) => num(h.heap)));
  const stallMs = nums(stalls.map((x) => num(x.ms)));

  return {
    v: 2,
    ms: Math.round(endT),
    signals,
    top,
    count,
    screens: [...screens.values()].map((x) => ({ ...x, ms: Math.round(x.ms) })).sort((a, b) => b.ms - a.ms),
    taps: {
      n: downs.length,
      onControls: onControls.length,
      onNothing: downs.filter((d) => d.ctl === 'none').length,
      small,
      edgeMid: mid(nums(onControls.map((d) => num(d.edge)))),
      fingerMid: mid(nums(downs.map((d) => num(d.size)))),
    },
    response: { n: firsts.length, firstMid: mid(firsts), firstP90: pct(firsts, 0.9), paintMid: mid(paints), paintMax: max(paints), openMid: mid(openLat), openMax: max(openLat) },
    frames: {
      total,
      late: sums.reduce((n, x) => n + (num(x.long) ?? 0), 0),
      dropped,
      worst: max(nums(sums.map((x) => num(x.worst)))) ?? 0,
      base: mid(nums(sums.map((x) => num(x.base)).filter((x) => x !== 0))),
      smooth: total ? Math.round((1000 * total) / (total + dropped)) / 10 : null,
    },
    keyboard: { opens: opensKb, upMid: mid(kbUp), upMax: max(kbUp) },
    typing: {
      fields: typed.length,
      inputs: typed.reduce((n, x) => n + (num(x.inputs) ?? 0), 0),
      deletes: typed.reduce((n, x) => n + (num(x.del) ?? 0), 0),
      lagMax: max([...of('field.lag').map((x) => num(x.ms) ?? 0), ...typed.map((x) => num(x.latMax) ?? 0)].filter((x) => x > 0)),
      latMid: mid(nums(typed.map((x) => num(x.latMid)))),
    },
    saves: { n: saves.length, mid: mid(saves.map((x) => num(x.ms) ?? 0)), max: max(saves.map((x) => num(x.ms) ?? 0)), errors: saves.filter((x) => x.result === 'error').length },
    marks: marks.length,
    hours,
    places,
    design: designList,
    launches: { n: launchMs.length, mid: mid(launchMs), max: max(launchMs) },
    stalls: { n: stalls.length, idle: idleStalls, max: max(stallMs) },
    health: { nodesFirst: nodes[0] ?? null, nodesMax: max(nodes), nodesLast: nodes[nodes.length - 1] ?? null, heapMax: max(heaps) },
    segments: 1 + of('rec.resume').length,
  };
}
