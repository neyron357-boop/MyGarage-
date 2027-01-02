import { db, uid } from '../db/db';
import { formatDate, nowIso } from '../domain/dates';
import { formatAed } from '../domain/money';
import { normalizePhone, phoneDigits } from '../domain/phone';
import { formatPlate, hasPlate } from '../domain/plates';
import { itemAmounts, itemTitle, lineName, unitGross } from '../domain/items';
import { invoiceGreets } from '../domain/invoice';
import type { Channel, Customer, EstimateVersion, Invoice, Lang, Order, OrderItem, Vehicle } from '../domain/types';
import { countryWord } from '../domain/autoDetail';
import type { CustomerOption } from '../domain/partShop';
import { sumAmounts } from '../domain/vat';
import { builtIn } from '../domain/vin';
import { signed, type SignFrom } from '../domain/signature';
import { isTyre } from '../domain/supplierReply';
import { bothSides } from '../domain/sides';
import { tFor } from '../i18n';
import { detailCaps, tidyDetail } from '../domain/lineDetail';
import { shownQuote, isFirstQuote } from '../domain/wholeQuote';

export function whatsappUrl(phone: string, text: string): string {
  // A number kept as typed (a supplier added before v0.24: «050 123 4567») opens the same chat as its E.164.
  return `https://wa.me/${phoneDigits(normalizePhone(phone) ?? phone)}?text=${encodeURIComponent(text)}`;
}

/** The chat in the WhatsApp app itself (its own link, not the web page that sends on to it). */
export function whatsappAppUrl(phone: string, text: string): string {
  return `whatsapp://send?phone=${phoneDigits(normalizePhone(phone) ?? phone)}&text=${encodeURIComponent(text)}`;
}

/**
 * A chat opened by a gesture that is no tap — a card swiped right (v0.32). The iPhone lets a page open a window only
 * in a tap, never where a swipe ends: on a phone the WhatsApp app is opened by its own link instead (a step of the page,
 * which needs no tap); on a PC — the web page, in a window, as before.
 */
export function openWhatsApp(phone: string, text = ''): void {
  if (window.matchMedia?.('(pointer: coarse)').matches) window.location.href = whatsappAppUrl(phone, text);
  else window.open(whatsappUrl(phone, text), '_blank', 'noopener');
}

export function telegramUrl(text: string): string {
  return `https://t.me/share/url?url=${encodeURIComponent(' ')}&text=${encodeURIComponent(text)}`;
}

/** Open a Telegram chat with the customer: by @username if known, otherwise by phone number. */
export function telegramChatUrl(phone: string, telegram?: string): string {
  const handle = telegram?.trim();
  if (handle && /^@?[A-Za-z][A-Za-z0-9_]{3,}$/.test(handle)) return `https://t.me/${handle.replace(/^@/, '')}`;
  const tgPhone = handle && handle.replace(/\D/g, '').length >= 7 ? normalizePhone(handle) : null;
  return `https://t.me/+${phoneDigits(tgPhone ?? phone)}`;
}

/** A person's name as said to them: the whole of it, spaces tidied (« Mr  Ahmed Ali » → «Mr Ahmed Ali»). */
export const fullName = (name: string | undefined): string => (name ?? '').replace(/\s+/g, ' ').trim();

export interface MsgContext {
  customer: Customer;
  vehicle: Vehicle;
  order: Order;
  garageName: string;
}

/**
 * A customer without a name ('' is allowed): "Здравствуйте, !" becomes "Здравствуйте!", ", ваш Camry…"
 * becomes "Ваш Camry…".
 */
export function tidy(text: string): string {
  return text
    // (a car with no plate: «your Kia Sportage ()»)
    .replace(/[ \t]*\([ \t]*\)/g, '')
    .replace(/,?[ \t]+!/g, '!')
    .replace(/,!/g, '!')
    .replace(/(^|\n),\s*/g, '$1')
    .replace(/(^|\n)(\p{Ll})/gu, (_, a: string, c: string) => a + c.toUpperCase());
}

/**
 * The greeting put into the customer's chat opened from their job (v1.108, the owner's note №116: «чат с клиентом — при переходе
 * автовставка приветственного текста»): their name, who writes, which car — into the message field, never sent by itself.
 */
export function chatGreeting(ctx: MsgContext, lang: Lang = ctx.order.docLanguage): string {
  const b = base(ctx, lang);
  const car = [b.car, hasPlate(ctx.vehicle.plate) && b.plate ? `(${b.plate})` : ''].filter(Boolean).join(' ');
  const t = tFor(lang);
  return tidy([t('msg.chatHello', b), car ? t('msg.chatAbout', { car }) : ''].filter(Boolean).join(' '));
}

function base(ctx: MsgContext, lang: Lang) {
  return {
    // The whole name as typed (v1.63, the owner: «даже если напишу в имени „мистер“, пробел и имя — в сообщениях только „Hello
    // мистер“… полностью полноценное имя»): never cut at the first space.
    name: fullName(ctx.customer.name),
    car: `${ctx.vehicle.make} ${ctx.vehicle.model}`.trim(),
    plate: formatPlate(ctx.vehicle.plate, lang),
    garage: ctx.garageName,
    number: ctx.order.number,
  };
}

/** The templates that speak of their file, and the same words without it (v1.170, note №18: «Текст» alone). */
const PLAIN = { invoice: 'invoiceText', documents: 'documentsText' } as const;
/** The words of a template as they go without the file; undefined — it does not speak of one. */
export function plainMessage(tpl: SimpleTemplate, ctx: MsgContext, lang: Lang, vars: Record<string, string | number> = {}): string | undefined {
  return tpl === 'invoice' || tpl === 'documents' ? tidy(tFor(lang)(`msg.${PLAIN[tpl]}`, { ...base(ctx, lang), ...vars })) : undefined;
}

export type SimpleTemplate =
  | 'booked'
  | 'carReceived'
  | 'carReady'
  /** v1.149: nothing left to pay — come for the car. */
  | 'pickUp'
  | 'paymentReminder'
  | 'storageReminder'
  | 'prepayment'
  | 'reviewRequest'
  | 'invoice'
  | 'documents'
  | 'followUp'
  | 'serviceDue'
  | 'serviceDueKm'
  /** v1.16: the regular services due of one car, by name and day. */
  | 'serviceDueList'
  | 'declinedOffer'
  | 'bookedTomorrow'
  | 'mulkiyaDue';

export function simpleMessage(tpl: SimpleTemplate, ctx: MsgContext, lang: Lang, vars: Record<string, string | number> = {}): string {
  const t = tFor(lang);
  return tidy(t(`msg.${tpl}`, { ...base(ctx, lang), ...vars }));
}

/**
 * The words that go with the invoice (audit 27/11): nothing to pay — «the documents»; the car still here — «ready, amount
 * due»; the car already gone (handed over on debt, closed with a balance) — a payment reminder, never «your car is ready».
 */
export function invoiceTemplate(stage: Order['stage'], dueFils: number): SimpleTemplate {
  if (dueFils <= 0) return 'documents';
  return stage === 'delivered' || stage === 'closed' ? 'paymentReminder' : 'carReady';
}

/**
 * The invoice's message with its choice (v1.56.1, the owner: «после выпуска инвойса шаблон пишет, что машина готова, но не всегда
 * после выпуска она на 100 % готова… кнопку при отправке»): the car still here — «готова, к оплате» or only the invoice and the
 * amount (`invoice`), chosen in the send sheet; otherwise the one message of `invoiceTemplate`.
 * v1.135 (note №160): a company is named as the invoice itself names it (`invoiceGreets`).
 */
export function invoiceSend(stage: Order['stage'], dueFils: number, job: MsgContext, lang: Lang, inv: Pick<Invoice, 'number' | 'buyer'>, amount: string): { text: string; plain?: string; template: SimpleTemplate; variants?: { key: string; text: string; plain?: string; template: SimpleTemplate }[] } {
  const tpl = invoiceTemplate(stage, dueFils);
  const ctx: MsgContext = { ...job, customer: { ...job.customer, name: invoiceGreets(inv.buyer, job.customer) } };
  const vars = { amount, invoice: inv.number };
  const text = simpleMessage(tpl, ctx, lang, vars);
  const plain = plainMessage(tpl, ctx, lang, vars);
  if (tpl !== 'carReady') return { text, template: tpl, ...(plain ? { plain } : {}) };
  return {
    text,
    template: tpl,
    variants: [
      { key: 'carReady', text, template: 'carReady' },
      { key: 'invoice', text: simpleMessage('invoice', ctx, lang, vars), plain: plainMessage('invoice', ctx, lang, vars), template: 'invoice' },
    ],
  };
}

/** Itemized estimate / supplement text; the customer answers in the chat. */
/**
 * The job's lines as plain text, copied with one tap to paste anywhere (a supplier, the customer, a note):
 * the car and its plate, the numbered lines with their amounts (VAT included, as on screen), the discount
 * and the total — in the job's document language, as the lines themselves.
 */
export function linesText(vehicle: Pick<Vehicle, 'make' | 'model' | 'year' | 'plate'>, items: OrderItem[], lang: Lang): string {
  const t = tFor(lang);
  const money = (f: number) => formatAed(f, lang);
  const car = [vehicle.make, vehicle.model, vehicle.year].filter(Boolean).join(' ');
  const out = [[car, formatPlate(vehicle.plate, lang)].filter(Boolean).join(' · '), ''];
  items
    .filter((i) => i.kind !== 'discount')
    .forEach((i, n) => {
      const each = i.kind === 'part' && i.qty !== 1 ? ` (${i.qty} × ${money(unitGross(i))})` : '';
      const gross = itemAmounts(i).gross;
      // Its own discount (v0.82): said with its price.
      const off = i.lineOff && !i.customerSupplied ? ` (${t('msg.lineOff')} ${'pctBp' in i.lineOff ? `${i.lineOff.pctBp / 100}%` : money(i.lineOff.grossFils)})` : '';
      const price = i.customerSupplied ? t('msg.customerPart') : gross ? money(gross) + off : '?';
      const detail = tidyDetail(i.detail);
      out.push(`${n + 1}. ${itemTitle(i, lang)}${detail ? ` (${detail})` : ''}${each} — ${price}`);
    });
  const off = items.filter((i) => i.kind === 'discount');
  if (off.length) out.push('', `${itemTitle(off[0], lang)}: ${money(off.reduce((a, i) => a + itemAmounts(i).gross, 0))}`);
  const sum = sumAmounts(items.map(itemAmounts));
  out.push('', `${t('job.total')}: ${money(sum.gross)}` + (sum.vat ? ` (VAT ${money(sum.vat)})` : ''));
  return out.join('\n');
}

/**
 * The parts of a job by name only, without prices — to paste to a parts seller: the car and its VIN on top (what
 * a seller asks first), then the parts numbered, how many when more than one.
 */
export function partNamesText(items: OrderItem[], lang: Lang, car?: Pick<Vehicle, 'make' | 'model' | 'year' | 'vin'>): string {
  const head = [[car?.make, car?.model, car?.year].filter(Boolean).join(' ').trim(), car?.vin ? `VIN ${car.vin.toUpperCase()}` : ''].filter(Boolean);
  const parts = items
    .filter((i) => i.kind === 'part')
    .map((i, k) => `${k + 1}. ${itemTitle(i, lang)}${i.qty !== 1 ? ` × ${i.qty}` : ''}`);
  return [...head, ...(head.length ? [''] : []), ...parts].join('\n');
}

/**
 * The job for the garage's group chat (with the car's photo): the car, the customer by name only (no
 * phone — the group is not the customer's), what the customer complains of (when it was written down),
 * the lines with their amounts and the total.
 */
export function jobShareText(
  vehicle: Pick<Vehicle, 'make' | 'model' | 'year' | 'plate'>,
  customer: Pick<Customer, 'name' | 'type' | 'companyName'>,
  items: OrderItem[],
  lang: Lang,
  complaint?: string,
): string {
  const t = tFor(lang);
  const name = ((customer.type === 'company' && customer.companyName) || customer.name || '').trim();
  const said = complaint?.trim();
  const [car] = linesText(vehicle, items, lang).split('\n');
  // v0.99 (audit З35): no prices — what goes to the garage's group never has them (the mechanics see it).
  const rest = items.filter((i) => i.kind !== 'discount').map((i, n) => `${n + 1}. ${itemTitle(i, lang)}${i.qty !== 1 ? ` × ${i.qty}` : ''}`);
  return [car, ...(name ? [`${t('job.client')}: ${name}`] : []), ...(said ? [`${t('job.complaint')}: ${said}`] : []), '', ...rest].join('\n');
}

/**
 * A request to a parts seller, in English (the trade's language here, whatever the customer speaks): the
 * car with its VIN, the part with its number and how many — to paste to several sellers with the photos.
 */
export function partRequestText(vehicle: Pick<Vehicle, 'make' | 'model' | 'year' | 'vin' | 'engine'>, item: Pick<OrderItem, 'titleEn' | 'titleRu' | 'partNumber' | 'qty'>): string {
  const car = [vehicle.make, vehicle.model, vehicle.year, vehicle.engine].filter(Boolean).join(' ');
  const out = [car];
  if (vehicle.vin) out.push(`VIN: ${vehicle.vin}`);
  out.push('', `Part: ${item.titleEn || item.titleRu || ''}${item.qty > 1 ? ` × ${item.qty}` : ''}`);
  if (item.partNumber) out.push(`Part No: ${item.partNumber}`);
  out.push('', 'Price and availability, please: original / aftermarket?');
  return out.join('\n');
}

/** v1.113: said when the parts' own photos go with the list; at most so many. */
export const PHOTOS_LINE = 'Photos of the parts attached.';
const ASK_PHOTOS = 4;
/** The parts' own photos (media ids) that go with a request about them. */
export const partPhotos = (items: Pick<OrderItem, 'mediaIds'>[]): string[] => [...new Set(items.flatMap((i) => i.mediaIds ?? []))].slice(0, ASK_PHOTOS);

/**
 * All of a job's parts to ask a supplier about at once (v0.38, the job's suppliers): the car, its VIN, the parts.
 * v0.61.1 (the user: «список текст деталей не ложится в ватсап… одной строкой не читабельно»): a line a part, the car
 * in WhatsApp's bold, no blank line first when the car is not known; sent with the diagrams' sheets (`diagrams`) — a
 * line saying the sheets are numbered as this list.
 */
export function partsRequestText(
  vehicle: Pick<Vehicle, 'make' | 'model' | 'year' | 'vin' | 'engine'>,
  items: Pick<OrderItem, 'titleEn' | 'titleRu' | 'partNumber' | 'qty'>[],
  /** `used` (v0.71): to a seller of used parts — the car's and the parts' photos with it, its own last line. */
  /** `from` (v1.19): the garage's name, signed under it small; v1.88 — and its TRN and address (domain/signature.ts). */
  /** `photos` (v1.113, Н8): the parts' own photos go with it. */
  opts: { diagrams?: boolean; used?: boolean; photos?: boolean; from?: SignFrom } = {},
): string {
  // «*» would break WhatsApp's bold (and a car never has one)
  const car = [vehicle.make, vehicle.model, vehicle.year, vehicle.engine].filter(Boolean).join(' ').replace(/\*/g, '').trim();
  const head: string[] = [];
  if (car) head.push(`*${car}*`);
  if (vehicle.vin?.trim()) head.push(`VIN: ${vehicle.vin.trim()}`);
  // v1.11: where it was built (the owner: «японский, корейский, американский… чтобы это тоже отображалось поставщику»), only
  // when sure — the VIN's maker code its make, or it adds up (domain/vin.ts `builtIn`)
  const made = builtIn(vehicle.vin, vehicle.make);
  if (made) head.push(`Made in ${tFor('en')(`country.${made}`)}`);
  const parts = items.map((i, k) => {
    const name = lineName((i.titleEn || i.titleRu || '').trim());
    const number = i.partNumber?.trim();
    // v1.113 (A21): two sides asked — both here, or only one (a job stood on the other for days)
    const both = i.qty === 2 && bothSides(name) ? ' (both sides in stock?)' : '';
    return `${k + 1}. ${name}${i.qty > 1 ? ` × ${i.qty}` : ''}${number ? ` (${number})` : ''}${both}`;
  });
  // v1.110 (the calm-decisions audit, Н2): a tyre is priced by its size, year and country — asked at once
  const tyres = items.some((i) => isTyre(i.titleEn || i.titleRu || '')) ? ['Tyres: size, year (DOT), country?'] : [];
  const end = opts.used
    ? ['Photos of the car and the parts attached.', ...tyres, 'Used parts — price and availability, please?']
    : [...(opts.diagrams ? ['Diagrams in the photos — the same numbers.'] : []), ...(opts.photos ? [PHOTOS_LINE] : []), ...tyres, 'Price and availability, please: original / aftermarket?'];
  return signed([...head, ...(head.length ? [''] : []), ...parts, '', ...end].join('\n'), opts.from);
}

/** When an offer is here, in words: today, tomorrow, in 3 days. */
export function offerWhen(days: number | undefined, lang: Lang): string {
  if (days === undefined) return '';
  const t = tFor(lang);
  return days <= 0 ? t('offer.today') : days === 1 ? t('offer.tomorrow') : t('offer.inDays', { count: days });
}

/** A part's offers for the customer to choose from (original, aftermarket, used): the price to them and how soon. */
export function optionsText(ctx: MsgContext, lang: Lang, title: string, options: CustomerOption[]): string {
  const t = tFor(lang);
  // v1.160 (№40): what tells two of a kind apart — the make, the country, the warranty; never whose shop
  const what = (o: CustomerOption) => [t(`offer.${o.kind}`), o.brand, o.country && countryWord(o.country), o.months && t('offer.warranty', { n: o.months })].filter(Boolean).join(', ');
  const out = [tidy(t('msg.optionsHeader', { ...base(ctx, lang), part: title })), ''];
  options.forEach((o, n) => {
    const when = offerWhen(o.days, lang);
    out.push(`${n + 1}) ${what(o)} — ${formatAed(o.gross, lang)}${when ? `, ${when}` : ''}`);
  });
  out.push('', t('msg.optionsAsk'));
  return out.join('\n');
}

/**
 * What was done, for the customer (or a company's group chat): the car, the lines done, the checks before handover, the mileage
 * and the warranty — in the customer's language. Before «Готово» (`ready: false`, no invoice yet — v1.69, PC audit З3: the tile
 * is there from the first agreed line, and the message said «готово ✅» of a car still in work): «в работе», what is done and
 * what is still to do; no warranty — it starts at handover.
 */
export function reportText(
  ctx: MsgContext,
  lang: Lang,
  r: { ready?: boolean; done: string[]; left?: string[]; checks: string[]; mileageKm?: number; warrantyMonths?: number; warrantyKm?: number },
): string {
  const t = tFor(lang);
  const b = base(ctx, lang);
  const ready = r.ready !== false;
  const car = [ctx.vehicle.make, ctx.vehicle.model, ctx.vehicle.year].filter(Boolean).join(' ');
  const out = [`${car} · ${b.plate}`, t(ready ? 'msg.reportHeader' : 'msg.reportWorking', b), ''];
  r.done.forEach((d) => out.push(`✓ ${d}`));
  if (!ready && r.left?.length) {
    if (r.done.length) out.push('');
    out.push(`${t('msg.reportLeft')}:`);
    r.left.forEach((d) => out.push(`• ${d}`));
  }
  if (r.checks.length) out.push('', `${t('msg.reportChecked')}: ${r.checks.join(', ')}`);
  if (r.mileageKm) out.push(`${t('msg.reportMileage')}: ${r.mileageKm.toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-US')} ${t('unit.km')}`);
  if (ready && (r.warrantyMonths || r.warrantyKm)) {
    const plural = new Intl.PluralRules(lang === 'ru' ? 'ru' : 'en').select(r.warrantyMonths ?? 0);
    const w = [r.warrantyMonths ? t(`msg.months_${plural}`, { count: r.warrantyMonths }) : '', r.warrantyKm ? `${r.warrantyKm.toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-US')} ${t('unit.km')}` : ''].filter(Boolean).join(' / ');
    out.push(`${t('msg.reportWarranty')}: ${w}`);
  }
  out.push('', t('msg.reportThanks', b));
  return out.join('\n');
}

/**
 * The job for a mechanic, in English (the mechanics read English): the car, what the customer said,
 * the agreed work to do (with who does it), and the manager's notes.
 */
export function mechanicText(
  vehicle: Pick<Vehicle, 'make' | 'model' | 'year' | 'plate'>,
  order: Pick<Order, 'number' | 'complaint'>,
  lines: { title: string; who?: string }[],
  notes: string[],
): string {
  const car = [vehicle.make, vehicle.model, vehicle.year].filter(Boolean).join(' ');
  // A car without a plate (v1.22): no « · » left hanging.
  const out = [[[`#${order.number}`, car].filter(Boolean).join(' '), formatPlate(vehicle.plate, 'en')].filter(Boolean).join(' · ')];
  if (order.complaint) out.push(`Complaint: ${order.complaint}`);
  if (lines.length) {
    out.push('', 'To do:');
    lines.forEach((l, n) => out.push(`${n + 1}. ${l.title}${l.who ? ` — ${l.who}` : ''}`));
  }
  if (notes.length) {
    out.push('', 'Notes:');
    notes.forEach((x) => out.push(`- ${x}`));
  }
  return out.join('\n');
}

/** A short reminder of a quote sent (v0.99, audit С7): the job, its sum, how to answer — the PDF goes with it if left on. */
export function quoteReminder(ctx: MsgContext, v: EstimateVersion): string {
  const t = tFor(v.language);
  // The whole job's total (v1.51), as its PDF.
  return tidy(t('msg.quoteReminder', { ...base(ctx, v.language), amount: formatAed(shownQuote(v).fixedGross, v.language) }));
}

/** A quote line's count and money (v1.93): «× 2 — 150.00 AED each = 300.00 AED», «× 1 — 150.00 AED»; a range — «× 2 — 200.00 – 300.00 AED». */
export function quoteQty(i: { qty: number; gross: number; minGross?: number; maxGross?: number; customerSupplied?: boolean }, price: string, money: (f: number) => string, each: string): string {
  const q = i.qty > 0 ? i.qty : 1;
  const n = Number.isInteger(q) ? String(q) : q.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  const ranged = i.minGross !== undefined && i.maxGross !== undefined && i.minGross !== i.maxGross;
  if (q === 1 || ranged || i.customerSupplied || !i.gross) return `× ${n} — ${price}`;
  return `× ${n} — ${money(Math.round(i.gross / q))} ${each} = ${price}`;
}

/**
 * A quote's message: every line of the whole job and the total of them all (v1.51, `shownQuote`: «в смете должны отображаться
 * все»); a later one with lines from before is «the updated estimate», not «we found: …».
 */
export function versionMessage(ctx: MsgContext, v: EstimateVersion): string {
  const lang = v.language;
  const t = tFor(lang);
  const money = (f: number) => formatAed(f, lang);
  const urg = { red: '🔴', yellow: '🟡', green: '🟢' } as const;
  const lines: string[] = [];
  const b = base(ctx, lang);
  const q = shownQuote(v);
  if (isFirstQuote(v)) lines.push(tidy(t('msg.estimateHeader', { ...b, version: v.number })));
  else if (v.whole) lines.push(tidy(t('msg.updatedHeader', { ...b, version: v.number })));
  else lines.push(tidy(t('msg.supplementHeader', { ...b, version: v.number, reason: v.reason ?? '' })));
  for (const block of ['A', 'B', 'C'] as const) {
    const list = q.items.filter((i) => i.block === block && i.kind !== 'discount');
    if (!list.length) continue;
    lines.push('', t(`msg.block${block}`));
    for (const i of list) {
      const price =
        i.minGross !== undefined && i.maxGross !== undefined && i.minGross !== i.maxGross
          ? `${money(i.minGross)} – ${money(i.maxGross)}`
          : money(i.gross);
      // v1.19.4: its description in brackets (used, a copy, its warranty) — as the PDF prints it under the name
      // v1.93 (the owner: «отображать количество каждой позиции, цену за единицу и итоговую стоимость», the PDF as it is):
      // «FRONT BRAKE PADS × 2 — 150.00 AED each = 300.00 AED»; one of it — «× 1 — 150.00 AED».
      let line = `• ${lineName(i.title, i.kind)}${detailCaps(i.detail) ? ` (${detailCaps(i.detail)})` : ''} ${quoteQty(i, price, money, t('msg.each'))}`;
      if (i.urgency) line = `${urg[i.urgency]} ${line}`;
      if (i.customerSupplied) line += ` (${t('msg.customerPart')})`;
      lines.push(line);
      if (i.ifNotDone) lines.push(`   ${t('msg.ifNotDone')}: ${i.ifNotDone}`);
    }
  }
  lines.push('');
  // The discount once, right before the total — not among the lines.
  const off = q.items.filter((i) => i.kind === 'discount');
  if (off.length) lines.push(`${off[0].title}: ${money(off.reduce((a, i) => a + i.gross, 0))}`);
  if (q.maxGross !== q.fixedGross) lines.push(t('msg.totalRange', { fixed: money(q.fixedGross), max: money(q.maxGross) }));
  else lines.push(t('msg.total', { fixed: money(q.fixedGross) }));
  if (q.recommendedGross > 0) lines.push(t('msg.recommendedTotal', { sum: money(q.recommendedGross) }));
  lines.push(t('msg.validUntil', { date: formatDate(v.validUntil) }));
  if (q.items.some((i) => i.block === 'B')) lines.push('', t('msg.bExplain'));
  // (No word of an advance for the parts: v0.80, the owner — «не писать клиентам, что нужен аванс».)
  lines.push('', t('msg.answerHint'));
  return lines.join('\n');
}

/**
 * The quote's options in one message (v0.90, #72): each option — its name, its lines, its total; then which to choose. The
 * customer answers with the option's number.
 */
export function optionsMessage(ctx: MsgContext, lang: Lang, options: { name: string; items: OrderItem[] }[], validUntil: string): string {
  const t = tFor(lang);
  const money = (f: number) => formatAed(f, lang);
  const out: string[] = [tidy(t('msg.quoteOptionsHeader', base(ctx, lang)))];
  options.forEach((o, k) => {
    out.push('', `*${k + 1}. ${o.name}*`);
    for (const i of o.items.filter((x) => x.kind !== 'discount')) {
      const gross = itemAmounts(i).gross;
      // v1.93: how many, the price of one and the line's total, as in the quote's message.
      let line = `• ${itemTitle(i, lang)} ${quoteQty({ qty: i.qty, gross, customerSupplied: i.customerSupplied }, money(gross), money, t('msg.each'))}`;
      if (i.customerSupplied) line += ` (${t('msg.customerPart')})`;
      out.push(line);
    }
    const off = o.items.filter((x) => x.kind === 'discount');
    if (off.length) out.push(`${itemTitle(off[0], lang)}: ${money(off.reduce((a, i) => a + itemAmounts(i).gross, 0))}`);
    out.push(t('msg.total', { fixed: money(o.items.reduce((a, i) => a + itemAmounts(i).gross, 0)) }));
  });
  out.push('', t('msg.validUntil', { date: formatDate(validUntil) }), '', t('msg.quoteOptionsHint', { n: options.length }));
  return out.join('\n');
}

/**
 * «Which car is it for?» (v1.110, the calm-decisions audit, D2: a customer of two cars answered «ok»): the words he wrote, his cars
 * numbered with what he was told for each — his number is read against this list (domain/customerReply.ts `carsAsked`). `said` empty —
 * a voice message: not quoted back.
 */
export function whichCarText(name: string | undefined, said: string, cars: { number: number; car: string; plate: string; sumFils: number }[], lang: Lang): string {
  const t = tFor(lang);
  const label = (c: { car: string; plate: string }) => [c.car, c.plate].filter(Boolean).join(' · ');
  const list = cars.map((c, k) => {
    // Two jobs of one car: told apart by the job's number.
    const twin = !label(c) || cars.some((x) => x !== c && label(x) === label(c));
    const it = [label(c), twin ? t('answer.jobNo', { number: c.number }) : ''].filter(Boolean).join(' · ');
    return `${k + 1}. ${it}${c.sumFils > 0 ? ` — ${formatAed(c.sumFils, lang)}` : ''}`;
  });
  const words = said.replace(/\s+/g, ' ').trim();
  const head = t(words ? 'answer.msgWhich' : 'answer.msgWhichVoice', { name: fullName(name), said: words.length > 60 ? `${words.slice(0, 59)}…` : words });
  return [tidy(head), '', ...list, '', t('answer.msgWhichHint')].join('\n');
}

export function limitMessage(ctx: MsgContext, v: EstimateVersion): string {
  const lang = v.language;
  const t = tFor(lang);
  const items = v.items.map((i) => `• ${lineName(i.title, i.kind)} — ${formatAed(i.gross, lang)}`).join('\n');
  return tidy(t('msg.doneByLimit', { ...base(ctx, lang), items, sum: formatAed(v.fixedGross, lang), reason: v.reason ?? '' }));
}

export function verbalConfirmation(ctx: MsgContext, lang: Lang, approved: { title: string; gross: number }[], declined: { title: string }[]): string {
  const t = tFor(lang);
  const lines = [tidy(t('msg.verbalHeader', base(ctx, lang)))];
  if (approved.length) {
    lines.push(t('msg.verbalApproved'));
    for (const a of approved) lines.push(`• ${a.title} — ${formatAed(a.gross, lang)}`);
    lines.push(t('msg.total', { fixed: formatAed(approved.reduce((s, a) => s + a.gross, 0), lang) }));
  }
  if (declined.length) {
    lines.push(t('msg.verbalDeclined'));
    for (const d of declined) lines.push(`• ${d.title}`);
  }
  lines.push(t('msg.verbalFooter'));
  return lines.join('\n');
}

export async function logMessage(input: { orderId?: string; customerId: string; channel: Channel | 'in_person'; template: string; language: Lang; text: string }) {
  await db.messages.add({ ...input, id: uid(), createdAt: nowIso() });
  if (input.orderId) {
    await db.events.add({ id: uid(), orderId: input.orderId, at: nowIso(), type: 'message', payload: { channel: input.channel, template: input.template } });
  }
}
