import { db } from '../db/db';
import { whenParts } from '../domain/dates';
import { formatAed } from '../domain/money';
import { itemAmounts, itemTitle } from '../domain/items';
import { consentOf } from '../domain/jobStatus';
import { notDraft } from '../domain/lineGroups';
import type { Customer, Lang, Order, OrderItem, PartAsk, Vehicle } from '../domain/types';
import { kindOf, type WaMessage } from '../domain/whatsapp';
import i18n, { tFor } from '../i18n';
import { autopilotOf } from './autopilot';
import { phaseOf } from './flow';
import { customerAnswerOf, type AnswerProposal } from './customerReply';
import { tellNews } from './news';
import { bundleAmountDue, loadOrderBundle } from './orders';
import { paymentShotOf } from './paymentShot';
import { knownPeople, onWaEvent } from './whatsapp';
import { cutWords } from '../domain/cutWords';

/*
 * What happened, told as news (v0.97, services/news.ts) — looked for by any device of the garage that is open (the PC at
 * the desk all day): a customer's message → their open jobs: an answer to the quote the rules understand (domain/
 * customerReply.ts), a payment's proof on a job that owes (services/paymentShot.ts); a supplier's prices (services/
 * waAsk.ts calls `pricesNews`); a request made a job (services/waRequest.ts calls `requestNews`). Nothing is decided here:
 * the manager's tap on the job does it, as before.
 */

const lang = (): Lang => (i18n.language === 'en' ? 'en' : 'ru');
/** «Toyota Camry · Q 12345». */
export const carLine = (v?: Pick<Vehicle, 'make' | 'model' | 'plate'>) => (v ? [[v.make, v.model].filter(Boolean).join(' '), [v.plate?.code, v.plate?.number].filter(Boolean).join(' ')].filter(Boolean).join(' · ') : '');
/** A customer's or a supplier's name, short. */
const short = (name?: string) => (name ?? '').trim().split(/\s+/).slice(0, 2).join(' ');
const nameOf = (c?: Pick<Customer, 'name' | 'companyName' | 'type'>) => short((c?.type === 'company' && c.companyName) || c?.name || '');

let started = false;
const timers = new Map<string, ReturnType<typeof setTimeout>>();

/** Once, with the WhatsApp of the app: each customer's message looked at a few seconds after it (a picture comes after its words). */
export function startNewsWatch() {
  if (started || typeof window === 'undefined') return;
  started = true;
  onWaEvent((ev) => {
    if (ev.t !== 'msg' || ev.msg.me) return;
    const phone = ev.chat?.phone;
    if (!phone) return;
    clearTimeout(timers.get(phone));
    timers.set(
      phone,
      setTimeout(() => {
        timers.delete(phone);
        void lookAt(phone, ev.msg).catch(() => undefined);
      }, 4000),
    );
  });
}

/** A customer's message: their open jobs — an answer to the quote, a payment. */
export async function lookAt(phone: string, msg: Pick<WaMessage, 'type'>): Promise<number> {
  const who = (await knownPeople()).get(phone);
  if (who?.kind !== 'customer') return 0;
  const customer = await db.customers.get(who.id);
  const orders = (await db.orders.where('customerId').equals(who.id).toArray()).filter((o) => o.stage !== 'cancelled' && !o.archivedAt);
  const t = tFor(lang());
  const picture = kindOf(msg.type) === 'photo' || kindOf(msg.type) === 'file';
  let said = 0;
  const name = nameOf(customer) || t('customer.noName');
  // His answer: one piece of news a message (v1.110, D2) — «both ok» with both cars in it, a bare «ok» of two cars as a question.
  const answers: { p: AnswerProposal; car: string }[] = [];
  for (const o of [...orders].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (o.stage === 'closed') continue;
    const p = await customerAnswerOf(o.id);
    if (p) answers.push({ p, car: carLine(await db.vehicles.get(o.vehicleId)) });
    if (p?.which) break;
  }
  if (answers.length) {
    const p = answers[0].p;
    const url = `#/orders/${p.orderId}`;
    const words = `«${cutWords(p.text, 120)}»`;
    if (p.which) {
      const cars = p.which.map((w) => [w.job.car, w.job.plate].filter(Boolean).join(' · ')).join(' / ');
      // (his words are in the body only: the title is kept until it is seen — services/news.ts)
      if (await tellNews('answer', { key: `answer:${p.msgId}`, title: t('answer.news', { who: name }), body: `${words} · ${cars}`, kept: cars, url })) said++;
    } else {
      const car = answers.map((a) => a.car).filter(Boolean).join(' + ');
      const agreed = (await db.items.bulkGet(answers.flatMap((a) => a.p.agree))).filter((i): i is OrderItem => !!i);
      const sum = agreed.reduce((n, i) => n + itemAmounts(i).gross, 0);
      const title =
        p.answer.kind === 'all'
          ? t('notify.news.answerAll', { who: name, car })
          : p.answer.kind === 'none'
            ? t('notify.news.answerNone', { who: name, car })
            : p.answer.kind === 'option'
              ? t('notify.news.answerOption', { who: name, car, n: p.answer.option })
              : t('notify.news.answerSome', { who: name, car, agree: p.agree.length, refuse: p.refuse.length });
      const body = [words, sum > 0 ? formatAed(sum, lang()) : ''].filter(Boolean).join(' · ');
      if (await tellNews('answer', { key: `answer:${p.msgId}`, title, body, kept: sum > 0 ? formatAed(sum, lang()) : '', url })) said++;
    }
  }
  for (const o of orders) {
    if (picture) {
      const car = carLine(await db.vehicles.get(o.vehicleId));
      const pay = await paymentShotOf(o.id);
      if (pay) {
        const b = await loadOrderBundle(o.id);
        const due = b ? Math.max(0, bundleAmountDue(b)) : pay.dueFils;
        const title = t('notify.news.payment', { way: t(`payShot.${pay.method}`), sum: formatAed(pay.shotFils, lang()), who: name });
        if (await tellNews('payment', { key: `payment:${pay.msgId}`, title, body: t('notify.news.paymentBody', { car, due: formatAed(due, lang()) }), url: `#/orders/${o.id}` })) said++;
      }
    }
  }
  return said;
}

/** A supplier's answer read into prices (services/waAsk.ts): «💲 Noor Parts: цены на 2 · Patrol», the lines with their prices. */
export async function pricesNews(x: { order: Order; ask: PartAsk }, msgId: string): Promise<boolean> {
  const items = (await db.items.bulkGet(x.ask.items)).filter((i): i is OrderItem => !!i);
  const now = items.flatMap((i) => (i.offers ?? []).filter((o) => o.msg === msgId).map((o) => ({ i, o })));
  if (!now.length) return false;
  // v1.136 (the audit №31): one notification a job — the one before it is replaced. So what this shop said in its messages before (an
  // answer in three messages) is in it too, after the new, and who else gave prices is named: of the last day, the night's included.
  const fresh = (r: { at: string }) => Date.parse(r.at) > Date.now() - 86_400_000;
  const own = (x.order.asks ?? []).filter((a) => a.supplierId === x.ask.supplierId);
  const told = new Set(own.flatMap((a) => (a.replies ?? []).filter(fresh).map((r) => r.id)));
  const all = (await db.items.bulkGet([...new Set(own.flatMap((a) => a.items))])).filter((i): i is OrderItem => !!i);
  const priced = [...now, ...all.flatMap((i) => (i.offers ?? []).filter((o) => !!o.msg && o.msg !== msgId && told.has(o.msg)).map((o) => ({ i, o })))];
  const l = lang();
  const t = tFor(l);
  const [supplier, v] = await Promise.all([db.suppliers.get(x.ask.supplierId), db.vehicles.get(x.order.vehicleId)]);
  const lines = priced
    .slice(0, 4)
    .map(({ i, o }) => `${itemTitle(i, l)} ${o.na ? '—' : o.costFils ? formatAed(o.costFils, l, false) : '?'}`)
    .join(' · ');
  const n = new Set(priced.map((p) => p.i.id)).size;
  const before = (x.order.asks ?? []).filter((a) => a.supplierId !== x.ask.supplierId && a.replies?.some((r) => r.lines > 0 && fresh(r)));
  const others = [...new Set((await db.suppliers.bulkGet([...new Set(before.map((a) => a.supplierId))])).map((s) => short(s?.name)).filter(Boolean))];
  // v1.72.1: the job open on this screen shows the prices on its lines — no toast over it (told to the other devices still).
  const onScreen = typeof location !== 'undefined' && location.hash.startsWith(`#/orders/${x.order.id}`);
  return tellNews(
    'prices',
    {
      key: `prices:${msgId}`,
      title: t('notify.news.prices', { who: short(supplier?.name) || t('notify.news.kind.prices'), n, car: carLine(v) }),
      body: lines + (priced.length > 4 ? ` +${priced.length - 4}` : '') + (others.length ? `\n${t('notify.news.pricesToo', { list: others.slice(0, 3).join(', ') + (others.length > 3 ? ` +${others.length - 3}` : '') })}` : ''),
      kept: lines + (priced.length > 4 ? ` +${priced.length - 4}` : ''),
      tag: `prices:${x.order.id}`,
      url: `#/orders/${x.order.id}`,
    },
    { here: !onScreen },
  );
}

/** A request's job priced whole (v0.98, its autopilot): «📋 Смета готова · Camry · 1 250 AED» — the quote to send. */
export async function quoteNews(orderId: string): Promise<boolean> {
  const v = await autopilotOf(orderId);
  if (v?.step !== 'quote') return false;
  const order = await db.orders.get(orderId);
  if (!order) return false;
  // v1.134: only while there is a quote to send — not of a company that is not asked (its lines are to do), not with the invoice out.
  const b = await loadOrderBundle(orderId);
  const phase = b && phaseOf(b);
  if (!phase || !['booked', 'look', 'price'].includes(phase) || consentOf(b.customer) === 'none') return false;
  const l = lang();
  const t = tFor(l);
  const car = carLine(await db.vehicles.get(order.vehicleId));
  // Once for each priced state of the job (more lines later, priced again — said again).
  // (not the manager's draft: a part put or priced there says nothing new of the quote)
  const lines = notDraft(order, await db.items.where('orderId').equals(orderId).toArray()).length.toString();
  return tellNews('prices', { key: `quote:${orderId}:${lines}`, title: t('autopilot.newsQuote', { car, sum: formatAed(v.totalFils, l) }), body: [t(v.byAnswers ? 'autopilot.newsQuoteBody' : 'autopilot.newsQuoteLook'), v.noLabour ? t('autopilot.noLabour') : ''].filter(Boolean).join(' · '), about: 'quote', tag: `quote:${orderId}`, url: `#/orders/${orderId}` });
}

/** A request in WhatsApp made a job of «Заявки» (services/waRequest.ts). */
export async function requestNews(orderId: string, who: string, car: string, lines: number, booked?: string): Promise<boolean> {
  const t = tFor(lang());
  // v1.30: a booking made of the chat — «📅 Запись: Toyota Camry» · «Omar · завтра 10:00» (its own key: a request's job booked later is news too).
  if (booked) {
    const w = whenParts(booked, lang());
    return tellNews('request', { key: `booking:${orderId}:${booked}`, title: t('notify.news.booking', { car }), body: t('notify.news.bookingBody', { who: short(who), when: [w.day, w.time].filter(Boolean).join(' ') }), about: 'booking', url: `#/orders/${orderId}` });
  }
  return tellNews('request', { key: `request:${orderId}`, title: t('notify.news.request', { car }), body: t('notify.news.requestBody', { who: short(who), n: lines }), url: `#/orders/${orderId}` });
}
