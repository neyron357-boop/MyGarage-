import type { Scene, Story } from './story';

/** The voice's clips laid along the video, a quiet tick where money moves. */
export const RATE = 48_000;

/** Where in a clip what is left begins to be said: the quietest moment near the place the letters put it at. */
export function turnOf(b: AudioBuffer, share: number): number {
  const d = b.getChannelData(0);
  const win = Math.round(b.sampleRate * 0.12);
  const from = Math.max(0, Math.round(d.length * (share - 0.16)));
  const to = Math.min(d.length - win, Math.round(d.length * (share + 0.16)));
  let best = Math.round(d.length * share);
  let low = Infinity;
  for (let i = from; i < to; i += Math.round(win / 4)) {
    let e = 0;
    for (let k = i; k < i + win; k += 4) e += d[k] * d[k];
    if (e < low) {
      low = e;
      best = i + win;
    }
  }
  return best / b.sampleRate;
}

/** The silence before and after the words taken off: a scene lasts as long as its words. */
export function trimmed(b: AudioBuffer): AudioBuffer {
  const d = b.getChannelData(0);
  const loud = 0.012;
  let a = 0;
  let z = d.length - 1;
  while (a < z && Math.abs(d[a]) < loud) a++;
  while (z > a && Math.abs(d[z]) < loud) z--;
  a = Math.max(0, a - Math.round(b.sampleRate * 0.04));
  z = Math.min(d.length, z + Math.round(b.sampleRate * 0.12));
  const out = new AudioBuffer({ length: Math.max(1, z - a), numberOfChannels: 1, sampleRate: b.sampleRate });
  out.copyToChannel(d.slice(a, z), 0);
  return out;
}

export async function mix(story: Story, scenes: Scene[], total: number, clips: AudioBuffer[]): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(1, Math.ceil(total * RATE), RATE);
  scenes.forEach((s, i) => {
    const src = ctx.createBufferSource();
    src.buffer = clips[i];
    src.connect(ctx.destination);
    src.start(s.sayAt);
    const step = s.step === undefined ? undefined : story.steps[s.step];
    if (!step || step.cashFils === undefined || step.kind === 'count') return;
    const notes = step.kind === 'in' ? [660, 880] : [392, 330];
    notes.forEach((f, k) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      const at = s.landAt + 0.42 + k * 0.07;
      o.type = 'sine';
      o.frequency.value = f;
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.05, at + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0004, at + 0.28);
      o.connect(g).connect(ctx.destination);
      o.start(at);
      o.stop(at + 0.3);
    });
  });
  return ctx.startRendering();
}

/** A sound said for these lines, a clip for each; undefined — it could not be told where each ends. */
export async function clipsOf(wav: ArrayBuffer, lines: string[]): Promise<AudioBuffer[] | undefined> {
  const b = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(wav);
  return lines.length === 1 ? [trimmed(b)] : cutVoice(b, lines);
}

/**
 * The story said in one go, cut where each line ends: the longest silences, each near the place its letters put it at. Nothing sure —
 * a line far shorter or longer than its words — undefined.
 */
export function cutVoice(b: AudioBuffer, lines: string[]): AudioBuffer[] | undefined {
  const d = b.getChannelData(0);
  const hop = Math.round(b.sampleRate * 0.02);
  const quiet: { at: number; len: number }[] = [];
  let run = 0;
  const n = Math.floor(d.length / hop);
  for (let i = 0; i <= n; i++) {
    let top = 0;
    if (i < n) for (let k = i * hop; k < (i + 1) * hop; k += 3) top = Math.max(top, Math.abs(d[k]));
    if (i < n && top < 0.015) run++;
    else {
      if (run * 0.02 >= 0.2 && i - run > 0 && i < n) quiet.push({ at: (i - run / 2) * 0.02, len: run * 0.02 });
      run = 0;
    }
  }
  // (a sum takes longer to say than its letters)
  const weight = (l: string) => l.length + (l.match(/\d/g)?.length ?? 0) * 5 + 8;
  const all = lines.reduce((s, l) => s + weight(l), 0);
  const cuts = lines.length - 1;
  if (quiet.length < cuts) return undefined;
  // The best row of silences: long ones, the pieces between them as long as their words.
  const want = lines.map((l) => (weight(l) / all) * b.duration);
  const cost = (from: number, to: number, line: number) => (Math.log((to - from) / want[line]) * 4) ** 2;
  let row = quiet.map((q) => ({ c: cost(0, q.at, 0) - q.len * 4, path: [q.at] }));
  for (let k = 1; k < cuts; k++) {
    row = quiet.map((q, j) => {
      let best = { c: Infinity, path: [] as number[] };
      for (let i = k - 1; i < j; i++) {
        const c = row[i].c + cost(quiet[i].at, q.at, k) - q.len * 4;
        if (c < best.c) best = { c, path: row[i].path };
      }
      return { c: best.c, path: [...best.path, q.at] };
    });
  }
  const last = row.map((r, i) => ({ c: r.c + cost(quiet[i].at, b.duration, cuts), path: r.path })).sort((x, y) => x.c - y.c)[0];
  const at = cuts ? [0, ...last.path, b.duration] : [0, b.duration];
  const out = lines.map((_, i) => {
    const from = Math.round(at[i] * b.sampleRate);
    const to = Math.min(d.length, Math.round(at[i + 1] * b.sampleRate));
    const x = new AudioBuffer({ length: Math.max(1, to - from), numberOfChannels: 1, sampleRate: b.sampleRate });
    x.copyToChannel(d.slice(from, to), 0);
    return trimmed(x);
  });
  return out.every((x, i) => x.duration > want[i] * 0.5 && x.duration < want[i] * 1.8) ? out : undefined;
}
