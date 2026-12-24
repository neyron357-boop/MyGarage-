import { describe, expect, it } from 'vitest';
import { dubaiAt } from './dates';
import { priceSaidAt } from './offerSource';
import { isShopHead, isShopTotal, isShopWord, orderHead, priceOldDays, RETURN_ASK, RETURN_ASK_USED, shopWord, stillHead, stillSaid, termsSaid, WHEN_HERE } from './shopTalk';

/* v1.113 (the calm-decisions audit, release 2): the garage's words to a shop, and what is read out of its answers — nothing guessed. */

const noon = dubaiAt('2026-12-23', 12);

describe('our own words to a shop', () => {
  it('are known when sent back', () => {
    for (const l of [orderHead(512, 'deliver'), orderHead(512, 'pickup'), orderHead(undefined, 'deliver'), stillHead(7), stillHead(undefined), 'PRICE ONLY — not an order yet.', WHEN_HERE, RETURN_ASK, RETURN_ASK_USED, 'Total with VAT: 1,260.00 AED', 'Total: 385.00 AED, no VAT', 'We will collect today at 17:00.', 'Please deliver to the garage.', 'Please keep for us:']) expect(isShopWord(l) || isShopHead(l) || isShopTotal(l), l).toBe(true);
    for (const l of ['TOTAL 1260 + VAT', 'order 1 hour', 'price only 180', '7 days return', 'ORDER 512 ready', 'total 385', 'Total: 450.00 AED']) expect(isShopWord(l), l).toBe(false);
  });
  it('an order and a price question are told apart, with the job’s number', () => {
    expect(shopWord(`*Kia Rio*\n\n${orderHead(512, 'deliver')}\n1. BELT`)).toEqual({ kind: 'order', number: 512 });
    expect(shopWord(orderHead(512, 'pickup'))).toEqual({ kind: 'order', number: 512, pickup: true });
    // an order of before v1.115 asked how many days to return it — a bare «7 days» answers that one only
    expect(shopWord(`${orderHead(512, 'pickup')}\n1. BELT\n${RETURN_ASK}`)).toEqual({ kind: 'order', number: 512, pickup: true, asked: true });
    expect(shopWord(`${orderHead(512, 'deliver')}\n1. BELT\n${RETURN_ASK_USED}`)).toEqual({ kind: 'order', number: 512, asked: true });
    expect(shopWord(stillHead(7))).toEqual({ kind: 'still', number: 7 });
    for (const t of [undefined, '', orderHead(undefined, 'deliver'), '*Kia Rio*\n1. BELT\nPRICE ONLY — not an order yet.', 'order 512']) expect(shopWord(t)).toBeUndefined();
  });
});

describe('the days of return', () => {
  const back = (t: string, pickup = false) => termsSaid(t, noon, pickup).returnDays;
  it('said plainly', () => {
    for (const [t, n] of [['7 days return', 7], ['return within 3 days', 3], ['Return 10 days ok', 10], ['3 days for checking and return', 3], ['1 week exchange', 7], ['only 2 days return', 2], ['return policy: 14 days', 14], ['one day return only', 1]] as const) expect(back(t), t).toBe(n);
    for (const t of ['no return', 'No returns', 'not returnable', 'no return no exchange', 'return not possible', 'return is not possible bro', 'sorry no return']) expect(back(t), t).toBe(0);
  });
  it('a bare «7 days» — only when nothing else was asked', () => {
    expect(back('7 days', true)).toBe(7);
    expect(back('ok, 3 days max', true)).toBe(3);
    expect(back('7 days')).toBeUndefined();
  });
  it('not guessed', () => {
    for (const t of ['no return if opened', 'electric parts no return', 'I will return tomorrow', 'no problem', 'ok', 'when you return', '1 day order', 'return no problem', 'no return without invoice', '90 days return', 'return no prob', 'return not a problem', 'return is not an issue', 'return no tension', 'no return charges', 'no return charges within 7 days', 'free return no charges', 'no exchange charge', 'no replacement available, only original', 'replacement 2 days', 'replacement in 2 days order', '1 day for replacement', 'warranty 1 month replacement', 'no 7 days return', 'no 7 days return brother, only same day', 'order 5 days return no', 'old compressor return in 2 days', 'you returned it 3 days ago', 'driver will return in 1 day', 'refund in 7 days to your card', 'electronic parts no return', 'no return for electronic items', 'no return for glass', 'you did not return my old part', 'last part not return yet', 'You have not returned the injector', 'no return if opened', '7 days return?', 'can return?']) expect(back(t), t).toBeUndefined();
  });
});

describe('when it comes', () => {
  const at = (t: string, from = noon) => termsSaid(t, from).at;
  it('minutes, hours, today, tomorrow, an hour of the day', () => {
    expect(at('1 HOUR ORDER')).toBe(dubaiAt('2026-12-23', 13));
    expect(at('ok boss 30 mins')).toBe(dubaiAt('2026-12-23', 12, 30));
    expect(at('maybe after 10, 15 minutes, okay?')).toBe(dubaiAt('2026-12-23', 12, 15));
    expect(at('1-2 hours')).toBe(dubaiAt('2026-12-23', 14));
    expect(at('tomorrow morning')).toBe(dubaiAt('2026-12-24', 10));
    expect(at('Tomorrow')).toBe(dubaiAt('2026-12-24', 12));
    expect(at('today evening')).toBe(dubaiAt('2026-12-23', 18));
    expect(at('at 5')).toBe(dubaiAt('2026-12-23', 17));
    expect(at('5:30 pm')).toBe(dubaiAt('2026-12-23', 17, 30));
    expect(at('17:00')).toBe(dubaiAt('2026-12-23', 17));
    expect(at('tomorrow at 9')).toBe(dubaiAt('2026-12-24', 9));
    for (const [t, day, h, m] of [['tomorrow 9', 24, 9], ['tomorrow 9.30', 24, 9, 30], ['tomorrow 5', 24, 17], ['tomorrow at 7 in the morning', 24, 7], ['tomorrow morning at 7', 24, 7], ['tomorrow afternoon', 24, 15], ['today 4', 23, 16], ['tonight 10', 23, 22], ['1.5 hours', 23, 13, 30], ['half hour', 23, 12, 30], ['1 hour 30 minutes', 23, 13, 30], ['my driver will reach 4 pm', 23, 16], ['evening delivery', 23, 18], ['HE COME 3PM', 23, 15], ['only tomorrow', 24, 12]] as const) expect(at(t), t).toBe(dubaiAt(`2026-12-${day}`, h, m ?? 0));
  });
  it('not guessed', () => {
    for (const t of ['ok', 'noted', 'tomorrow is off', 'tomorrow I will update', 'No brother, today is all delivery men off', 'closed today', 'not today', 'at 9', '180+tax', '205/55R16', 'by 180', '7 days return', 'only for today', 'tomorrow morning oke ?', '90+ tax 1 hour order', 'RADIATOR --- 210 TAIWAN\n1 HOUR ORDER\n+TAX', 'Thank you for reaching out to us\nStore timing\n8:00 AM to 9:00 PM', '[11:51 AM, 11/9/2026] shop: ok', '450 aed today', '24 hours return', 'saturday at 11 am', 'sunday 5 pm', '26 dec 10 am', 'on 25 at 10 am', 'delivery next day 5 pm', '2 days order, 5 pm', '1/2 hour', 'Good evening', 'good evening sir, order received', 'evening boss', 'have a nice evening', 'send money today', 'please transfer today', 'cash today', 'cheque tomorrow', 'see you tomorrow', 'driver today sick', 'driver today, sick', 'today many orders sir', 'stock finished today', 'sent 10 minutes ago', 'driver left 10 min ago', 'sold 1 hour ago', 'yesterday at 5 pm sent', 'your driver waiting 30 min', 'lunch 1 hour', 'prayer time 20 min', 'we are here until 7 pm', 'offer valid 24 hours', 'I hold for you until 5 pm', 'order before 2 pm, same day', 'send your driver at 4 pm', 'Account 12:34', '2 min order qty', 'at 20 dirham', 'by 5 box', 'You need today?', 'you collect today?', 'when you want? today?', 'tomorrow ok?', 'you want today or tomorrow?', '2 today', 'please send trn\ntoday']) expect(at(t), t).toBeUndefined();
  });
  it('we collect it — when was not asked', () => {
    expect(termsSaid('1 hour. 7 days return', noon, true)).toEqual({ returnDays: 7 });
    expect(termsSaid('1 hour. 7 days return', noon)).toEqual({ returnDays: 7, at: dubaiAt('2026-12-23', 13) });
  });
  it('our order pasted back with an answer under it', () => {
    expect(termsSaid(`${orderHead(512, 'deliver')}\n1. BELT — 90.00 AED + VAT\n${WHEN_HERE}\n${RETURN_ASK}\nThank you!`, noon)).toEqual({});
  });
});

describe('an old price', () => {
  it('«same» — it holds; «yes» — only right after the question; «no» — not any more; the rest — nothing', () => {
    for (const t of ['Yes same price', 'same', 'ok same', 'still same', 'Yes, all same 👍', 'price is the same bro']) expect(stillSaid(t), t).toBe('same');
    for (const t of ['yes', 'YES BOSS', 'yes available', 'correct']) expect(stillSaid(t), t).toBe('yes');
    for (const t of ['no', 'not same', 'price increased', 'price changed bro', 'yes but not front', 'sorry sold', 'finished']) expect(stillSaid(t), t).toBe('no');
    for (const t of ['yes but 190', '190', 'ok', 'ok bro', 'bro', 'sir', 'habibi price', 'available', 'available?', 'price?', 'same price?', 'is it available?', 'Still?', 'yes?', 'let me check', 'yes only front', '', '?', 'wait', 'thank you']) expect(stillSaid(t), t).toBeUndefined();
  });
  it('old — from three days, not a trifle', () => {
    const now = '2026-12-23T08:00:00.000Z';
    expect(priceOldDays('2026-12-20T08:00:00.000Z', 100_00, now)).toBe(3);
    expect(priceOldDays('2026-12-20T09:00:00.000Z', 100_00, now)).toBeUndefined();
    expect(priceOldDays('2026-12-01T09:00:00.000Z', 99_00, now)).toBeUndefined();
    expect(priceOldDays(undefined, 500_00, now)).toBeUndefined();
  });
  it('its age: the answer it was read from, his «same» since; typed by hand — none', () => {
    const o = { id: 'o1', kind: 'oem' as const, costFils: 18000, supplierId: 's', msg: 'false_971500000001@c.us_AA' };
    const asks = [{ id: 'a', supplierId: 's', phone: '971500000001', at: '2026-12-01T00:00:00.000Z', items: ['i'], text: '', via: 'server' as const, replies: [{ id: o.msg, at: '2026-12-02T00:00:00.000Z', text: '180', lines: 1 }] }];
    expect(priceSaidAt({}, { offer: o, costFils: 18000 }, asks)).toBe('2026-12-02T00:00:00.000Z');
    expect(priceSaidAt({}, { offer: { ...o, still: '2026-12-20T00:00:00.000Z' }, costFils: 18000 }, asks)).toBe('2026-12-20T00:00:00.000Z');
    expect(priceSaidAt({}, { offer: o, costFils: 17000 }, asks)).toBeUndefined();
    expect(priceSaidAt({ costBy: { offer: 'gone', fils: 17000, at: '2026-12-03T00:00:00.000Z' } }, { costFils: 17000 })).toBe('2026-12-03T00:00:00.000Z');
  });
});
