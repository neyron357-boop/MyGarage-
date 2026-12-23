import { describe, expect, it } from 'vitest';
import type { Employee, JobNote } from '../domain/types';
import type { OrderBundle } from './orders';
import { mechanicTask } from './mechanicTask';

const note = (x: Partial<JobNote>): JobNote => ({ id: Math.random().toString(36), orderId: 'o', kind: 'text', createdAt: '2026-12-01T08:00:00.000Z', ...x });
const bundle = (notes: JobNote[]): OrderBundle =>
  ({
    order: { id: 'o', number: 901, complaint: 'Noise', mechanicIds: ['m'] },
    vehicle: { make: 'Toyota', model: 'Hiace', year: 2020, plate: { emirate: 'DXB', code: 'K', number: '11111' } },
    items: [
      { id: 'a', kind: 'part', titleEn: 'BRAKE PADS', qty: 1, approvalState: 'approved', done: false, mediaIds: ['part-photo'] },
      { id: 'b', kind: 'part', titleEn: 'BRAKE DISC', qty: 2, approvalState: 'pending', done: false },
    ],
    notes,
  }) as unknown as OrderBundle;
const staff = [{ id: 'm', name: 'Mech' }] as unknown as Employee[];

describe('the task for a mechanic (v1.110, the calm-decisions audit, E13)', () => {
  it('a supplier’s answer with his prices, copied into the job’s notes, is not in it', () => {
    const { text } = mechanicTask(
      bundle([
        note({ text: 'Check the wheel bearing too' }),
        note({ text: '1. Brake pads 135 + vat', said: { by: 'supplier', who: 'Parts Shop', msg: 'x' } }),
      ]),
      staff,
    );
    expect(text).toContain('Check the wheel bearing too');
    expect(text).not.toContain('135');
  });

  it('the customer’s chat as the AI wrote it, his rating, the talk recorded — not his either; the mechanics’ own talk is', () => {
    const { text, photos } = mechanicTask(
      bundle([
        note({ text: 'Customer agreed to pay 500 on Friday', ai: { from: 'client', span: '10:02' } }),
        note({ text: 'Too expensive', rating: { stars: 2 } }),
        note({ text: 'The left link is loose', ai: { from: 'work', span: '11:00' } }),
        note({ kind: 'photo', mediaId: 'own' }),
        note({ kind: 'photo', mediaId: 'from-group', ai: { from: 'work', span: '11:00' } }),
        note({ kind: 'photo', mediaId: 'from-customer', ai: { from: 'client', span: '10:02' } }),
      ]),
      staff,
    );
    expect(text).toContain('The left link is loose');
    expect(text).not.toContain('500');
    expect(text).not.toContain('Too expensive');
    expect(photos).toEqual(['part-photo', 'own', 'from-group']);
  });

  it('only what the customer agreed to', () => {
    const { text } = mechanicTask(bundle([]), staff);
    expect(text).toContain('1. BRAKE PADS');
    expect(text).not.toContain('BRAKE DISC');
    expect(text).not.toContain('Notes:');
  });
});
