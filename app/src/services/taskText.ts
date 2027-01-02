import type { TFunction } from 'i18next';
import { dubaiTime, formatDate, hoursBetween, monthSpan, monthWord, shortDuration, whenParts } from '../domain/dates';
import { itemTitle } from '../domain/items';
import { formatKm } from '../domain/odometer';
import { todoSays } from '../domain/todos';
import type { Task } from '../domain/today';
import type { Lang } from '../domain/types';
import { customerOf, itemOf, whoName, type Day } from './day';

/** «к 18:00», «завтра к 18:00» — as the job's own due chip says it. */
const dueAt = (iso: string, t: TFunction, lang: Lang) => {
  const w = whenParts(iso, lang);
  return w.day ? t('job.dueAtDay', { day: w.day, time: w.time }) : t('job.dueAt', { time: w.time });
};

/** A thing of the day in a line — «Все дела», a story's rows (v1.82; the bell's sheet said it before). */
export function taskText(task: Task, day: Day, t: TFunction, lang: Lang): string {
  const supplier = day.suppliers.get(task.supplierId ?? '')?.name;
  switch (task.kind) {
    case 'promised':
      return t('today.promised', { when: dueAt(task.at, t, lang) });
    case 'answer':
      return t('today.answer', { time: shortDuration(hoursBetween(task.at), lang) });
    case 'order':
      return t('today.order', { n: task.count });
    case 'pickup':
      return supplier ? t('today.pickupFrom', { who: supplier }) : t('today.pickup', { n: task.count });
    case 'returnBy': {
      const i = itemOf(day, task);
      return t('today.returnBy', { date: formatDate(task.at.slice(0, 10)).slice(0, 5), part: i ? itemTitle(i, lang) : '' });
    }
    case 'outsource':
      return supplier ? t('today.outsourceFrom', { who: supplier }) : t('today.outsource');
    case 'collect':
      return t('today.collect', { time: shortDuration(hoursBetween(task.at), lang) });
    case 'debt':
      // v1.53: a month on account — the month; its term today is not «overdue» yet (one rule: from the day after).
      if (task.month) return t(task.late ? 'today.debtMonth' : 'today.debtMonthToday', { month: monthWord(task.month, lang) });
      return t(task.late ? 'today.debt' : 'today.debtToday');
    case 'followUp':
      return t('today.followUp');
    case 'service':
      // v1.16: a company's cars — how many; one car — what it is due for
      if ((task.count ?? 1) > 1 || !task.vehicleId) return t('today.serviceCars', { count: task.count ?? 1, who: whoName(customerOf(day, task)) });
      if (task.services?.length) return t('today.serviceList', { list: task.services.map((k) => t(`service.kind.${k}`)).join(', ') });
      return task.kmNow ? t('today.serviceKm', { km: formatKm(task.kmNow) }) : t('today.service');
    case 'booked':
      return t(task.late ? 'today.bookedLate' : 'today.booked', { time: dubaiTime(task.at) });
    case 'reminder':
      return task.text ?? t('reminder.title');
    case 'declined':
      return t('today.declined');
    case 'bookedTomorrow':
      return t('today.bookedTomorrow', { time: dubaiTime(day.byOrder.get(task.orderId ?? '')?.order.bookedFor ?? task.at) });
    case 'mulkiya':
      return t('today.mulkiya', { date: formatDate(task.expires) });
    case 'reply':
      return t('today.reply', { who: task.who || t('today.someone'), time: shortDuration(hoursBetween(task.at), lang) });
    case 'statement':
      return t('today.statement', { month: monthSpan(task.from, task.month ?? '', lang), n: task.count ?? 0 });
    case 'todo': {
      // v1.169 (№11): in the device's language
      const x = day.todos.find((y) => y.id === task.todoId);
      return x ? todoSays(x, lang) : (task.text ?? '');
    }
  }
}
