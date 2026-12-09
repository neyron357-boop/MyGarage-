import { describe, expect, it } from 'vitest';
import { insightsOf } from './insights';
import { netKind } from './net';
import { SIGNALS, TOKENS, type DiagEnv, type DiagEvent } from './schema';

/*
 * The reading of a recording (v2): each moment a person feels, played with made-up events, and what must not be taken
 * for it. The iPhone's own cases first (the owner's recordings of 03/12).
 */

const E = (t: number, e: DiagEvent['e'], fields: Record<string, unknown> = {}) => ({ t, e, ...fields }) as DiagEvent;
const IPHONE: Partial<DiagEnv> = { device: 'iPhone', visualViewport: { w: 402, h: 874, top: 0, scale: 1 } };
const kinds = (events: DiagEvent[], env: Partial<DiagEnv> = IPHONE) => insightsOf(events, env).signals.map((x) => x.kind);
const one = (events: DiagEvent[], kind: string, env: Partial<DiagEnv> = IPHONE) => insightsOf(events, env).signals.find((x) => x.kind === kind);

const start = [E(0, 'rec.start', { screen: 'job' }), E(10, 'panel.open', { kind: 'screen', name: 'job', id: 'p1' })];

describe('diagnostics reading: the keyboard and fields', () => {
  it('a read-only field tapped ten times in 12 s — one moment, the worst (the third recording, 03/12)', () => {
    const ev = [...start, E(100, 'panel.open', { kind: 'sheet', name: 'quickAdd', id: 'p2' })];
    for (let i = 0; i < 10; i++) ev.push(E(1000 + i * 1200, 'tap.down', { id: 'f1', ctl: 'field', ro: true, x: 200, y: 120 }));
    const s = one(ev, 'readOnlyTap');
    expect(s?.n).toBe(10);
    expect(s?.sev).toBe(3);
    expect(s?.screen).toBe('job');
    expect(s?.sheet).toBe('quickAdd');
  });

  it('a field tapped and the keyboard never came — only on a phone', () => {
    const ev = [...start, E(50, 'viewport', { cover: 0, scale: 1 }), E(100, 'tap.down', { id: 'f1', ctl: 'field', ro: false }), E(150, 'field.focus', { id: 'f1', type: 'text', mode: 'default', readOnly: false })];
    expect(kinds(ev)).toContain('noKeyboard');
    expect(kinds(ev, { device: 'other', visualViewport: null })).not.toContain('noKeyboard');
    // It came in 250 ms: fine, and counted.
    const ok = [...ev, E(400, 'viewport', { cover: 336, scale: 1 })];
    expect(kinds(ok)).not.toContain('noKeyboard');
    expect(insightsOf(ok, IPHONE).keyboard).toEqual({ opens: 1, upMid: 250, upMax: 250 });
    // It came, late.
    const late = [...ev, E(1050, 'viewport', { cover: 336, scale: 1 })];
    expect(one(late, 'keyboardLate')?.ms).toBe(900);
  });

  it('the holder and a read-only field do not count as «no keyboard»', () => {
    const ev = [...start, E(100, 'tap.down', { id: 'f1', ctl: 'field' }), E(150, 'field.focus', { id: 'f1', type: 'holder', readOnly: false }), E(160, 'field.focus', { id: 'f2', type: 'text', readOnly: true })];
    expect(kinds(ev)).not.toContain('noKeyboard');
  });

  it('a field that lost the cursor by itself, with the keyboard up — not when a tap or Enter did it', () => {
    const base = [...start, E(50, 'viewport', { cover: 336 }), E(100, 'field.focus', { id: 'f1', type: 'text' })];
    expect(kinds([...base, E(3000, 'field.blur', { id: 'f1', to: 'none' })])).toContain('focusLost');
    expect(kinds([...base, E(2900, 'tap.down', { ctl: 'none', x: 1, y: 1 }), E(3000, 'field.blur', { id: 'f1', to: 'none' })])).not.toContain('focusLost');
    expect(kinds([...base, E(2800, 'tap.click', { ctl: 'keyEnter' }), E(3000, 'field.blur', { id: 'f1', to: 'none' })])).not.toContain('focusLost');
    // The finger came a moment after the blur (Chromium blurs first): still the person's.
    expect(kinds([...base, E(3000, 'field.blur', { id: 'f1', to: 'none' }), E(3001, 'tap.down', { ctl: 'sheetClose', x: 1, y: 1 })])).not.toContain('focusLost');
  });

  it('letters that vanished while typing — not the field cleared after Enter, nor a suggestion tapped', () => {
    const lost = E(500, 'field.appChange', { id: 'f1', delta: -1, sinceInput: 120, sinceTap: 5000, afterEnter: null });
    expect(one([...start, lost], 'lettersLost')?.sev).toBe(3);
    expect(kinds([...start, E(500, 'field.appChange', { id: 'f1', delta: -12, sinceInput: 300, sinceTap: 5000, afterEnter: 280 })])).not.toContain('lettersLost');
    expect(kinds([...start, E(500, 'field.appChange', { id: 'f1', delta: -3, sinceInput: 400, sinceTap: 100, afterEnter: null })])).not.toContain('lettersLost');
  });

  it('late letters in one field — one moment with how many and the worst', () => {
    const s = one([...start, E(100, 'field.lag', { id: 'f1', ms: 120 }), E(300, 'field.lag', { id: 'f1', ms: 260 }), E(900, 'field.lag', { id: 'f1', ms: 140 })], 'letterLag');
    expect(s).toMatchObject({ n: 3, ms: 260, sev: 2 });
  });

  it('typed and closed without saving; opened and closed at once', () => {
    expect(kinds([...start, E(100, 'panel.open', { kind: 'sheet', name: 'customerSheet', id: 'p2' }), E(5000, 'panel.close', { kind: 'sheet', name: 'customerSheet', id: 'p2', ms: 4900, taps: 3, typed: 9, unsaved: 9, how: 'x' })])).toContain('typedLost');
    expect(kinds([...start, E(100, 'panel.open', { kind: 'sheet', name: 'sheet', id: 'p2' }), E(800, 'panel.close', { kind: 'sheet', name: 'sheet', id: 'p2', ms: 700, taps: 0, typed: 0, unsaved: 0, how: 'backdrop' })])).toContain('quickClose');
    // Saved and closed by the app: neither.
    expect(kinds([...start, E(800, 'panel.close', { kind: 'sheet', name: 'sheet', id: 'p2', ms: 700, taps: 1, typed: 4, unsaved: 0, how: 'action' })])).toEqual([]);
  });
});

describe('diagnostics reading: taps', () => {
  it('rage — many taps on one spot, some unanswered; a stepper tapped fast and answered is not rage', () => {
    const rage = [...start, ...[0, 250, 500, 750].map((d) => E(1000 + d, 'tap.down', { ctl: 'none', id: null, x: 100, y: 300 }))];
    expect(one(rage, 'rageTap')).toMatchObject({ n: 4, sev: 3 });
    const stepper: DiagEvent[] = [...start];
    for (const d of [0, 250, 500, 750]) {
      stepper.push(E(1000 + d, 'tap.down', { ctl: 'button', id: 'c4', x: 300, y: 500 }));
      stepper.push(E(1060 + d, 'tap.click', { ctl: 'button', id: 'c4', changes: 3, firstChange: 12, paint: 20 }));
    }
    expect(kinds(stepper)).not.toContain('rageTap');
  });

  it('taps in a field with the cursor — text selected (double, triple tap), not rage; the same field without the cursor is (09/12)', () => {
    const taps = [0, 150, 300].map((d) => E(2000 + d, 'tap.down', { ctl: 'field', id: 'f9', x: 120, y: 360 }));
    expect(kinds([...start, E(1000, 'field.focus', { id: 'f9', type: 'textarea' }), ...taps])).not.toContain('rageTap');
    // The cursor gone before them: they are taps again.
    expect(kinds([...start, E(1000, 'field.focus', { id: 'f9', type: 'textarea' }), E(1500, 'field.blur', { id: 'f9', to: 'none' }), ...taps])).toContain('rageTap');
    expect(kinds([...start, ...taps])).toContain('rageTap');
  });

  it('a control tapped and nothing at all happened — not when the next tap came at once, nor when a sheet opened', () => {
    const later = E(4000, 'rec.stop', { reason: 'manual' });
    expect(kinds([...start, E(1000, 'tap.click', { ctl: 'button', id: 'c1', changes: 0, firstChange: null }), later])).toContain('deadTap');
    // The tap that stopped the recording: its answer was not recorded.
    expect(kinds([...start, E(1000, 'tap.click', { ctl: 'button', id: 'c1', changes: 0, firstChange: null }), E(1300, 'rec.stop', { reason: 'manual' })])).not.toContain('deadTap');
    expect(kinds([...start, E(1000, 'tap.click', { ctl: 'button', id: 'c1', changes: 0 }), E(1200, 'panel.open', { kind: 'sheet', name: 'sheet', id: 'p3' })])).not.toContain('deadTap');
    expect(kinds([...start, E(1000, 'tap.click', { ctl: 'button', id: 'c1', changes: 0 }), E(1100, 'tap.down', { ctl: 'button', id: 'c2' })])).not.toContain('deadTap');
    // The iPhone's camera opened (the page did not change): the photo saved before the next tap is the answer.
    const camera = [...start, E(1000, 'tap.click', { ctl: 'chip', id: 'c1', changes: 0 }), E(9000, 'save.start', { op: 'w1', table: 'media' }), E(20000, 'rec.stop', { reason: 'manual' })];
    expect(kinds(camera)).not.toContain('deadTap');
    // A photo saved only after another tap is not this one's answer.
    const other = [...start, E(1000, 'tap.click', { ctl: 'chip', id: 'c1', changes: 0 }), E(5000, 'tap.down', { ctl: 'button', id: 'c2' }), E(9000, 'save.start', { op: 'w1', table: 'media' }), E(20000, 'rec.stop', { reason: 'manual' })];
    expect(kinds(other)).toContain('deadTap');
  });

  it('down and up on a button, still, and no click', () => {
    const ev = [...start, E(1000, 'tap.down', { ctl: 'button', id: 'c1', sig: 's0a1b2c3d' }), E(1080, 'tap.up', { ctl: 'button', id: 'c1', moved: 2, held: 80, cancel: false })];
    expect(one(ev, 'noClick')).toMatchObject({ ctl: 'button', sig: 's0a1b2c3d' });
    expect(kinds([...ev, E(1090, 'tap.click', { ctl: 'button', id: 'c1', changes: 2 })])).not.toContain('noClick');
    // Moved — a scroll, not a tap.
    expect(kinds([...start, E(1000, 'tap.down', { ctl: 'button', id: 'c1' }), E(1200, 'tap.up', { ctl: 'button', id: 'c1', moved: 40, held: 200, cancel: false })])).not.toContain('noClick');
  });

  it('a miss right next to a button, and the tap that corrected it', () => {
    const ev = [...start, E(1000, 'tap.down', { ctl: 'none', near: 'chip', nearDist: 8, x: 10, y: 10 }), E(1600, 'tap.down', { ctl: 'chip', id: 'c3', x: 18, y: 10 })];
    expect(one(ev, 'nearMiss')).toMatchObject({ ctl: 'chip', sev: 2 });
  });

  it('a disabled button tapped twice — one moment', () => {
    const ev = [...start, E(1000, 'tap.down', { ctl: 'button', id: 'c9', disabled: true }), E(1800, 'tap.down', { ctl: 'button', id: 'c9', disabled: true })];
    expect(insightsOf(ev, IPHONE).signals.filter((x) => x.kind === 'disabledTap')).toEqual([expect.objectContaining({ n: 2, sev: 2 })]);
  });

  it('the button moved under the finger', () => {
    expect(one([...start, E(1000, 'tap.up', { ctl: 'button', id: 'c1', moved: 0, held: 90, cancel: false, shift: 24 })], 'targetMoved')?.sev).toBe(2);
  });

  it('a late answer and a busy app at the tap', () => {
    const ev = [...start, E(1000, 'tap.click', { ctl: 'addLine', id: 'c1', paint: 900, firstChange: 880, changes: 40, nextFrame: 210 })];
    expect(one(ev, 'slowResponse')).toMatchObject({ ms: 900, sev: 2 });
    expect(one(ev, 'busyTap')).toMatchObject({ ms: 210, sev: 2 });
  });
});

describe('diagnostics reading: smoothness, the page by itself, the person\'s marks', () => {
  it('a freeze under the finger, a stutter while scrolling; a late frame while nothing moves is not felt', () => {
    expect(one([...start, E(2000, 'frames', { from: 1500, worst: 320, dropped: 18, during: ['touch'] })], 'freeze')?.sev).toBe(3);
    expect(one([...start, E(2000, 'frames', { from: 1500, worst: 70, dropped: 3, during: ['scroll'] })], 'jank')?.sev).toBe(1);
    expect(kinds([...start, E(2000, 'frames', { from: 1500, worst: 80, dropped: 4, during: ['idle'] })])).toEqual([]);
  });

  it('a list that jumped by itself — not right after a tap', () => {
    expect(kinds([...start, E(5000, 'scroll.jump', { by: 400 })])).toContain('scrollJump');
    expect(kinds([...start, E(4800, 'tap.click', { ctl: 'tab', changes: 5 }), E(5000, 'scroll.jump', { by: 400 })])).not.toContain('scrollJump');
    // A search that left fewer rows: the list followed the typing.
    expect(kinds([...start, E(5000, 'scroll.jump', { by: -72, during: ['typing'] })])).not.toContain('scrollJump');
  });

  it('a back swipe that changed nothing', () => {
    expect(kinds([...start, E(3000, 'gesture', { kind: 'edgeBack', dx: 120 })])).toContain('swipeFailed');
    expect(kinds([...start, E(3000, 'gesture', { kind: 'edgeBack', dx: 120 }), E(3300, 'panel.open', { kind: 'screen', name: 'board', id: 'p4', again: true })])).not.toContain('swipeFailed');
  });

  it('a mark carries what came before it, and comes first', () => {
    const ins = insightsOf([...start, E(1000, 'frames', { from: 900, worst: 400, dropped: 20, during: ['touch'] }), E(3000, 'mark', { how: 'twoFinger', screen: 'job', sheet: 'quickAdd', lastCtl: 'qaAdd' })], IPHONE);
    const m = ins.signals.find((x) => x.kind === 'mark');
    expect(m).toMatchObject({ sev: 3, screen: 'job', sheet: 'quickAdd', ctl: 'qaAdd', before: ['freeze'] });
    expect(ins.top[0]).toBe('mark');
    expect(ins.marks).toBe(1);
  });

  it('errors, failed saves and requests, waits', () => {
    const ev = [
      ...start,
      E(100, 'error.js', { name: 'TypeError' }),
      E(200, 'error.load', { tag: 'img' }),
      E(300, 'save.end', { op: 'w1', result: 'error', ms: 12 }),
      E(400, 'save.end', { op: 'w2', result: 'success', ms: 1400 }),
      E(500, 'net', { kind: 'ai.lines', ms: 4000, fail: false }),
      E(600, 'net', { kind: 'sync.push', ms: 300, fail: true, status: 502 }),
      E(700, 'wait.start', { id: 'o1', kind: 'loader' }),
      E(4000, 'wait.end', { id: 'o1', kind: 'loader', ms: 3300 }),
    ];
    const k = kinds(ev);
    for (const x of ['error', 'brokenMedia', 'saveFailed', 'slowSave', 'slowNet', 'netFailed', 'longWait']) expect(k, x).toContain(x);
    expect(one(ev, 'longWait')?.sev).toBe(2);
  });
});

describe('diagnostics reading: the fourth recording (03/12, 17:10)', () => {
  it('a tap beside a control is no miss when the phone put it on the control, nor when the finger scrolled', () => {
    const near = E(1000, 'tap.down', { ctl: 'none', x: 75, y: 367, near: 'chip', nearDist: 8 });
    const still = E(1050, 'tap.up', { ctl: 'none', held: 48, moved: 0 });
    expect(kinds([...start, near, still])).toContain('nearMiss');
    // the iPhone moved it onto the chip: its click is the chip's
    expect(kinds([...start, near, still, E(1100, 'tap.click', { id: 'c9', ctl: 'chip' })])).not.toContain('nearMiss');
    // the start of a scroll, not a tap
    expect(kinds([...start, near, E(2500, 'tap.up', { ctl: 'none', held: 1500, moved: 447 })])).not.toContain('nearMiss');
  });

  it('a control moved under a still tap — not under a finger that scrolled or slid it', () => {
    const tap = (shift: number, moved: number, held: number) => [...start, E(1000, 'tap.down', { id: 'c1', ctl: 'button' }), E(1060, 'tap.up', { id: 'c1', ctl: 'button', held, moved, shift })];
    expect(one(tap(177, 0, 93), 'targetMoved')?.sev).toBe(2);
    expect(kinds(tap(35, 70, 349))).not.toContain('targetMoved');
    expect(kinds(tap(312, 262, 2668))).not.toContain('targetMoved');
  });

  it('a tap the dim of a sheet already going took: flung down, then the dim tapped; or the dim gone under the finger', () => {
    const flung = [...start, E(100, 'panel.open', { kind: 'sheet', name: 'sheet', id: 'p2' }), E(1300, 'gesture', { kind: 'swipe', dir: 'down', sheet: 'p2' })];
    const s = one([...flung, E(1900, 'tap.down', { id: 'c5', ctl: 'backdrop' }), E(3300, 'tap.up', { id: 'c5', ctl: 'backdrop', held: 1394, moved: 0, gone: true })], 'eatenTap');
    expect(s?.t).toBe(1900);
    expect(s?.ms).toBe(1394);
    // a dim tapped to close a sheet: its own tap, nothing eaten
    expect(kinds([...start, E(100, 'panel.open', { kind: 'sheet', id: 'p2' }), E(2000, 'tap.down', { id: 'c5', ctl: 'backdrop' }), E(2060, 'tap.up', { id: 'c5', ctl: 'backdrop', held: 60, moved: 0, gone: false })])).not.toContain('eatenTap');
  });

  it('no keyboard for a field focused right after a tap, the sheet seen a moment later (the expense sheet after the camera)', () => {
    const ev = [
      ...start,
      E(50, 'viewport', { cover: 0, scale: 1 }),
      E(99918, 'tap.down', { id: 'c40', ctl: 'sheetButton' }),
      E(100044, 'tap.click', { id: 'c40', ctl: 'sheetButton' }),
      E(100054, 'field.focus', { id: 'f5', type: 'holder' }),
      E(100113, 'field.focus', { id: 'f11', type: 'text', mode: 'decimal', afterTap: 69, afterHold: 59, framesAfterHold: 1 }),
      E(100169, 'panel.open', { kind: 'sheet', name: 'sheet', id: 'p19' }),
      E(102000, 'field.blur', { id: 'f11', to: 'none', by: 'app' }),
    ];
    const s = one(ev, 'noKeyboard');
    expect(s?.ms).toBe(59);
    expect(s?.n).toBe(1);
    // the field only passed through (blurred at once): no
    expect(kinds([...ev.slice(0, -1), E(100300, 'field.blur', { id: 'f11', to: 'field' })])).not.toContain('noKeyboard');
  });

  it('the keyboard put away from outside the page (its own «Готово») is no lost cursor; the app\'s blur() is', () => {
    const base = [...start, E(50, 'viewport', { cover: 336 }), E(100, 'field.focus', { id: 'f1', type: 'text' })];
    expect(kinds([...base, E(3000, 'field.blur', { id: 'f1', to: 'none', by: 'outside' })])).not.toContain('focusLost');
    expect(kinds([...base, E(3000, 'field.blur', { id: 'f1', to: 'none', by: 'app' })])).toContain('focusLost');
  });

  it('typed and deleted again — nothing lost; what the fields still held — lost', () => {
    const close = (left: number, how: string) => [...start, E(100, 'panel.open', { kind: 'sheet', id: 'p2' }), E(5000, 'panel.close', { kind: 'sheet', name: 'sheet', id: 'p2', ms: 4900, taps: 1, typed: 8, unsaved: 8, left, how })];
    expect(kinds(close(0, 'backdrop'))).not.toContain('typedLost');
    expect(one(close(4, 'swipe'), 'typedLost')?.n).toBe(4);
    expect(one(close(3, 'x'), 'typedLost')?.sev).toBe(1);
  });

  it('a freeze is put at its worst frame, with what went on then', () => {
    const f = E(41871, 'frames', { from: 37617, ms: 3751, frames: 204, long: 15, dropped: 57, worst: 395, worstAt: 39020, worstDuring: ['typing'], during: ['touch', 'keyboard'] });
    const s = one([...start, f], 'freeze');
    expect(s?.t).toBe(39020);
    expect(s?.sev).toBe(3);
    expect(one([...start, { ...f, worstDuring: ['idle'] }], 'freeze')?.sev).toBe(2);
  });

  it('a signal carries the key of the button its tap was on', () => {
    const ev = [...start, E(1000, 'tap.down', { id: 'c1', ctl: 'button', key: 'common.save' }), E(1060, 'tap.up', { id: 'c1', ctl: 'button', held: 60, moved: 0, shift: 40 })];
    expect(one(ev, 'targetMoved')?.key).toBe('common.save');
  });
});

describe('diagnostics reading: the summary', () => {
  it('time on each screen, taps, answers, frames, saves', () => {
    const ev = [
      E(0, 'rec.start', { screen: 'board' }),
      E(100, 'tap.down', { ctl: 'jobCard', id: 'c1', w: 300, h: 150, edge: 40 }),
      E(160, 'tap.click', { ctl: 'jobCard', id: 'c1', firstChange: 10, paint: 18, changes: 30 }),
      E(200, 'panel.open', { kind: 'screen', name: 'job', id: 'p2' }),
      E(500, 'tap.down', { ctl: 'chip', id: 'c2', w: 30, h: 28, edge: 6 }),
      E(560, 'tap.click', { ctl: 'chip', id: 'c2', firstChange: 30, paint: 40, changes: 2 }),
      E(700, 'save.end', { result: 'success', ms: 8 }),
      E(2900, 'frames.sum', { frames: 990, long: 12, dropped: 10, worst: 48, base: 16.7 }),
      E(3000, 'rec.stop', { reason: 'manual' }),
    ];
    const ins = insightsOf(ev, IPHONE);
    expect(ins.screens).toEqual([
      { name: 'job', ms: 2800, visits: 1, taps: 1, signals: 0 },
      { name: 'board', ms: 200, visits: 0, taps: 1, signals: 0 },
    ]);
    expect(ins.taps).toMatchObject({ n: 2, onControls: 2, small: 1 });
    expect(ins.response).toMatchObject({ n: 2, paintMax: 40, openMid: 40 });
    expect(ins.frames).toMatchObject({ total: 990, dropped: 10, smooth: 99 });
    expect(ins.saves).toMatchObject({ n: 1, max: 8, errors: 0 });
  });

  it('every signal kind is a fixed word', () => {
    for (const k of SIGNALS) expect(TOKENS.has(k), k).toBe(true);
  });
});

describe('diagnostics: requests by what they are for, never their address', () => {
  const here = 'https://owner.github.io/MyGarage-/';
  it('names the garage server\'s groups, the app\'s files and known services', () => {
    expect(netKind('https://abc-def.trycloudflare.com/api/sync/poll?after=12&boot=x', here)).toBe('sync.stream');
    expect(netKind('http://127.0.0.1:8787/api/sync/push', here)).toBe('sync.push');
    expect(netKind('https://abc.trycloudflare.com/api/ai/lines', here)).toBe('ai.lines');
    expect(netKind('https://abc.trycloudflare.com/api/ai/translate', here)).toBe('ai');
    expect(netKind('https://abc.trycloudflare.com/api/wa/send', here)).toBe('wa.send');
    expect(netKind('https://abc.trycloudflare.com/api/media/123?d=1&k=2', here)).toBe('media');
    expect(netKind('https://owner.github.io/MyGarage-/assets/index-abc123.js', here)).toBe('asset');
    expect(netKind('https://owner.github.io/MyGarage-/cars/toyota-camry.jpg', here)).toBe('car');
    expect(netKind('https://owner.github.io/MyGarage-/ocr/lang-full/eng.traineddata', here)).toBe('ocr');
    expect(netKind('https://ntfy.sh/abc123', here)).toBe('relay');
    expect(netKind('https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/1HGCM82633A004352', here)).toBe('vin');
    expect(netKind('https://example.com/x', here)).toBe('external');
    expect(netKind('::not a url', 'nope')).toBe('external');
  });
});
