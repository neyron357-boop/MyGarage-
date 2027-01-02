import { db } from '../db/db';
import { dubaiDate, dubaiTime, formatDate, monthLong, nowIso, shiftDay } from '../domain/dates';
import { loudDebts } from '../domain/debts';
import { formatAed } from '../domain/money';
import { buildPlan, notifyOf, type NotifySettings, type PlanWords, type PushPlan } from '../domain/notify';
import { CUSTOMER_KINDS, type Task, type TaskKind } from '../domain/today';
import { todoSays } from '../domain/todos';
import type { Customer, Lang, Todo, Vehicle } from '../domain/types';
import i18n, { tFor } from '../i18n';
import { loadDay, type Day } from './day';
import type { OrderBundle } from './orders';
import { getSettings, saveSettings } from './settings';
import { callJson, SyncError } from './sync/api';
import { syncConfig } from './sync/config';
import { onDataChanged } from './sync/engine';
import { subscribeWaiting } from './customerWaiting';
import { chatPath } from '../domain/whatsapp';
import { leftToApp } from './remindSelf';
import { tasksFor } from './today';
import { digestOf, peopleOf } from './zam';

/*
 * The notifications' plan, made from the garage's data and left on its server (v0.74; the rules — domain/notify.ts,
 * the sending — server/src/push.mjs). Every device connected to the server makes it — the PC at the desk as well as the
 * phone — after each change of the data, written here or brought from another device: whoever changed something last
 * leaves the plan that is true now, and the phone is notified by it though its own app is closed.
 */

/** The car as a notification's line says it: «Toyota Camry · A 12345». */
const car = (v?: Pick<Vehicle, 'make' | 'model' | 'plate'>) => (v ? [[v.make, v.model].filter(Boolean).join(' '), [v.plate?.code, v.plate?.number].filter(Boolean).join(' ')].filter(Boolean).join(' · ') : '');
/** Whose it is, short (v0.82: a line is read at a glance — the car, its plate, its customer). */
const who = (c?: Pick<Customer, 'name' | 'companyName' | 'type'>) => ((c?.type === 'company' && c.companyName) || c?.name || '').trim().split(/\s+/).slice(0, 2).join(' ');

/** The plan as it is now, in this device's language. */
export async function makePlan(at?: string, lang: Lang = i18n.language === 'en' ? 'en' : 'ru'): Promise<PushPlan> {
  const settings = await getSettings();
  const s = notifyOf(settings.notify);
  if (!s.on) return buildPlan({ settings: s, now: at ?? nowIso(), tasksAt: () => [], words: wordsFor(lang, new Map(), new Map()) });
  // v1.82: the same reading of the day as «Зам»'s — once for them both (`now` given — for that moment).
  const day = await (at ? loadDay(at) : loadDay());
  const now = at ?? nowIso();
  const { bundles, byOrder, past, reminders, todos } = day;
  // A job told to keep quiet («…» → «Не напоминать»): none of its own things are said; a reminder set on it still is.
  const loud = bundles.filter((b) => !b.order.notifyOff);
  // (v1.136: the debts are counted apart from the jobs on the board — those of the quiet ones out of the plan as well)
  const heard = { ...past, owing: loudDebts(past.owing) };
  const plan = buildPlan({ settings: s, now, tasksAt: (when) => {
      const all = tasksFor(loud, heard, when, reminders, 0, undefined, todos);
      // (v1.124: what the app writes to a customer itself is not a line of the manager's day)
      const own = leftToApp(day, all, when);
      return own.size ? all.filter((x) => !own.has(x.key)) : all;
    }, words: wordsFor(lang, byOrder, past.vehicles, past.customers, todos) });
  if (plan.digest) {
    const says = await digestSays({ ...day, bundles: loud, past: heard }, s, now, lang);
    if (Object.keys(says).length) plan.digest.says = says;
  }
  return plan;
}

/** v1.82: what «Зам» will say in the morning and after noon, for three days ahead — the few things that matter, not a line a kind. */
async function digestSays(day: Day, s: NotifySettings, now: string, lang: Lang): Promise<Record<string, { body: string; n: number }>> {
  const people = await peopleOf(day);
  const out: Record<string, { body: string; n: number }> = {};
  for (let d = 0; d < 3; d++) {
    const date = shiftDay(dubaiDate(now), d);
    for (const min of [s.digest.at, ...(s.digest.again !== null && s.digest.again > s.digest.at ? [s.digest.again] : [])]) {
      const at = new Date(Date.parse(`${date}T00:00:00+04:00`) + min * 60_000).toISOString();
      const said = at > now ? digestOf(day, people, at, lang) : undefined;
      if (said) out[`${date} ${min}`] = said;
    }
  }
  return out;
}

function wordsFor(lang: Lang, byOrder: Map<string, OrderBundle>, vehicles: Map<string, Vehicle>, customers: Map<string, Customer> = new Map(), todos: Todo[] = []): PlanWords {
  const t = tFor(lang);
  // (v1.169, №11: a thing to do — in this device's language)
  const wordsOf = (task: Task) => {
    const x = task.todoId ? todos.find((y) => y.id === task.todoId) : undefined;
    return x ? todoSays(x, lang) : task.text;
  };
  const vehicleOf = (task: Task) => byOrder.get(task.orderId ?? '')?.vehicle ?? vehicles.get(task.vehicleId);
  // (of a debt — its customer, though the job is off the board: v1.136)
  const customerOf = (task: Task) => byOrder.get(task.orderId ?? '')?.customer ?? (task.kind === 'debt' ? customers.get(task.customerId) : undefined);
  return {
    // v0.82: bright — the kind's sign first, then what to do («📞 Клиент не ответил»).
    title: (kind: TaskKind) => t(`notify.push.${kind}`),
    // v1.64: a thing to do at its time — «⏰ Позвонить Ахмеду»
    // v1.74: an important one — «❗»
    soloTitle: (task) => {
      const text = wordsOf(task);
      return text?.trim() ? `${task.kind === 'todo' ? (task.important ? '❗' : '⏰') : '🔔'} ${text.trim()}` : '';
    },
    label: (task) => {
      const name = [car(vehicleOf(task)), who(customerOf(task))].filter(Boolean).join(' · ');
      switch (task.kind) {
        case 'reminder':
          // (Its words are the title.)
          return name;
        case 'todo':
          // v1.64: alone — who it is for («WhatsApp · Ahmed»); a line of the plan — its words
          return task.timed ? [task.who ? `WhatsApp · ${task.who}` : '', dubaiTime(task.at)].filter(Boolean).join(' · ') : `${task.important ? '❗ ' : ''}${wordsOf(task) ?? ''}`;
        case 'promised':
        case 'booked':
          return [name, dubaiTime(task.at)].filter(Boolean).join(' · ');
        case 'debt':
          // v1.53: a month on account — whose and which month, not the car of its first job
          if (task.month) return [who(customerOf(task)), monthLong(task.month, lang), task.amountFils ? formatAed(task.amountFils, lang) : ''].filter(Boolean).join(' · ');
          return [name, task.amountFils ? formatAed(task.amountFils, lang) : ''].filter(Boolean).join(' · ');
        case 'returnBy':
          return [name, formatDate(task.at.slice(0, 10)).slice(0, 5)].filter(Boolean).join(' · ');
        case 'order':
        case 'pickup':
          return [name, task.count && task.count > 1 ? `×${task.count}` : ''].filter(Boolean).join(' · ');
        case 'reply':
          // v1.49: who waits and their words («Ahmed · when is it ready?»)
          return [task.who, task.text ? `«${task.text.slice(0, 60)}»` : '', task.orderId ? car(vehicleOf(task)) : ''].filter(Boolean).join(' · ');
        default:
          return name;
      }
    },
    url: (task) => (task.kind === 'reply' && task.chat ? `#${chatPath(task.chat)}` : task.kind === 'debt' && task.month ? `#/money/months?who=${task.customerId}&month=${task.month}` : CUSTOMER_KINDS.includes(task.kind) || !task.orderId ? ZAM_URL : `#/orders/${task.orderId}`),
    listUrl: ZAM_URL,
    digest: t('zam.pushDay'),
    again: t('zam.pushAgain'),
    away: t('notify.pushAway'),
    server: { back: t('notify.server.back'), waBack: t('notify.server.waBack'), waOff: t('notify.server.waOff'), gone: t('notify.server.gone'), since: t('notify.server.since') },
    units: { m: t('notify.unit.m'), h: t('notify.unit.h'), d: t('notify.unit.d') },
  };
}

/** v1.82: «Зам» (features/zam/ZamPage.tsx) — where every notification with no job of its own leads. */
export const ZAM_URL = '#/todo';

/* ---------- Left on the server ---------- */

let last = '';
let unsupported = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let running: Promise<void> | null = null;
let again = false;

/** The plan made and sent now (when it differs from the one sent last). Quiet: no server, no network — later. */
export function sendPlan(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        const cfg = syncConfig();
        if (!cfg || unsupported) return;
        const plan = await makePlan();
        const json = JSON.stringify(plan);
        if (json === last) continue;
        await callJson(cfg, '/api/push/plan', { method: 'POST', body: { plan }, timeout: 20_000 });
        last = json;
      } while (again);
    } catch (e) {
      // A server from before v0.74 has no such address: not asked again until the app is opened anew.
      if (e instanceof SyncError && e.status === 404) unsupported = true;
    } finally {
      running = null;
    }
  })();
  return running;
}

/** The plan made again a few seconds after the data changed (one action's several writes — one plan). */
export function schedulePlan(ms = 5000) {
  if (!syncConfig() || unsupported) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void sendPlan(), ms);
}

let started = false;
/**
 * Once, at the app's start: the plan follows the data — after every change, when the app comes back to the screen,
 * and every half an hour while it is open (the plan looks a week ahead from the moment it is made).
 */
export function startNotifyPlan() {
  if (started || typeof document === 'undefined') return;
  started = true;
  onDataChanged(() => schedulePlan());
  // v1.49 (AI audit Н11): a customer started (or stopped) waiting for an answer — not a change of the data
  subscribeWaiting(() => schedulePlan(2000));
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && schedulePlan(3000));
  setInterval(() => schedulePlan(1000), 30 * 60_000);
  schedulePlan(6000);
}

/** The manager's settings of notifications changed: kept with the garage's settings (the plan follows by itself). */
export function saveNotify(patch: Partial<NotifySettings>): Promise<void> {
  // One after another (v1.122): a time left for a day's button saves both at once — the second was written over the first.
  saving = saving
    .catch(() => undefined)
    .then(async () => {
      const cur = notifyOf((await getSettings()).notify);
      await saveSettings({ notify: { ...cur, ...patch, digest: { ...cur.digest, ...(patch.digest ?? {}) }, rules: { ...cur.rules, ...(patch.rules ?? {}) } } });
    });
  return saving;
}
let saving: Promise<void> = Promise.resolve();

/** A job kept quiet, or heard again («…» → «Не напоминать»). */
export async function setJobQuiet(orderId: string, quiet: boolean): Promise<void> {
  await db.orders.update(orderId, { notifyOff: quiet || undefined });
}
