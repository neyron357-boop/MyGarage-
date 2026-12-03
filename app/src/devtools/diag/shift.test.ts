import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { unzip } from '../../domain/zip';
import { buildKept, crc32, fileStem } from './build';
import { allowedString, makeCleaner } from './clean';
import { insightsOf } from './insights';
import { ABOUT, DIAG_FORMAT, DIAG_V, ISSUE_KINDS, KEEP_FILES, MAX_EVENTS, MAX_MS, SIGNALS, TOKENS, type DiagEnv, type DiagEvent, type KeptRec } from './schema';
import { beginKept, finishKept, hasRunning, keepPiece, listKept, pieceKey, readRunning, type Head } from './store';

/*
 * «Смена» (v1.42): a whole day recorded in pieces over the app's restarts, made into a ZIP off the page; what the look of
 * the screens got wrong; the day by the hour. All with made-up events.
 */

const E = (t: number, e: DiagEvent['e'], fields: Record<string, unknown> = {}) => ({ t, e, ...fields }) as DiagEvent;
const ENV = {
  startedAt: '2026-12-03T04:30:00.000Z', // 08:30 in Dubai
  display: 'standalone',
  navigatorStandalone: true,
  secure: true,
  device: 'iPhone',
  engine: 'webkit',
  osReported: '18.6',
  screen: { w: 402, h: 874, dpr: 3, orientation: 'portrait-primary' },
  window: { iw: 402, ih: 874, cw: 402, ch: 874 },
  visualViewport: { w: 402, h: 874, top: 0, scale: 1 },
  safeArea: { top: 62, right: 0, bottom: 34, left: 0 },
  share: { files: true },
  unsupported: ['keyboardHeight'],
} as unknown as DiagEnv;
const head = (startedAt = ENV.startedAt): Head => ({
  format: DIAG_FORMAT,
  v: DIAG_V,
  about: ABOUT,
  build: { version: '1.42.0', date: '2026-12-03', commit: '1a2b3c4d', mode: 'main' },
  env: { ...ENV, startedAt },
  limits: { maxMs: MAX_MS, maxEvents: MAX_EVENTS },
  state: 'recording',
});
const tables = ['orders', 'items'];
const classes = ['.job-lines', '.chip', '.list-row'];

async function fileOf(rec: KeptRec): Promise<{ name: string; json: Record<string, unknown> & { events: DiagEvent[] }; text: string }> {
  const bytes = new Uint8Array(await rec.blob!.arrayBuffer());
  const files = await unzip(bytes);
  const [name, data] = [...files.entries()][0];
  const text = new TextDecoder().decode(data);
  return { name, json: JSON.parse(text), text };
}

describe('the shift: pieces on the device, the file made from them', () => {
  it('pieces come back in order over segments; the file is a ZIP of the JSON; finished files — the last three', async () => {
    expect(pieceKey(0, 7)).toBe('piece:000:000007');
    expect(pieceKey(2, 0) > pieceKey(1, 999)).toBe(true);
    await beginKept(head());
    expect(await hasRunning()).toBe(true);
    // Segment 1 written before segment 0's last piece (a tail put back after a restart): still in order.
    await keepPiece(1, 0, [E(60_000, 'rec.resume', { seg: 1, gap: 50_000, nav: 'navigate', boot: 900, fcp: 3100, dom: 700 }), E(60_500, 'panel.open', { kind: 'screen', name: 'board', id: 'p501' })]);
    await keepPiece(0, 0, [E(0, 'rec.start', { screen: 'board' }), E(100, 'tap.down', { ctl: 'jobCard', id: 'c1', cls: ['.list-row'], x: 10, y: 10 })]);
    await keepPiece(0, 1, [E(2000, 'rec.hidden', { selfMs: 4 })]);
    const run = await readRunning();
    expect(run?.events.map((x) => x.e)).toEqual(['rec.start', 'tap.down', 'rec.hidden', 'rec.resume', 'panel.open']);

    const rec = (await buildKept({ state: 'stopped', stop: { reason: 'manual', t: 60_500 }, tables, classes }))!;
    expect(rec.n).toBe(5);
    expect(rec.segs).toBe(2);
    expect(rec.size).toBe(rec.blob!.size);
    expect(rec.insights?.segments).toBe(2);
    expect(rec.insights?.count.slowLaunch).toBe(1);
    const { name, json, text } = await fileOf(rec);
    expect(name).toBe(`${fileStem(ENV.startedAt)}.json`);
    expect(json.format).toBe('mygarage-diag');
    expect(json.v).toBe(3);
    expect(json.about).toEqual(ABOUT);
    expect(json.events).toHaveLength(5);
    expect(json.dropped).toBe(0);
    // One event per line: readable as text.
    expect(text.split('\n').filter((l) => l.startsWith('    {"t":')).length).toBe(5);
    expect((json.events[1] as DiagEvent).cls).toEqual(['.list-row']);

    expect(await finishKept(rec)).toBe(true);
    expect(await hasRunning()).toBe(false);
    for (const at of ['2026-12-04T04:30:00.000Z', '2026-12-05T04:30:00.000Z', '2026-12-06T04:30:00.000Z']) {
      await beginKept(head(at));
      await keepPiece(0, 0, [E(0, 'rec.start', { screen: 'board' })]);
      await finishKept((await buildKept({ state: 'stopped', stop: { reason: 'manual', t: 0 }, tables, classes }))!);
    }
    const kept = await listKept();
    expect(kept.map((x) => x.id)).toEqual(['2026-12-06T04:30:00.000Z', '2026-12-05T04:30:00.000Z', '2026-12-04T04:30:00.000Z']);
    expect(kept).toHaveLength(KEEP_FILES);
    // A kept file comes back whole (its ZIP opens).
    const again = await fileOf(kept[0]);
    expect(again.json.events).toHaveLength(1);
  });

  it('what is not a fixed word never reaches the file — event by event as it is written', async () => {
    const events = [E(0, 'rec.start', { screen: 'board' }), E(10, 'tap.down', { ctl: 'chip', id: 'c1', cls: ['.chip', '.made-up-by-data'], sig: 'Ahmed' })];
    const rec = (await buildKept({ state: 'stopped', stop: { reason: 'manual', t: 10 }, tables, classes, head: head(), events }))!;
    const { json, text } = await fileOf(rec);
    expect(json.dropped).toBe(2);
    expect((json.events[1] as DiagEvent).cls).toEqual(['.chip', '?']);
    expect(text).not.toContain('Ahmed');
    expect(text).not.toContain('made-up-by-data');
  });

  it('a class is let through only when the app\'s own styles have it', () => {
    const set = new Set(classes);
    expect(allowedString('.chip', new Set(), set)).toBe(true);
    expect(allowedString('.ahmed', new Set(), set)).toBe(false);
    // without the dot it is no class (and «job-lines» is no fixed word)
    expect(allowedString('job-lines', new Set(), new Set(['.job-lines']))).toBe(false);
    expect(allowedString('.chip', new Set())).toBe(false);
    const c = makeCleaner(new Set(), set);
    expect(c.value({ cls: ['.chip', '.x'] })).toEqual({ cls: ['.chip', '?'] });
    expect(c.dropped()).toBe(1);
  });

  it('CRC-32 is the ZIP one', () => {
    expect(crc32(new TextEncoder().encode('The quick brown fox jumps over the lazy dog')).toString(16)).toBe('414fa339');
  });
});

describe('the shift: what it means', () => {
  const start = [E(0, 'rec.start', { screen: 'job' }), E(10, 'panel.open', { kind: 'screen', name: 'job', id: 'p1' })];

  it('every new word is a fixed word', () => {
    for (const k of [...ISSUE_KINDS, 'idleStall', 'slowLaunch', 'growingDom', 'rec.resume', 'stall', 'health', 'motion', 'ui.issue']) expect(TOKENS.has(k), k).toBe(true);
    for (const k of ISSUE_KINDS) expect(SIGNALS as readonly string[]).toContain(k);
  });

  it('the look\'s findings: one signal each, grouped by the element for the list, with its classes', () => {
    const ins = insightsOf(
      [
        ...start,
        E(900, 'ui.issue', { kind: 'clipped', screen: 'job', sheet: null, ctl: 'chip', key: 'job.addLine', sig: 's0a1b2c3d', cls: ['.chip'], box: [10, 20, 80, 30], n: 14 }),
        E(5000, 'panel.open', { kind: 'screen', name: 'board', id: 'p2' }),
        E(5900, 'ui.issue', { kind: 'clipped', screen: 'board', sheet: null, ctl: 'chip', key: 'job.addLine', sig: 's0a1b2c3d', cls: ['.chip'], box: [10, 20, 80, 30], n: 12 }),
        E(6000, 'ui.issue', { kind: 'blank', screen: 'board', sheet: null, ctl: null, key: null, sig: 's11112222', cls: null, box: [0, 0, 402, 700] }),
      ],
      ENV,
    );
    expect(ins.count.clipped).toBe(2);
    expect(ins.signals.find((x) => x.kind === 'blank')?.sev).toBe(3);
    expect(ins.top[0]).toBe('blank');
    expect(ins.design?.[0]).toMatchObject({ kind: 'blank', n: 1 });
    expect(ins.design?.[1]).toMatchObject({ kind: 'clipped', n: 2, screens: ['job', 'board'], cls: ['.chip'], key: 'job.addLine', box: [10, 20, 80, 30] });
    expect(ins.places?.some((p) => p.ctl === 'chip' && p.key === 'job.addLine' && p.kinds[0] === 'clipped')).toBe(true);
    // Cut with «…» on purpose — a quieter finding than words simply cut off.
    const ell = insightsOf([...start, E(900, 'ui.issue', { kind: 'clipped', screen: 'job', ctl: 'chip', sig: 's0a1b2c3d', cls: ['.chip'], n: 8, ell: true })], ENV);
    expect(ell.signals.find((x) => x.kind === 'clipped')).toMatchObject({ sev: 1, ell: true });
  });

  it('the app busy by itself: a late timer while nothing moved; under a finger with no frames told — a freeze', () => {
    const idle = insightsOf([...start, E(30_000, 'stall', { ms: 1200, loop: false, during: ['idle'] })], ENV);
    expect(idle.signals.find((x) => x.kind === 'idleStall')).toMatchObject({ sev: 2, ms: 1200, t: 28_800 });
    expect(idle.stalls).toEqual({ n: 1, idle: 1, max: 1200 });
    // A short one while idle — counted, not a signal.
    expect(insightsOf([...start, E(30_000, 'stall', { ms: 300, during: ['idle'] })], ENV).count.idleStall).toBeUndefined();
    const moving = insightsOf([...start, E(30_000, 'stall', { ms: 600, loop: true, during: ['touch'] })], ENV);
    expect(moving.count.freeze).toBe(1);
    // The frames told the same freeze: once.
    const told = insightsOf([...start, E(30_000, 'stall', { ms: 600, during: ['touch'] }), E(31_000, 'frames', { from: 29_000, worst: 610, worstAt: 29_400, dropped: 30, during: ['touch'] })], ENV);
    expect(told.count.freeze).toBe(1);
  });

  it('the page growing over the day: its lightest late against its lightest early', () => {
    const grow = [...start];
    for (let i = 0; i < 12; i++) grow.push(E(1000 + i * 300_000, 'health', { nodes: i < 4 ? 2000 + (i % 2) * 3000 : 7000 + i * 100, screens: 3 }));
    expect(insightsOf(grow, ENV).count.growingDom).toBe(1);
    // A heavy screen now and then — not growth.
    const steady = [...start];
    for (let i = 0; i < 12; i++) steady.push(E(1000 + i * 300_000, 'health', { nodes: i % 3 === 2 ? 9000 : 2100, screens: 3 }));
    expect(insightsOf(steady, ENV).count.growingDom).toBeUndefined();
  });

  it('the day by the garage\'s hour, only while the app was in front; time on screens without the background', () => {
    const H = 3_600_000;
    const ev = [
      E(0, 'rec.start', { screen: 'board' }), // 08:30 Dubai
      E(10 * 60_000, 'tap.down', { ctl: 'jobCard', id: 'c1' }),
      E(20 * 60_000, 'rec.hidden', {}), // 08:50
      E(H + 5 * 60_000, 'rec.visible', { away: H - 15 * 60_000 }), // 09:35
      E(H + 10 * 60_000, 'tap.down', { ctl: 'chip', id: 'c2' }),
      E(H + 15 * 60_000, 'frames', { from: H + 15 * 60_000 - 500, worst: 300, dropped: 20, during: ['touch'] }),
      // the iPhone closed the app without a word at 09:50; opened again at 13:00
      E(H + 20 * 60_000, 'tap.down', { ctl: 'chip', id: 'c3' }),
      E(4.5 * H, 'rec.resume', { seg: 1, gap: 3.5 * H, nav: 'navigate', boot: 600, fcp: 800, dom: 500 }),
      E(4.5 * H + 1000, 'panel.open', { kind: 'screen', name: 'job', id: 'p600' }),
      E(4.5 * H + 30 * 60_000, 'rec.stop', { reason: 'manual' }),
    ];
    const ins = insightsOf(ev, ENV);
    expect(ins.hours?.map((h) => [h.h, Math.round(h.ms / 60_000), h.taps, h.dropped])).toEqual([
      [8, 20, 1, 0],
      [9, 15, 2, 20],
      [13, 30, 0, 0],
    ]);
    expect(ins.screens.find((x) => x.name === 'board')?.ms).toBe(35 * 60_000);
    expect(ins.screens.find((x) => x.name === 'job')?.ms).toBe(30 * 60_000 - 1000);
    expect(ins.segments).toBe(2);
    expect(ins.launches).toEqual({ n: 1, mid: 800, max: 800 });
  });

  it('frames of every segment summed', () => {
    const ins = insightsOf([...start, E(100, 'frames.sum', { frames: 900, long: 5, dropped: 10, worst: 80, base: 16.7 }), E(200, 'rec.resume', { seg: 1 }), E(300, 'frames.sum', { frames: 100, long: 1, dropped: 0, worst: 120, base: 16.7 })], ENV);
    expect(ins.frames).toMatchObject({ total: 1000, late: 6, dropped: 10, worst: 120, smooth: 99 });
  });

  it('a whole day — 300 000 events — is read in seconds, not minutes', () => {
    const ev: DiagEvent[] = [E(0, 'rec.start', { screen: 'board' })];
    let t = 0;
    const names = ['board', 'job', 'money', 'whatsapp'];
    let k = 0;
    while (ev.length < 300_000) {
      t += 140;
      const n = k++;
      if (n % 400 === 0) ev.push(E(t, 'panel.open', { kind: 'screen', name: names[(n / 400) % 4], id: `p${n}` }));
      else if (n % 60 === 0) ev.push(E(t, 'panel.open', { kind: 'sheet', name: 'quickAdd', id: `p${n}` }), E(t + 3000, 'panel.close', { kind: 'sheet', name: 'quickAdd', id: `p${n}`, ms: 3000, taps: 2, typed: 3, unsaved: 0, how: 'action' }));
      else if (n % 7 === 0) ev.push(E(t, 'tap.down', { ctl: 'chip', id: `c${n % 500}`, x: n % 390, y: (n * 7) % 800, w: 60, h: 40 }), E(t + 60, 'tap.up', { ctl: 'chip', id: `c${n % 500}`, held: 60, moved: 0 }), E(t + 61, 'tap.click', { ctl: 'chip', id: `c${n % 500}`, changes: 3, firstChange: 12, paint: 30 }));
      else if (n % 11 === 0) ev.push(E(t, 'scroll', { id: 'l1', kind: 'screen', top: n % 3000 }));
      else if (n % 13 === 0) ev.push(E(t, 'frames', { from: t - 400, worst: 40 + (n % 70), dropped: n % 5, during: ['scroll'] }));
      else if (n % 17 === 0) ev.push(E(t, 'field.focus', { id: `f${n % 30}`, type: 'text' }), E(t + 300, 'viewport', { cover: n % 2 ? 336 : 0, scale: 1 }), E(t + 2000, 'field.blur', { id: `f${n % 30}`, to: 'none' }));
      else if (n % 19 === 0) ev.push(E(t, 'ui.issue', { kind: 'clipped', screen: 'job', ctl: 'chip', sig: `s${(n % 50).toString(16).padStart(8, '0')}`, cls: ['.chip'] }));
      else ev.push(E(t, 'net', { kind: 'sync.poll', ms: 200 }));
    }
    const t0 = performance.now();
    const ins = insightsOf(ev, ENV);
    const ms = performance.now() - t0;
    expect(ins.taps.n).toBeGreaterThan(10_000);
    expect(ins.signals.length).toBeLessThanOrEqual(5000);
    expect(ms).toBeLessThan(8000);
  });
});
