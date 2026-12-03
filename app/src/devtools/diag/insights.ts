import type { DiagEnv, DiagEvent, Insights, Signal, SignalKind } from './schema';

/*
 * What a recording means (v2) — the moments the person most likely felt, found in the events alone (a pure function: the
 * same events, the same answer; the tests play each moment). Made at «Стоп» into the file and shown in the section; read
 * again on a computer by `scripts/diag-read.cjs`. Each signal: when, what, how bad (1 — noticed, 2 — annoying, 3 — the
 * person was stopped), on which screen and sheet, on what control. A mark of the person's own carries what was found in
 * the 10 s before it.
 */

const MAX_SIGNALS = 600;
const KB_PX = 120;
const PHONES = new Set(['iPhone', 'iPad', 'Android']);

type E = DiagEvent;
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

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
const max = (xs: number[]): number | null => (xs.length ? Math.round(Math.max(...xs) * 10) / 10 : null);

/** Where the person was at each moment: the screen in front and the sheet on top. */
function placesOf(events: E[]): { screenAt: (t: number) => string | null; sheetAt: (t: number) => string | null } {
  const screens: [number, string][] = [];
  const sheetMarks: [number, string | null][] = [];
  const open: { id: string; name: string }[] = [];
  for (const e of events) {
    if (e.e === 'panel.open' && e.kind === 'screen') screens.push([e.t, str(e.name) ?? 'other']);
    if (e.e === 'rec.start' && str(e.screen)) screens.push([e.t, str(e.screen)!]);
    if (e.e === 'panel.open' && e.kind === 'sheet') {
      open.push({ id: str(e.id) ?? '', name: str(e.name) ?? 'sheet' });
      sheetMarks.push([e.t, open[open.length - 1].name]);
    }
    if (e.e === 'panel.close' && e.kind === 'sheet') {
      const i = open.findIndex((x) => x.id === e.id);
      if (i >= 0) open.splice(i, 1);
      sheetMarks.push([e.t, open.length ? open[open.length - 1].name : null]);
    }
  }
  const at = <T>(list: [number, T][], t: number, none: T): T => {
    let v = none;
    for (const [tt, x] of list) {
      if (tt > t) break;
      v = x;
    }
    return v;
  };
  return { screenAt: (t) => at(screens, t, null as string | null), sheetAt: (t) => at(sheetMarks, t, null as string | null) };
}

export function insightsOf(events: E[], env: Partial<DiagEnv> = {}): Insights {
  const ev = [...events].sort((a, b) => a.t - b.t);
  const endT = ev.length ? ev[ev.length - 1].t : 0;
  const { screenAt, sheetAt } = placesOf(ev);
  const out: Signal[] = [];
  const add = (t: number, kind: SignalKind, sev: 1 | 2 | 3, extra: Partial<Signal> = {}) =>
    out.push({ t, kind, sev, screen: screenAt(t), sheet: sheetAt(t), ...extra });

  const of = (name: string) => ev.filter((e) => e.e === name);
  const downs = of('tap.down');
  const ups = of('tap.up');
  const clicks = of('tap.click');
  const between = (from: number, to: number, names: string[]) => ev.filter((e) => e.t > from && e.t <= to && names.includes(e.e));

  /* ---- the person's own marks ---- */
  const marks = of('mark');

  /* ---- taps ---- */
  // The click a tap ended in (same control, soon after).
  const clickOf = (d: E): E | null => clicks.find((c) => c.t >= d.t && c.t - d.t <= 1500 && c.id === d.id && d.id !== null) ?? null;
  const answered = (d: E): boolean => {
    const c = clickOf(d);
    if (c) return num(c.changes) !== 0 || (num(c.firstChange) !== null && num(c.firstChange)! < 300);
    const u = ups.find((x) => x.t >= d.t && x.t - d.t <= 2000 && x.id === d.id);
    return !!u && num(u.changes) !== null && num(u.changes)! > 0;
  };

  // Rage: three taps or more within 1.2 s on one spot, some of them unanswered.
  for (let i = 0; i < downs.length; i++) {
    const a = downs[i];
    const ax = num(a.x);
    const ay = num(a.y);
    if (ax === null || ay === null) continue;
    const group = [a];
    for (let j = i + 1; j < downs.length && downs[j].t - a.t <= 1200; j++) {
      const bx = num(downs[j].x);
      const by = num(downs[j].y);
      if (bx !== null && by !== null && Math.hypot(bx - ax, by - ay) <= 40) group.push(downs[j]);
    }
    if (group.length < 3) continue;
    const unanswered = group.filter((d) => !answered(d)).length;
    if (unanswered === 0) continue;
    add(a.t, 'rageTap', group.length >= 4 || unanswered * 2 >= group.length ? 3 : 2, { ctl: str(a.ctl), id: str(a.id), sig: str(a.sig), n: group.length });
    i = downs.indexOf(group[group.length - 1]);
  }

  // A control tapped, and nothing at all happened.
  const RESPONSES = ['panel.open', 'panel.close', 'panel.tab', 'field.focus', 'field.blur', 'scroll', 'viewport', 'save.start', 'toast.show', 'wait.start'];
  for (const c of clicks) {
    const ctl = str(c.ctl);
    if (!ctl || ctl === 'keyEnter' || ctl === 'keyEscape' || ctl === 'none') continue;
    if (num(c.changes) !== 0) continue;
    const next = downs.find((d) => d.t > c.t);
    if (next && next.t - c.t < 400) continue;
    if (between(c.t, c.t + 1000, RESPONSES).length) continue;
    // The tap that ended the recording (or one just before it) cannot be judged: its answer was not recorded.
    if (endT - c.t < 1000) continue;
    add(c.t, 'deadTap', 2, { ctl, id: str(c.id), sig: str(c.sig) });
  }

  // The finger went down and up on a control, still, and the control never took the tap.
  for (const u of ups) {
    const ctl = str(u.ctl);
    if (!ctl || u.cancel || ['none', 'field', 'backdrop'].includes(ctl)) continue;
    if ((num(u.moved) ?? 99) > 10 || (num(u.held) ?? 9999) >= 700) continue;
    const d = [...downs].reverse().find((x) => x.t <= u.t && x.id === u.id);
    if (d?.disabled) continue;
    const from = d ? d.t : u.t - (num(u.held) ?? 0);
    if (clicks.some((c) => c.id === u.id && c.t >= from && c.t - u.t <= 500)) continue;
    add(u.t, 'noClick', 2, { ctl, id: str(u.id), sig: d ? str(d.sig) : null });
  }

  // A tap on nothing right next to a control: a still, short touch (v1.41.1 — not the start of a scroll or a swipe), whose
  // click did not land on a control after all (the iPhone moves a near tap onto the control nearby: then nothing missed).
  for (let i = 0; i < downs.length; i++) {
    const d = downs[i];
    if (d.ctl !== 'none' || !str(d.near) || (num(d.nearDist) ?? 99) > 16) continue;
    const u = ups.find((x) => x.t >= d.t && x.ctl === 'none' && x.t - d.t <= 3000);
    if (u && (u.cancel || (num(u.moved) ?? 0) > 10 || (num(u.held) ?? 0) >= 700)) continue;
    if (clicks.some((c) => c.t >= d.t && c.t - d.t <= 500 && str(c.ctl) && c.ctl !== 'none' && c.ctl !== 'keyEnter' && c.ctl !== 'keyEscape')) continue;
    const next = downs[i + 1];
    const corrected = !!next && next.t - d.t <= 2500 && next.ctl === d.near;
    add(d.t, 'nearMiss', corrected ? 2 : 1, { ctl: str(d.near), n: num(d.nearDist) });
  }

  // A tap on what could not be used; a read-only field tapped (the keyboard cannot come).
  const seenDisabled = new Map<string, number>();
  for (const d of downs.filter((x) => x.disabled === true)) {
    const key = str(d.id) ?? str(d.sig) ?? 'x';
    const was = seenDisabled.get(key);
    if (was !== undefined && d.t - was < 3000) {
      const s = [...out].reverse().find((x) => x.kind === 'disabledTap' && x.id === d.id);
      if (s) {
        s.n = (s.n ?? 1) + 1;
        s.sev = 2;
      }
    } else add(d.t, 'disabledTap', 1, { ctl: str(d.ctl), id: str(d.id), sig: str(d.sig), n: 1 });
    seenDisabled.set(key, d.t);
  }
  let ro: Signal | null = null;
  let roLast = -Infinity;
  for (const d of downs.filter((x) => x.ctl === 'field' && x.ro === true)) {
    if (ro && ro.id === d.id && d.t - roLast < 15000) {
      ro.n = (ro.n ?? 1) + 1;
      ro.sev = ro.n >= 3 ? 3 : 2;
    } else {
      add(d.t, 'readOnlyTap', 1, { ctl: 'field', id: str(d.id), n: 1 });
      ro = out[out.length - 1];
    }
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
    const d = [...downs].reverse().find((x) => x.t <= u.t && x.id === u.id);
    const at = d ? d.t : u.t - (num(u.held) ?? 0);
    const flung = of('gesture').some((g) => g.dir === 'down' && str(g.sheet) && g.t <= at && at - g.t <= 1500);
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
  const MOTION = ['touch', 'scroll', 'panel', 'keyboard', 'typing'];
  for (const f of of('frames')) {
    const worst = num(f.worst) ?? 0;
    const during = Array.isArray(f.during) ? (f.during as string[]) : [];
    const moving = during.some((x) => MOTION.includes(x));
    // v1.41.1: where the worst frame was (a burst may last seconds), and what went on at that frame
    const at = num(f.worstAt) ?? num(f.from) ?? f.t;
    if (worst >= 250) {
      const then = Array.isArray(f.worstDuring) ? (f.worstDuring as string[]) : during;
      add(at, 'freeze', then.some((x) => MOTION.includes(x)) ? 3 : 2, { ms: Math.round(worst), n: num(f.dropped) });
    }
    else if (moving && (worst >= 50 || (num(f.dropped) ?? 0) >= 4)) add(at, 'jank', worst >= 100 ? 2 : 1, { ms: Math.round(worst), n: num(f.dropped) });
  }
  for (const s of of('shift')) {
    const v = num(s.value) ?? 0;
    if (!s.input && v >= 0.05) add(s.t, 'layoutShift', v >= 0.1 ? 2 : 1, { ctl: str(s.ctl), n: v });
  }

  /* ---- the keyboard ---- */
  const viewports = of('viewport');
  const coverAt = (t: number): number => {
    let c = 0;
    for (const v of viewports) {
      if (v.t > t) break;
      c = num(v.cover) ?? c;
    }
    return c;
  };
  const kbUp: number[] = [];
  const phone = PHONES.has(String(env.device)) && !!env.visualViewport;
  for (const f of of('field.focus')) {
    const type = str(f.type);
    if (!type || type === 'holder' || type === 'select' || f.readOnly === true || f.mode === 'none') continue;
    if (coverAt(f.t) >= KB_PX) continue; // already up
    const came = viewports.find((v) => v.t > f.t && v.t - f.t <= 1500 && (num(v.cover) ?? 0) >= KB_PX);
    const blurSoon = of('field.blur').find((b) => b.id === f.id && b.t > f.t && b.t - f.t < 300);
    if (came) {
      const ms = came.t - f.t;
      kbUp.push(ms);
      if (ms >= 700) add(f.t, 'keyboardLate', 1, { ctl: 'field', id: str(f.id), ms: Math.round(ms) });
      continue;
    }
    if (!phone || blurSoon) continue;
    // The field stayed focused a while (a field the keyboard did not come for, not one passed through).
    const kept = !of('field.blur').some((b) => b.id === f.id && b.t > f.t && b.t - f.t < 1000);
    if (!kept) continue;
    const tapped = downs.some((d) => d.id === f.id && f.t - d.t >= 0 && f.t - d.t <= 800);
    // v1.41.1: the sheet is seen a moment after its field took the focus (03/12: the expense sheet after the camera)
    const sheetJustOpened = of('panel.open').some((p) => p.kind === 'sheet' && f.t - p.t >= -400 && f.t - p.t <= 1500);
    const afterTap = num(f.afterTap);
    if (tapped || sheetJustOpened || (afterTap !== null && afterTap <= 800))
      add(f.t, 'noKeyboard', 3, { ctl: 'field', id: str(f.id), ms: num(f.afterHold), n: num(f.framesAfterHold) });
  }
  for (const b of of('field.blur')) {
    if (b.to !== 'none') continue;
    // v1.41.1: from outside the page (the keyboard's own «Готово», the phone) — the person put the keyboard away
    if (b.by === 'outside') continue;
    const near = (names: string[], ms: number) => ev.some((e) => names.includes(e.e) && Math.abs(e.t - b.t) <= ms && e !== b);
    // The finger that took the cursor away: before the blur, or just after it (engines differ in which comes first).
    if (downs.some((d) => d.t - b.t <= 100 && b.t - d.t <= 500)) continue;
    if (clicks.some((c) => (c.ctl === 'keyEnter' || c.ctl === 'keyEscape') && c.t <= b.t && b.t - c.t <= 600)) continue;
    if (near(['rec.hidden', 'rec.stop'], 600) || of('gesture').some((g) => g.t <= b.t + 50 && b.t - g.t <= 600)) continue;
    const typed = of('field.typed').some((x) => x.id === b.id && Math.abs(x.t - b.t) <= 50);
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
    } else {
      add(l.t, 'letterLag', sev, { ctl: 'field', id: key, ms, n: 1 });
      lags.set(key, out[out.length - 1]);
    }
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
  const screenOpens = of('panel.open').filter((p) => p.kind === 'screen');
  for (let i = 0; i + 1 < screenOpens.length; i++) {
    const a = screenOpens[i];
    const b = screenOpens[i + 1];
    if (b.t - a.t > 2000 || a.again) continue;
    const taps = downs.filter((d) => d.t > a.t && d.t < b.t);
    const backed = (taps.length === 1 && taps[0].ctl === 'back') || (taps.length === 0 && of('gesture').some((g) => g.kind === 'edgeBack' && g.t > a.t && g.t <= b.t));
    if (backed) add(a.t, 'backAgain', 1, { ms: Math.round(b.t - a.t) });
  }
  for (const g of of('gesture')) {
    if (g.kind !== 'edgeBack') continue;
    if (between(g.t - 50, g.t + 900, ['panel.open', 'panel.close']).length) continue;
    add(g.t, 'swipeFailed', 2, { n: num(g.dx) });
  }
  for (const c of clicks.filter((x) => x.ctl === 'toastAction')) add(c.t, 'undo', 1, { ctl: 'toastAction' });

  /* ---- the page by itself ---- */
  for (const j of of('scroll.jump')) {
    const by = num(j.by) ?? 0;
    if (Math.abs(by) < 60) continue;
    if (clicks.some((c) => c.t <= j.t && j.t - c.t <= 600)) continue;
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
    if (b.e === 'tap.down' && (b.ctl === 'sheetClose' || b.ctl === 'backdrop' || b.ctl === 'back')) add(a.t, 'stuck', 1, { ms: Math.round(b.t - a.t) });
  }

  /* ---- which button (v1.41.1): the key of the tap behind a signal ---- */
  const keyOfId = new Map<string, string>();
  for (const d of downs) if (str(d.id) && str(d.key)) keyOfId.set(d.id as string, d.key as string);
  for (const x of out) if (x.id && !x.key && keyOfId.has(x.id)) x.key = keyOfId.get(x.id);

  /* ---- marks, with what came before them ---- */
  out.sort((a, b) => a.t - b.t);
  const weight = (k: string) => out.filter((x) => x.kind === k).reduce((n, x) => n + x.sev, 0);
  for (const m of marks) {
    const before = [...new Set(out.filter((x) => x.t <= m.t && m.t - x.t <= 10000).sort((a, b) => b.sev - a.sev || b.t - a.t).map((x) => x.kind))];
    out.push({ t: m.t, kind: 'mark', sev: 3, screen: str(m.screen) ?? screenAt(m.t), sheet: str(m.sheet) ?? sheetAt(m.t), ctl: str(m.lastCtl), before });
  }
  out.sort((a, b) => a.t - b.t);
  const signals = out.slice(0, MAX_SIGNALS);
  const count: Record<string, number> = {};
  for (const x of out) count[x.kind] = (count[x.kind] ?? 0) + 1;
  // The person's marks first, then the worst felt (a freeze before many small stutters), then how much of it there was.
  const worst = (k: string) => Math.max(...out.filter((x) => x.kind === k).map((x) => x.sev));
  const top = Object.keys(count).sort((a, b) => (a === 'mark' ? -1 : b === 'mark' ? 1 : worst(b) - worst(a) || weight(b) - weight(a) || count[b] - count[a]));

  /* ---- the summary ---- */
  const screens = new Map<string, { name: string; ms: number; visits: number; taps: number; signals: number }>();
  const opens = ev.filter((e) => (e.e === 'panel.open' && e.kind === 'screen') || e.e === 'rec.start');
  for (let i = 0; i < opens.length; i++) {
    const name = str(opens[i].e === 'rec.start' ? opens[i].screen : opens[i].name) ?? 'other';
    const to = i + 1 < opens.length ? opens[i + 1].t : endT;
    const x = screens.get(name) ?? { name, ms: 0, visits: 0, taps: 0, signals: 0 };
    x.ms += to - opens[i].t;
    if (opens[i].e !== 'rec.start') x.visits++;
    screens.set(name, x);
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
  const firsts = clicks.map((c) => num(c.firstChange)).filter((x): x is number => x !== null);
  const paints = clicks.map((c) => num(c.paint)).filter((x): x is number => x !== null);
  const openLat: number[] = [];
  for (const p of of('panel.open')) {
    const c = [...clicks].reverse().find((x) => x.t <= p.t && p.t - x.t <= 1500);
    if (c) openLat.push(p.t - c.t);
  }
  const fsum = of('frames.sum')[0];
  const total = num(fsum?.frames) ?? 0;
  const dropped = num(fsum?.dropped) ?? 0;
  const typed = of('field.typed');
  const saves = of('save.end');
  let opensKb = 0;
  let prev = 0;
  for (const v of viewports) {
    const c = num(v.cover) ?? 0;
    if (prev < KB_PX && c >= KB_PX) opensKb++;
    prev = c;
  }

  return {
    v: 1,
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
      edgeMid: mid(onControls.map((d) => num(d.edge)).filter((x): x is number => x !== null)),
      fingerMid: mid(downs.map((d) => num(d.size)).filter((x): x is number => x !== null)),
    },
    response: { n: firsts.length, firstMid: mid(firsts), firstP90: pct(firsts, 0.9), paintMid: mid(paints), paintMax: max(paints), openMid: mid(openLat), openMax: max(openLat) },
    frames: {
      total,
      late: num(fsum?.long) ?? 0,
      dropped,
      worst: num(fsum?.worst) ?? 0,
      base: num(fsum?.base),
      smooth: total ? Math.round((1000 * total) / (total + dropped)) / 10 : null,
    },
    keyboard: { opens: opensKb, upMid: mid(kbUp), upMax: max(kbUp) },
    typing: {
      fields: typed.length,
      inputs: typed.reduce((n, x) => n + (num(x.inputs) ?? 0), 0),
      deletes: typed.reduce((n, x) => n + (num(x.del) ?? 0), 0),
      lagMax: max([...of('field.lag').map((x) => num(x.ms) ?? 0), ...typed.map((x) => num(x.latMax) ?? 0)].filter((x) => x > 0)),
      latMid: mid(typed.map((x) => num(x.latMid)).filter((x): x is number => x !== null)),
    },
    saves: { n: saves.length, mid: mid(saves.map((x) => num(x.ms) ?? 0)), max: max(saves.map((x) => num(x.ms) ?? 0)), errors: saves.filter((x) => x.result === 'error').length },
    marks: marks.length,
  };
}
