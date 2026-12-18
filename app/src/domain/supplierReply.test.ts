import { describe, expect, it } from 'vitest';
import { kindOnly, netUnit, numbersSaid, parseReply, saysPrice, type AskLine, type ParsedReply } from './supplierReply';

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
