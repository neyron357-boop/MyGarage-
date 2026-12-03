import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { allowedString, cleanFile } from './clean';
import { diagFileName, diagText } from './exportFile';
import { screenName, screenTab } from './names';
import { keyOfWords, uiKeys, wordsOfKey } from './uiKeys';
import { ABOUT, CONTROLS, EVENT_NAMES, SCREEN_TABS, TOKENS, type DiagFile } from './schema';

const tables = new Set(['orders', 'items', 'events']);

function file(events: DiagFile['events'], extra: Partial<DiagFile> = {}): DiagFile {
  return {
    format: 'mygarage-diag',
    v: 2,
    about: ABOUT,
    build: { version: '1.0.18', date: '2026-12-02', commit: '9dc3af9', mode: 'main' },
    env: {
      startedAt: '2026-12-02T19:40:00.123Z',
      display: 'standalone',
      navigatorStandalone: true,
      secure: false,
      device: 'iPhone',
      engine: 'webkit',
      osReported: '18.6',
      screen: { w: 402, h: 874, dpr: 3, orientation: 'portrait-primary' },
      window: { iw: 402, ih: 874, cw: 402, ch: 874 },
      visualViewport: { w: 402, h: 874, top: 0, scale: 1 },
      safeArea: { top: 62, right: 0, bottom: 34, left: 0 },
      share: { files: false },
      unsupported: ['keyboardHeight', 'webShareFiles'],
    },
    limits: { maxMs: 600000, maxEvents: 4000 },
    state: 'stopped',
    stop: { reason: 'manual', t: 1234.5 },
    dropped: 0,
    counts: {},
    events,
    ...extra,
  };
}

describe('diagnostics: nothing but fixed words', () => {
  it('keeps the fixed words, pseudo-ids, versions, dates and table names', () => {
    for (const s of ['tap.click', 'boardTab.all', 'qaKind.part', 'c12', 'f3', 'w40', 'o7', 's0a1b2c3d', 'gesture', 'edgeBack', 'insertText', 'sync.push', 'noKeyboard', '1.0.18', '18.6', '2026-12-02', '2026-12-02T19:40:00.123Z', '9dc3af9', 'items', 'keyboardHeight'])
      expect(allowedString(s, tables), s).toBe(true);
  });

  it('drops a VIN, a plate, a phone, a name, typed text, an address and a token', () => {
    for (const s of ['1HGCM82633A004352', '1234', '0501119001', '71901', 'K 71901', '71901x', '+971501119001', 'Ahmed', 'BRAKE PADS FRONT', '#/orders/3f2a9c1e-77aa', 'https://x.trycloudflare.com', 'eyJhbGciOi', '<div>', 'Camry', 'part', 's1234567', 'sAHMED123', '/api/sync/push', 'TypeError: cannot read Ahmed'])
      expect(allowedString(s, tables), s).toBe(false);
  });

  it('a button by the key of its words in the app\'s dictionary — never the words, never the data (v1.41.1)', async () => {
    await import('../../i18n');
    const key = keyOfWords('Сохранить');
    expect(key && uiKeys().has(key)).toBe(true);
    expect(wordsOfKey(key!)).toBe('Сохранить');
    expect(allowedString(key!, tables)).toBe(true);
    // words on a control that are the garage's data, or the app's words with something put in: nothing
    for (const w of ['Ahmed', 'BRAKE PADS FRONT', 'Toyota Camry', 'Q 12345', '1 250.00', 'Отправить · 3', '', null]) expect(keyOfWords(w), String(w)).toBeNull();
    // the dictionary's words themselves are never kept as such
    expect(allowedString('Сохранить', tables)).toBe(false);
    // no key of the dictionary is a bare word or a number
    for (const k of uiKeys()) expect(k, k).toMatch(/^[A-Za-z][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)+$/);
  });

  it('replaces what is not allowed and counts it — wherever it hides', () => {
    const f = file([
      { t: 0, e: 'rec.start', screen: 'settings' },
      { t: 10.5, e: 'tap.click', id: 'c1', ctl: 'qaAdd', zone: 'sheet', fromDown: 80, nextFrame: 12.3 },
      // A bug that put a field's text into an event: it never reaches the file.
      { t: 11, e: 'field.blur', id: 'f1', to: '1HGCM82633A004352' },
      { t: 12, e: 'save.end', op: 'w1', result: 'success', ms: 4.2, tables: ['items', 'BRAKE PADS'], n: 2 },
    ]);
    (f.env as unknown as Record<string, unknown>).leak = 'Ahmed +971501119001';
    const c = cleanFile(f, tables);
    const text = JSON.stringify(c);
    expect(text).not.toContain('1HGCM82633A004352');
    expect(text).not.toContain('BRAKE');
    expect(text).not.toContain('Ahmed');
    expect(text).not.toContain('971501119001');
    expect(c.dropped).toBe(3);
    expect(c.events[3].tables).toEqual(['items', '?']);
    expect(c.about).toEqual(ABOUT);
    // A clean file stays the same when cleaned again.
    expect(cleanFile(c, tables)).toEqual(c);
  });

  it('v2: the reading is cleaned too, and a v1 file stays v1', () => {
    const f = file([{ t: 0, e: 'rec.start', screen: 'job' }], {
      insights: {
        v: 1,
        ms: 10,
        signals: [{ t: 1, kind: 'noKeyboard', sev: 3, screen: 'job', sheet: 'Ahmed 0501119001' as never }],
        top: ['noKeyboard'],
        count: { noKeyboard: 1 },
        screens: [],
        taps: { n: 0, onControls: 0, onNothing: 0, small: 0, edgeMid: null, fingerMid: null },
        response: { n: 0, firstMid: null, firstP90: null, paintMid: null, paintMax: null, openMid: null, openMax: null },
        frames: { total: 0, late: 0, dropped: 0, worst: 0, base: null, smooth: null },
        keyboard: { opens: 0, upMid: null, upMax: null },
        typing: { fields: 0, inputs: 0, deletes: 0, lagMax: null, latMid: null },
        saves: { n: 0, mid: null, max: null, errors: 0 },
        marks: 0,
      },
    });
    const c = cleanFile(f, tables);
    expect(c.v).toBe(2);
    expect(JSON.stringify(c)).not.toContain('Ahmed');
    expect(c.insights?.signals[0].sheet).toBe('?');
    expect(c.dropped).toBe(1);
    expect(cleanFile({ ...file([]), v: 1 }, tables).v).toBe(1);
  });

  it('every event name and control name is a fixed word', () => {
    for (const s of [...EVENT_NAMES, ...CONTROLS]) expect(TOKENS.has(s)).toBe(true);
  });
});

describe('diagnostics: screens by their pattern only', () => {
  it('a screen\'s own tab — a fixed word or «other», never what the address says otherwise (v1.40.3)', () => {
    expect(screenTab('#/orders/3f2a9c1e?tab=notes')).toBe('notes');
    expect(screenTab('#/money?tab=cash&month=2026-11')).toBe('cash');
    expect(screenTab('#/orders/3f2a9c1e')).toBe(null);
    expect(screenTab('#/money?tab=AHMED-0501119001')).toBe('other');
    for (const s of SCREEN_TABS) expect(TOKENS.has(s)).toBe(true);
  });

  it('names the screens of the scenario and never keeps the path', () => {
    expect(screenName('/')).toBe('board');
    expect(screenName('/orders/3f2a9c1e-77aa-4b1e-9d0c-1a2b3c4d5e6f')).toBe('job');
    expect(screenName('/orders/3f2a9c1e?tab=notes')).toBe('job');
    expect(screenName('/orders/new')).toBe('newOrder');
    expect(screenName('/settings')).toBe('settings');
    expect(screenName('/customers/abc')).toBe('customer');
    expect(screenName('/money/staff/x1')).toBe('money');
    expect(screenName('/something/else')).toBe('other');
  });
});

describe('diagnostics: the file', () => {
  it('is valid JSON with one event per line', () => {
    const f = file([
      { t: 0, e: 'rec.start', screen: 'settings' },
      { t: 5, e: 'layout', why: 'start', sheet: null, tabBar: [21, 761, 348, 62] },
    ]);
    const text = diagText(f);
    expect(JSON.parse(text)).toEqual(f);
    expect(text.split('\n').filter((l) => l.startsWith('    {"t":')).length).toBe(2);
    expect(diagText(file([]))).toContain('"events": [');
    expect(JSON.parse(diagText(file([]))).events).toEqual([]);
  });

  it('is named by the time of the recording only', () => {
    expect(diagFileName(file([]))).toMatch(/^mygarage-diag-\d{8}-\d{4}\.json$/);
  });
});
