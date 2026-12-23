import { describe, expect, it } from 'vitest';
import { partsRequestText } from '../services/messages';
import { supplierOrderText } from './supplierOrder';
import { isTyre, kindOnly, netUnit, numbersSaid, ownLines, parseReply, saysPrice, type AskLine, type ParsedReply, plainAnswer } from './supplierReply';

/*
 * The suppliers' answers in the formats the garage's own suppliers use (read in its WhatsApp, v0.79) — every car,
 * VIN, part and price here is made up.
 */

const ask = (...names: [string, number?, string?][]): AskLine[] => names.map(([name, qty = 1, number]) => ({ name, qty, number }));
/** What each line got, short: index → "kind price xqty vat days note". */
const short = (r: ParsedReply) =>
  Object.fromEntries(
    r.lines.map((l) => [
      l.index,
      l.offers.map((o) =>
        [o.na ? 'NA' : o.pending ? 'WAIT' : `${o.kindSaid ? o.kind : `${o.kind}?`} ${o.unitFils !== undefined ? o.unitFils / 100 : '-'}${o.qty ? ` x${o.qty}` : ''} ${o.vat}`, o.days !== undefined ? `d${o.days}` : '', o.brand ? `[${o.brand}]` : '', o.note ? `«${o.note}»` : ''].filter(Boolean).join(' '),
      ),
    ]),
  );

describe('our list copied back, a price on each line', () => {
  it('«---» between the name and the price, «NA», «+TAX» for all, a delivery time', () => {
    const r = parseReply('WVWZZZ1KZ8W000001\n\n1. GEAR FILTER ---165  1  HOUR ORDER\n2. TRANSMISSION OIL COOLER --- NA\n     \n+TAX', ask(['GEAR FILTER'], ['TRANSMISSION OIL COOLER']));
    expect(short(r)).toEqual({ 0: ['aftermarket? 165 net d0 «1 HOUR ORDER»'], 1: ['NA'] });
    expect(r.vatAll).toBe('net');
    expect(r.unmatched).toEqual([]);
  });

  it('a size or an oil grade in the line is not a price; a missing price is no answer', () => {
    const r = parseReply(
      '*Kia Sorento 2018*\nVIN: KNAPM81ABJA000002\n\n1. GEAR OIL ATF 5LTR --- 120\n2. DIFFERENTIAL FRONT OIL ---  4 LITR 130\n3. TRANSFER CASE REAR OIL --- CHECKING\n4. BRAKE FLUID 4LTR --- DOT 3 TOYOTA 25*4\n5. STEERING POWER OIL ---  50\n+TAX',
      ask(['GEAR OIL ATF 5LTR'], ['DIFFERENTIAL FRONT OIL'], ['TRANSFER CASE REAR OIL'], ['BRAKE FLUID 4LTR', 4], ['STEERING POWER OIL']),
      { make: 'Kia' },
    );
    expect(short(r)).toEqual({
      0: ['aftermarket? 120 net'],
      1: ['aftermarket? 130 net'],
      2: ['WAIT'],
      3: ['aftermarket 25 x4 net [TOYOTA] «DOT»'],
      4: ['aftermarket? 50 net'],
    });
  });

  it('several kinds on a line: «org 295x1/dupl 155x1», «org 265+» (+ is VAT on top)', () => {
    const r = parseReply(
      '1. FRONT BRAKE PADS ORIGINAL  org 265+\n2. FRONT LOW ARM LEFT AND RIGHT  org 295x1/dupl 155x1\n3. FRONT LINK ROD LEFT & RIGHT  org 195x1/dupl 55x1\n4. FENDER COVER RIGHT AND LEFT  dupl 60x1',
      ask(['FRONT BRAKE PADS ORIGINAL'], ['FRONT LOW ARM LEFT AND RIGHT'], ['FRONT LINK ROD LEFT & RIGHT'], ['FENDER COVER RIGHT AND LEFT']),
    );
    expect(short(r)).toEqual({
      0: ['oem 265 net'],
      1: ['oem 295 x1 unsaid', 'aftermarket 155 x1 unsaid'],
      2: ['oem 195 x1 unsaid', 'aftermarket 55 x1 unsaid'],
      3: ['aftermarket 60 x1 unsaid'],
    });
  });

  it('price × quantity either way round; a brand is aftermarket; the requested quantity tells which side is which', () => {
    const r = parseReply(
      '*Hyundai Elantra 2017*\nVIN: KMHD84LF5HU000003\n\n1. SPARK PLUG ORIGINAL × 4  25x4 org  15x4  ngk\n2. IGNITION COIL  100x4 dupli\n\nPrice and availability, please: original / aftermarket?',
      ask(['SPARK PLUG ORIGINAL', 4], ['IGNITION COIL', 4]),
    );
    expect(short(r)).toEqual({ 0: ['oem 25 x4 unsaid', 'aftermarket 15 x4 unsaid [NGK]'], 1: ['aftermarket 100 x4 unsaid'] });
    const q = parseReply('1. SPARK PLUG ORIGINAL 4X20+VAT\n2. IGNITION COIL 4X360+VAT     4X130+VAT', ask(['SPARK PLUG ORIGINAL', 4], ['IGNITION COIL']));
    expect(short(q)).toEqual({ 0: ['oem? 20 x4 net'], 1: ['aftermarket? 360 x4 net', 'aftermarket? 130 x4 net'] });
  });

  it('our quantity and part number echoed are not prices', () => {
    const r = parseReply('1. FRONT LINK ROD LEFT & RIGHT × 2 (K0000001)  85x2 org\n2. VALVE COVER GASKET (P0000002)  60', ask(['FRONT LINK ROD LEFT & RIGHT', 2, 'K0000001'], ['VALVE COVER GASKET', 1, 'P0000002']));
    expect(short(r)).toEqual({ 0: ['oem 85 x2 unsaid'], 1: ['aftermarket? 60 unsaid'] });
  });

  it('a part number with «NA» after it', () => {
    const r = parseReply('21606-00X0B--------NA', ask(['TRANSMISSION COOLER']));
    expect(short(r)).toEqual({ 0: ['NA'] });
  });
});

describe('without the names', () => {
  it('the lines in order: «440+VAT ORG---DUP-295+VAT ⏎ 290+VAT ORG»', () => {
    const r = parseReply('440+VAT  ORG---DUP-295+VAT\n290+VAT  ORG', ask(['CLUTCH CYLINDER DOWNSIDE AND UP', 2], ['BRAKE FLUID 1LTR', 2]));
    expect(short(r)).toEqual({ 0: ['oem 440 net', 'aftermarket 295 net'], 1: ['oem 290 net'] });
  });

  it('a word of the part instead of its number: «gasket 85 ⏎ seal 55», then «original» for both', () => {
    const r = parseReply('gasket   85\nseal   55\noriginal', ask(['VALVE COVER GASKET'], ['AXLE SEAL ORIGINAL RIGHT SIDE']));
    expect(short(r)).toEqual({ 0: ['oem 85 unsaid'], 1: ['oem 55 unsaid'] });
    expect(r.kindAll).toBe('oem');
  });

  it('one part asked: a bare price, a price with its size, «50+50=100 ⏎ ORIGINAL»', () => {
    expect(short(parseReply('40', ask(['OIL FILTER'])))).toEqual({ 0: ['aftermarket? 40 unsaid'] });
    expect(short(parseReply('60   1 LITER', ask(['GEAR OIL'])))).toEqual({ 0: ['aftermarket? 60 unsaid'] });
    expect(short(parseReply('50+50=100\nORIGINAL', ask(['ENGINE BELT', 2])))).toEqual({ 0: ['oem 50 x2 unsaid'] });
  });

  it('«not available» to the whole request; «sorry, no have for this car»; «out of stock»', () => {
    expect(short(parseReply('NOT AVAILABLE', ask(['GEAR FILTER'], ['TRANSMISSION COOLER'])))).toEqual({ 0: ['NA'], 1: ['NA'] });
    expect(short(parseReply('soryy no have for this car', ask(['ENGINE BELT'])))).toEqual({ 0: ['NA «for this car»'] });
    expect(short(parseReply('Soryy out of stock', ask(['TRANSMISSION COOLER'])))).toEqual({ 0: ['NA'] });
    expect(short(parseReply('ONLY HONDA', ask(['TRANSMISSION COOLER'])))).toEqual({ 0: ['NA «ONLY HONDA»'] });
  });

  it('what cannot be told which part it is about is left as words', () => {
    const r = parseReply('80  4l', ask(['VALVE COVER GASKET'], ['AXLE SEAL']));
    expect(r.lines).toEqual([]);
    expect(r.unmatched).toEqual(['80  4l']);
    const set = parseReply('750+TAX SET', ask(['CLUTCH PLATE'], ['PRESSURE PLATE'], ['CLUTCH BEARING']));
    expect(set.lines).toEqual([]);
    expect(set.unmatched).toEqual(['750+TAX SET']);
  });

  it('a greeting or an «ok» is no answer', () => {
    expect(parseReply('OK', ask(['A'])).ack).toBe(true);
    expect(parseReply('Good day! Thank you for reaching out. My name is Sam, and I will be assisting you today.', ask(['A'], ['B'])).lines).toEqual([]);
  });
});

describe('words of the answer', () => {
  it('«with VAT» and «incl. VAT» are gross; the cost is kept without it', () => {
    const r = parseReply('105 incl vat', ask(['OIL FILTER']));
    expect(r.lines[0].offers[0].vat).toBe('gross');
    expect(netUnit(r.lines[0].offers[0], 'net', 500)).toBe(10000);
    expect(netUnit({ unitFils: 10000, vat: 'unsaid' }, 'net', 500)).toBe(10000);
    expect(netUnit({ unitFils: 10500, vat: 'unsaid' }, 'gross', 500)).toBe(10000);
  });

  it('thousands, a decimal, the currency', () => {
    expect(short(parseReply('1,250 AED', ask(['GEARBOX'])))).toEqual({ 0: ['aftermarket? 1250 unsaid'] });
    expect(short(parseReply('12.5 dhs each', ask(['BULB'])))).toEqual({ 0: ['aftermarket? 12.5 unsaid'] });
  });

  it('days: tomorrow, «2 days»', () => {
    expect(short(parseReply('320 org tomorrow', ask(['RADIATOR'])))).toEqual({ 0: ['oem 320 unsaid d1'] });
    expect(short(parseReply('320 dup 2 days', ask(['RADIATOR'])))).toEqual({ 0: ['aftermarket 320 unsaid d2'] });
  });

  it('the kind alone, in a message of its own', () => {
    expect(kindOnly('original')).toBe('oem');
    expect(kindOnly('Original better')).toBe('oem');
    expect(kindOnly('japan duplicate')).toBe('aftermarket');
    expect(kindOnly('Original 380')).toBeUndefined();
    expect(kindOnly('Is this price fair?')).toBeUndefined();
  });
});

describe('v1.04: what the garage’s suppliers wrote that was read wrong (28/11, made-up parts and prices)', () => {
  it('a set priced part by part is one price, their sum; «a+b=c» — c', () => {
    expect(short(parseReply('150+80+75+80', ask(['ENGINE MOUNT FULL SET'])))).toEqual({ 0: ['aftermarket? 385 unsaid «150+80+75+80»'] });
    expect(short(parseReply('MARKED CLIPS   55+35\n\n+VAT  ON ORDER TOMORROW', ask(['MARKED CLIPS'])))).toEqual({ 0: ['aftermarket? 90 net «55+35»'] });
    expect(short(parseReply('60+40=100', ask(['CV BOOT KIT'])))).toEqual({ 0: ['aftermarket? 100 unsaid «60+40=100»'] });
  });

  it('not prices: sizes, our quantity echoed, a percentage, «2 types», a bill', () => {
    expect(parseReply('which size need??? std/0.50/0.25', ask(['CONNECTING ROD BEARING 12PCS'])).lines).toEqual([]);
    expect(short(parseReply('SHOCK MOUNTING FRONT BOTH × 2....265', ask(['SHOCK MOUNTING FRONT BOTH', 2])))).toEqual({ 0: ['aftermarket? 265 unsaid'] });
    expect(parseReply('Boss, two point something is percentage, 2 point something percentage for the card machine', ask(['AXLE BOOT'])).lines).toEqual([]);
    expect(parseReply('2 type showing', ask(['GEAR FILTER'])).lines).toEqual([]);
    expect(parseReply('CAN YOU SEND ME RECIPE FOR 358 PLZ', ask(['FRONT BRAKE PADS'])).lines).toEqual([]);
    // «TRANSFER CASE» is a part, not money sent
    expect(short(parseReply('TRANSFER CASE OIL 95', ask(['TRANSFER CASE OIL'])))).toEqual({ 0: ['aftermarket? 95 unsaid'] });
  });

  it('«140X× 2», «AFTER MARKET» in two words, «ONLY TOMORROW» is when, not «none»', () => {
    expect(short(parseReply('5. REAR SHOCK ABSORBERS LEFT AND RIGHT 140X× 2', ask(['A'], ['B'], ['C'], ['D'], ['REAR SHOCK ABSORBERS LEFT AND RIGHT', 2])))).toEqual({ 4: ['aftermarket? 140 x2 unsaid'] });
    expect(short(parseReply('295+TAX AFTER MARKET', ask(['AC EVAPORATOR ORIGINAL'])))).toEqual({ 0: ['aftermarket 295 net'] });
    expect(parseReply('ONLY TOMORROW', ask(['RADIATOR BOTTLE'])).lines).toEqual([]);
    expect(short(parseReply('ONLY HONDA', ask(['RADIATOR BOTTLE'])))).toEqual({ 0: ['NA «ONLY HONDA»'] });
  });

  it('what the talk was about (`focus`): a bare price or «na» is that line’s; words naming a part are not put there', () => {
    const lines = ask(['RADIATOR CAP'], ['RADIATOR BOTTLE']);
    expect(short(parseReply('20+TAX DUP', lines, { focus: [0] }))).toEqual({ 0: ['aftermarket 20 net'] });
    expect(short(parseReply('MME000001  NOT AVL', lines, { focus: [1] }))).toEqual({ 1: ['NA'] });
    // without it — as before: a bare price is nobody's, «na» is the whole request's
    expect(parseReply('20+TAX DUP', lines).lines).toEqual([]);
    expect(short(parseReply('NOT AVL', lines))).toEqual({ 0: ['NA'], 1: ['NA'] });
    const three = ask(['RADIATOR CAP'], ['GEAR FILTER'], ['TRANSMISSION OIL COOLER']);
    expect(parseReply('GEAR OIL 240 ORG', three, { focus: [0] }).lines).toEqual([]);
  });

  it('the numbers a message says (what the AI may take a price from)', () => {
    expect(numbersSaid('95x2 nsk').sort((a, b) => a - b)).toEqual([2, 95, 190]);
    expect(numbersSaid('150+80+75+80')).toContain(385);
  });
});

describe('what is not this request', () => {
  it('a list numbered past the request’s own parts answers another request', () => {
    const r = parseReply('1. FRONT BRAKE PADS  org 265+\n2. FRONT LOW ARM  dupl 155x1', ask(['OIL FILTER']));
    expect(r.other).toBe(true);
    expect(r.lines).toEqual([]);
  });
  it('«na» to the whole request is said so (for the parts not answered yet)', () => {
    const r = parseReply('na', ask(['A'], ['B'], ['C']));
    expect(r.naAll).toBe(true);
    expect(r.lines.map((l) => l.index)).toEqual([0, 1, 2]);
  });
});

const allNa = (r: ParsedReply) => r.lines.length > 0 && r.lines.every((l) => l.offers.every((o) => o.na));

describe('v1.94: what the garage’s suppliers wrote that was read wrong (its chats 18/12; made-up parts and prices)', () => {
  it('a price after dashes, after a word: «Gear oil ----240+», «GASKET-155», «VALVE-70X12»; a part number stays one', () => {
    expect(short(parseReply('Gear oil ----240+', ask(['GEAR OIL 4LTR'])))).toEqual({ 0: ['aftermarket? 240 net'] });
    const two = ask(['HEAD GASKET'], ['ENGINE VALVE', 12]);
    expect(short(parseReply('1. HEAD GASKET-155+VAT ORG\n2. ENGINE VALVE-70X12+VAT ORG', two))).toEqual({ 0: ['oem 155 net'], 1: ['oem 70 x12 net'] });
    expect(short(parseReply('bearing----135x1 dup', ask(['REAR WHEEL BEARING'])))).toEqual({ 0: ['aftermarket 135 x1 unsaid'] });
    expect(short(parseReply('4LTR-105', ask(['GEAR OIL 4LTR'])))).toEqual({ 0: ['aftermarket? 105 unsaid'] });
    expect(short(parseReply('90919-01253 --- 45', ask(['SPARK PLUG'])))).toEqual({ 0: ['aftermarket? 45 unsaid'] });
    // «DIN-80» — a battery's size; «= 730» is its price
    expect(short(parseReply('SF AGM DIN-80 = 730 +TAX', ask(['BATTERY'])))).toEqual({ 0: ['aftermarket? 730 net «SF AGM DIN»'] });
    // two prices with dashes between them
    expect(short(parseReply('LEFT SIDE-45-------------20', ask(['STEERING BOOT'])))).toEqual({ 0: ['aftermarket? 45 unsaid «LEFT SIDE»', 'aftermarket? 20 unsaid «LEFT SIDE»'] });
  });

  it('not prices: a phone, a time, under five dirhams, a battery’s DIN, our car line with its engine', () => {
    const one = ask(['FRONT BRAKE PADS']);
    expect(parseReply('DRIVER NUMBER 971 50 123 4567', one).lines).toEqual([]);
    expect(parseReply('📲 050 123 4567', one).lines).toEqual([]);
    expect(parseReply('is it okey 5.30', one).lines).toEqual([]);
    expect(parseReply('U CAN TAKE 1', one).lines).toEqual([]);
    expect(parseReply('After. 2. Hour', one).lines).toEqual([]);
    expect(parseReply('AFTER 3:30 TODAY', one).lines).toEqual([]);
    expect(short(parseReply('DIN 100  ---  595+TAX  AMARON', ask(['BATTERY'])))).toEqual({ 0: ['aftermarket 595 net [AMARON] «DIN»'] });
    expect(short(parseReply('*Toyota Hilux 2019 2.4L 2GD*\nVIN: MR0000000000000001\n1. FRONT BRAKE PADS ORIGINAL ---240+tax', one))).toEqual({ 0: ['oem 240 net'] });
    // «Dh:190» is a price
    expect(short(parseReply('Dh:190 Dupl', one))).toEqual({ 0: ['aftermarket 190 unsaid'] });
  });

  it('products: «395*2 / 75*2» is not WhatsApp’s bold; «820 x 2 = 1640» — the sum is not a price of its own', () => {
    expect(short(parseReply('395*2 / 75*2', ask(['TIE ROD END', 2])))).toEqual({ 0: ['aftermarket? 395 x2 unsaid', 'aftermarket? 75 x2 unsaid'] });
    expect(short(parseReply('200 X 2 = 400', ask(['FRONT SHOCK ABSORBER', 2])))).toEqual({ 0: ['aftermarket? 200 x2 unsaid'] });
    expect(short(parseReply('1. AXLE BOOTS INNER 20× 2pcs', ask(['AXLE BOOTS INNER', 2])))).toEqual({ 0: ['aftermarket? 20 x2 unsaid'] });
    expect(short(parseReply('Ball joint 1p.50', ask(['LOW ARM BALL JOINT'])))).toEqual({ 0: ['aftermarket? 50 unsaid'] });
  });

  it('«no» alone right after our request is «not available» — only then', () => {
    const two = ask(['GEAR FILTER'], ['GEAR OIL 4LTR']);
    expect(short(parseReply('No', two, { direct: true }))).toEqual({ 0: ['NA'], 1: ['NA'] });
    expect(parseReply('No', two).lines).toEqual([]);
    expect(allNa(parseReply('no dealing', ask(['GEAR FILTER'])))).toBe(true);
    expect(allNa(parseReply('GEAR FILTER  NOT CUMING', ask(['GEAR FILTER'])))).toBe(true);
    // no one to bring it is not no part; «send only this» is not «only Honda»
    expect(parseReply('NOW NO HAVE DELIVERY MEN', ask(['GEAR FILTER'])).lines).toEqual([]);
    expect(parseReply('send only dis', ask(['GEAR FILTER'])).lines).toEqual([]);
  });

  it('kinds: misspelt and in the suppliers’ words; each kind its own price; «used» wins', () => {
    const one = ask(['RADIATOR']);
    expect(short(parseReply('250+TAX  TIWAN', one))).toEqual({ 0: ['aftermarket 250 net'] });
    expect(short(parseReply('80 PLUS TAX AFM', one))).toEqual({ 0: ['aftermarket 80 net'] });
        expect(parseReply('COPY NA', one).lines[0].offers[0]).toMatchObject({ na: true, kind: 'aftermarket', kindSaid: true });
    expect(short(parseReply('1. GEAR OIL----60 1 LTR ORG -----50  PLUS TAX GERMn', ask(['GEAR OIL'])))).toEqual({ 0: ['oem 60 unsaid', 'aftermarket 50 net'] });
    expect(short(parseReply('ENGINE FULL GASKET KIT ORIGINAL 390+VAT -----KOREA----160+VAT', ask(['ENGINE FULL GASKET KIT'])))).toEqual({ 0: ['oem 390 net', 'aftermarket 160 net'] });
    expect(short(parseReply('145+   AFTER MARKET--65', one))).toEqual({ 0: ['aftermarket? 145 net', 'aftermarket 65 unsaid'] });
    expect(short(parseReply('700 used original', one))).toEqual({ 0: ['used 700 unsaid'] });
    expect(short(parseReply('ONE OTHER BRAND  295', one))).toEqual({ 0: ['aftermarket 295 unsaid «ONE OTHER BRAND»'] });
    expect(short(parseReply('Front shock - 820 x 2\nBoth company order', ask(['FRONT SHOCK ABSORBERS', 2])))).toEqual({ 0: ['oem 820 x2 unsaid'] });
    // a price to a line asked «USED» is a used part’s
    expect(short(parseReply('motor 350', ask(['ABS BRAKE MOTOR USED'])))).toEqual({ 0: ['used 350 unsaid'] });
  });

  it('the kind said with our list sent back: its last line cut to one kind, «+TAX DUPLICATE»', () => {
    const two = ask(['STEERING PUMP'], ['STEERING PIPE']);
    const r = parseReply('*Honda Civic 2010*\nVIN: SHH00000000000001\n1. STEERING PUMP 360\n2. STEERING PIPE 200\nPrice and availability, please:  aftermarket?', two);
    expect(short(r)).toEqual({ 0: ['aftermarket 360 unsaid'], 1: ['aftermarket 200 unsaid'] });
    // the whole line, both kinds — ours, says nothing
    expect(short(parseReply('1. STEERING PUMP 360\nPrice and availability, please: original / aftermarket?', two))).toEqual({ 0: ['aftermarket? 360 unsaid'] });
    expect(short(parseReply('FRONT RIGHT LOWER ARM .... 325\n+TAX       DUPLICATE     1 HOUR ORDER', ask(['FRONT RIGHT LOWER ARM'])))).toEqual({ 0: ['aftermarket 325 net'] });
  });

  it('which line: «Fr»/«Rr», the part all of whose words are named, the one no other line named, litres', () => {
    const shocks = ask(['FRONT SHOCK ABSORBERS', 2], ['REAR SHOCK ABSORBERS', 2], ['FRONT LINK ROD', 2]);
    expect(short(parseReply('Fr shock ..285X2\nRr shock …180X2\nFr link rod ..75X2', shocks))).toEqual({ 0: ['aftermarket? 285 x2 unsaid «Fr»'], 1: ['aftermarket? 180 x2 unsaid «Rr»'], 2: ['aftermarket? 75 x2 unsaid «Fr»'] });
    const gear = ask(['GEAR OIL', 8], ['GEAR FILTER'], ['OIL PAN GEAR GASKET']);
    expect(short(parseReply('Gear oil. 60 x 8', gear))).toEqual({ 0: ['aftermarket? 60 x8 unsaid'] });
    const pair = ask(['FRONT SHOCK ABSORBERS', 2], ['FRONT SHOCK MOUNT', 2]);
    expect(short(parseReply('Front shock   - 820 x 2 = 1640\nShock mount  - 240 x 2 = 480', pair))).toEqual({ 0: ['aftermarket? 820 x2 unsaid'], 1: ['aftermarket? 240 x2 unsaid'] });
    expect(short(parseReply('5L  140', ask(['GEAR OIL 4LTR ATF3'], ['GEAR FILTER'])))).toEqual({ 0: ['aftermarket? 140 unsaid'] });
  });

  it('another part than ours is not put on ours', () => {
    // one line asked: the line naming another part
    const r = parseReply('FRONT WHEEL BEARING ---- 160*2  DUP\nTAPPET COVER SENSOR SEAL ----- 40\n+TAX', ask(['FRONT WHEEL BEARING', 2]));
    expect(short(r)).toEqual({ 0: ['aftermarket 160 x2 net'] });
    // our list sent back with a part added at its end: not another request, the added part left as words
    const cooler = parseReply('1. TRANSMISSION OIL COOLER .....275 DUPLICATE\n2. COOLANT TANK ..... 220\n3. COOLANT TANK CAP ..... 55\n+TAX', ask(['TRANSMISSION OIL COOLER'], ['COOLANT TANK']));
    expect(cooler.other).toBeUndefined();
    expect(short(cooler)).toEqual({ 0: ['aftermarket 275 net'], 1: ['aftermarket? 220 net'] });
    // a numbered line naming a part we did not ask (our list by hand had it, the job has not)
    const hand = parseReply('1. AXLE BOOTS INNER 20× 2pcs\n2. Tyre Bolts and Nuts x set ---20+', ask(['AXLE BOOTS INNER', 2], ['GEAR OIL 4LTR']));
    expect(short(hand)).toEqual({ 0: ['aftermarket? 20 x2 unsaid'] });
    // a number of our own line sent back with it is ours
    expect(parseReply('1. Gear Oil 6', ask(['GEAR OIL 4LTR']), { sent: '1. Gear Oil 6 ltr' }).lines).toEqual([]);
    expect(short(parseReply('1. ENGINE BELT 1432 --- 175', ask(['ENGINE BELT']), { sent: '1. ENGINE BELT 1432' }))).toEqual({ 0: ['aftermarket? 175 unsaid'] });
  });

  it('the kind our question asked: «Aftermarket» → «375»; «YES» to «Original?»; «200 new» to «check used» is not used', () => {
    const one = ask(['STEERING PUMP']);
    expect(short(parseReply('375', one, { kind: 'aftermarket' }))).toEqual({ 0: ['aftermarket 375 unsaid'] });
    expect(parseReply('YES', one, { kind: 'oem' })).toMatchObject({ ack: true, kindAll: 'oem', lines: [] });
    expect(parseReply('YES', one)).toMatchObject({ ack: true, lines: [] });
    expect(parseReply('YES', one).kindAll).toBeUndefined();
    expect(short(parseReply('200 new', one, { kind: 'used' }))).toEqual({ 0: ['aftermarket? 200 unsaid «new»'] });
    // the message’s own kind is stronger than our question
    expect(short(parseReply('375 org', one, { kind: 'aftermarket' }))).toEqual({ 0: ['oem 375 unsaid'] });
  });

  it('the AI is asked only about a message that may say a price', () => {
    expect(saysPrice('240+tax')).toBe(true);
    expect(saysPrice('A 5 PM')).toBe(false);
    expect(saysPrice('DRIVER NUMBER 971 50 123 4567')).toBe(false);
    expect(saysPrice('bank account 200266044, IBAN AE000000000000000000')).toBe(false);
    expect(saysPrice('15 MINUTS')).toBe(false);
  });
});

/** Read before v1.110 as prices — the cheapest was put as the line's cost by itself («will deliver 17:00» — 17 AED). */
describe('v1.110 (the calm-decisions audit, A20): times, years, our own order, return terms, one side', () => {
  const pads = ask(['FRONT BRAKE PADS']);

  it('a clock time is no price, a price beside it stays', () => {
    for (const t of ['will deliver 17:00', 'ok 16:30', 'Driver coming 16:00', 'come 5pm', 'come 5 pm', 'at 5.30 pm', 'driver at 17:00', 'after 5:30pm', 'before 16.30', 'driver coming at 6', 'shop open 9 to 10 pm', '5 p.m', 'will send by 14.10, 11:00', 'about 30 working days', 'from 9 to 6', 'we open 8.30 to 9'])
      expect(parseReply(t, pads).lines, t).toEqual([]);
    expect(short(parseReply('180 org driver coming 16:00', pads))).toEqual({ 0: ['oem 180 unsaid «driver coming»'] });
    expect(saysPrice('will deliver 17:00')).toBe(false);
    // «16.30» with no time word is money, a list's «2:45» its second line's price
    expect(short(parseReply('16.30', pads))).toEqual({ 0: ['aftermarket? 16.3 unsaid'] });
    expect(short(parseReply('1:130\n2:45', ask(['FRONT BRAKE PADS'], ['OIL FILTER'])))).toEqual({ 0: ['aftermarket? 130 unsaid'], 1: ['aftermarket? 45 unsaid'] });
    // …«5:30» alone to a list of five parts is not the fifth one's price
    expect(parseReply('5:30', ask(['A'], ['B'], ['C'], ['D'], ['E'])).lines).toEqual([]);
  });

  it('a year beside the car’s words is no price; a price of that size is', () => {
    const car = { make: 'Toyota', sent: '*Toyota Camry 2018*\nVIN: JTNB11HK5J3000001\n\n1. FRONT BRAKE PADS' };
    for (const t of ['camry 2018 brake pads', '2018 camry', 'for toyota 2015', 'camry 2015 to 2018 same', 'CAMRY-2018', 'nissan 2015 only', '2018 available']) expect(parseReply(t, pads, car).lines.flatMap((l) => l.offers.filter((o) => o.unitFils !== undefined)), t).toEqual([]);
    expect(short(parseReply('camry 2018 pads 180 org', pads, car))[0][0]).toMatch(/^oem 180 unsaid/);
    // the car as the job has it (asked by hand: our words named no car)
    expect(parseReply('hiace 2016', pads, { car: 'Toyota Hiace' }).lines).toEqual([]);
    const gearbox = ask(['GEARBOX USED']);
    expect(short(parseReply('2025 AED', gearbox, car))).toEqual({ 0: ['used 2025 unsaid'] });
    expect(short(parseReply('gearbox 2020 dup', gearbox, car))[0][0]).toContain('2020 unsaid');
    expect(short(parseReply('camry 2018 --- 2010+vat', gearbox, car))[0][0]).toMatch(/^used 2010 net/);
    expect(short(parseReply('toyota 2000 org', gearbox, car))[0][0]).toContain('2000 unsaid');
  });

  it('the number of our order is no price when our words said it', () => {
    expect(parseReply('order 512 ready', pads, { sent: 'order 512: front brake pads' }).lines).toEqual([]);
    expect(short(parseReply('order 350', pads, { sent: '1. FRONT BRAKE PADS' }))).toEqual({ 0: ['aftermarket? 350 unsaid'] });
  });

  it('our own order sent back is ours; what he wrote into it is his', () => {
    const text = supplierOrderText({ title: 'Toyota Camry 2018', vin: 'JTNB11HK5J3000001' }, [{ name: 'BRAKE PADS', qty: 1, kind: 'oem', costFils: 18000 }, { name: 'OIL FILTER', qty: 12, costFils: 125000 }], { by: 'pickup', at: 'today at 17:00' }, { name: 'TEST GARAGE LLC', trn: '100000000000003', address: 'Industrial 4, Dubai' });
    const two = ask(['BRAKE PADS'], ['OIL FILTER', 12]);
    for (const lines of [two, two.slice(0, 1)]) {
      const r = parseReply(text, lines, { make: 'Toyota' });
      expect(r.lines).toEqual([]);
      expect(r.other).toBeUndefined();
      expect(r.unmatched).toEqual([]);
    }
    expect(saysPrice(text)).toBe(false);
    expect(short(parseReply(text.replace('180.00 AED + VAT', '180.00 AED + VAT   195'), two))).toEqual({ 0: ['aftermarket? 195 unsaid'] });
    expect(short(parseReply(text.replace('1,250.00 AED + VAT each', '1,250.00 AED + VAT each NA'), two))).toEqual({ 1: ['NA'] });
    // v1.113: our price changed in our own line — his answer; the lines he left as they were — ours
    const mine = ownLines([text]);
    expect(parseReply(text, two, { mine }).lines).toEqual([]);
    expect(short(parseReply(text.replace('180.00 AED', '195.00 AED'), two, { mine }))).toEqual({ 0: ['aftermarket? 195 net'] });
    expect(short(parseReply(text.replace('1,250.00 AED', '1,300 AED'), two, { mine }))[1]?.[0]).toMatch(/1300 net/);
  });

  it('«only left» — that side is there; «nothing left» — not available', () => {
    const arm = ask(['LOWER ARM LEFT AND RIGHT', 2]);
    for (const t of ['only left', 'left only', 'only right side', 'right only', 'only front', 'have only left side']) {
      const o = parseReply(t, arm).lines[0]?.offers[0];
      expect(o?.na, t).toBeUndefined();
      expect(o?.unitFils, t).toBeUndefined();
      expect(o?.note, t).toMatch(/only/);
    }
    expect(short(parseReply('180 dup only left', arm))).toEqual({ 0: ['aftermarket 180 unsaid «only left»'] });
    expect(short(parseReply('only 1 left', pads))).toEqual({ 0: ['aftermarket? - unsaid «only 1 left»'] });
    expect(short(parseReply('180 org only 6 left', pads))).toEqual({ 0: ['oem 180 unsaid «only 6 left»'] });
    // the other side than the line's — not this part
    expect(short(parseReply('only rear', pads))).toEqual({ 0: ['NA «only rear»'] });
    for (const t of ['nothing left', 'no left', 'not left', 'no more left']) expect(allNa(parseReply(t, pads)), t).toBe(true);
    // a question, not an answer; «right» of time
    for (const t of ['so only left ?', 'you need lower arm only right ?', 'only right now']) expect(parseReply(t, arm).lines.filter((l) => l.offers.some((o) => !o.na)), t).toEqual([]);
    // to a request of several parts it says none of them «not available»
    expect(parseReply('only left', ask(['LOWER ARM'], ['OIL FILTER'])).lines).toEqual([]);
    expect(short(parseReply('lower arm only left', ask(['LOWER ARM'], ['OIL FILTER'])))).toEqual({ 0: ['aftermarket? - unsaid «only left»'] });
  });

  it('return and warranty terms are neither the delivery nor a price', () => {
    expect(short(parseReply('180, 7 days return', pads))).toEqual({ 0: ['aftermarket? 180 unsaid «7 days return»'] });
    expect(short(parseReply('180 org return 3 days', pads))).toEqual({ 0: ['oem 180 unsaid «return 3 days»'] });
    expect(short(parseReply('180 return within 10 days, 2 days order', pads))).toEqual({ 0: ['aftermarket? 180 unsaid d2 «return within 10 days»'] });
    expect(short(parseReply('180 dup no return', pads))).toEqual({ 0: ['aftermarket 180 unsaid «no return»'] });
    expect(short(parseReply('180 6 months warranty', pads))).toEqual({ 0: ['aftermarket? 180 unsaid «6 months warranty»'] });
    expect(parseReply('7 days return', pads).lines).toEqual([]);
  });
});

describe('v1.110 (the calm-decisions audit, Н2): tyres', () => {
  const tyre = ask(['TYRE 205/55R16', 4]);

  it('which line is a tyre', () => {
    for (const n of ['TYRE', 'TIRES 205/55R16', 'Шины', 'SPARE TYRE', '235/60 R18']) expect(isTyre(n), n).toBe(true);
    for (const n of ['TYRE PRESSURE SENSOR', 'TYRE BOLTS AND NUTS', 'TYRE VALVE', 'BRAKE PADS', 'TIE ROD']) expect(isTyre(n), n).toBe(false);
  });

  it('the size, the index and the year are no prices; the year, the country and the maker are kept', () => {
    expect(short(parseReply('205/55/16 2024 130 each', tyre))).toEqual({ 0: ['aftermarket? 130 unsaid «2024»'] });
    expect(short(parseReply('2025 china 150', tyre))).toEqual({ 0: ['aftermarket 150 unsaid «2025 · China»'] });
    expect(short(parseReply('Bridgestone 205/55R16 2025 japan 240', tyre))).toEqual({ 0: ['aftermarket 240 unsaid [BRIDGESTONE] «2025 · Japan»'] });
    expect(short(parseReply('205 55 16 91V 4x130', tyre))).toEqual({ 0: ['aftermarket? 130 x4 unsaid'] });
    expect(short(parseReply('195/65 R15 91 H 140+vat DOT 1224', tyre))).toEqual({ 0: ['aftermarket? 140 net «DOT 1224»'] });
    expect(short(parseReply('235/60R18 121/118S DOT 2024 indonesia 310 aed', tyre))).toEqual({ 0: ['aftermarket? 310 unsaid «2024 · Indonesia»'] });
    expect(short(parseReply('31x10.5R15 420', ask(['TYRE', 4])))).toEqual({ 0: ['aftermarket? 420 unsaid'] });
    expect(short(parseReply('205/55 130', tyre))).toEqual({ 0: ['aftermarket? 130 unsaid'] });
    expect(parseReply('205/55/16 2025 china', tyre).lines).toEqual([]);
  });

  it('two tyres on a line: each its own maker, year and country', () => {
    expect(short(parseReply('bridgestone 2025 japan 240 / linglong 2024 china 130', tyre))).toEqual({ 0: ['aftermarket 240 unsaid [BRIDGESTONE] «2025 · Japan»', 'aftermarket 130 unsaid [LINGLONG] «2024 · China»'] });
    expect(short(parseReply('240 michelin 2025 130 linglong 2024', tyre))).toEqual({ 0: ['aftermarket 240 unsaid [MICHELIN] «2025»', 'aftermarket 130 unsaid [LINGLONG] «2024»'] });
  });

  it('our list sent back, sizes telling two tyre lines apart', () => {
    expect(short(parseReply('1. TYRE 205/55R16 × 4 130', tyre))).toEqual({ 0: ['aftermarket? 130 unsaid'] });
    const two = ask(['TYRE 205/55R16', 2], ['TYRE 235/60R18', 2]);
    expect(short(parseReply('235/60/18 2025 200\n205/55/16 2024 130', two))).toEqual({ 0: ['aftermarket? 130 unsaid «2024»'], 1: ['aftermarket? 200 unsaid «2025»'] });
  });

  it('a list under each size («maker country year @price+vat», «Y26»)', () => {
    const list = '205/55R16\n\nRoadx China 2026 @210+vat\n\nBridgestone Japan Y25 @390+vat';
    const got = ['aftermarket 210 net [ROADX] «2026 · China»', 'aftermarket 390 net [BRIDGESTONE] «2025 · Japan»'];
    expect(short(parseReply(list, tyre))).toEqual({ 0: got });
    // two sizes asked and one listed: both prices are that size's, not one for each line
    const two = ask(['TYRE 235/60R18', 2], ['TYRE 205/55R16', 2]);
    expect(short(parseReply(list, two))).toEqual({ 1: got });
    expect(short(parseReply(`${list}\n235/60 R18\nRoadx China 2026 @310+vat`, two))).toEqual({ 0: ['aftermarket 310 net [ROADX] «2026 · China»'], 1: got });
    // a tyre and another part asked: the list is the tyre's, the part's line its own
    expect(short(parseReply(`${list}\nbattery 320`, ask(['TYRE 205/55R16', 4], ['BATTERY'])))).toEqual({ 0: got, 1: ['aftermarket? 320 unsaid'] });
    // another size than ours beside it
    const more = parseReply(`${list}\n215/65R17\nRoadx China 2026 @250+vat`, tyre);
    expect(short(more)).toEqual({ 0: got });
    expect(more.unmatched).toContain('Roadx China 2026 @250+vat');
  });

  it('only for tyres: the same numbers to another part are its prices', () => {
    expect(short(parseReply('2025', ask(['GEARBOX'])))).toEqual({ 0: ['aftermarket? 2025 unsaid'] });
    expect(short(parseReply('2025 AED', tyre))).toEqual({ 0: ['aftermarket? 2025 unsaid'] });
    expect(short(parseReply('tyre 2024 130\ngearbox --- 2025', ask(['TYRE', 4], ['GEARBOX'])))).toEqual({ 0: ['aftermarket? 130 unsaid «2024»'], 1: ['aftermarket? 2025 unsaid'] });
  });

  it('our request with its tyres’ line, sent back, is ours', () => {
    const text = partsRequestText({ make: 'Toyota', model: 'Camry', year: 2018 }, [{ titleEn: 'TYRE 205/55R16', qty: 4 }], { from: 'TEST GARAGE LLC' });
    const r = parseReply(text, tyre, { make: 'Toyota', sent: text });
    expect(r.lines).toEqual([]);
    expect(r.unmatched).toEqual([]);
    expect(short(parseReply(text.replace('× 4', '× 4  130 china 2025'), tyre, { sent: text }))).toEqual({ 0: ['aftermarket 130 unsaid «2025 · China»'] });
  });
});

describe('a real price beside a time, a year, a size (the review of v1.110)', () => {
  const one = ask(['SHOCK ABSORBER']);
  const about = { make: 'Toyota', car: 'Toyota Camry', sent: 'Toyota Camry 2018\n1. SHOCK ABSORBER' };
  const price = (text: string, asked = one, opts: Parameters<typeof parseReply>[2] = about) => Object.values(short(parseReply(text, asked, opts))).flat().map((x) => Number(/\d+(?:\.\d+)?/.exec(x)?.[0]));

  it.each([
    ['180 at 5 pm delivery', 180], ['today 180 by 6 pm', 180], ['180 at 10 am tomorrow', 180], ['180 5:30 pm', 180], ['350+vat at 6 pm delivery', 350], ['1. 180 by 6 pm today', 180],
    ['350 2018 model', 350], ['model 2018 350', 350], ['year 2018 350', 350], ['1. year 2018 180', 180],
    ['80 - 5 pm', 80], ['available 80 - 5 pm delivery', 80], ['org 85 and 6 pm delivery', 85], ['org 95 or 5 pm', 95],
    ['org 1990 toyota', 1990], ['2016-2018 180', 180], ['180 org (2015-2018)', 180], ['180 for 2016, 2017, 2018', 180], ['camry 2018, 180', 180], ['camry 2018 2000 org', 2000], ['camry 2018 / 2000 org', 2000], ['org toyota 1990 2 days', 1990],
    ['filter at 20 today', 20], ['at 20/- today', 20], ['at 12.50 today', 12.5], ['at 20 org today', 20],
    ['shock absorber org toyota 1990', 1990], ['2000 camry 2018', 2000],
  ] as [string, number][])('«%s» — %i', (text, fils) => expect(price(text)).toEqual([fils]));

  it('and still no price: the time, the year alone', () => {
    for (const t of ['will deliver 17:00', '5 to 6 pm', 'at 5 pm', 'camry 2018', '2016 camry available', 'driver coming at 6', 'open 9 to 6', '2015-2018 available', '2015 to 2018 same', 'camry 2018/2019 available', 'camry 2018, available', 'at 5.30 today']) expect(price(t), t).toEqual([]);
  });

  it('a list: each line its own', () => {
    expect(short(parseReply('shock 180 by 6 pm today\nfilter 25', ask(['SHOCK ABSORBER'], ['OIL FILTER']), about))).toMatchObject({ 0: [expect.stringContaining('aftermarket? 180')], 1: ['aftermarket? 25 unsaid'] });
    expect(short(parseReply('1. org toyota 1980\n2. 25', ask(['SHOCK ABSORBER'], ['OIL FILTER']), about))).toMatchObject({ 0: [expect.stringContaining('1980')], 1: [expect.stringContaining('25')] });
  });

  it('«2:50» is the second line’s price; the hour only when said so', () => {
    const three = ask(['SHOCK ABSORBER'], ['OIL FILTER'], ['FAN BELT']);
    const of = (t: string) => short(parseReply(t, three, about));
    expect(of('2:50\nothers na')[1]).toEqual([expect.stringContaining('50')]);
    expect(of('2:45 available')[1]).toEqual([expect.stringContaining('45')]);
    expect(of('2:20\nshock 180')).toMatchObject({ 0: [expect.stringContaining('180')], 1: [expect.stringContaining('20')] });
    expect(of('2:45 pm')).toEqual({});
    expect(of('driver 2:45')).toEqual({});
  });

  it('not sure — the AI is asked', () => {
    expect(saysPrice('2010 toyota agency', one, about)).toBe(true);
    expect(saysPrice('camry 2018 available', one, about)).toBe(false);
  });

  it.each([
    ['245 2024', 245], ['130 aed 2024 china', 130], ['bridgestone 260 aed 2025', 260], ['bridgestone 2024, 260', 260], ['2024, 130', 130], ['215 2023', 215], ['245 2024+vat', 245], ['205/55r16 bridgestone 235 2024', 235], ['bridgestone 245/2024', 245], ['bridgestone 245 2024 made in japan with fitting', 245],
    ['bridgestone year 2025 240', 240], ['bridgestone 240 2025 year japan', 240], ['dot 24 240', 240],
  ] as [string, number][])('a tyre: «%s» — %i', (text, aed) => expect(price(text, ask(['TYRE 205/55R16', 4]), {})).toEqual([aed]));

  it('two tyres, each with its year and price', () => {
    expect(short(parseReply('2025 bridgestone 245 2024 bridgestone 215', ask(['TYRE 205/55R16', 4])))).toEqual({ 0: ['aftermarket 245 unsaid [BRIDGESTONE] «2025»', 'aftermarket 215 unsaid [BRIDGESTONE] «2024»'] });
  });
});

describe('v1.113: an answer to «is your price still the same?», wholly understood or not', () => {
  const two = ['WATER PUMP', 'THERMOSTAT'];
  it('plain', () => {
    for (const w of ['235', '235+vat', '235 aed', 'AED 235', 'now 235', 'sorry bro now 235', 'increased 235', '235 org', 'org 235', '235 org 90 dup', 'original 235\ncopy 130', '1,250', 'not available', 'sorry not available', 'no stock now', 'NOT AVL', 'out of stock', 'finished', '65 each', 'last price 235', 'original not available', 'copy no stock']) expect(plainAnswer(w, ['WATER PUMP']), w).toBe(true);
    for (const w of ['1. 235\n2. 65', 'pump 235\nthermostat 65', '1. 220\n2. not available', 'thermostat not available', 'not available', '1- 235\n2- 65']) expect(plainAnswer(w, two), w).toBe(true);
  });
  it('not plain', () => {
    for (const w of ['235 copy 130', '235/130', '20 more', '120 total', '120 for 2', '235 tomorrow', 'come 235', 'no have copy', 'dont have copy', 'not available original', 'not finished', 'available after 45', 'i think 235 or 240', 'original not available, copy 130']) expect(plainAnswer(w, ['WATER PUMP']), w).toBe(false);
    for (const w of ['only pump', 'have only pump', 'one not available', 'some not available', 'all not available except pump', 'pump same\nother not available', '1 same\n2 not available', 'pump no have, thermostat same', 'pump 235 thermostat 65', 'pump 220\nnot available', 'org 235\ncopy 130', 'left not available', 'rear finished']) expect(plainAnswer(w, two), w).toBe(false);
  });
});
