import { describe, expect, it } from 'vitest';
import { copyOfApp, groupWorthNoting, ownReport } from './workTalk';
import { clientText, queueText, workText } from './waAuto';
import { tFor } from '../i18n';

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

describe('v1.140 (№34): what the app writes itself, in both languages', () => {
  const car = { make: 'Toyota', model: 'Camry', year: 2019 };
  it('the reports as they are made now — a changed wording is seen here', () => {
    for (const lang of ['ru', 'en'] as const) {
      for (const trigger of ['checkin', 'agreed', 'added', 'done', 'manual'] as const) expect(copyOfApp(workText({ car, number: 412, lines: [{ title: 'BRAKE PADS' }], mechanics: [], trigger }, lang, { complaint: true, lines: true, mechanics: true }))).toBe(true);
      expect(copyOfApp(queueText([{ car, number: 412 }], lang))).toBe(true);
      expect(copyOfApp(clientText({ car, number: 412, day: '2026-12-20', lines: [] }, lang, { driver: true, mileage: true, lines: true, complaint: true }))).toBe(true);
    }
  });
  it('the letters to a customer', () => {
    const vars = { name: 'Ahmed', car: 'Toyota Camry', plate: 'Dubai A 12345', number: 412, garage: 'Test Garage', amount: '150.00 AED', invoice: 'INV-1', date: '20/12/2026', time: '10:00' };
    for (const lang of ['ru', 'en'] as const)
      for (const k of ['estimateHeader', 'updatedHeader', 'quoteReminder', 'invoice', 'documents', 'paymentReminder', 'debtReminder', 'debtReminderText', 'statement', 'statementPaid', 'statementText', 'statementPaidText', 'invoiceText', 'documentsText', 'carReady', 'carReceived', 'booked', 'prepayment', 'quoteOptionsHeader', 'verbalHeader', 'reportHeader', 'reportWorking'] as const)
        expect([lang, k, copyOfApp(String(tFor(lang)(`msg.${k}`, vars)))]).toEqual([lang, k, true]);
  });
  it('v1.170: a reminder and a statement to a customer with no name', () => {
    for (const lang of ['ru', 'en'] as const)
      for (const k of ['debtReminder', 'debtReminderText', 'statementText', 'statementPaidText'] as const) {
        const text = String(tFor(lang)(`msg.${k}`, { name: '', amount: '150.00 AED' })).replace(/^, /, '');
        for (const t of [text, text[0].toUpperCase() + text.slice(1)]) expect([t, copyOfApp(t)]).toEqual([t, true]);
      }
  });
  it('a person’s own words are not', () => {
    for (const t of ['Job is ready', 'Job 412 ready, come', 'Ahmed, your car is ready', 'Смету по заказу 412 согласовали', 'Клиент просит смету', 'Заказ готов, забирайте', 'Bring the invoice please', 'Statement sent?', '']) expect([t, copyOfApp(t)]).toEqual([t, false]);
  });
});
