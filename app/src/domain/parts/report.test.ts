import { describe, expect, it } from 'vitest';
import { formatDateTime } from '../dates';
import { AHMED, BOSS, Play } from './play';
import { buildPartsReport, LEGACY, NOT_RECORDED, NOT_VERIFIED, WITHOUT_CONFIRMATION, type PartsReport } from './report';
import { foldPart, STATEMENT } from './state';
import type { PartState } from './types';
import { PRODUCT } from '../../product';

// Invented people, cars and numbers.
const FRONT = '90001-AA111';
const REAR = '90002-BB222';
const JOB = { number: 9001, car: 'Hyundai Sonata 2016', plate: 'Dubai K 10203', vin: 'TESTVIN0000000001' };
const NOW = '2027-01-12T08:30:00Z';
const report = (...parts: PartState[]) => buildPartsReport(parts, JOB, { now: NOW });
/** Several plays in one garage's log: their events numbered on. */
const together = (...plays: Play[]) => {
  let n = 0;
  return plays.map((g, i) => {
    const from = n;
    n += g.p!.events.length;
    return foldPart(g.p!.events.map((e) => ({ ...e, part: `p${i + 1}`, id: `p${i + 1}-${e.id}`, n: from + e.n })))!;
  });
};
const ready = () => new Play({ name: 'FRONT MAIN SEAL', pn: FRONT }).does({ do: 'ask', to: AHMED }).says({ do: 'confirm' }).does({ do: 'oem', ok: true, pn: FRONT, source: 'catalogue', vin: true });
const overridden = () => new Play({ name: 'WATER PUMP', pn: '25100-ZZ900' }).does({ do: 'override', reason: 'Customer waits, mechanic is off today' }).look({ bought: 'ordered' });
/** Every word that would be printed of a part as a confirmation. */
const said = (r: PartsReport) => JSON.stringify(r);

describe('the parts confirmation report', () => {
  it('says what the events say: who, when, what — each with its event', () => {
    const g = ready().look({ bought: 'ordered', kind: 'GENUINE' });
    g.does({ do: 'receive', boxPn: FRONT, partPn: FRONT, packed: 'same', media: ['photo_1'] }).says({ do: 'gotcheck', ok: true } as never).says({ do: 'installed' });
    const r = report(g.p!);
    const p = r.parts[0];
    const ev = (t: string) => g.p!.events.find((e) => e.t === t)!;
    const as = (t: string) => ({ who: ev(t).who.name, role: ev(t).who.role, at: formatDateTime(ev(t).at), n: ev(t).n });
    expect(r).toMatchObject({ title: 'PARTS CONFIRMATION REPORT', at: '12/01/2027 12:30', job: { number: '9001', vin: 'TESTVIN0000000001' }, summaryLine: '1 part · 1 confirmed · 0 waiting · 0 disputed' });
    expect(p.request).toMatchObject({ text: 'FRONT MAIN SEAL', ...as('requested') });
    expect(p.state).toMatchObject({ text: 'CONFIRMED BY THE MECHANIC', tone: 'ok' });
    expect(p.confirmed).toMatchObject({ ...as('confirmed'), name: 'FRONT MAIN SEAL', qty: '1', place: 'FRONT', pn: FRONT, method: 'Confirm button', statement: STATEMENT, current: true });
    expect(p.oem).toMatchObject({ tone: 'ok', source: 'catalogue', mark: as('oem') });
    expect(p.vin).toMatchObject({ tone: 'ok', text: 'Checked: fits VIN TESTVIN0000000001', mark: as('fitment') });
    expect(p.buys).toHaveLength(1);
    expect(p.buys[0]).toMatchObject({ order: { name: 'FRONT MAIN SEAL', qty: '1', pn: FRONT, kind: 'GENUINE', open: [], mark: as('ordered') }, got: { name: NOT_RECORDED, boxPn: FRONT, partPn: FRONT, mark: as('received') }, check: { text: 'Right part', mark: as('gotcheck') }, installed: as('installed') });
    expect(p.photos).toMatchObject([{ no: 1, media: 'photo_1', what: 'Part received' }]);
    expect([p.warnings, p.dispute, p.stage]).toEqual([[], undefined, 'Installed']);
    // The log is every event, one by one, and nothing else.
    expect(r.log.map((x) => [x.n, x.at, x.who])).toEqual(g.p!.events.map((e) => [e.n, formatDateTime(e.at), e.who.name]));
    expect(r.source).toBe(`Source: ${PRODUCT.name} append-only event log, events 1–${g.p!.events.length}`);
  });

  it('the history: from what to what, by whom and why', () => {
    const g = new Play({ name: 'MAIN SEAL' }).says({ do: 'confirm', answers: { end: { v: 'front' } } } as never).look({ name: 'FRONT MAIN SEAL', pn: FRONT }).look({ qty: 2 });
    g.says({ do: 'correct', spots: ['REAR'], note: 'gearbox side leaks' } as never);
    const p = report(g.p!).parts[0];
    expect(p.changes.map((c) => [c.label, c.what.join('; '), c.mark.who, c.why])).toEqual([
      ['Version 1', 'MAIN SEAL, quantity 1, number none', 'Rashid', 'First request'],
      ['Version 2', 'Part: MAIN SEAL → FRONT MAIN SEAL; Front or rear? none → FRONT', 'Ahmed', 'Answer: Front or rear? FRONT'],
      ['Version 2, number', `Number: none → ${FRONT}`, 'Rashid', 'Written in; the version stays'],
      ['Version 3', 'Quantity: 1 → 2', 'Rashid', NOT_RECORDED],
      ['Version 4', `Part: FRONT MAIN SEAL → REAR MAIN SEAL; Number: ${FRONT} → none; Front or rear? FRONT → none`, 'Ahmed', 'gearbox side leaks'],
    ]);
    expect(p.request.text).toBe('MAIN SEAL');
    expect(p.earlier.map((c) => [c.ver, c.name, c.current])).toEqual([[2, 'FRONT MAIN SEAL', false]]);
    // The number came after the «yes»: said so.
    expect(report(new Play({ name: 'FRONT MAIN SEAL' }).says({ do: 'confirm' }).look({ pn: FRONT }).p!).parts[0]).toMatchObject({ pnAfter: true, confirmed: { pn: NOT_RECORDED }, oem: { text: NOT_VERIFIED }, vin: { text: NOT_VERIFIED } });
  });

  it('an order without the mechanic is said plainly and is never a confirmation', () => {
    const r = report(overridden().p!);
    const p = r.parts[0];
    expect(p.warnings).toEqual([
      {
        title: WITHOUT_CONFIRMATION,
        lines: ['Ordered by Rashid (Manager), 10/01/2027 10:03.', 'Allowed by Rashid (Manager), 10/01/2027 10:02. Reason: Customer waits, mechanic is off today.', 'At that time: no mechanic confirmation, OEM number not verified, VIN fitment not verified.'],
      },
    ]);
    expect([p.state.text, p.state.tone, p.confirmed, p.earlier]).toEqual(['NOT CONFIRMED', 'wait', undefined, []]);
    expect(r.summary).toMatchObject({ confirmed: 0, waiting: 1, unconfirmedOrders: 1 });
    expect(said(r)).not.toMatch(/CONFIRMED BY|Confirmed by|confirm that/);
    // Ordered past the rules with no word why: the reason is not made up.
    const q = report(new Play({ name: 'WATER PUMP' }).look({ bought: 'ordered' }).p!).parts[0];
    expect(q.warnings[0]).toMatchObject({ title: WITHOUT_CONFIRMATION });
    expect(q.warnings[0].lines).toContain('Reason: Not recorded.');
    // The «yes» that came after the order does not make the order a confirmed one.
    const late = overridden().says({ do: 'confirm' });
    expect(report(late.p!).parts[0]).toMatchObject({ state: { tone: 'ok' }, warnings: [{ title: WITHOUT_CONFIRMATION }] });
    expect(report(late.p!).parts[0].warnings[0].lines[3]).toBe('The mechanic’s own confirmation came after the order: version 1, 10/01/2027 10:04.');
  });

  it('allowed, but confirmed: not told as an order without the mechanic', () => {
    // The mechanic had said «yes»; only the number was not checked.
    const a = new Play({ name: 'WATER PUMP', pn: '25100-ZZ900' }).says({ do: 'confirm' }).does({ do: 'override', reason: 'The catalogue is down' }).look({ bought: 'ordered' });
    expect(report(a.p!).parts[0].warnings).toMatchObject([{ title: 'ORDERED BEFORE ALL CHECKS WERE DONE' }]);
    expect(report(a.p!).summary.unconfirmedOrders).toBe(0);
    // Allowed without it, and the «yes» came in time.
    const b = new Play({ name: 'WATER PUMP' }).does({ do: 'override', reason: 'Customer waits' }).says({ do: 'confirm' }).look({ bought: 'ordered' });
    const w = report(b.p!).parts[0].warnings;
    expect(w).toHaveLength(1);
    expect([w[0].title, w[0].lines[1]]).toEqual(['ORDER ALLOWED BEFORE ALL CHECKS WERE DONE', 'They were done before the order (10/01/2027 10:04).']);
    // Allowed and never ordered.
    const c = new Play({ name: 'WATER PUMP' }).does({ do: 'override', reason: 'Customer waits' });
    expect(report(c.p!).parts[0].warnings[0].title).toBe('ORDER ALLOWED WITHOUT MECHANIC CONFIRMATION');
  });

  it('no price, cost, loss or seller, whatever a note says', () => {
    const g = ready().look({ bought: 'ordered', shop: { id: 's1', name: 'Invented Parts Shop' } });
    g.does({ do: 'receive', partPn: REAR, note: 'invented parts shop asked 1,250.50 AED, then dhs 900, price 850' }).says({ do: 'gotcheck', ok: false, code: 'other_part', note: 'hole 45 mm, not 43' } as never);
    g.does({ do: 'dispute', note: 'Paid $77 and 60 дирхам' }).does({ do: 'disputeClose', causes: ['C'], note: 'Other Shop will change it', lossFils: 12345, minutes: 77 });
    const r = buildPartsReport([g.p!], JOB, { now: NOW, names: ['Other Shop'] });
    const text = said(r);
    for (const no of ['Invented Parts', 'invented parts', 'Other Shop', '1,250', '900,', '850', '$77', '60 ', '12345', '123.45', 'loss']) expect(text, no).not.toContain(no);
    expect(text).toContain('[supplier not shown] asked [amount not shown], then [amount not shown], price [amount not shown]');
    // A size is not a price, a part's number stays whole.
    expect(text).toContain('hole 45 mm, not 43');
    expect(text).toContain(REAR);
    expect(r.parts[0].buys[0].order).not.toHaveProperty('supplier');
    expect(buildPartsReport([g.p!], JOB, { suppliers: true }).parts[0].buys[0].order!.supplier).toBe('Invented Parts Shop');
  });

  it('a seller called as a mechanic or a make does not take their names off the paper', () => {
    const g = new Play({ name: 'TOYOTA OIL FILTER' }).says({ do: 'correct', qty: 2, note: 'as Toyota said' } as never);
    const r = buildPartsReport([g.p!], JOB, { names: ['Ahmed', 'TOYOTA'] });
    expect(r.parts[0]).toMatchObject({ name: 'TOYOTA OIL FILTER', request: { text: 'TOYOTA OIL FILTER' }, confirmed: { who: 'Ahmed', name: 'TOYOTA OIL FILTER' } });
    expect(r.parts[0].changes[1].why).toBe('as [supplier not shown] said');
    expect(r.log.filter((x) => x.role === 'Mechanic').every((x) => x.who === 'Ahmed')).toBe(true);
  });

  it('a dispute: the records side by side, the causes with their events, the manager’s own word apart', () => {
    const g = ready().look({ bought: 'ordered' });
    g.does({ do: 'receive', boxPn: FRONT, partPn: REAR, media: ['box_1', 'part_1'], kinds: { box_1: 'box', part_1: 'part' } }).says({ do: 'gotcheck', ok: false, code: 'box_differs' } as never);
    const open = report(g.p!);
    const d = open.parts[0].dispute!;
    expect(d.rows.map((x) => [x.label, x.name, x.pn, x.differs])).toEqual([
      ['Requested', 'FRONT MAIN SEAL', FRONT, []],
      ['Confirmed', 'FRONT MAIN SEAL', FRONT, []],
      ['Ordered', 'FRONT MAIN SEAL', FRONT, []],
      ['Received', NOT_RECORDED, `Box: ${FRONT} Part: ${REAR}`, [`${FRONT} → ${REAR}`]],
      ['Asked now', 'FRONT MAIN SEAL', FRONT, []],
    ]);
    expect(d.rows[3].photos).toEqual([1, 2]);
    const n = (t: string) => g.p!.events.find((e) => e.t === t)!.n;
    expect(d.causes).toEqual([{ cause: 'H', text: 'The box and the part inside it differ', between: `${FRONT} → ${REAR}`, events: [n('ordered'), n('received'), n('gotcheck')] }]);
    expect([d.missing, d.settled, open.summary.disputed]).toEqual([[], undefined, 1]);
    g.does({ do: 'dispute', note: 'Who pays' }).does({ do: 'disputeClose', causes: ['H'], note: 'The shop changes it' });
    const closed = report(g.p!);
    expect(closed.parts[0].dispute).toMatchObject({ opened: { note: 'Who pays', who: 'Rashid' }, settled: { causes: ['The box and the part inside it differ'], note: 'The shop changes it' } });
    expect(closed.summary).toMatchObject({ disputed: 0, settled: 1 });
    // Nothing is out of step: nothing to compare.
    expect(report(ready().p!).parts[0].dispute).toBeUndefined();
  });

  it('a part from before: no story is made up for it', () => {
    const r = report(new Play({ name: 'ALTERNATOR BELT', bought: 'received' }, true).p!);
    const p = r.parts[0];
    expect([p.state.text, p.confirmed, p.warnings, p.dispute]).toEqual([LEGACY, undefined, [], undefined]);
    expect(p.request).toMatchObject({ who: NOT_RECORDED, at: 'before 10/01/2027 10:01', legacy: true });
    expect(p.buys[0]).toMatchObject({ order: { mark: { who: NOT_RECORDED } }, got: { boxPn: NOT_RECORDED, mark: { who: NOT_RECORDED } }, check: { text: 'Not checked by the mechanic' } });
    expect(r.summary).toMatchObject({ parts: 1, confirmed: 0, waiting: 0, legacy: 1, unconfirmedOrders: 0 });
  });

  it('words in another language stay as they were said, with the English beside', () => {
    const g = new Play({}).add({ name: 'brake pads', spots: ['FRONT'], voice: 'voice_1', text: 'आगे के ब्रेक पैड', lang: 'hi', english: 'front brake pads' });
    expect(report(g.p!).parts[0]).toMatchObject({ request: { text: 'आगे के ब्रेक पैड', english: 'front brake pads', lang: 'Hindi', voice: true, who: 'Ahmed' }, confirmed: { method: 'With the mechanic’s own voice request' }, photos: [] });
    // «BOTH BUSHES» says nothing of the side.
    expect(report(new Play({ name: 'CONTROL ARM LEFT WITH BOTH BUSHES' }).p!).parts[0].now.place).toBe('LEFT');
  });

  it('a long story: every event in the log once, each purchase by itself, one log for several parts', () => {
    const g = new Play({ name: 'FRONT MAIN SEAL', pn: FRONT }).says({ do: 'confirm' });
    for (let i = 0; i < 4; i += 1) {
      g.says({ do: 'correct', spots: [i % 2 ? 'FRONT' : 'REAR'], note: `time ${i + 1}` } as never).look({ name: i % 2 ? 'FRONT MAIN SEAL' : 'REAR MAIN SEAL', pn: i % 2 ? FRONT : REAR });
      g.does({ do: 'order' }).does({ do: 'receive', partPn: REAR }).says({ do: 'gotcheck', ok: false, code: 'other_part' } as never).does({ do: 'return', reason: 'Wrong part' });
    }
    expect(g.p!.events.length).toBeGreaterThanOrEqual(30);
    const parts = together(g, overridden(), new Play({ name: 'ALTERNATOR BELT' }, true));
    const r = report(...parts);
    const all = parts.flatMap((p) => p.events);
    expect(r.log.map((x) => x.n)).toEqual(all.map((_, i) => i + 1));
    expect([...new Set(r.log.map((x) => x.part))]).toEqual([1, 2, 3]);
    expect(r.source).toBe(`Source: ${PRODUCT.name} append-only event log, events 1–${all.length}`);
    const p = r.parts[0];
    expect(p.buys.map((b) => [b.title, b.order!.pn, b.got!.partPn, b.check!.tone, b.returned!.why])).toEqual([
      ['Purchase 1 of 4', REAR, REAR, 'bad', 'Wrong part'],
      ['Purchase 2 of 4', FRONT, REAR, 'bad', 'Wrong part'],
      ['Purchase 3 of 4', REAR, REAR, 'bad', 'Wrong part'],
      ['Purchase 4 of 4', FRONT, REAR, 'bad', 'Wrong part'],
    ]);
    expect([p.ver, p.confirmed!.ver, p.earlier.map((c) => c.ver)]).toEqual([5, 5, [1, 2, 3, 4]]);
    // Each part is counted once.
    const s = r.summary;
    expect(s.confirmed + s.waiting + s.rejected + s.legacy + s.off).toBe(s.parts);
    expect(r.summaryLine).toBe('3 parts · 1 confirmed · 1 waiting · 0 disputed · 1 ordered without mechanic confirmation · 1 with no confirmation record');
  });

  it('an order taken back, a «no», a part off the job, a device with no person', () => {
    const g = ready().look({ bought: 'ordered' }).look({ bought: 'none' });
    expect(report(g.p!).parts[0].buys).toMatchObject([{ off: true }]);
    g.says({ do: 'reject', code: 'not_needed', reason: 'The seal is dry' } as never);
    expect(report(g.p!)).toMatchObject({ summary: { rejected: 1, confirmed: 0 }, parts: [{ state: { text: 'REJECTED BY THE MECHANIC' }, confirmed: { current: false } }] });
    expect(report(g.p!).parts[0].changes.pop()).toMatchObject({ label: 'Version 1, rejected', why: 'Not needed: The seal is dry' });
    g.look({ gone: 'removed' });
    expect(report(g.p!)).toMatchObject({ summary: { off: 1, rejected: 0 }, parts: [{ stage: 'Removed from the job' }] });
    const h = new Play({ name: 'WATER PUMP' }).does({ do: 'ask' }, { ...BOSS, name: '', role: undefined });
    expect(report(h.p!).log.pop()).toMatchObject({ who: NOT_RECORDED, role: NOT_RECORDED, change: 'To Not recorded' });
    expect(buildPartsReport([], { number: 1 }, { now: NOW })).toMatchObject({ job: { car: NOT_RECORDED, vin: NOT_RECORDED }, parts: [], log: [] });
  });
});
