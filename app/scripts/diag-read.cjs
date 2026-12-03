#!/usr/bin/env node
/*
 * Reads a «Диагностика iPhone» recording (mygarage-diag-*.json) in the terminal: the device, what the recording noticed
 * (the same reading as the section on the phone — src/devtools/diag/insights.ts, bundled here with esbuild), the person's
 * marks with what came before them, a summary and, with --timeline, every event by time.
 *
 * The file is data, never code: it is only parsed as JSON. Its reading is recomputed from its events (a file of v1, made
 * before the reading existed, gets one too).
 *
 * Usage (in app/):
 *   node scripts/diag-read.cjs <file.json> [--timeline] [--from mm:ss] [--to mm:ss] [--around mm:ss] [--json]
 *     --timeline       every event, one line each
 *     --from/--to      only this part of the timeline
 *     --around mm:ss   the timeline 10 s before and 3 s after this moment (a mark, a signal)
 *     --json           the reading as JSON (for another program)
 */
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--') && !/^\d+:\d\d$/.test(a));
const flag = (n) => args.includes(n);
const opt = (n) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
if (!file) {
  console.error('usage: node scripts/diag-read.cjs <mygarage-diag-*.json> [--timeline] [--from mm:ss] [--to mm:ss] [--around mm:ss] [--json]');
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

const clock = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}.${String(Math.floor((ms % 1000) / 100))}`;
};
const toMs = (mmss) => {
  if (!mmss) return undefined;
  const [m, s] = mmss.split(':').map(Number);
  return (m * 60 + s) * 1000;
};
const ms = (n) => (n === null || n === undefined ? '—' : n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${Math.round(n)} ms`);
const SEV = { 1: '·', 2: '!', 3: '!!' };

const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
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
const line = (k, v) => console.log(`  ${k.padEnd(14)} ${v}`);
console.log(`\n${path.basename(file)} — v${raw.v}, ${raw.state}${raw.stop ? ` (${raw.stop.reason})` : ''}, ${raw.events.length} events, ${clock(ins.ms)}`);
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

const marks = ins.signals.filter((x) => x.kind === 'mark');
if (marks.length) {
  console.log(`\nMARKS (${marks.length})`);
  for (const m of marks) console.log(`  ${clock(m.t)}  ${[m.screen, m.sheet].filter(Boolean).join(' · ')}${m.before?.length ? `  — before it: ${m.before.join(', ')}` : ''}`);
}

console.log(`\nNOTICED`);
const others = ins.top.filter((k) => k !== 'mark');
if (!others.length) console.log('  nothing worrying');
for (const k of others) {
  const all = ins.signals.filter((x) => x.kind === k);
  const worst = Math.max(...all.map((x) => x.sev));
  console.log(`  ${SEV[worst].padEnd(2)} ${k} ×${ins.count[k]}`);
  for (const x of all.slice(0, 6)) {
    const where = [x.screen, x.sheet, x.ctl, x.key, x.id].filter(Boolean).join(' · ');
    const how = [x.ms !== undefined && x.ms !== null && ms(x.ms), x.n !== undefined && x.n !== null && `n ${x.n}`].filter(Boolean).join(' · ');
    console.log(`       ${clock(x.t)}  ${where}${how ? `  (${how})` : ''}`);
  }
  if (all.length > 6) console.log(`       … ${all.length - 6} more`);
}

console.log(`\nSUMMARY`);
line('taps', `${ins.taps.n} · on controls ${ins.taps.onControls} · on nothing ${ins.taps.onNothing} · small ${ins.taps.small}${ins.taps.edgeMid !== null ? ` · edge mid ${ins.taps.edgeMid}px` : ''}`);
line('answer', `first change mid ${ms(ins.response.firstMid)} · p90 ${ms(ins.response.firstP90)} · paint mid ${ms(ins.response.paintMid)} · worst ${ms(ins.response.paintMax)}`);
if (ins.response.openMid !== null) line('sheets open', `mid ${ms(ins.response.openMid)} · worst ${ms(ins.response.openMax)}`);
line('frames', `${ins.frames.total} · late ${ins.frames.late} · dropped ${ins.frames.dropped} · worst ${ms(ins.frames.worst)} · base ${ms(ins.frames.base)} · on time ${ins.frames.smooth ?? '—'}%`);
if (ins.keyboard.opens) line('keyboard', `${ins.keyboard.opens} opens · up mid ${ms(ins.keyboard.upMid)} · worst ${ms(ins.keyboard.upMax)}`);
if (ins.typing.inputs) line('typing', `${ins.typing.fields} fields · ${ins.typing.inputs} inputs · ${ins.typing.deletes} deletes · lag mid ${ms(ins.typing.latMid)} · worst ${ms(ins.typing.lagMax)}`);
if (ins.saves.n) line('saves', `${ins.saves.n} · mid ${ms(ins.saves.mid)} · worst ${ms(ins.saves.max)} · failed ${ins.saves.errors}`);
console.log(`\nSCREENS`);
for (const sc of ins.screens) console.log(`  ${sc.name.padEnd(12)} ${clock(sc.ms)} · visits ${sc.visits} · taps ${sc.taps} · signals ${sc.signals}`);

const around = toMs(opt('--around'));
const from = around !== undefined ? around - 10_000 : toMs(opt('--from'));
const to = around !== undefined ? around + 3_000 : toMs(opt('--to'));
if (flag('--timeline') || around !== undefined || from !== undefined) {
  console.log(`\nTIMELINE${from !== undefined ? ` ${clock(from)} – ${to !== undefined ? clock(to) : 'end'}` : ''}`);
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
    console.log(`  ${clock(t)} ${e.padEnd(16)} ${body}${flagged ? `   ◀ ${flagged.join(', ')}` : ''}`);
  }
}
console.log('');
