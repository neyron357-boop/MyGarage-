import { db } from '../db/db';
import type { ExpenseCategory, JobTemplate, Settings } from '../domain/types';
import { AppError } from './errors';
import { NEW_GARAGE } from './newGarage';
import { syncConfig, syncState } from './sync/config';

/**
 * A new garage's settings: no name, tax number, logo or Arabic name of anyone's — the garage types its own (the first step,
 * features/start/GarageStep.tsx, then Settings). Until it does, its papers leave those places empty.
 */
export const DEFAULT_SETTINGS: Settings = {
  id: 'main',
  ...NEW_GARAGE,
  docFooterAr: 'نشكركم على ثقتكم بنا. تطبق الشروط والأحكام القياسية.',
  bankDetails: '',
  googleMapsUrl: '',
  vatRateBp: 500,
  pricesIncludeVat: false,
  defaultMarkupBp: 3000,
  laborRateFils: 15000,
  defaultNoCallLimitFils: 20000,
  prepaymentThresholdFils: 30000,
  estimateValidityDays: 7,
  freeStorageDays: 3,
  storageFeePerDayFils: 5000,
  diagnosticsFeeFils: 15000,
  warrantyLaborMonths: 3,
  warrantyLaborKm: 5000,
  boardWarnHours: 2,
  boardAlertHours: 24,
  intakeTerms: {
    ru:
      'Клиент подтверждает, что состояние автомобиля, указанное в акте и на фотографиях, соответствует действительности на момент приёмки. ' +
      'Мастерская не отвечает за повреждения и неисправности, зафиксированные в акте. ' +
      'Работы сверх согласованных выполняются только с согласия клиента. ' +
      'Мастерская не отвечает за ценные вещи, оставленные в автомобиле.',
    en:
      'The customer confirms that the condition of the vehicle recorded in this act and in the photos is accurate at the time of drop-off. ' +
      'The workshop is not responsible for damage and faults recorded in this act. ' +
      'Work beyond what was approved is done only with the customer’s consent. ' +
      'The workshop is not responsible for valuables left in the vehicle.',
  },
  warrantyText: {
    ru:
      'Гарантия на выполненные работы — {months} мес. или {km} км (что наступит раньше). На запчасти — по условиям производителя/поставщика. ' +
      'На запчасти, предоставленные клиентом, гарантия не распространяется.',
    en:
      'Workmanship warranty: {months} months or {km} km, whichever comes first. Parts are covered by the manufacturer/supplier warranty. ' +
      'Parts supplied by the customer are not covered.',
  },
  docFooter: { ru: 'Спасибо, что выбрали нас! Действуют стандартные условия.', en: 'Thank you for your business. Standard terms apply.' },
  setupDone: false,
};

export async function getSettings(): Promise<Settings> {
  const s = await db.settings.get('main');
  return { ...DEFAULT_SETTINGS, ...(s ?? {}) };
}

export async function saveSettings(patch: Partial<Settings>): Promise<void> {
  const kept = await db.settings.get('main');
  // The garage's settings not here yet (v1.133.1): the app's own written now would go to the server over them.
  if (syncConfig() && (!kept || syncState().refill)) throw new AppError('err.dataComing');
  await db.settings.put({ ...DEFAULT_SETTINGS, ...(kept ?? {}), ...patch, id: 'main' });
}

/** Save a job template (its lines' names and quantities: no prices to review since v1.69, PC audit Р2). */
export async function saveTemplate(t: JobTemplate): Promise<void> {
  if (!t.titleRu.trim() && !t.titleEn.trim()) throw new AppError('err.titleRequired');
  await db.jobTemplates.put({ ...t, titleRu: t.titleRu.trim(), titleEn: t.titleEn.trim() });
}

export async function saveCategory(c: ExpenseCategory): Promise<void> {
  if (!c.nameRu.trim() && !c.nameEn.trim()) throw new AppError('err.nameRequired');
  await db.expenseCategories.put({ ...c, nameRu: c.nameRu.trim(), nameEn: c.nameEn.trim() });
}
