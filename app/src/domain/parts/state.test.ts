import { describe, expect, it } from 'vitest';
import { causesOf, compareRows, disputable, missingOf } from './dispute';
import { hintsFor, partCounts, statsOf } from './history';
import { AHMED, BOSS, CAR, Play } from './play';
import { buyStops, drifted, foldPart, issuesOf, knownPct, openNeeds, statusOf, validConf } from './state';

// Numbers are invented; two of one car's seals that are easily mixed up.
const FRONT = '90001-AA111';
const REAR = '90002-BB222';
const refused = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as { code: string }).code;
  }
  return 'done';
};
/** The seal clear, confirmed, its number checked, bought and come. */
const clear = (name = 'FRONT MAIN SEAL', pn = FRONT) => new Play({ name, pn }).does({ do: 'ask', to: AHMED }).says({ do: 'confirm' });
const ready = () => clear().does({ do: 'oem', ok: true, pn: FRONT, source: 'catalogue', vin: true });

describe('the sixteen scenarios of the owner’s task', () => {
  it('1 — «MAIN SEAL» has to be made clear: front or rear; then the mechanic’s own word makes it', () => {
    const g = new Play({ name: 'MAIN SEAL' });
    expect(statusOf(g.p!)).toBe('clarify');
    expect(openNeeds(g.p!).map((q) => q.options!.map((o) => o.label))).toEqual([['FRONT', 'REAR']]);
    expect(knownPct(g.p!)).toEqual({ done: 2, total: 3, pct: 66 });
    expect(refused(() => g.says({ do: 'confirm' }))).toBe('clarify');
    g.does({ do: 'ask', to: AHMED }).says({ do: 'confirm', answers: { end: { v: 'rear' } } } as never);
    expect(g.p!.spec.name).toBe('REAR MAIN SEAL');
    expect(g.p!.first.text).toBe('MAIN SEAL');
    expect(validConf(g.p!)).toMatchObject({ ver: 2, by: { name: 'Ahmed' }, how: 'answer' });
    expect(knownPct(g.p!)!.pct).toBe(100);
    // The job's line still says «MAIN SEAL»: to be taken over before it is bought.
    expect(buyStops(g.p!)).toEqual(['drift']);
    g.look({ name: 'REAR MAIN SEAL' });
    expect(g.p!.ver).toBe(2);
    expect(statusOf(g.p!)).toBe('ready');
  });
  it('2 — FRONT confirmed, REAR tried: seen, and the «yes» is not for it', () => {
    const g = ready();
    expect(statusOf(g.p!)).toBe('ready');
    g.look({ name: 'REAR MAIN SEAL', pn: REAR });
    expect(g.p!.versions[1].changed).toEqual(['name', 'pn']);
    expect(validConf(g.p!)).toBeUndefined();
    expect(g.p!.confs).toHaveLength(1);
    expect(buyStops(g.p!)).toEqual(['again', 'oem', 'vin']);
    g.look({ bought: 'ordered' });
    expect(issuesOf(g.p!)).toContain('order_differs');
    expect(causesOf(g.p!).find((c) => c.cause === 'B')).toMatchObject({ a: `FRONT · ${FRONT}`, b: `REAR · ${REAR}` });
  });
  it('3 — another quantity needs another «yes»', () => {
    const g = ready().look({ qty: 2 });
    expect(g.p!.ver).toBe(2);
    expect(buyStops(g.p!)).toEqual(['again']);
    g.says({ do: 'confirm' });
    expect(buyStops(g.p!)).toEqual([]);
  });
  it('4 — the price, the seller, the kind of it: the «yes» stays', () => {
    const g = ready();
    const n = g.p!.events.length;
    g.look({ shop: { id: 's2', name: 'Another shop' }, kind: 'AFTERMARKET' });
    expect(g.p!.events).toHaveLength(n);
    expect(statusOf(g.p!)).toBe('ready');
    // A plural, a word’s order, LH for LEFT — the same part.
    const h = new Play({ name: 'HEADLIGHT LEFT LED' }).says({ do: 'confirm' });
    h.look({ name: 'LED HEADLIGHTS LH' });
    expect(h.p!.ver).toBe(1);
    expect(validConf(h.p!)).toBeTruthy();
  });
  it('5 — the shop brought another number', () => {
    const g = ready().look({ bought: 'ordered' });
    g.does({ do: 'receive', partPn: REAR, boxPn: REAR, media: ['media_1'] });
    expect(issuesOf(g.p!)).toContain('got_differs');
    expect(causesOf(g.p!).map((c) => c.cause)).toEqual(['C']);
    // The maker's own new number, said with a source: not a mismatch any more.
    g.does({ do: 'supersede', from: FRONT, to: REAR, source: 'dealer' });
    expect(issuesOf(g.p!)).not.toContain('got_differs');
  });
  it('6 — the mechanic changes his mind after it was bought: the old version stays', () => {
    const g = ready().look({ bought: 'ordered' });
    g.says({ do: 'correct', spots: ['REAR'], note: 'gearbox side leaks' } as never);
    expect(g.p!.versions.map((v) => v.spec.name)).toEqual(['FRONT MAIN SEAL', 'REAR MAIN SEAL']);
    expect(g.p!.spec.pn).toBeUndefined();
    expect(g.p!.confs.map((c) => c.spec.name)).toEqual(['FRONT MAIN SEAL', 'REAR MAIN SEAL']);
    expect(issuesOf(g.p!)).toContain('changed_after_order');
    const a = causesOf(g.p!).find((c) => c.cause === 'A')!;
    expect([a.a, a.b]).toEqual(['FRONT', 'REAR']);
    expect(a.events).toHaveLength(2);
    expect(disputable(g.p!)).toBe(true);
  });
  it('7, 8 — nobody takes a «yes» back out, and a manager cannot say it for the mechanic', () => {
    const g = ready();
    expect(refused(() => g.says({ do: 'delete' } as never))).toBe('unknown');
    expect(refused(() => g.does({ do: 'confirm' } as never))).toBe('unknown');
    expect(refused(() => g.says({ do: 'confirm' }, BOSS))).toBe('who');
    expect(refused(() => g.says({ do: 'confirm' }, { ...AHMED, id: undefined }))).toBe('who');
    expect(refused(() => g.does({ do: 'override', reason: 'x y z' }, AHMED))).toBe('who');
  });
  it('9 — bought in a hurry: with its reason, and never shown as confirmed', () => {
    const g = new Play({ name: 'FRONT MAIN SEAL', pn: FRONT });
    expect(buyStops(g.p!)).toEqual(['unconfirmed', 'oem', 'vin']);
    expect(refused(() => g.does({ do: 'override', reason: ' ' }))).toBe('reason');
    g.does({ do: 'override', reason: 'Customer waits, mechanic is off today' });
    expect(buyStops(g.p!)).toEqual([]);
    g.look({ bought: 'ordered' });
    expect(g.p!.orders[0].unconfirmed).toEqual(['override']);
    expect(issuesOf(g.p!)).toContain('unconfirmed_order');
    expect(validConf(g.p!)).toBeUndefined();
    expect(g.p!.override).toMatchObject({ by: { name: 'Rashid' }, reason: 'Customer waits, mechanic is off today' });
  });
  it('11 — an old version opened: its «yes» is refused', () => {
    const g = clear();
    const old = { ver: g.p!.ver, mark: g.mark };
    g.look({ qty: 3 });
    expect(refused(() => g.says({ do: 'confirm', ...old }))).toBe('stale');
    // The number written after the page was opened: also another thing than was seen.
    const h = new Play({ name: 'FRONT MAIN SEAL' });
    const seen = { ver: 1, mark: h.mark };
    h.look({ pn: FRONT });
    expect(refused(() => h.says({ do: 'confirm', ...seen }))).toBe('stale');
  });
  it('12 — the same «yes» twice is one', () => {
    const g = clear();
    const n = g.p!.events.length;
    g.says({ do: 'confirm' });
    expect(g.p!.events).toHaveLength(n);
  });
  it('13 — no AI: a part the tables do not know is confirmed by hand, a question is the manager’s own', () => {
    const g = new Play({ name: 'WHATCHAMACALLIT CLAMP' });
    expect([statusOf(g.p!), g.p!.checkedBy, knownPct(g.p!)]).toEqual(['draft', undefined, undefined]);
    g.does({ do: 'questions', questions: [{ k: 'dia', label: 'Which diameter?', kind: 'number', role: 'spec', need: true, unit: 'mm' }] });
    expect(statusOf(g.p!)).toBe('clarify');
    g.does({ do: 'ask', to: AHMED }).says({ do: 'confirm', answers: { dia: { v: '40' } } } as never);
    expect(g.p!.spec.attrs).toEqual({ dia: '40 mm' });
    expect(statusOf(g.p!)).toBe('ready');
  });
  it('14 — the four records side by side are the events themselves', () => {
    const g = ready().look({ bought: 'ordered', shop: { name: 'Test Parts' } });
    g.does({ do: 'receive', partPn: FRONT, boxPn: FRONT, media: ['media_1'] }).says({ do: 'gotcheck', ok: true } as never);
    const rows = compareRows(g.p!);
    expect(rows.map((r) => [r.k, r.pn, r.differs ?? false])).toEqual([
      ['requested', FRONT, false],
      ['confirmed', FRONT, false],
      ['ordered', FRONT, false],
      ['received', FRONT, false],
      ['now', FRONT, false],
    ]);
    expect(rows[1].at).toBe(g.p!.events.find((e) => e.t === 'confirmed')!.at);
    expect(statusOf(g.p!)).toBe('verified');
    g.says({ do: 'installed' } as never);
    expect(statusOf(g.p!)).toBe('installed');
    expect(foldPart(g.p!.events)).toEqual(g.p);
  });
  it('15 — the right number on the box, another part inside', () => {
    const g = ready().look({ bought: 'ordered' });
    g.does({ do: 'receive', boxPn: FRONT, partPn: REAR, media: ['box_1', 'part_1'], kinds: { box_1: 'box', part_1: 'part' } });
    expect(issuesOf(g.p!)).toContain('got_differs');
    g.says({ do: 'gotcheck', ok: false, code: 'box_differs' } as never);
    expect(statusOf(g.p!)).toBe('wrong');
    expect(causesOf(g.p!).map((c) => c.cause)).toEqual(['H']);
    expect(g.p!.proofs.map((x) => x.kind)).toEqual(['box', 'part']);
    expect(refused(() => g.says({ do: 'installed' } as never))).toBe('not_checked');
  });
  it('16 — the car has another engine or gearbox: the right number, and it does not fit', () => {
    const g = ready().look({ bought: 'ordered' });
    g.does({ do: 'receive', partPn: FRONT }).says({ do: 'gotcheck', ok: false, code: 'modified', note: 'gearbox of another version' } as never);
    expect(causesOf(g.p!).map((c) => c.cause)).toEqual(['G']);
    const h = ready().look({ bought: 'ordered' });
    h.does({ do: 'receive', partPn: FRONT }).says({ do: 'gotcheck', ok: false, code: 'not_fit' } as never);
    expect(causesOf(h.p!).map((c) => c.cause)).toEqual(['D']);
  });
});

describe('what stays apart', () => {
  it('a number written after the «yes» does not take it away — but is checked by itself', () => {
    const g = new Play({ name: 'FRONT MAIN SEAL' }).says({ do: 'confirm' });
    expect(statusOf(g.p!)).toBe('ready');
    g.look({ pn: FRONT });
    expect(validConf(g.p!)).toBeTruthy();
    expect(g.p!.conf!.spec.pn).toBeUndefined();
    expect(statusOf(g.p!)).toBe('confirmed');
    g.does({ do: 'oem', ok: true, pn: FRONT });
    expect(statusOf(g.p!)).toBe('oem');
    g.does({ do: 'oem', ok: true, pn: FRONT, vin: true });
    expect(statusOf(g.p!)).toBe('ready');
    // Another number — another version, by the owner's rule.
    g.look({ pn: REAR });
    expect(buyStops(g.p!)).toEqual(['again', 'oem', 'vin']);
  });
  it('a VIN written where there was none is the same car; another VIN is not', () => {
    const g = new Play({ name: 'FRONT MAIN SEAL', car: { ...CAR, vin: undefined } }).says({ do: 'confirm' });
    g.look({ car: CAR });
    expect(g.p!.ver).toBe(1);
    g.look({ car: { ...CAR, vin: 'TESTVIN0000000009' } });
    expect(g.p!.versions[1].changed).toEqual(['car']);
    expect(buyStops(g.p!)).toEqual(['again']);
  });
  it('a part from before: nothing is made up, nothing is in the way — until someone asks', () => {
    const g = new Play({ name: 'MAIN SEAL', bought: 'ordered' }, true);
    expect(statusOf(g.p!)).toBe('ordered');
    const h = new Play({ name: 'MAIN SEAL' }, true);
    expect([statusOf(h.p!), buyStops(h.p!), issuesOf(h.p!)]).toEqual(['legacy', [], []]);
    h.does({ do: 'ask', to: AHMED });
    expect(statusOf(h.p!)).toBe('clarify');
  });
  it('a «no», a correction in words, a line taken out and put back', () => {
    const g = clear().says({ do: 'reject', code: 'not_needed', reason: 'The seal is dry' } as never);
    expect([statusOf(g.p!), g.p!.confs.length]).toEqual(['rejected', 1]);
    g.does({ do: 'ask', to: AHMED });
    expect(statusOf(g.p!)).toBe('rejected');
    g.says({ do: 'confirm' });
    expect(statusOf(g.p!)).toBe('confirmed');
    g.says({ do: 'correct', note: 'see the photo', media: ['media_9'] } as never);
    expect(statusOf(g.p!)).toBe('correction');
    expect(refused(() => g.says({ do: 'correct' } as never))).toBe('empty');
    g.look({ gone: 'removed' });
    expect(statusOf(g.p!)).toBe('cancelled');
    expect(refused(() => g.says({ do: 'confirm' }))).toBe('off');
    g.look({ gone: undefined });
    expect(statusOf(g.p!)).toBe('correction');
  });
  it('the mechanic’s own part: his words, asked on what they leave unsaid', () => {
    const g = new Play({}).add({ name: 'brake pads', spots: ['FRONT'], voice: 'voice_1', text: 'aage ke brake pad', lang: 'hi', english: 'front brake pads' });
    expect(g.p!.spec.name).toBe('FRONT BRAKE PADS');
    expect(g.p!.first).toMatchObject({ text: 'aage ke brake pad', src: 'voice', voice: 'voice_1' });
    expect(validConf(g.p!)?.how).toBe('voice');
    // Not on the job yet.
    expect(buyStops(g.p!)).toEqual(['drift']);
    g.look({ name: 'FRONT BRAKE PADS', pn: undefined });
    expect(buyStops(g.p!)).toEqual([]);
    const h = new Play({}).add({ name: 'control arm' });
    expect([statusOf(h.p!), h.p!.confs.length]).toEqual(['clarify', 0]);
  });
  it('an order undone on the job is no order any more — and stays in the past; what was photographed is not undone', () => {
    const g = ready().look({ bought: 'ordered' }).look({ bought: 'received' }).look({ bought: 'none' });
    expect([statusOf(g.p!), g.p!.orders.length, issuesOf(g.p!)]).toEqual(['ready', 1, []]);
    const h = ready().look({ bought: 'ordered' }).does({ do: 'receive', partPn: FRONT, media: ['photo_1'] });
    h.look({ shop: { name: 'x' } });
    expect(statusOf(h.p!)).toBe('received');
  });
  it('returned and bought anew: received and checked anew', () => {
    const g = ready().look({ bought: 'ordered' }).does({ do: 'receive', partPn: REAR }).says({ do: 'gotcheck', ok: false, code: 'other_part' } as never);
    g.look({ bought: 'returned', reason: 'wrong part' });
    expect(statusOf(g.p!)).toBe('returned');
    g.look({ bought: 'ordered' });
    expect(statusOf(g.p!)).toBe('ordered');
    expect(issuesOf(g.p!)).toEqual([]);
    g.does({ do: 'receive', partPn: FRONT }).says({ do: 'gotcheck', ok: true } as never);
    expect(statusOf(g.p!)).toBe('verified');
  });
  it('the AI’s late word asks nothing of a part already confirmed or changed', () => {
    const g = new Play({ name: 'WHATCHAMACALLIT' });
    const q = [{ k: 'bank', label: 'Which side of the engine?', kind: 'pick', role: 'spec', need: true, options: ['LEFT', 'RIGHT'] }];
    const mark = g.mark;
    g.says({ do: 'confirm' }).does({ do: 'aiCheck', ver: 1, mark, questions: q });
    expect(g.p!.questions).toEqual([]);
    const h = new Play({ name: 'WHATCHAMACALLIT' });
    h.does({ do: 'aiCheck', ver: 1, mark: h.mark, questions: q });
    expect(statusOf(h.p!)).toBe('clarify');
  });
});

describe('what the garage learns', () => {
  it('an earlier story of the same part on this model is a hint, no more', () => {
    const old = ready().look({ bought: 'ordered' }).does({ do: 'receive', partPn: REAR }).says({ do: 'gotcheck', ok: false, code: 'other_part' } as never).p!;
    const now = { ...new Play({ name: 'MAIN SEAL' }).p!, id: 'p2' };
    expect(hintsFor(now, [old, now])).toMatchObject([{ kind: 'issue', car: 'same', causes: ['C'] }]);
    expect(hintsFor({ ...new Play({ name: 'WATER PUMP' }).p!, id: 'p3' }, [old])).toEqual([]);
  });
  it('the head’s figures: each opens its parts, losses only settled ones, a change alone is nobody’s mistake', () => {
    const a = ready().look({ bought: 'ordered' }).says({ do: 'correct', spots: ['REAR'] } as never).p!;
    const b = { ...ready().look({ bought: 'ordered' }).does({ do: 'receive', partPn: REAR }).says({ do: 'gotcheck', ok: false, code: 'other_part' } as never).does({ do: 'dispute' }).does({ do: 'disputeClose', causes: ['C'], lossFils: 12500, minutes: 90 }).p!, id: 'p2' };
    const s = statsOf([a, b], '2027-01-01', '2027-02-01');
    const row = (k: string) => s.rows.find((r) => r.k === k)!;
    expect([row('requests').n, row('changedAfterOrder').n, row('supplierMistakes').n]).toEqual([2, 1, 1]);
    expect(row('supplierMistakes').parts).toMatchObject([{ id: 'p2', orderId: 'o1' }]);
    expect([s.lossFils, s.lostMinutes, s.groups.mistakes.length, s.groups.unknown.length]).toEqual([12500, 90, 1, 0]);
    expect(s.people).toMatchObject([{ name: 'Ahmed' }]);
    expect(partCounts([a, b])).toEqual({ all: 2, confirmed: 2, clarify: 0, pending: 0, issues: 1 });
    expect(missingOf(a)).toEqual(['received', 'oem_check'].filter((x) => x === 'received'));
  });
});

describe('what the review of 29/12 found', () => {
  it('a number or a VIN written on a line the mechanic has corrected does not bring the old name back', () => {
    const x = new Play({ name: 'MAIN SEAL', car: { id: 'v1', plate: 'DXB K 10203' } });
    x.says({ do: 'correct', name: 'REAR MAIN SEAL' } as never);
    x.says({ do: 'confirm' });
    const ver = x.p!.ver;
    x.look({ pn: 'AB777-45C00' });
    expect(x.p!.spec).toMatchObject({ name: 'REAR MAIN SEAL', pn: 'AB777-45C00' });
    x.look({ car: { id: 'v1', plate: 'DXB K 10203', vin: 'TESTVIN0000000001' } });
    expect(x.p!.spec).toMatchObject({ name: 'REAR MAIN SEAL', pn: 'AB777-45C00' });
    expect(x.p!.ver).toBe(ver);
    expect(validConf(x.p!)).toBeTruthy();
    expect(drifted(x.p!)).toBe(true);
    x.look({ name: 'REAR MAIN SEAL' });
    expect(drifted(x.p!)).toBe(false);
    expect(validConf(x.p!)).toBeTruthy();
  });

  it('«without the mechanic» does not outlive his refusal: a reason again, knowing it', () => {
    const x = new Play({ name: 'DRAIN PLUG' });
    x.does({ do: 'override', reason: 'urgent' });
    expect(buyStops(x.p!)).toEqual([]);
    x.says({ do: 'reject', reason: 'not this part' } as never);
    expect(buyStops(x.p!)).toContain('rejected');
    x.does({ do: 'override', reason: 'the customer wants it' });
    expect(buyStops(x.p!)).toEqual([]);
  });

  it('a part off the garage’s own shelf is no order to a shop; put back — nothing received', () => {
    const x = new Play({ name: 'OIL FILTER' });
    x.look({ stock: true, bought: 'received' });
    expect(x.p!.buy).toBe('received');
    expect(x.p!.orders).toEqual([]);
    expect(issuesOf(x.p!)).not.toContain('unconfirmed_order');
    x.look({ stock: false, bought: 'none' });
    expect(x.p!.buy).toBe('none');
  });
});
