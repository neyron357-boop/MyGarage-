import { describe, expect, it } from 'vitest';
import { POSES, REST, type PoseId } from './zamMimic';
import { CHATTER, lengthOf, mayChatter, newChatter, notesFor, POSE_SOUND, touchedChatter, ZAM_SOUNDS, type ZamSound } from './zamSounds';

/*
 * v1.92 — «Зам» heard (замечания №80–81: «разные звуки робототехника, чтобы чувствовался побольше живым»): every sound is a short droid
 * phrase in a sane range, never twice quite the same; an expression has its sound; by itself it chatters only as often as it may.
 */

/** A steady stream of «random» numbers. */
const seq = (seed = 7) => {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
};

describe('zamSounds', () => {
  it('every sound — a few short notes, heard by an ear, never loud', () => {
    for (const kind of ZAM_SOUNDS) {
      for (let seed = 1; seed < 40; seed++) {
        const blips = notesFor(kind, seq(seed));
        expect(blips.length, kind).toBeGreaterThan(0);
        expect(lengthOf(blips), kind).toBeLessThanOrEqual(1);
        for (const b of blips) {
          for (const f of [b.f, b.mid ?? b.f, b.to ?? b.f]) {
            expect(f, kind).toBeGreaterThanOrEqual(100);
            expect(f, kind).toBeLessThanOrEqual(5000);
          }
          expect(b.dur, kind).toBeGreaterThanOrEqual(0.02);
          expect(b.gain, kind).toBeGreaterThan(0);
          expect(b.gain, kind).toBeLessThanOrEqual(0.1);
          expect(b.at, kind).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it('the same kind is never quite the same twice — and the same seed gives the same notes', () => {
    for (const kind of ZAM_SOUNDS) {
      const a = JSON.stringify(notesFor(kind, seq(3)));
      expect(JSON.stringify(notesFor(kind, seq(3))), kind).toBe(a);
      const others = new Set([1, 2, 3, 4, 5, 6].map((s) => JSON.stringify(notesFor(kind, seq(s * 101)))));
      expect(others.size, kind).toBeGreaterThan(3);
    }
  });

  it('the kinds differ from each other: not one beep in 25 names', () => {
    const shape = (k: ZamSound) => {
      const b = notesFor(k, () => 0.5);
      return `${b.length}:${b.map((x) => `${Math.round(x.f)}-${Math.round(x.to ?? x.f)}-${x.wave ?? 'sine'}`).join(',')}`;
    };
    expect(new Set(ZAM_SOUNDS.map(shape)).size).toBe(ZAM_SOUNDS.length);
  });

  it('an expression has its sound; its rest and its talking are quiet', () => {
    for (const id of Object.keys(POSE_SOUND)) expect(POSES, id).toHaveProperty(id);
    for (const rest of Object.values(REST)) expect(POSE_SOUND[rest], rest).toBeUndefined();
    for (const id of ['nodTalk', 'raise'] as PoseId[]) expect(POSE_SOUND[id], id).toBeUndefined();
    // a fright and a joy — what its mood does when it turns — are heard
    expect(POSE_SOUND.startle).toBe('startle');
    expect(POSE_SOUND.laugh).toBe('laugh');
  });

  it('a face in a corner: silent into an empty room, at most once in two minutes while someone uses the app', () => {
    const rule = CHATTER.corner;
    expect(rule.gapMs).toBeGreaterThanOrEqual(120_000);
    const c = newChatter(rule);
    const yes = () => 0;
    const t0 = 10_000;
    expect(mayChatter(c, rule, t0, -Infinity, yes), 'nobody touched the app').toBe(false);
    expect(mayChatter(c, rule, t0, t0 - 1000, yes), 'someone is here').toBe(true);
    expect(mayChatter(c, rule, t0 + 60_000, t0 + 59_000, yes), 'not twice within a minute').toBe(false);
    expect(mayChatter(c, rule, t0 + rule.gapMs - 1000, t0 + rule.gapMs - 2000, yes), 'nor within two').toBe(false);
    const back = t0 + Math.max(rule.gapMs, rule.refillMs) + 1000;
    expect(mayChatter(c, rule, back, back - 1000, yes), 'its one comes back').toBe(true);
    expect(mayChatter(c, rule, back + 10 * rule.gapMs, back, yes), 'the last touch long ago — the room is empty').toBe(false);
  });

  it('a big face on its own screen: a few in a row, then it waits for a touch or for time', () => {
    const rule = CHATTER.stage;
    const c = newChatter(rule);
    const yes = () => 0;
    let t = 1000;
    let said = 0;
    for (let i = 0; i < 20; i++, t += rule.gapMs) if (mayChatter(c, rule, t, 0, yes)) said++;
    // its few, and one more for each 20 s gone by (48 s here)
    expect(said, 'a few in a row, not twenty').toBe(rule.max + 2);
    expect(mayChatter(c, rule, t, 0, yes)).toBe(false);
    touchedChatter(c, rule, t);
    expect(mayChatter(c, rule, t + rule.gapMs, t, yes), 'a touch — it may again').toBe(true);
    const no = () => 0.99;
    expect(mayChatter(c, rule, t + 10 * rule.gapMs, t, no), 'only with its chance').toBe(false);
  });
});
