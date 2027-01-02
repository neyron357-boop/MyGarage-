import type { Settings } from './domain/types';

/*
 * For checks only: a garage of nobody's (services/newGarage.ts says who starts with it) and a category of the owner's money, which a test
 * that asks whose money it was adds itself.
 */
/** A crossed box, 48 × 24. */
const LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAYCAAAAACZliEAAAAAVElEQVR42tXTSwoAIAhFURfW/rdVUBB9nvrESTk/XAcqNTjyKCjkZEBHzjIHGJ0QqE4GATODgZFRgZYxAM7YAGQ8cGUIsGcosGZYMDO54wuCz3+6ASh6vUAot44xAAAAAElFTkSuQmCC';

export const TEST_GARAGE = {
  name: 'TEST AUTO SERVICE LLC',
  nameAr: 'خدمة سيارات تجريبية',
  address: 'INDUSTRIAL AREA 1, Dubai Uae',
  addressAr: 'المنطقة الصناعية, دبي',
  phone: '+971500000000',
  email: 'hello@example.com',
  trn: '100000000000003',
  logoDataUrl: LOGO,
} satisfies Partial<Settings>;

/** «Oscar» — the garage's own income category, the owner's money. */
export async function addOwnerCategory(): Promise<void> {
  const { db, uid } = await import('./db/db');
  await db.incomeCategories.add({ id: uid(), code: 'c_oscar', nameRu: 'Oscar', nameEn: 'Oscar', position: 3, active: true });
}
