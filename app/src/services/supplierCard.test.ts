import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { cardFill } from '../domain/supplierCard';
import type { Supplier } from '../domain/types';
import { setAiTransport } from './ai';
import { pendingAiTrust } from './aiTrust';
import { ensureSeed } from './seed';
import { addCardSupplier, forgetCardSupplier, readSupplierCard } from './supplierCard';

// Made-up cards: no real supplier, number or TRN here.
const photo = (n: number) => new File([new Uint8Array(4000).fill(n)], `card-${n}.jpg`, { type: 'image/jpeg' });
const answer = {
  isCard: true,
  name: 'DESERT ROSE AUTO PARTS',
  phones: [
    { number: '04 321 0000', label: 'tel' },
    { number: '050 111 2233', label: 'whatsapp' },
  ],
  email: 'sales@example-parts.ae',
  makes: ['Kia', 'Hyundai'],
  condition: 'new',
  confidence: 0.9,
};

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
});
afterEach(() => setAiTransport(undefined));

describe('v1.74: a supplier off its business card', () => {
  it('both sides go to the garage’s AI in one question, the front first; the same photos are asked once', async () => {
    const asked: { path: string; body: { images: { type: string; data: string }[] } }[] = [];
    setAiTransport(async (path, body) => {
      asked.push({ path, body: body as (typeof asked)[number]['body'] });
      return answer;
    });
    const front = photo(1);
    const back = photo(2);
    const r = await readSupplierCard([front, back]);
    expect(r.by).toBe('ai');
    expect(r.read?.name).toBe('DESERT ROSE AUTO PARTS');
    expect(r.read?.phones).toEqual(['+971501112233', '+97143210000']);
    expect(asked).toHaveLength(1);
    expect(asked[0].path).toBe('card');
    expect(asked[0].body.images).toHaveLength(2);
    expect(atob(asked[0].body.images[0].data).charCodeAt(0)).toBe(1);
    expect(atob(asked[0].body.images[1].data).charCodeAt(0)).toBe(2);
    await readSupplierCard([front, back]);
    expect(asked).toHaveLength(1);
  });

  it('the AI not sure, not a card or not answering — nothing taken from it (the phone reads the card, as before)', async () => {
    setAiTransport(async () => ({ ...answer, confidence: 0.2 }));
    expect((await readSupplierCard([photo(3)])).by).toBe('phone');
    setAiTransport(async () => {
      throw new Error('ai off');
    });
    expect((await readSupplierCard([photo(4)])).by).toBe('phone');
  });

  it('made at once with the card’s photos; «Отменить» takes it and its photos away — counted as the AI’s work taken and undone', async () => {
    setAiTransport(async () => answer);
    const sides = [photo(5), photo(6)];
    const { read } = await readSupplierCard(sides);
    const { next } = cardFill<Partial<Supplier>>({}, read!);
    const s = await addCardSupplier({ ...next, name: next.name! }, sides, 'ai');
    expect(s.phone).toBe('+971501112233');
    expect(s.phones).toEqual(['+97143210000']);
    expect(s.makes).toEqual(['Kia', 'Hyundai']);
    expect(s.notes).toBe('sales@example-parts.ae');
    expect(s.cardMediaIds).toHaveLength(2);
    expect(await db.media.where('ownerId').equals(s.id).count()).toBe(2);
    await forgetCardSupplier(s.id, 'ai');
    expect(await db.suppliers.get(s.id)).toBeUndefined();
    expect(await db.media.where('ownerId').equals(s.id).count()).toBe(0);
    const counts = Object.values(pendingAiTrust()).map((d) => d.card);
    expect(counts.some((c) => (c?.taken ?? 0) >= 1 && (c?.undone ?? 0) >= 1)).toBe(true);
  });

  it('«Отменить» of one a line already holds — only taken off the lists', async () => {
    const s = await addCardSupplier({ name: 'Example Parts' }, [], 'phone');
    await db.items.add({ id: uid(), orderId: 'o1', kind: 'part', name: 'FILTER', qty: 1, unitPriceFils: 0, vatBp: 500, approvalState: 'draft', position: 0, supplierId: s.id, createdAt: '' } as never);
    await forgetCardSupplier(s.id, 'phone');
    expect((await db.suppliers.get(s.id))?.archivedAt).toBeTruthy();
  });
});
