import {
  IconAlarm,
  IconArrowBackUp,
  IconArrowBackUpDouble,
  IconBuildingFactory2,
  IconCalendarEvent,
  IconCalendarTime,
  IconCash,
  IconChecklist,
  IconClock,
  IconDroplet,
  IconFileInvoice,
  IconHourglassHigh,
  IconKey,
  IconLicense,
  IconMessageCircle,
  IconMessageQuestion,
  IconShoppingCart,
  IconTruckDelivery,
  type Icon,
} from '@tabler/icons-react';
import type { TaskKind } from '../../domain/today';

/** Each kind of the day's things as its symbol and colour («Зам», «Все дела», the notifications' settings show the same). */
export const TASK_META: Record<TaskKind, { icon: Icon; color: string }> = {
  promised: { icon: IconClock, color: 'orange' },
  answer: { icon: IconHourglassHigh, color: 'orange' },
  order: { icon: IconShoppingCart, color: 'orange' },
  pickup: { icon: IconTruckDelivery, color: 'cobalt' },
  returnBy: { icon: IconArrowBackUp, color: 'red' },
  outsource: { icon: IconBuildingFactory2, color: 'teal' },
  collect: { icon: IconKey, color: 'green' },
  debt: { icon: IconCash, color: 'red' },
  followUp: { icon: IconMessageCircle, color: 'green' },
  service: { icon: IconDroplet, color: 'cobalt' },
  booked: { icon: IconCalendarEvent, color: 'gray' },
  reminder: { icon: IconAlarm, color: 'cobalt' },
  declined: { icon: IconArrowBackUpDouble, color: 'violet' },
  bookedTomorrow: { icon: IconCalendarTime, color: 'indigo' },
  mulkiya: { icon: IconLicense, color: 'teal' },
  // v1.49 (AI audit Н11): a customer waits for the garage's answer in WhatsApp
  reply: { icon: IconMessageQuestion, color: 'green' },
  // v1.58: Monday — a company's statement of the month to its group
  statement: { icon: IconFileInvoice, color: 'indigo' },
  // v1.64: a thing to do of the day — from a WhatsApp message (AI), or typed
  todo: { icon: IconChecklist, color: 'teal' },
};
