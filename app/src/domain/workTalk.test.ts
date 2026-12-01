import { describe, expect, it } from 'vitest';
import { groupWorthNoting, ownReport } from './workTalk';

const m = (text: string, me = false, type = 'chat') => ({ text, me, type });

describe('the work group worth the AI’s look (v1.19.9)', () => {
  it('the app’s own reports are not', () => {
    expect(ownReport(m('*Toyota Camry 2019* · Dubai A 12345\nJob #412 · Car in\nComplaint: noise', true))).toBe(true);
    expect(ownReport(m('*Kia Rio* · Dubai B 1\nЗаказ #400 · Готово', true))).toBe(true);
    expect(ownReport(m('Job #412 · Car in', false))).toBe(false);
  });
  it('«ok», 👍 and reports alone — no question; a word of substance, a number, a voice, a photo — a question', () => {
    expect(groupWorthNoting([m('ok'), m('👍'), m('*Toyota Camry* · Dubai A 1\nJob #412 · Agreed — to do\n\nTo do:\n• BRAKE PADS', true, 'image')])).toBe(false);
    expect(groupWorthNoting([m('ok'), m('front pads finished, rear needs discs')])).toBe(true);
    expect(groupWorthNoting([m('', false, 'ptt')])).toBe(true);
    expect(groupWorthNoting([m('350')])).toBe(true);
  });
});
