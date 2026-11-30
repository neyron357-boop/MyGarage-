import { describe, expect, it } from 'vitest';
import { customerMessage } from './today';
import { simpleMessage } from './messages';

const ctx = {
  customer: { name: 'Ahmed', type: 'individual' },
  vehicle: { make: 'Toyota', model: 'Camry', plate: { emirate: 'DXB', code: 'Q', number: '12345' } },
  order: { number: 400 },
  garageName: 'RUKN ZAMZAM GARAGE LLC',
} as never;

describe('the service reminder from «Сегодня» (v1.19)', () => {
  it('says when each service was last done here, asks to check, offers no booking', () => {
    const task = { kind: 'service' as const, at: '2026-12-01T08:00:00.000Z', dues: [{ vehicleId: 'v', key: 'oil' as const, dueAt: '2026-12-05T00:00:00.000Z', lastAt: '2026-06-14T08:00:00.000Z', lastKm: 85000 }] };
    const msg = customerMessage(task, 'en', undefined, []);
    const text = simpleMessage(msg.tpl, ctx, 'en', msg.vars);
    expect(text).toMatch(/Engine oil & filter — last done with us 14\/06\/2026, 85,000 km/);
    expect(text).toMatch(/It may be due — please check: the oil change sticker/);
    expect(text).not.toMatch(/book|convenient|Time for a service/i);
  });

  it('the older reminder (by the job) says the day of the oil change', () => {
    const msg = customerMessage({ kind: 'service', at: '2026-12-01T08:00:00.000Z', lastAt: '2026-06-14T08:00:00.000Z' }, 'ru', undefined, []);
    const text = simpleMessage(msg.tpl, ctx, 'ru', msg.vars);
    expect(text).toMatch(/последний раз масло меняли у нас 14\/06\/2026/);
    expect(text).toMatch(/проверьте, пожалуйста, наклейку о замене масла/);
    expect(text).not.toMatch(/запишем|Пора на ТО/);
  });
});
