import { IconBuildingBank, IconCalendarEvent, IconCar, IconCash, IconChecklist, IconId, IconMessageQuestion, IconTool, IconCircleCheck, IconDroplet, IconFileInvoice, IconFileText, IconReceipt, IconReportAnalytics, type Icon } from '@tabler/icons-react';
import type { Customer, Lang, Order, Vehicle } from '../../domain/types';
import { bossText, clientText, washText, workText, type CarFace, type WaAuto } from '../../domain/waAuto';
import { formatDate, shiftDay } from '../../domain/dates';
import { isRemind, type SelfOp } from '../../domain/waSelf';
import { simpleMessage } from '../../services/messages';
import { serviceChecks, serviceSaid } from '../../services/regularService';

/** Each operation's name and sign in the settings, the queue and the review (v1.122). */
export const OP_LABEL: Record<SelfOp, string> = {
  'boss.expense': 'wa.auto.expense',
  'boss.payment': 'wa.auto.payment',
  'boss.income': 'wa.auto.income',
  'boss.invoice': 'wa.auto.invoice',
  'boss.estimate': 'wa.auto.estimate',
  'boss.daily': 'wa.auto.daily',
  'work.checkin': 'wa.auto.onCheckin',
  'work.agreed': 'wa.auto.onAgreed',
  'work.done': 'wa.auto.onDone',
  'client.done': 'wa.auto.clientDone',
  'wash.on': 'wa.auto.washOne',
  'remind.booking': 'wa.auto.remind.booking',
  'remind.service': 'wa.auto.remind.service',
  'remind.mulkiya': 'wa.auto.remind.mulkiya',
  'remind.follow': 'wa.auto.remind.follow',
};
export const OP_META: Record<SelfOp, { icon: Icon; color: string }> = {
  'boss.expense': { icon: IconReceipt, color: 'orange' },
  'boss.payment': { icon: IconCash, color: 'teal' },
  'boss.income': { icon: IconBuildingBank, color: 'teal' },
  'boss.invoice': { icon: IconFileInvoice, color: 'cobalt' },
  'boss.estimate': { icon: IconFileText, color: 'cobalt' },
  'boss.daily': { icon: IconReportAnalytics, color: 'cobalt' },
  'work.checkin': { icon: IconCar, color: 'cobalt' },
  'work.agreed': { icon: IconChecklist, color: 'green' },
  'work.done': { icon: IconCircleCheck, color: 'green' },
  'client.done': { icon: IconCircleCheck, color: 'green' },
  'wash.on': { icon: IconDroplet, color: 'cobalt' },
  'remind.booking': { icon: IconCalendarEvent, color: 'cobalt' },
  'remind.service': { icon: IconTool, color: 'orange' },
  'remind.mulkiya': { icon: IconId, color: 'teal' },
  'remind.follow': { icon: IconMessageQuestion, color: 'green' },
};

/** A customer's reminder of a made-up car: the very words that go, the garage's own name and review link in them. */
function remindSample(op: SelfOp, lang: Lang, garage: { name?: string; googleMapsUrl?: string }, today: string): string {
  const ctx = {
    customer: { name: lang === 'ru' ? 'Клиент' : 'Customer' } as Customer,
    vehicle: { make: 'Toyota', model: 'Camry', plate: { emirate: 'DXB', code: 'K', number: '12345' } } as Vehicle,
    order: { number: 1 } as Order,
    garageName: garage.name ?? '',
  };
  const ago = shiftDay(today, -180);
  if (op === 'remind.booking') return simpleMessage('bookedTomorrow', ctx, lang, { time: '10:00' });
  if (op === 'remind.service') return simpleMessage('serviceDueList', ctx, lang, { services: serviceSaid({ key: 'oil', lastAt: `${ago}T08:00:00.000Z` }, lang), checks: serviceChecks(['oil'], lang) });
  if (op === 'remind.mulkiya') return simpleMessage('mulkiyaDue', ctx, lang, { date: formatDate(shiftDay(today, 14)) });
  return garage.googleMapsUrl?.trim() ? simpleMessage('reviewRequest', ctx, lang, { link: garage.googleMapsUrl.trim() }) : simpleMessage('followUp', ctx, lang);
}

/** What the message looks like with the settings as they are — a made-up car and sums. */
export function sampleOf(s: WaAuto, op: SelfOp, today: string, garage: { name?: string; googleMapsUrl?: string } = {}, lang: Lang = 'en'): string {
  if (isRemind(op)) return remindSample(op, lang, garage, today);
  const car: CarFace = { make: 'Toyota', model: 'Hiace', year: 2019, plate: { emirate: 'DXB', code: 'K', number: '12345' } };
  const noise = (lang: Lang) => (lang === 'ru' ? 'Скрип тормозов' : 'Brake noise');
  const ru = s.boss.lang === 'ru';
  const lines = [{ title: 'ENGINE OIL AND FILTER' }, { title: 'FRONT BRAKE PADS', qty: 2 }];
  switch (op) {
    case 'boss.expense':
      return bossText({ kind: 'expense', amount: 48_000, method: 'cash', category: ru ? 'Запчасти' : 'Parts', vendor: 'Auto Parts Shop', car, jobNumber: 1 }, s.boss.lang);
    case 'boss.payment':
      return bossText({ kind: 'payment', amount: 100_000, method: 'transfer', car, customer: ru ? 'Клиент' : 'Customer', jobNumber: 1, due: 57_500 }, s.boss.lang);
    case 'boss.income':
      return bossText({ kind: 'income', amount: 200_000, method: 'cheque', what: '', customer: ru ? 'Компания' : 'Company', debt: true }, s.boss.lang);
    case 'boss.invoice':
      return bossText({ kind: 'invoice', number: 'INV-1', car, customer: ru ? 'Клиент' : 'Customer', total: 157_500, jobNumber: 1 }, s.boss.lang);
    case 'boss.estimate':
      return bossText({ kind: 'estimate', number: 1, car, customer: ru ? 'Клиент' : 'Customer', lines: [{ title: lines[0].title, gross: 52_500 }, { title: lines[1].title, gross: 105_000 }], total: 157_500, version: 1 }, s.boss.lang);
    case 'boss.daily':
      return '';
    case 'client.done':
      return clientText({ car, day: today, number: 1, driver: ru ? 'Водитель' : 'Driver', mileageKm: 120_000, complaint: noise(s.client.lang), lines }, s.client.lang, s.client);
    case 'wash.on':
      return washText({ car }, 'en', s.wash);
    default:
      return workText({ car, number: 1, complaint: noise(s.work.lang), lines: op === 'work.checkin' ? [] : lines, mechanics: [s.work.lang === 'ru' ? 'Механик' : 'Mechanic'], trigger: op.split('.')[1] as 'checkin' | 'agreed' | 'done' }, s.work.lang, s.work);
  }
}
