import { describe, expect, it } from 'vitest';
import { en } from '../i18n/en';
import { ru } from '../i18n/ru';
import { OP_LABEL } from '../features/whatsapp/waOps';
import { WA_AUTO, waAutoOf } from './waAuto';
import { goesSelf, isNight, mayGoSelf, modeOf, opOfKey, pausedCopy, ruleOf, selfAt, SELF_OPS, selfWaits, waSelfOf, withMode } from './waSelf';

const BOSS = { chat: '971500000009@c.us', name: 'Boss' };
const WORK = { chat: '120363000000000001@g.us', name: 'Garage team' };
const at = (day: string, time: string) => Date.parse(`${day}T${time}:00+04:00`);

describe('what goes by itself (v1.122)', () => {
  it('nothing, until it is picked: every operation as it was — a look first', () => {
    const s = waAutoOf({ boss: { to: BOSS }, work: { to: WORK } });
    expect(SELF_OPS.filter((o) => goesSelf(s, o))).toEqual([]);
    expect(modeOf(s, 'boss.expense')).toBe('ask');
    expect(modeOf(s, 'work.checkin')).toBe('off');
    expect(WA_AUTO.self).toEqual({ paused: false, ops: {}, from: 1320, to: 480, clients: { from: 600, to: 1200, max: 10 } });
  });

  it('one picked — that one alone; paused — none, what was picked is kept; no chat — none', () => {
    const x = withMode(waAutoOf({ boss: { to: BOSS } }), 'boss.expense', 'self');
    const s = waAutoOf({ boss: { to: BOSS, ...x.section }, self: x.self });
    expect(SELF_OPS.filter((o) => goesSelf(s, o))).toEqual(['boss.expense']);
    const paused = waAutoOf({ boss: { to: BOSS, ...x.section }, self: { ...x.self, paused: true } });
    expect(goesSelf(paused, 'boss.expense')).toBe(false);
    expect(modeOf(paused, 'boss.expense')).toBe('self');
    expect(goesSelf(waAutoOf({ boss: x.section, self: x.self }), 'boss.expense')).toBe(false);
  });

  it('a section off as a whole comes on with the operation picked, not with all that stood behind it', () => {
    const s = waAutoOf({ boss: { to: BOSS, on: false } });
    expect(modeOf(s, 'boss.payment')).toBe('off');
    const x = withMode(s, 'boss.expense', 'self');
    const next = waAutoOf({ boss: { to: BOSS, ...x.section }, self: x.self });
    expect([modeOf(next, 'boss.expense'), modeOf(next, 'boss.payment'), modeOf(next, 'boss.daily')]).toEqual(['self', 'off', 'off']);
  });

  it('back to «Проверяю» — its wait is kept for the next time', () => {
    const s = waAutoOf({ boss: { to: BOSS }, self: { ops: { 'boss.expense': { on: true, wait: 15 } } } });
    const x = withMode(s, 'boss.expense', 'ask');
    const next = waAutoOf({ boss: { to: BOSS, ...x.section }, self: x.self });
    expect(modeOf(next, 'boss.expense')).toBe('ask');
    expect(ruleOf(next, 'boss.expense').wait).toBe(15);
  });

  it('money — never at once: «Отменить» stands for a while; the reports without a sum may', () => {
    expect(selfWaits('boss.expense')).not.toContain(0);
    expect(selfWaits('work.agreed')).toContain(0);
    expect(ruleOf(waAutoOf({ self: { ops: { 'boss.expense': { on: true, wait: 0 } } } }), 'boss.expense').wait).toBe(2);
    expect(ruleOf(waAutoOf({}), 'boss.daily').wait).toBe(0);
  });

  it('the garage’s money — only into a person’s chat of its own; to a group — no sum and no document', () => {
    const s = waAutoOf({ boss: { to: BOSS }, work: { to: WORK } });
    const x = { words: 'Expense · 480.00 AED', paper: true, groups: ['971500000003@c.us'] };
    expect(mayGoSelf(s, 'boss.expense', { ...x, chat: BOSS.chat })).toBe(true);
    expect(mayGoSelf(s, 'boss.expense', { ...x, chat: '120363000000000009@g.us' })).toBe(false);
    expect(mayGoSelf(s, 'boss.expense', { ...x, chat: '971500000003@c.us' })).toBe(false);
    expect(mayGoSelf(s, 'boss.expense', x)).toBe(false);
    const work = { chat: WORK.chat, words: 'Job #1 · Agreed\n1. BRAKE PADS', paper: false, groups: [] };
    expect(mayGoSelf(s, 'work.agreed', work)).toBe(true);
    expect(mayGoSelf(s, 'work.agreed', { ...work, words: 'Complaint: paid 500 AED before' })).toBe(false);
    expect(mayGoSelf(s, 'client.done', { ...work, paper: true })).toBe(false);
  });

  it('at night it waits for the morning; «И ночью» — goes; the quiet hours the same — none', () => {
    const q = { from: 22 * 60, to: 8 * 60 };
    const rule = { wait: 2, night: false };
    expect(selfAt(rule, q, at('2026-12-24', '15:00'))).toBe(at('2026-12-24', '15:02'));
    expect(selfAt(rule, q, at('2026-12-24', '21:59'))).toBe(at('2026-12-25', '08:00'));
    expect(selfAt(rule, q, at('2026-12-25', '03:10'))).toBe(at('2026-12-25', '08:00'));
    expect(selfAt(rule, q, at('2026-12-25', '07:59'))).toBe(at('2026-12-25', '08:01'));
    expect(selfAt({ wait: 2, night: true }, q, at('2026-12-24', '23:00'))).toBe(at('2026-12-24', '23:02'));
    expect(isNight({ from: 480, to: 480 }, at('2026-12-24', '03:00'))).toBe(false);
    expect([isNight({ from: 60, to: 360 }, at('2026-12-24', '03:00')), isNight({ from: 60, to: 360 }, at('2026-12-24', '23:00'))]).toEqual([true, false]);
  });

  it('kept badly — read safely; put back from a copy — paused', () => {
    expect(waSelfOf({ from: 'x' as never, to: 9999, ops: { 'boss.expense': { on: 'yes' as never, wait: -5, over: -1 }, nothing: { on: true } } as never })).toEqual({ paused: false, from: 1320, to: 0, clients: { from: 600, to: 1200, max: 10 }, ops: { 'boss.expense': { on: false, wait: 2 } } });
    expect(waSelfOf(null)).toEqual(WA_AUTO.self);
    expect(pausedCopy({ ops: { 'boss.expense': { on: true } } })).toMatchObject({ paused: true });
    expect(pausedCopy({ ops: { 'boss.expense': { on: false } } })).not.toHaveProperty('paused');
    expect(pausedCopy(undefined)).toBeUndefined();
  });

  it('an operation is known by its message’s key; an order, a request, one sent by hand — none', () => {
    expect(['boss:expense:a', 'boss:expense:a:b:c', 'work:added:o:1', 'work:done:o', 'client:done:o', 'wash:o', 'boss:daily:2026-12-24'].map(opOfKey)).toEqual(['boss.expense', 'boss.expense', 'work.agreed', 'work.done', 'client.done', 'wash.on', 'boss.daily']);
    expect(['buy:o:s', 'ask:o:s', 'work:manual:o:x', 'client:hand:o:x', 'today:x', 'debt:x', 'buyok:x'].map(opOfKey)).toEqual(Array(7).fill(undefined));
  });

  it('every operation is named in both languages', () => {
    const word = (dict: unknown, key: string) => key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], dict);
    for (const o of SELF_OPS) for (const d of [ru, en]) expect(typeof word(d, OP_LABEL[o]), o).toBe('string');
  });
});
