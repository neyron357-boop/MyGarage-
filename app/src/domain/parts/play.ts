import { decideAdd, decideLine, decideManager, decideMechanic, applyEvent, type Draft, type LineSeen, type ManagerDo, type MechanicDo } from './state';
import { specMark } from './spec';
import type { PartCar, PartEvent, PartState, PartWho } from './types';

/* A part played through its life with no server: for the tests only. Invented people, cars and numbers. */
export const AHMED: PartWho = { kind: 'mechanic', id: 'm1', name: 'Ahmed', role: 'Mechanic' };
export const BOSS: PartWho = { kind: 'manager', id: 'b1', name: 'Rashid', role: 'Manager' };
export const CAR: PartCar = { id: 'v1', vin: 'TESTVIN0000000001', plate: 'DXB K 10203', make: 'Hyundai', model: 'Sonata', year: 2016 };

export class Play {
  p: PartState | undefined;
  private n = 0;
  private ms = Date.parse('2027-01-10T06:00:00Z');
  line: LineSeen;
  constructor(line: Partial<LineSeen> & { name?: string }, legacy = false) {
    const { name, ...rest } = line;
    this.line = { names: [name ?? 'MAIN SEAL'], qty: 1, car: CAR, legacy, ...rest };
    this.look();
  }
  take(drafts: Draft[], who: PartWho): this {
    this.ms += 60_000;
    for (const x of drafts) {
      this.n += 1;
      const e: PartEvent = { id: `e${this.n}`, n: this.n, at: new Date(this.ms).toISOString(), part: 'p1', job: 'o1', ver: x.ver, t: x.t, who, d: x.d };
      this.p = applyEvent(this.p, e);
    }
    return this;
  }
  look(change: Partial<LineSeen> & { name?: string } = {}): this {
    const { name, ...rest } = change;
    this.line = { ...this.line, ...(name ? { names: [name] } : {}), ...rest };
    return this.take(decideLine(this.p, this.line, BOSS), BOSS);
  }
  get mark() {
    return specMark(this.p!.spec);
  }
  says(c: Omit<MechanicDo, 'ver' | 'mark'> & Partial<{ ver: number; mark: string }>, who = AHMED): this {
    return this.take(decideMechanic(this.p, { ver: this.p!.ver, mark: this.mark, ...c } as MechanicDo, who), who);
  }
  does(c: ManagerDo, who = BOSS): this {
    return this.take(decideManager(this.p, c, who), who);
  }
  add(c: Parameters<typeof decideAdd>[0], who = AHMED): this {
    this.p = undefined;
    this.n = 0;
    return this.take(decideAdd(c, CAR, who, { part: 'p1', job: 'o1' }), who);
  }
}
