import { describe, expect, it } from 'vitest';
import { eyeOf, holdFor, nextAct, POSES, reactionTo, REST, restFor, tickled, type Pose, type PoseId, type ZamMood } from './zamMimic';

/*
 * v1.84 — «Зам» alive (замечание №63: «живым, анимированным, с живыми и постоянными мимиками»): which expression comes next, how long,
 * what its face does when the mood turns.
 */

const MOODS: ZamMood[] = ['calm', 'alert', 'happy', 'sleep', 'think'];
/** A steady stream of «random» numbers. */
const seq = (seed = 7) => {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
};

describe('zamMimic', () => {
  it('every pose is in reach of a face: eyes, lids, the head', () => {
    for (const [id, p] of Object.entries(POSES) as [PoseId, Pose][]) {
      expect(p.ms[0], id).toBeGreaterThan(0);
      expect(p.ms[1], id).toBeGreaterThanOrEqual(p.ms[0]);
      for (const side of ['l', 'r'] as const) {
        const e = eyeOf(p, side);
        expect(e.lid + e.low, `${id} ${side}: the lids never shut the eye whole`).toBeLessThan(1);
        expect(Math.abs(e.tilt), id).toBeLessThanOrEqual(20);
        expect(e.sx, id).toBeLessThanOrEqual(1.2);
        expect(e.sy, id).toBeLessThanOrEqual(1.2);
      }
      expect(Math.abs(p.tilt ?? 0), id).toBeLessThanOrEqual(10);
      expect(Math.abs(p.y ?? 0), id).toBeLessThanOrEqual(2);
      for (const g of p.gaze ?? []) expect(Math.abs(g), id).toBeLessThanOrEqual(1);
    }
  });

  it('the next expression is never the one just shown, and always of its mood', () => {
    const rnd = seq();
    for (const mood of MOODS)
      for (const talking of [false, true]) {
        let last: PoseId | undefined;
        const seen = new Set<PoseId>();
        for (let i = 0; i < 400; i++) {
          const id = nextAct(mood, talking, last, rnd);
          expect(id).not.toBe(last);
          expect(id).not.toBe(REST[mood]);
          seen.add(id);
          last = id;
        }
        // it does not keep to one or two: the face lives
        expect(seen.size, `${mood}${talking ? ' talking' : ''}`).toBeGreaterThanOrEqual(3);
      }
  });

  it('asleep it does not talk its way awake: its eyes stay shut but for a peek or a yawn', () => {
    const rnd = seq(3);
    for (let i = 0; i < 300; i++) {
      const p: Pose = POSES[nextAct('sleep', true, undefined, rnd)];
      if (!p.shut) expect(eyeOf(p, 'l').lid).toBeGreaterThanOrEqual(0.5);
    }
    expect((POSES[REST.sleep] as Pose).shut).toBe('sleep');
  });

  it('a mood of its own in each rest: late — stern lids; all done — eyes smile', () => {
    expect(eyeOf(POSES[REST.alert], 'l').tilt).toBeGreaterThan(0);
    expect(eyeOf(POSES[REST.happy], 'l').low).toBeGreaterThan(0.3);
    expect((POSES[REST.happy] as Pose).mouth).toBe('smile');
    expect((POSES[REST.think] as Pose).gaze?.[1]).toBeLessThan(0);
  });

  it('the right eye mirrors the left unless told; a wink shuts one', () => {
    expect(eyeOf(POSES.worry, 'r')).toEqual(eyeOf(POSES.worry, 'l'));
    expect(eyeOf(POSES.wink, 'r').sy).toBeLessThan(0.2);
    expect(eyeOf(POSES.wink, 'l').sy).toBe(1);
  });

  it('a big face lives faster than the small one in a corner; talking — faster still', () => {
    const rnd = () => 0.5;
    expect(restFor('calm', false, true, rnd)).toBeLessThan(3000);
    expect(restFor('calm', false, false, rnd)).toBeGreaterThan(restFor('calm', false, true, rnd) * 2);
    expect(restFor('calm', true, false, rnd)).toBeLessThan(1200);
    expect(restFor('think', false, true, rnd)).toBeLessThan(800);
    expect(holdFor('wink', rnd)).toBeLessThan(800);
  });

  it('the mood turns — the face says it', () => {
    expect(reactionTo(undefined, 'alert')).toBeUndefined();
    expect(reactionTo('alert', 'alert')).toBeUndefined();
    expect(reactionTo('calm', 'alert')).toBe('startle');
    expect(reactionTo('calm', 'happy')).toBe('laugh');
    expect(reactionTo('calm', 'sleep')).toBe('yawn');
    expect(reactionTo('alert', 'calm')).toBe('glad');
    expect(tickled('sleep')).toBe('peek');
    expect(tickled('calm')).toBe('laugh');
  });
});
