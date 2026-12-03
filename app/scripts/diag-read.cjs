#!/usr/bin/env node
/*
 * Reads a «Диагностика iPhone» recording (mygarage-diag-*.zip, or the .json inside it) in the terminal: the device, what
 * the recording noticed (the same reading as the section on the phone — src/devtools/diag/insights.ts, bundled here with
 * esbuild), the person's marks with what came before them, the day by the hour (v1.42 «Смена»), where it went wrong, what
 * the look of the screens got wrong, the starts and the app busy by itself, a summary and, with --timeline, every event.
 *
 * The file is data, never code: the ZIP is only unpacked (one JSON inside) and the JSON only parsed. Its reading is
 * recomputed from its events (a file made before a reading existed gets one too).
 *
 * Usage (in app/):
 *   node scripts/diag-read.cjs <file.zip|file.json> [--timeline] [--from t] [--to t] [--around t] [--at HH:MM] [--json]
 *     --timeline       every event, one line each
 *     --from/--to t    only this part of the timeline (t — time since the start: mm:ss or h:mm:ss)
 *     --around t       the timeline 10 s before and 3 s after this moment (a mark, a signal)
 *     --at HH:MM[:SS]  the same, by the garage's clock (Dubai)
 *     --all            every signal of each kind (not the first 6)
 *     --json           the reading as JSON (for another program)
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const esbuild = require('esbuild');

const args = process.argv.slice(2);
const VALUE_OPTS = new Set(['--from', '--to', '--around', '--at']);
const file = args.find((a, i) => !a.startsWith('--') && !VALUE_OPTS.has(args[i - 1]));
const flag = (n) => args.includes(n);
const opt = (n) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
if (!file) {
  console.error('usage: node scripts/diag-read.cjs <mygarage-diag-*.zip|.json> [--timeline] [--from t] [--to t] [--around t] [--at HH:MM] [--all] [--json]');
  process.exit(2);
}

/** The reading itself, from the app's source (one truth for the phone and the terminal). */
function loadInsights() {
  const out = esbuild.buildSync({
    entryPoints: [path.join(__dirname, '..', 'src', 'devtools', 'diag', 'insights.ts')],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    logLevel: 'silent',
  });
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require);
  return mod.exports;
}

/** The JSON of a recording: a ZIP's first .json (stored or deflated), a gzip, or the JSON itself. Only bytes, never run. */
function readText(p) {
  const buf = fs.readFileSync(p);
  if (buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50) {
    // The central directory (sizes are there even when the local header leaves them out).
    let end = buf.length - 22;
    while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
    if (end < 0) throw new Error('not a ZIP');
    let at = buf.readUInt32LE(end + 16);
    const count = buf.readUInt16LE(end + 10);
    for (let i = 0; i < count; i++) {
      if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error('broken ZIP');
      const method = buf.readUInt16LE(at + 10);
      const size = buf.readUInt32LE(at + 20);
      const nameLen = buf.readUInt16LE(at + 28);
      const extraLen = buf.readUInt16LE(at + 30);
      const commentLen = buf.readUInt16LE(at + 32);
      const local = buf.readUInt32LE(at + 42);
      const name = buf.subarray(at + 46, at + 46 + nameLen).toString('utf8');
      at += 46 + nameLen + extraLen + commentLen;
      if (!name.endsWith('.json')) continue;
      const dataAt = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(dataAt, dataAt + size);
      if (method === 0) return data.toString('utf8');
      if (method === 8) return zlib.inflateRawSync(data).toString('utf8');
      throw new Error(`ZIP method ${method} is not read here`);
    }
    throw new Error('no JSON in the ZIP');
  }
  if (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) return zlib.gunzipSync(buf).toString('utf8');
  return buf.toString('utf8');
}

const p2 = (n) => String(n).padStart(2, '0');
/** Time since the start: m:ss.d, or h:mm:ss over an hour. */
const clock = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  return h ? `${h}:${p2(Math.floor((s % 3600) / 60))}:${p2(s % 60)}` : `${p2(Math.floor(s / 60))}:${p2(s % 60)}.${Math.floor((ms % 1000) / 100)}`;
};
const toMs = (t) => {
  if (!t) return undefined;
  const parts = t.split(':').map(Number);
  if (parts.some((x) => !Number.isFinite(x))) return undefined;
  const [h, m, s] = parts.length === 3 ? parts : [0, ...parts];
  return ((h * 60 + m) * 60 + s) * 1000;
};
const ms = (n) => (n === null || n === undefined ? '—' : n >= 60_000 ? `${(n / 60_000).toFixed(1)} min` : n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${Math.round(n)} ms`);
const SEV = { 1: '·', 2: '!', 3: '!!' };

let raw;
try {
  raw = JSON.parse(readText(file));
} catch (e) {
  console.error(`cannot read: ${e.message}`);
  process.exit(1);
}
if (raw.format !== 'mygarage-diag' || !Array.isArray(raw.events)) {
  console.error('not a MyGarage diagnostics file');
  process.exit(1);
}
const { insightsOf } = loadInsights();
const ins = insightsOf(raw.events, raw.env);

if (flag('--json')) {
  process.stdout.write(JSON.stringify(ins, null, 2) + '\n');
  process.exit(0);
}

const env = raw.env ?? {};
const startMs = Date.parse(env.startedAt ?? '');
const DUBAI = 4 * 3_600_000;
/** The garage's clock (Dubai) at a moment of the recording. */
const wall = (t) => {
  if (!Number.isFinite(startMs)) return '';
  const d = new Date(startMs + t + DUBAI);
  return `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}`;
};
const when = (t) => (Number.isFinite(startMs) ? `${wall(t)} (${clock(t)})` : clock(t));
const where = (x) => [x.screen, x.sheet, x.ctl, x.key, x.cls && x.cls.join(''), x.id].filter(Boolean).join(' · ');

const line = (k, v) => console.log(`  ${k.padEnd(14)} ${v}`);
console.log(`\n${path.basename(file)} — v${raw.v}, ${raw.state}${raw.stop ? ` (${raw.stop.reason})` : ''}, ${raw.events.length} events, ${clock(ins.ms)}${raw.dropped ? `, ${raw.dropped} values dropped by the privacy check` : ''}`);
if (Number.isFinite(startMs)) line('started', `${new Date(startMs + DUBAI).toISOString().slice(0, 10)} ${wall(0)} Dubai`);
line('build', `${raw.build?.version} · ${raw.build?.mode} · ${raw.build?.commit ?? '—'}`);
line('device', `${env.device} · ${env.engine} · ${env.osReported ?? '?'} · ${env.display}${env.navigatorStandalone ? ' (home screen)' : ''}`);
line('screen', `${env.screen?.w}×${env.screen?.h} @${env.screen?.dpr} · window ${env.window?.iw}×${env.window?.ih}${env.touchPoints ? ` · ${env.touchPoints} touch points` : ''}`);
if (env.prefs) {
  const p = env.prefs;
  const on = [p.reducedMotion && 'reduced motion', p.reducedTransparency && 'reduced transparency', p.moreContrast && 'more contrast', p.dark && 'dark', !p.haptics && 'haptics off', !p.uiSounds && 'sounds off'].filter(Boolean);
  line('settings', `${p.lang}${p.textPx ? ` · text ${p.textPx}px` : ''}${on.length ? ` · ${on.join(', ')}` : ''}`);
}
line('shake mark', env.shake ?? '—');
if (env.unsupported?.length) line('unmeasured', env.unsupported.join(', '));
if (ins.segments > 1) line('segments', `${ins.segments} (the app was opened again ${ins.segments - 1}×)`);
const stop = raw.events.find((e) => e.e === 'rec.stop');
if (stop) line('recorder', `own time ${ms(stop.selfMs)} · own failures ${stop.errs ?? 0} · events lost ${stop.lost ?? 0} · look scans ${stop.scans ?? 0} (${ms(stop.lookMs)}, worst ${ms(stop.lookMax)})`);

const marks = ins.signals.filter((x) => x.kind === 'mark');
if (marks.length) {
  console.log(`\nMARKS (${marks.length})`);
  for (const m of marks) console.log(`  ${when(m.t)}  ${[m.screen, m.sheet].filter(Boolean).join(' · ')}${m.before?.length ? `  — before it: ${m.before.join(', ')}` : ''}`);
}

console.log(`\nNOTICED`);
const others = ins.top.filter((k) => k !== 'mark');
if (!others.length) console.log('  nothing worrying');
const show = flag('--all') ? Infinity : 6;
for (const k of others) {
  const all = ins.signals.filter((x) => x.kind === k);
  let worst = 0;
  for (const x of all) worst = Math.max(worst, x.sev);
  console.log(`  ${(SEV[worst] ?? '').padEnd(2)} ${k} ×${ins.count[k]}`);
  for (const x of all.slice(0, show)) {
    const how = [x.ms !== undefined && x.ms !== null && ms(x.ms), x.n !== undefined && x.n !== null && `n ${x.n}`].filter(Boolean).join(' · ');
    console.log(`       ${when(x.t)}  ${where(x)}${how ? `  (${how})` : ''}`);
  }
  if (all.length > show) console.log(`       … ${all.length - show} more`);
}

if (ins.design?.length) {
  console.log(`\nINTERFACE (the look of the screens, found by itself)`);
  for (const d of ins.design.slice(0, flag('--all') ? Infinity : 40)) {
    const what = [d.ctl, d.key, d.cls && d.cls.join(''), d.sig].filter(Boolean).join(' · ');
    const box = d.box ? ` box ${d.box.join(',')}` : '';
    console.log(`  ${d.kind.padEnd(13)} ×${String(d.n).padEnd(3)} ${(d.screens.join(',') || '—').padEnd(16)} ${d.sheet ? `${d.sheet} · ` : ''}${what}${box}${d.size ? ` · ${d.size}px` : ''}  first ${when(d.t)}`);
  }
}

if (ins.places?.length) {
  console.log(`\nWHERE IT WENT WRONG (screen · sheet · control)`);
  for (const p of ins.places.slice(0, 15)) console.log(`  ${String(p.weight).padStart(4)}  ${[p.screen, p.sheet, p.ctl, p.key, p.cls && p.cls.join('')].filter(Boolean).join(' · ') || '—'}  — ${p.kinds.join(', ')} (${p.n})`);
}

if (ins.hours?.length) {
  console.log(`\nBY THE HOUR (Dubai; minutes in front · taps · signals · heavy · dropped frames · busy by itself)`);
  for (const h of ins.hours) console.log(`  ${p2(h.h)}:00  ${String(Math.round(h.ms / 60_000)).padStart(3)} min  ${String(h.taps).padStart(5)} taps  ${String(h.signals).padStart(4)} sig  ${String(h.heavy).padStart(3)} heavy  ${String(h.dropped).padStart(5)} drop  ${String(h.stalls).padStart(3)} busy`);
}

console.log(`\nSUMMARY`);
line('taps', `${ins.taps.n} · on controls ${ins.taps.onControls} · on nothing ${ins.taps.onNothing} · small ${ins.taps.small}${ins.taps.edgeMid !== null ? ` · edge mid ${ins.taps.edgeMid}px` : ''}`);
line('answer', `first change mid ${ms(ins.response.firstMid)} · p90 ${ms(ins.response.firstP90)} · paint mid ${ms(ins.response.paintMid)} · worst ${ms(ins.response.paintMax)}`);
if (ins.response.openMid !== null) line('sheets open', `mid ${ms(ins.response.openMid)} · worst ${ms(ins.response.openMax)}`);
line('frames', `${ins.frames.total} · late ${ins.frames.late} · dropped ${ins.frames.dropped} · worst ${ms(ins.frames.worst)} · base ${ms(ins.frames.base)} · on time ${ins.frames.smooth ?? '—'}%`);
if (ins.keyboard.opens) line('keyboard', `${ins.keyboard.opens} opens · up mid ${ms(ins.keyboard.upMid)} · worst ${ms(ins.keyboard.upMax)}`);
if (ins.typing.inputs) line('typing', `${ins.typing.fields} fields · ${ins.typing.inputs} inputs · ${ins.typing.deletes} deletes · lag mid ${ms(ins.typing.latMid)} · worst ${ms(ins.typing.lagMax)}`);
if (ins.saves.n) line('saves', `${ins.saves.n} · mid ${ms(ins.saves.mid)} · worst ${ms(ins.saves.max)} · failed ${ins.saves.errors}`);
if (ins.launches?.n) line('starts', `${ins.launches.n} · first paint mid ${ms(ins.launches.mid)} · worst ${ms(ins.launches.max)}`);
if (ins.stalls?.n) line('busy itself', `${ins.stalls.n} · while still ${ins.stalls.idle} · worst ${ms(ins.stalls.max)}`);
if (ins.health?.nodesFirst) line('page', `elements ${ins.health.nodesFirst} → ${ins.health.nodesLast} (most ${ins.health.nodesMax})${ins.health.heapMax ? ` · memory up to ${ins.health.heapMax} MB` : ''}`);
const motions = raw.events.filter((e) => e.e === 'motion');
if (motions.length) {
  const n = motions.reduce((a, x) => a + (x.n || 0), 0);
  const moving = n ? motions.reduce((a, x) => a + (x.moving || 0) * (x.n || 0), 0) / n : 0;
  const flat = n ? motions.reduce((a, x) => a + (x.flat || 0) * (x.n || 0), 0) / n : 0;
  line('phone', `in the hand, moving ${Math.round(moving * 100)}% · lying flat ${Math.round(flat * 100)}% · jolts ${motions.reduce((a, x) => a + (x.jolts || 0), 0)}`);
}
console.log(`\nSCREENS (time in front)`);
for (const sc of ins.screens) console.log(`  ${sc.name.padEnd(12)} ${clock(sc.ms).padStart(9)} · visits ${sc.visits} · taps ${sc.taps} · signals ${sc.signals}`);

let around = toMs(opt('--around'));
const at = opt('--at');
if (at && Number.isFinite(startMs)) {
  // HH:MM[:SS] Dubai → time since the start (the first such moment after it).
  const [h, m, s = 0] = at.split(':').map(Number);
  const start = new Date(startMs + DUBAI);
  let moment = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate(), h, m, s) - DUBAI;
  if (moment < startMs) moment += 24 * 3_600_000;
  around = moment - startMs;
}
const from = around !== undefined ? around - 10_000 : toMs(opt('--from'));
const to = around !== undefined ? around + 3_000 : toMs(opt('--to'));
if (flag('--timeline') || around !== undefined || from !== undefined) {
  console.log(`\nTIMELINE${from !== undefined ? ` ${when(from)} – ${to !== undefined ? when(to) : 'end'}` : ''}`);
  const sigAt = new Map();
  for (const x of ins.signals) sigAt.set(x.t, [...(sigAt.get(x.t) ?? []), x.kind]);
  for (const ev of raw.events) {
    if (from !== undefined && ev.t < from) continue;
    if (to !== undefined && ev.t > to) break;
    const { t, e, ...rest } = ev;
    const body = Object.entries(rest)
      .filter(([, v]) => v !== null && v !== undefined && v !== false)
      .map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : v}`)
      .join(' ');
    const flagged = sigAt.get(t);
    console.log(`  ${when(t)} ${e.padEnd(16)} ${body}${flagged ? `   ◀ ${flagged.join(', ')}` : ''}`);
  }
}
console.log('');
