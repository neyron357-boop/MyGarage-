import { describe, expect, it } from 'vitest';
import {
  chatFound,
  searchWordsOf,
  firstUnread,
  searchDigits,
  applyEvent,
  chatRole,
  chatIdOf,
  chatTitle,
  clock,
  fileSize,
  filterChats,
  groupDays,
  kindOf,
  marks,
  nameMentions,
  wireMentions,
  mergeMessages,
  msgKey,
  orderChats,
  peopleIndex,
  albumRows,
  emojiOnly,
  plainWords,
  previewOf,
  sendKind,
  tabCounts,
  ticksOf,
  unreadTotal,
  waDigits,
  whoOf,
  folderOf,
  folderChats,
  folderCounts,
  DESK_FOLDERS,
  personalChats,
  sideCounts,
  sideOf,
  type WaChat,
  type WaLists,
  type WaMessage,
} from './whatsapp';

const chat = (id: string, over: Partial<WaChat> = {}): WaChat => ({
  id,
  name: '',
  group: id.endsWith('@g.us'),
  phone: id.endsWith('@c.us') ? id.split('@')[0] : '',
  unread: 0,
  t: 1000,
  archived: false,
  pinned: false,
  muted: false,
  self: false,
  last: null,
  ...over,
});
const msg = (id: string, over: Partial<WaMessage> = {}): WaMessage => ({ id, chat: '971501234567@c.us', t: 1000, me: false, type: 'chat', text: 'hi', ack: 0, ...over });

const people = peopleIndex([
  { kind: 'supplier', id: 's1', name: 'Al Noor Parts', phones: ['050 777 6655'] },
  { kind: 'customer', id: 'c1', name: 'Ali Hassan', phones: ['+971501234567', undefined] },
  { kind: 'driver', id: 'd1', name: 'Driver of Ali', phones: ['+971501234567'] },
  { kind: 'employee', id: 'e1', name: 'Rashid', phones: ['0559990000'] },
  { kind: 'customer', id: 'c2', name: 'No phone', phones: [''] },
]);

describe('whose chat', () => {
  it('a number as WhatsApp has it, however it was typed', () => {
    expect(waDigits('050 123 4567')).toBe('971501234567');
    expect(waDigits('+971 50 123 4567')).toBe('971501234567');
    expect(waDigits('00971501234567')).toBe('971501234567');
    expect(waDigits('')).toBe('');
    expect(waDigits(undefined)).toBe('');
    expect(waDigits('800 4444')).toBe('');
    expect(chatIdOf('050 123 4567')).toBe('971501234567@c.us');
    expect(chatIdOf('nothing')).toBe('');
  });

  it("the garage's people by number: a customer before a driver with the same number", () => {
    expect(whoOf(chat('971501234567@c.us'), people)).toEqual({ kind: 'customer', id: 'c1', name: 'Ali Hassan' });
    expect(whoOf(chat('971507776655@c.us'), people)?.kind).toBe('supplier');
    expect(whoOf(chat('971559990000@c.us'), people)?.kind).toBe('employee');
    expect(whoOf(chat('971500000000@c.us'), people)).toBeUndefined();
    expect(whoOf(chat('120363000000000001@g.us', { phone: '971501234567' }), people)).toBeUndefined();
    // WhatsApp hides the number in the id (@lid): the number the server found is what counts.
    expect(whoOf(chat('55512345678901@lid', { phone: '971501234567' }), people)?.id).toBe('c1');
  });

  it("the garage's name first, then WhatsApp's, then the number", () => {
    const c = chat('971501234567@c.us', { name: 'Ali wa' });
    expect(chatTitle(c, whoOf(c, people))).toBe('Ali Hassan');
    expect(chatTitle(chat('971500000000@c.us', { name: 'Unknown shop' }))).toBe('Unknown shop');
    expect(chatTitle(chat('971500000000@c.us'))).toBe('+971500000000');
  });
});

describe('the list', () => {
  const chats = [
    chat('971501234567@c.us', { t: 5, unread: 2 }),
    chat('971507776655@c.us', { t: 9, name: 'Noor' }),
    chat('120363000000000001@g.us', { t: 7, name: 'Garage team', unread: 1, muted: true }),
    chat('971500000000@c.us', { t: 8, name: 'Old chat', archived: true, unread: 4 }),
    chat('971551112233@c.us', { t: 1, name: 'Pinned one', pinned: true }),
  ];

  it('pinned on top, then the newest', () => {
    expect(orderChats(chats).map((c) => c.t)).toEqual([1, 9, 8, 7, 5]);
  });

  it('tabs: all without the archived, unread, customers, suppliers, groups', () => {
    const ids = (tab: Parameters<typeof filterChats>[1]['tab'], query = '') => filterChats(chats, { tab, query, people }).map((c) => c.id.split('@')[0]);
    // v0.99 (audit W3): a customer's unread chat first — above pinned and newer chats.
    expect(ids('all')).toEqual(['971501234567', '971551112233', '971507776655', '120363000000000001']);
    expect(ids('unread')).toEqual(['971501234567', '120363000000000001']);
    expect(ids('customers')).toEqual(['971501234567']);
    expect(ids('suppliers')).toEqual(['971507776655']);
    expect(ids('groups')).toEqual(['120363000000000001']);
  });

  it("a search: by the garage's name, WhatsApp's name, the number as it is said — and finds the archived", () => {
    const ids = (query: string) => filterChats(chats, { tab: 'all', query, people }).map((c) => c.id.split('@')[0]);
    expect(ids('ali')).toEqual(['971501234567']);
    expect(ids('NOOR')).toEqual(['971507776655']);
    expect(ids('050 777')).toEqual(['971507776655']);
    expect(ids('old')).toEqual(['971500000000']);
    expect(ids('zzz')).toEqual([]);
  });

  it('what waits to be read: by tab, and the badge without the muted and the archived', () => {
    expect(tabCounts(chats, people)).toEqual({ all: 2, unread: 2, customers: 1, suppliers: 0, groups: 1 });
    expect(unreadTotal(chats)).toBe(2);
  });
});

describe('a message in a few words', () => {
  it('kinds', () => {
    expect(kindOf('chat')).toBe('text');
    expect(kindOf('image')).toBe('photo');
    expect(kindOf('ptt')).toBe('voice');
    expect(kindOf('document')).toBe('file');
    expect(kindOf('call_log')).toBe('call');
    expect(kindOf('revoked')).toBe('gone');
    expect(kindOf('something_new')).toBe('other');
  });

  it("a line of the list: the words, a file's name, a voice message's length", () => {
    expect(previewOf({ type: 'chat', text: 'Car is\nready' })).toEqual({ kind: 'text', words: 'Car is ready' });
    expect(previewOf({ type: 'image', text: '' })).toEqual({ kind: 'photo', words: '' });
    expect(previewOf({ type: 'image', text: 'look' })).toEqual({ kind: 'photo', words: 'look' });
    expect(previewOf({ type: 'document', text: '', name: 'INV-2026-319.pdf' })).toEqual({ kind: 'file', words: 'INV-2026-319.pdf' });
    expect(previewOf({ type: 'ptt', text: '', sec: 67 })).toEqual({ kind: 'voice', words: '1:07' });
    expect(clock(5)).toBe('0:05');
    expect(clock(undefined)).toBe('0:00');
  });

  it('ticks', () => {
    expect(ticksOf({ ack: 0, pending: true })).toBe('wait');
    expect(ticksOf({ ack: 0 })).toBe('wait');
    expect(ticksOf({ ack: 1 })).toBe('sent');
    expect(ticksOf({ ack: 2 })).toBe('got');
    expect(ticksOf({ ack: 3 })).toBe('read');
    expect(ticksOf({ ack: 4 })).toBe('read');
    expect(ticksOf({ ack: -1 })).toBe('failed');
    expect(ticksOf({ ack: 0, failed: true })).toBe('failed');
  });

  it("a file's size", () => {
    expect(fileSize(undefined)).toBeUndefined();
    expect(fileSize(300)).toEqual({ n: '1', unit: 'kb' });
    expect(fileSize(340 * 1024)).toEqual({ n: '340', unit: 'kb' });
    expect(fileSize(1.26 * 1024 * 1024)).toEqual({ n: '1.3', unit: 'mb' });
    expect(fileSize(48 * 1024 * 1024)).toEqual({ n: '48', unit: 'mb' });
  });

  it('by day, in Dubai', () => {
    // 20:30 UTC is 00:30 the next day in Dubai.
    const a = msg('a', { t: Date.parse('2026-11-23T10:00:00Z') });
    const b = msg('b', { t: Date.parse('2026-11-23T20:30:00Z') });
    const c = msg('c', { t: Date.parse('2026-11-24T05:00:00Z') });
    expect(groupDays([a, b, c]).map(([d, list]) => [d, list.map((m) => m.id)])).toEqual([
      ['2026-11-23', ['a']],
      ['2026-11-24', ['b', 'c']],
    ]);
  });

  it('how a file goes', () => {
    expect(sendKind({ type: 'image/jpeg', name: 'a.jpg' })).toBe('photo');
    expect(sendKind({ type: 'image/heic', name: 'a.heic' })).toBe('doc');
    expect(sendKind({ type: 'video/mp4', name: 'a.mp4' })).toBe('video');
    expect(sendKind({ type: 'video/quicktime', name: 'a.mov' })).toBe('doc');
    expect(sendKind({ type: 'application/pdf', name: 'a.pdf' })).toBe('doc');
    expect(sendKind({ type: 'audio/mp4', name: 'a.m4a' })).toBe('audio');
  });
});

describe("words with WhatsApp's marks", () => {
  it('bold, italic, struck, mono', () => {
    expect(marks('*Toyota Camry 2019*\nVIN: X')).toEqual([{ t: 'Toyota Camry 2019', b: true }, { t: '\nVIN: X' }]);
    expect(marks('price _with_ VAT, ~500~ 450 `AED`')).toEqual([{ t: 'price ' }, { t: 'with', i: true }, { t: ' VAT, ' }, { t: '500', s: true }, { t: ' 450 ' }, { t: 'AED', m: true }]);
  });

  it('a mark inside a word, or with a space inside, is only a sign', () => {
    expect(marks('5*4*3 = 60')).toEqual([{ t: '5*4*3 = 60' }]);
    expect(marks('a * b * c')).toEqual([{ t: 'a * b * c' }]);
    expect(marks('part_number_1')).toEqual([{ t: 'part_number_1' }]);
  });

  it('links, without the sentence’s full stop', () => {
    expect(marks('See https://maps.app.goo.gl/abc?x=1. Thanks')).toEqual([{ t: 'See ' }, { t: 'https://maps.app.goo.gl/abc?x=1', href: 'https://maps.app.goo.gl/abc?x=1' }, { t: '. Thanks' }]);
    expect(marks('www.example.com')).toEqual([{ t: 'www.example.com', href: 'https://www.example.com' }]);
    // Nothing is made of what looks like markup.
    expect(marks('<b>x</b> javascript:alert(1)')).toEqual([{ t: '<b>x</b> javascript:alert(1)' }]);
  });
});

describe('what WhatsApp says, into the lists', () => {
  const lists = (): WaLists => ({ chats: [chat('971501234567@c.us', { t: 1000, last: { id: 'm1', t: 1000, me: true, type: 'chat', text: 'hi', ack: 1 } })], messages: { '971501234567@c.us': [msg('m1', { me: true, ack: 1 })] } });

  it('a message: into its chat and into the chat’s line', () => {
    const row = chat('971501234567@c.us', { t: 2000, unread: 1, last: { id: 'm2', t: 2000, me: false, type: 'chat', text: 'ok', ack: 0 } });
    const next = applyEvent(lists(), { t: 'msg', msg: msg('m2', { t: 2000, text: 'ok' }), chat: row });
    expect(next.messages['971501234567@c.us'].map((m) => m.id)).toEqual(['m1', 'm2']);
    expect(next.chats[0].unread).toBe(1);
    expect(next.chats[0].last?.id).toBe('m2');
  });

  it('a chat not opened here: only its line changes; a new chat goes on top', () => {
    const start = lists();
    const row = chat('971509990000@c.us', { t: 3000, unread: 1 });
    const next = applyEvent(start, { t: 'msg', msg: msg('x1', { chat: '971509990000@c.us', t: 3000 }), chat: row });
    expect(next.chats.map((c) => c.id)).toEqual(['971509990000@c.us', '971501234567@c.us']);
    expect(next.messages).toBe(start.messages);
  });

  it('what was written here and is now on WhatsApp replaces its waiting copy — the file stays in sight', () => {
    const start = lists();
    start.messages['971501234567@c.us'].push(msg('p:1', { me: true, t: 1500, text: 'Ready', pending: true }), msg('p:2', { me: true, t: 1600, text: '', type: 'image', pending: true, local: 'blob:x', file: { here: true } }));
    let next = applyEvent(start, { t: 'msg', msg: msg('m3', { me: true, t: 1700, text: 'Ready', ack: 1 }), chat: null });
    expect(next.messages['971501234567@c.us'].map((m) => m.id)).toEqual(['m1', 'p:2', 'm3']);
    expect(next.chats[0].last?.id).toBe('m3');
    next = applyEvent(next, { t: 'msg', msg: msg('m4', { me: true, t: 1800, text: '', type: 'image', ack: 1, file: { here: true } }), chat: null });
    expect(next.messages['971501234567@c.us'].map((m) => [m.id, m.local])).toEqual([['m1', undefined], ['m3', undefined], ['m4', 'blob:x']]);
  });

  it('the same message twice is one', () => {
    const one = msg('m5', { t: 2000 });
    const next = applyEvent(applyEvent(lists(), { t: 'msg', msg: one, chat: null }), { t: 'msg', msg: { ...one, ack: 2 }, chat: null });
    expect(next.messages['971501234567@c.us'].filter((m) => m.id === 'm5')).toEqual([{ ...one, ack: 2, pending: undefined, failed: undefined, local: undefined }]);
  });

  it('a message taken back does not become the last one', () => {
    const next = applyEvent(lists(), { t: 'msg', msg: msg('m1', { me: true, type: 'revoked', text: '', t: 1000 }), chat: null, was: true });
    expect(next.messages['971501234567@c.us'][0].type).toBe('revoked');
    expect(next.chats[0].last?.type).toBe('chat');
  });

  it('ticks: in the chat and in its line; nothing changed — the same lists', () => {
    const start = lists();
    const next = applyEvent(start, { t: 'ack', chat: '971501234567@c.us', id: 'm1', ack: 3 });
    expect(next.messages['971501234567@c.us'][0].ack).toBe(3);
    expect(next.chats[0].last?.ack).toBe(3);
    expect(applyEvent(next, { t: 'ack', chat: '971501234567@c.us', id: 'm1', ack: 3 })).toBe(next);
    expect(applyEvent(start, { t: 'ack', chat: 'other@c.us', id: 'zz', ack: 3 })).toBe(start);
  });

  it('v0.80: ticks only grow — a late smaller tick, a send’s answer read after its tick take none away', () => {
    const start = lists();
    const read = applyEvent(start, { t: 'ack', chat: '971501234567@c.us', id: 'm1', ack: 3 });
    expect(applyEvent(read, { t: 'ack', chat: '971501234567@c.us', id: 'm1', ack: 1 })).toBe(read);
    const again = applyEvent(read, { t: 'msg', msg: msg('m1', { me: true, ack: 1 }), chat: null });
    expect(again.messages['971501234567@c.us'][0].ack).toBe(3);
    expect(mergeMessages([msg('a', { ack: 2 })], [msg('a', { ack: 0 })])[0].ack).toBe(2);
  });

  it('v0.80: the chat read under its other id (a number’s, WhatsApp’s hidden @lid) — its tick, its message, its copy on the way', () => {
    const NUM = '971501234567@c.us';
    const LID = '55512345678901@lid';
    const start: WaLists = { chats: [chat(LID, { phone: '971501234567' })], messages: { [NUM]: [msg(`true_${NUM}_3EB0AA`, { chat: NUM, me: true, ack: 0 }), msg('p:1', { chat: NUM, me: true, text: 'Hi', t: 5000, pending: true })] } };
    // A tick said under the other id: the same message (its key).
    const ticked = applyEvent(start, { t: 'ack', chat: LID, id: `true_${LID}_3EB0AA`, ack: 1 });
    expect(ticked.messages[NUM][0].ack).toBe(1);
    // The message written here, now on WhatsApp under the other id: its waiting copy leaves, it is there once.
    const sent = applyEvent(ticked, { t: 'msg', msg: msg(`true_${LID}_3EB0BB`, { chat: LID, me: true, text: 'Hi', t: 5200, ack: 1 }), chat: chat(LID, { phone: '971501234567' }) });
    expect(sent.messages[NUM].map((m) => m.id)).toEqual([`true_${NUM}_3EB0AA`, `true_${LID}_3EB0BB`]);
    // An answer of the customer under the other id: into the chat as it is read here.
    const answer = applyEvent(sent, { t: 'msg', msg: msg(`false_${LID}_3EB0CC`, { chat: LID, text: 'Thanks', t: 6000 }), chat: chat(LID, { phone: '971501234567' }) });
    expect(answer.messages[NUM].at(-1)?.text).toBe('Thanks');
    expect(answer.messages[LID]).toBeUndefined();
  });

  it('v0.80: the same words in another person’s chat are not taken for its copy on the way', () => {
    const A = '971501234567@c.us';
    const B = '971509990000@c.us';
    const start: WaLists = { chats: [chat(A), chat(B, { phone: '971509990000' })], messages: { [A]: [msg('p:1', { chat: A, me: true, text: 'ok', t: 5000, pending: true })], [B]: [] } };
    const next = applyEvent(start, { t: 'msg', msg: msg('true_B_1', { chat: B, me: true, text: 'ok', t: 5100, ack: 1 }), chat: null });
    expect(next.messages[A].map((m) => m.id)).toEqual(['p:1']);
    expect(next.messages[B].map((m) => m.id)).toEqual(['true_B_1']);
  });

  it('v0.89: a message’s key is the third part of its id — the chat with oneself (…_out) and a group’s (…_author)', () => {
    expect(msgKey('true_55512345678901@lid_3EB0AA_out')).toBe('3EB0AA');
    expect(msgKey('false_120363000000000001@g.us_3EB0BB_971501234567@c.us')).toBe('3EB0BB');
    expect(msgKey('true_971501234567@c.us_3EB0CC')).toBe('3EB0CC');
    expect(msgKey('p:abc_def')).toBe('p:abc_def');
    // «Вы (себе)»: every message ends `_out`. A new one sent there is one more, not an older one replaced; a tick for it
    // ticks it alone.
    const ME = '55512345678901@lid';
    const old = msg(`true_${ME}_3EB001_out`, { chat: ME, me: true, text: 'first', t: 1000, ack: 3 });
    const start: WaLists = { chats: [chat(ME, { phone: '971501234567' })], messages: { [ME]: [old, msg('p:9', { chat: ME, me: true, text: 'second', t: 5000, pending: true })] } };
    const sent = applyEvent(start, { t: 'msg', msg: msg(`true_${ME}_3EB002_out`, { chat: ME, me: true, text: 'second', t: 5100, ack: 1 }), chat: null });
    expect(sent.messages[ME].map((m) => [m.id, m.text])).toEqual([[old.id, 'first'], [`true_${ME}_3EB002_out`, 'second']]);
    const ticked = applyEvent({ ...sent, messages: { [ME]: sent.messages[ME].map((m) => ({ ...m, ack: 1 })) } }, { t: 'ack', chat: ME, id: `true_${ME}_3EB002_out`, ack: 2 });
    expect(ticked.messages[ME].map((m) => m.ack)).toEqual([1, 2]);
    // The chat read again: the same two.
    expect(mergeMessages(sent.messages[ME], [old, msg(`true_${ME}_3EB002_out`, { chat: ME, me: true, text: 'second', t: 5100, ack: 2 })]).length).toBe(2);
    // A group: two messages of one author are two.
    const G = '120363000000000001@g.us';
    const g1 = msg(`false_${G}_3EB011_971501234567@c.us`, { chat: G, text: 'one', t: 1000 });
    const groups: WaLists = { chats: [chat(G, { group: true })], messages: { [G]: [g1] } };
    const g2 = applyEvent(groups, { t: 'msg', msg: msg(`false_${G}_3EB012_971501234567@c.us`, { chat: G, text: 'two', t: 2000 }), chat: null });
    expect(g2.messages[G].map((m) => m.text)).toEqual(['one', 'two']);
  });

  it('a chat’s line: read on the phone', () => {
    const start = lists();
    start.chats[0].unread = 3;
    const next = applyEvent(start, { t: 'chat', chat: { ...start.chats[0], unread: 0 } });
    expect(next.chats[0].unread).toBe(0);
  });

  it('messages put together: by time, one of an id', () => {
    const out = mergeMessages([msg('b', { t: 2 }), msg('a', { t: 1 })], [msg('c', { t: 3 }), msg('a', { t: 1, ack: 3 })]);
    expect(out.map((m) => [m.id, m.ack])).toEqual([['a', 3], ['b', 0], ['c', 0]]);
    const same = [msg('a')];
    expect(mergeMessages(same, [])).toBe(same);
  });
});

describe('«Только гараж» and the statuses given by hand (v0.81)', () => {
  const ali = chat('971501234567@c.us', { t: 5000 });
  const stranger = chat('971554443333@c.us', { t: 4000, unread: 2 });
  const tagged = chat('971558887777@c.us', { t: 3000, unread: 1 });
  const workGroup = chat('120363@g.us', { t: 2000 });
  const family = chat('120999@g.us', { t: 1000 });
  const me = chat('971500000000@c.us', { self: true, t: 900 });
  const all = [ali, stranger, tagged, workGroup, family, me];
  const roles = { tags: { [tagged.id]: 'service' as const }, groups: new Set([workGroup.id]) };

  it('what a chat is to the garage: the status given by hand first, then its person, then a group the garage writes to', () => {
    expect(all.map((c) => chatRole(c, people, roles))).toEqual(['customer', undefined, 'service', 'work', undefined, undefined]);
    // v0.91.7 (the owner: «меняю статус, а оно не меняется»): given by hand — it, whoever the number is in the base.
    expect(chatRole(ali, people, { tags: { [ali.id]: 'supplier' }, groups: new Set() })).toBe('supplier');
    // «Не относится к гаражу» by hand — no status, a customer's number too; a status given later — that one.
    expect(chatRole(ali, people, { tags: {}, groups: new Set(), off: new Set([ali.id]) })).toBeUndefined();
    expect(chatRole(ali, people, { tags: { [ali.id]: 'work' }, groups: new Set(), off: new Set([ali.id]) })).toBe('work');
  });

  it('on — the garage’s chats (and oneself); off — every chat; a search keeps to it (v0.84); a service is among the suppliers', () => {
    const ids = (garageOnly: boolean, tab: 'all' | 'suppliers' | 'groups' = 'all', query = '') => filterChats(all, { tab, query, people, roles, garageOnly }).map((c) => c.id);
    // v0.99 (audit W1): a new number not read yet stays in sight under «Только гараж» — first, a new customer may wait.
    expect(ids(true)).toEqual([stranger.id, ali.id, tagged.id, workGroup.id, me.id]);
    expect(ids(false)).toEqual([stranger.id, ...all.filter((c) => c !== stranger).map((c) => c.id)]);
    // A muted chat is not a new number, however much it has unread.
    expect(filterChats([...all, { ...stranger, id: '971509090909@c.us', phone: '971509090909', muted: true }], { tab: 'all', query: '', people, roles, garageOnly: true }).map((c) => c.id)).not.toContain('971509090909@c.us');
    expect(ids(true, 'suppliers')).toEqual([tagged.id]);
    expect(ids(true, 'groups')).toEqual([workGroup.id]);
    // v0.99 (audit W7): a search goes through every chat, the filter or not.
    expect(ids(true, 'all', '55444')).toEqual([stranger.id]);
    expect(ids(false, 'all', '55444')).toEqual([stranger.id]);
    // A number however it is typed: spaces, dashes, «+», «00», the local «0».
    expect(ids(true, 'all', '050 123-45-67')).toEqual([ali.id]);
    expect(ids(true, 'all', '+971 50 1234567')).toEqual([ali.id]);
    expect(ids(true, 'all', '00971501234567')).toEqual([ali.id]);
    // The unread of the chats shown.
    expect(tabCounts(all, people, roles, true).all).toBe(2);
    expect(tabCounts(all, people, roles, false).all).toBe(2);
  });
});

describe('v0.84: where the unread begin, a number typed, a message’s state', () => {
  const m = (me: boolean) => ({ me });
  it('the first of the last N of the other side', () => {
    const list = [m(false), m(true), m(false), m(false), m(true), m(false)];
    expect(firstUnread(list, 0)).toBe(-1);
    expect(firstUnread(list, 1)).toBe(5);
    expect(firstUnread(list, 2)).toBe(3);
    expect(firstUnread(list, 3)).toBe(2);
    // WhatsApp counts more than are read here: from the first of theirs.
    expect(firstUnread(list, 9)).toBe(0);
    expect(firstUnread([m(true)], 2)).toBe(-1);
  });
  it('a number’s digits as a search keeps them', () => {
    expect(searchDigits('050 123-45-67')).toBe('501234567');
    expect(searchDigits('+971 (50) 123')).toBe('97150123');
    expect(searchDigits('00971 50')).toBe('97150');
    expect(searchDigits('12')).toBe('');
  });
  it('queued, checking, on its way, sent, delivered, read, failed', () => {
    expect(ticksOf({ ack: 0, pending: true, queued: true })).toBe('queued');
    expect(ticksOf({ ack: 0, pending: true, checking: true })).toBe('checking');
    expect(ticksOf({ ack: 0, pending: true })).toBe('wait');
    expect(ticksOf({ ack: 1 })).toBe('sent');
    expect(ticksOf({ ack: 2 })).toBe('got');
    expect(ticksOf({ ack: 3 })).toBe('read');
    expect(ticksOf({ ack: 0, pending: true, queued: true, failed: true })).toBe('failed');
  });
});

describe('two folders and the own chats pinned over them (design/calm, series 5–6)', () => {
  const ali = chat('971501234567@c.us', { t: 5000 });
  const noor = chat('971507776655@c.us', { t: 4500 });
  const stranger = chat('971554443333@c.us', { t: 4000, unread: 2 });
  const quiet = chat('971551112222@c.us', { t: 3900 });
  const work = chat('120363@g.us', { t: 2000, name: 'Work' });
  const boss = chat('971509998877@c.us', { t: 3000, name: 'Boss' });
  const company = chat('120777@g.us', { t: 1500, name: 'Desert group', unread: 1 });
  const family = chat('120999@g.us', { t: 1000 });
  const rashid = chat('971559990000@c.us', { t: 800 });
  const me = chat('971500000000@c.us', { self: true, t: 900 });
  const all = [ali, noor, stranger, quiet, work, boss, company, family, rashid, me];
  const roles = { tags: {}, groups: new Set([work.id, boss.id, company.id]), own: [work.id, boss.id] };

  it('customers (a company’s group and a new number too), suppliers, the own ones; the rest out of sight', () => {
    expect(all.map((c) => folderOf(c, people, roles))).toEqual(['customers', 'suppliers', 'customers', undefined, 'own', 'own', 'customers', undefined, 'own', 'own']);
    expect(folderChats(all, { folder: 'customers', people, roles }).map((c) => c.id)).toEqual([stranger.id, company.id, ali.id]);
    expect(folderChats(all, { folder: 'suppliers', people, roles }).map((c) => c.id)).toEqual([noor.id]);
    expect(folderCounts(all, people, roles)).toEqual({ customers: 2, suppliers: 0, work: 0 });
  });

  it('a PC’s «Работа» tab (v1.60.1, feedback #44): the own chats as a folder — the unread first, then as WhatsApp', () => {
    expect(DESK_FOLDERS).toEqual(['customers', 'suppliers', 'personal', 'work']);
    expect(folderChats(all, { folder: 'work', people, roles }).map((c) => c.id)).toEqual([boss.id, work.id, me.id, rashid.id]);
    const busy = all.map((c) => (c.id === rashid.id ? { ...c, unread: 3 } : c));
    expect(folderChats(busy, { folder: 'work', people, roles }).map((c) => c.id)).toEqual([rashid.id, boss.id, work.id, me.id]);
    expect(folderCounts(busy, people, roles).work).toBe(1);
    // A chat given «Работа» by hand — in it, whoever its number is.
    expect(folderChats(all, { folder: 'work', people, roles: { ...roles, tags: { [ali.id]: 'work' } } }).map((c) => c.id)).toContain(ali.id);
  });

  it('a status by hand decides; «Работа» by hand is the garage’s own; archived is nowhere', () => {
    expect(folderOf(quiet, people, { ...roles, tags: { [quiet.id]: 'supplier' } })).toBe('suppliers');
    expect(folderOf(company, people, { ...roles, tags: { [company.id]: 'work' } })).toBe('own');
    expect(folderOf({ ...ali, archived: true }, people, roles)).toBeUndefined();
  });

  it('the garage’s or one’s own (02/12/2026): every folder and own chip — the garage, the rest — personal', () => {
    expect(all.map((c) => sideOf(c, people, roles))).toEqual(['garage', 'garage', 'garage', 'personal', 'garage', 'garage', 'garage', 'personal', 'garage', 'garage']);
    // The same split as the folders: a chat a folder or the own chips hold is the garage's, nothing else is.
    for (const c of all) expect(sideOf(c, people, roles) === 'garage').toBe(folderOf(c, people, roles) !== undefined);
    expect(personalChats(all, people, roles).map((c) => c.id)).toEqual([quiet.id, family.id]);
    expect(sideCounts(all, people, roles)).toEqual({ garage: 2, personal: 0 });
    // «Личный» by hand: a new number not read yet — personal too (it was in «Клиенты» with its unread).
    const off = { ...roles, off: new Set([stranger.id, ali.id]) };
    expect(sideOf(stranger, people, off)).toBe('personal');
    expect(folderOf(stranger, people, off)).toBeUndefined();
    expect(sideOf(ali, people, off)).toBe('personal');
    expect(sideCounts(all, people, off)).toEqual({ garage: 1, personal: 1 });
    // A status given later — the garage's again; the garage's own groups and oneself — always.
    expect(sideOf(ali, people, { ...off, tags: { [ali.id]: 'customer' } })).toBe('garage');
    expect(sideOf(work, people, { ...roles, off: new Set([work.id]) })).toBe('garage');
    // Archived and muted — not in the counts; pinned personal first, as WhatsApp.
    expect(sideCounts([{ ...family, unread: 3, muted: true }, { ...quiet, unread: 1, archived: true }], people, roles)).toEqual({ garage: 0, personal: 0 });
    expect(personalChats([quiet, { ...family, pinned: true }, { ...rashid, archived: true }], people, roles).map((c) => c.id)).toEqual([family.id, quiet.id]);
  });

  it('a search keeps to the side; archived chats found by it too', () => {
    const find = (query: string, side: 'garage' | 'personal') => filterChats(all, { tab: 'all', query, people, roles, side }).map((c) => c.id);
    expect(find('55111', 'personal')).toEqual([quiet.id]);
    expect(find('55111', 'garage')).toEqual([]);
    expect(find('050 123', 'garage')).toEqual([ali.id]);
    expect(find('050 123', 'personal')).toEqual([]);
    expect(filterChats([{ ...quiet, archived: true }], { tab: 'all', query: '55111', people, roles, side: 'personal' }).map((c) => c.id)).toEqual([quiet.id]);
  });
});

describe('v1.83: the chat’s look', () => {
  const m = (id: string, over: Partial<WaMessage> = {}): WaMessage => ({ id, chat: 'c', t: 1_000_000, me: false, type: 'image', text: '', ack: 0, ...over }) as WaMessage;

  it('words without WhatsApp’s marks: a quoted message, a line of the list', () => {
    expect(plainWords('*Estimate 351 · Toyota Camry 2019*\n1. PADS')).toBe('Estimate 351 · Toyota Camry 2019\n1. PADS');
    expect(plainWords('2 * 3 = 6')).toBe('2 * 3 = 6');
    expect(previewOf({ type: 'chat', text: '*Total* 120' }).words).toBe('Total 120');
  });

  it('only emoji, one to three — large; words, digits, a long row of them — not', () => {
    expect(emojiOnly('👍')).toBe(1);
    expect(emojiOnly('👍🏽 🙏')).toBe(2);
    expect(emojiOnly('👨‍👩‍👧❤️🇦🇪')).toBe(3);
    expect(emojiOnly('😀😀😀😀')).toBe(0);
    expect(emojiOnly('ok 👍')).toBe(0);
    expect(emojiOnly('12')).toBe(0);
    expect(emojiOnly('')).toBe(0);
  });

  it('photos in a row are one album: one writer, close together, no words', () => {
    const ids = (rows: ReturnType<typeof albumRows>) => rows.map((r) => (Array.isArray(r) ? r.map((x) => x.id).join('+') : r.id));
    const t = 1_000_000;
    expect(ids(albumRows([m('a', { t }), m('b', { t: t + 2000 }), m('v', { t: t + 4000, type: 'video' }), m('w', { t: t + 5000, type: 'chat', text: 'This scratch' })]))).toEqual(['a+b+v', 'w']);
    // A photo alone, one with words, one a while later, the other side's: each itself.
    expect(ids(albumRows([m('a', { t }), m('b', { t: t + 1000, text: 'left side' }), m('c', { t: t + 2000 })]))).toEqual(['a', 'b', 'c']);
    expect(ids(albumRows([m('a', { t }), m('b', { t: t + 61_000 })]))).toEqual(['a', 'b']);
    expect(ids(albumRows([m('a', { t }), m('b', { t: t + 1000, me: true })]))).toEqual(['a', 'b']);
    // «N непрочитанных» stands before the third: two albums, not one over the line.
    expect(ids(albumRows([m('a', { t }), m('b', { t: t + 1 }), m('c', { t: t + 2 }), m('d', { t: t + 3 })], 'c'))).toEqual(['a+b', 'c+d']);
    // One that did not go stands alone, with its «Повторить».
    expect(ids(albumRows([m('a', { t, me: true }), m('b', { t: t + 1, me: true, failed: true }), m('c', { t: t + 2, me: true })]))).toEqual(['a', 'b', 'c']);
  });
});

describe('v1.93: a search finds a chat by any word the garage knows of it', () => {
  const c = { id: '971501234567@c.us', name: 'Ahmad Workshop', phone: '971501234567', group: false };
  const who = { kind: 'customer' as const, id: 'c1', name: 'Ahmad Karimi' };
  const extra = new Map([['971501234567', searchWordsOf({ name: 'Ahmad Karimi', companyName: 'Desert Logistics LLC', trn: '100200300400003' }, [{ make: 'Toyota', model: 'Hiace', plate: { code: 'K', number: '45210' }, vin: 'JTFSX23P0K6123456' }])]]);
  it('words in any order, names and what is known', () => {
    expect(chatFound('karimi ahmad', c, who, extra)).toBe(true);
    expect(chatFound('hiace', c, who, extra)).toBe(true);
    expect(chatFound('desert logistics', c, who, extra)).toBe(true);
    expect(chatFound('K45210', c, who, extra)).toBe(true);
    expect(chatFound('k 45210', c, who, extra)).toBe(true);
    expect(chatFound('jtfsx23', c, who, extra)).toBe(true);
    expect(chatFound('toyota karimi', c, who, extra)).toBe(true);
    expect(chatFound('nissan karimi', c, who, extra)).toBe(false);
  });
  it('a number however it is typed', () => {
    expect(chatFound('050 123 4567', c, who)).toBe(true);
    expect(chatFound('+971 50 123-45-67', c, who)).toBe(true);
    expect(chatFound('4567', c, who)).toBe(true);
    expect(chatFound('050 999 0000', c, who)).toBe(false);
  });
  it('a group by its name', () => {
    expect(chatFound('fleet', { id: '1203@g.us', name: 'Desert Fleet Service', phone: '', group: true }, undefined)).toBe(true);
  });
});

/* v1.107 — the owner 22/12: «в WhatsApp-чатах, если отмечают кого-то символом @, это не обрабатывается приложением». */
describe('people named with «@»', () => {
  const ali = { id: '19283746556473@lid', name: 'Ali', phone: '971501112233' };
  const alisher = { id: '55566677788899@lid', name: 'Alisher M.' };
  const we = { id: '971500000001@c.us', name: 'Garage', me: true };
  it('a name in the words is a piece of its own; the marks and links around it as they were', () => {
    expect(marks('*@Ali* and @Alisher M. see www.a.com, @Garage!', [ali, alisher, we])).toEqual([
      { t: '@Ali', b: true, who: ali },
      { t: ' and ' },
      { t: '@Alisher M.', who: alisher },
      { t: ' see ' },
      { t: 'www.a.com', href: 'https://www.a.com' },
      { t: ', ' },
      { t: '@Garage', who: we },
      { t: '!' },
    ]);
    // nobody named — as before; «@Alisher» is not Ali
    expect(marks('@Ali hi')).toEqual([{ t: '@Ali hi' }]);
    expect(marks('@Alisher hi', [ali])).toEqual([{ t: '@Alisher hi' }]);
  });
  it('written with names — goes with the ids WhatsApp knows, the longest name first, each person once', () => {
    expect(wireMentions('@Ali @Alisher M. @Ali bring it, @Bob too', [ali, alisher])).toEqual({
      text: '@19283746556473 @55566677788899 @19283746556473 bring it, @Bob too',
      ids: [alisher.id, ali.id],
      ments: [alisher, ali],
    });
    expect(wireMentions('mail a@Ali.com', [])).toEqual({ text: 'mail a@Ali.com', ids: [], ments: [] });
  });
  it('digits a server from before v1.107 hands over — named by the group’s people', () => {
    expect(nameMentions({ text: '@19283746556473 call @971509999999' }, [ali])).toEqual({ text: '@Ali call @971509999999', ments: [ali] });
    const same = { text: 'no one here' };
    expect(nameMentions(same, [ali])).toBe(same);
  });
});
