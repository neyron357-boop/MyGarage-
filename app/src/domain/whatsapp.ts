import { dubaiDate } from './dates';
import { normalizePhone, phoneDigits } from './phone';

/*
 * The garage's WhatsApp in the app (v0.78, the user: «полная интеграция, профессиональная панель, добавление чатов»):
 * the garage's server is one linked device of the account (server/whatsapp), the app shows its chats and sends
 * through it. Here — the rules, with no server and no screen: whose chat it is (a customer's, a supplier's — by the
 * number), what a chat's line says, which chats a tab shows, how what WhatsApp says changes the lists.
 */

export type WaPhase = 'off' | 'starting' | 'qr' | 'loading' | 'ready' | 'offline';

/** Where the garage's WhatsApp stands, as the server says. */
export interface WaStatus {
  /** The bridge can run on the server: its packages are installed and there is a browser. */
  available: boolean;
  installed: boolean;
  browser: boolean;
  /** Turned on (it was linked, or is being linked). */
  on: boolean;
  phase: WaPhase;
  /** The server is a linked device of the account. */
  linked: boolean;
  /** The QR to scan from the phone (a picture's address), while waiting to be linked. */
  qr: string;
  qrAt: number;
  /** The code to type on the phone instead of the QR. */
  code: string;
  loading: number;
  me: { id: string; phone: string; name: string } | null;
  platform: string;
  web: string;
  error: string;
  chats: number;
  unread: number;
  /** v0.91.7: the server keeps a message until its time («Отправить позже»). */
  later?: boolean;
  /** v1.124: …and not after another (`OutItem.until`): a reminder of tomorrow is not said the day after. */
  until?: boolean;
  /** v1.10: a suppliers' queue — a step held while a supplier before it speaks, changed by the app. */
  turns?: boolean;
  /** v1.120: the server answers «send location» itself (its AI is on). */
  placeAsk?: boolean;
  /** v1.131: the server takes a chat's screenshot of its WhatsApp Web. */
  shot?: boolean;
}

export interface WaLast {
  id: string;
  t: number;
  me: boolean;
  type: string;
  text: string;
  ack: number;
  name?: string;
  sec?: number;
  /** In a group: who wrote it. */
  from?: string;
}

export interface WaChat {
  id: string;
  /** The name WhatsApp shows (the phone's contact, else the number). */
  name: string;
  group: boolean;
  /** The person's number, digits only ('' — a group). */
  phone: string;
  unread: number;
  t: number;
  archived: boolean;
  pinned: boolean;
  muted: boolean;
  /** The account's own chat («Вы»). */
  self: boolean;
  /** v1.107: we are named («@») in what is not read yet. */
  at?: boolean;
  last: WaLast | null;
}

export interface WaFile {
  mime?: string;
  name?: string;
  size?: number;
  sec?: number;
  w?: number;
  h?: number;
  /** The small blurred preview WhatsApp sends with a photo (JPEG, base64). */
  thumb?: string;
  /** Still on WhatsApp's servers (an old file is only on the phone). */
  here: boolean;
}

export interface WaReact {
  e: string;
  n: number;
  mine: boolean;
}

/** A person named with «@» (v1.107): the name stands in the words («@Ahmed Ali»); `me` — we are. */
export interface WaMent {
  id: string;
  name: string;
  phone?: string;
  me?: boolean;
}

export interface WaMessage {
  id: string;
  chat: string;
  t: number;
  me: boolean;
  type: string;
  text: string;
  /** −1 not sent · 0 on its way · 1 sent · 2 delivered · 3 read · 4 played. */
  ack: number;
  file?: WaFile;
  from?: { id: string; name?: string; phone?: string };
  quote?: { id?: string; type: string; text: string; me: boolean; thumb?: string };
  place?: { lat: number; lng: number };
  card?: { name: string; phone: string };
  fwd?: boolean;
  star?: boolean;
  /** v1.58.2: edited on WhatsApp; a link's card (WhatsApp's own); reactions under it (an emoji, how many, one of them ours). */
  edited?: boolean;
  link?: { title?: string; desc?: string; url?: string; thumb?: string };
  reacts?: WaReact[];
  /** v1.107: the people named in the words. */
  ments?: WaMent[];
  /** Written here and not on WhatsApp yet; `failed` — it did not go (a tap sends it again). */
  pending?: boolean;
  failed?: boolean;
  /**
   * Waiting for the network (v0.84): it goes by itself when the server answers again — under the same key, so it is never
   * sent twice. `checking` — the last try ended without an answer: whether it went is asked by its key first.
   */
  queued?: boolean;
  checking?: boolean;
  /** A file on its way to the server: how much of it went (0–1). */
  progress?: number;
  /** Why it did not go (an i18n key, `wa.err.*`). */
  err?: string;
  /** A file being sent: shown from this address until WhatsApp has it. */
  local?: string;
}

/* ---------- Whose chat ---------- */

export type WhoKind = 'customer' | 'supplier' | 'employee' | 'driver';
export interface Who {
  kind: WhoKind;
  id: string;
  name: string;
}
export interface Person {
  kind: WhoKind;
  id: string;
  name: string;
  /** As kept: E.164, or as typed long ago («050 123 4567»). */
  phones: (string | undefined)[];
}

/** A number's digits as WhatsApp has them («971501234567») — none for what is not a number. */
export function waDigits(phone: string | undefined): string {
  if (!phone) return '';
  const d = phoneDigits(normalizePhone(phone) ?? '');
  return d.length >= 8 ? d : '';
}

/** A chat's own screen in the app. */
export const chatPath = (id: string): string => `/whatsapp/chat/${encodeURIComponent(id)}`;

/** A person's chat by the number. */
export function chatIdOf(phone: string | undefined): string {
  const d = waDigits(phone);
  return d ? `${d}@c.us` : '';
}

const RANK: Record<WhoKind, number> = { customer: 0, supplier: 1, employee: 2, driver: 3 };

/** The garage's people by their numbers: a number two of them share is the customer's, then the supplier's. */
export function peopleIndex(people: Person[]): Map<string, Who> {
  const out = new Map<string, Who>();
  for (const p of people) {
    for (const phone of p.phones) {
      const d = waDigits(phone);
      if (!d) continue;
      const have = out.get(d);
      if (!have || RANK[p.kind] < RANK[have.kind]) out.set(d, { kind: p.kind, id: p.id, name: p.name });
    }
  }
  return out;
}

export const whoOf = (chat: Pick<WaChat, 'phone' | 'group'>, people: Map<string, Who>): Who | undefined => (chat.group || !chat.phone ? undefined : people.get(chat.phone));

/** What a chat is called here: the garage's own name for the person, else WhatsApp's, else the number. */
export function chatTitle(chat: Pick<WaChat, 'name' | 'phone' | 'group'>, who?: Who): string {
  return who?.name?.trim() || chat.name.trim() || (chat.phone ? `+${chat.phone}` : '');
}

/* ---------- The garage's chats (v0.81) ---------- */

/**
 * A status the manager gives chats by hand (v0.81, the user's brief: «отметить несколько чатов и одним действием присвоить им
 * общий статус — «Клиент», «Поставщик» или «Услуги»»): kept with the garage's settings (`Settings.waChatTags`), the same
 * on every device; it is only what the chat is to the garage — no customer or supplier is made of it.
 */
export type WaTag = 'customer' | 'supplier' | 'service' | 'work';
export const WA_TAGS: WaTag[] = ['customer', 'supplier', 'service', 'work'];

/** What makes a chat the garage's own: its statuses given by hand, and the groups the garage writes to by itself. */
export interface ChatRoles {
  tags: Record<string, WaTag>;
  /** The work group, the boss, the wash, the customers' own groups (domain/waAuto.ts, `Customer.waGroup`). */
  groups: Set<string>;
  /** Said by the AI (v0.86, `Settings.waChatAi`; v0.91 — `ChatFact.aiRole`): under the person's own status; «other» — asked, none. */
  ai?: Record<string, 'customer' | 'supplier' | 'other'>;
  /** «Не относится к гаражу» given by hand (`ChatFact.noRole`, v0.91.7): no status, whoever the number is in the base. */
  off?: Set<string>;
  /** design/calm: the garage's own groups — the work group, the boss, the wash, in this order (pinned over the folders). */
  own?: string[];
}
export const NO_ROLES: ChatRoles = { tags: {}, groups: new Set() };

/** The AI's word on a chat, when it is the one that counts (no one of the base, no status by hand). */
export function aiRoleOf(chat: Pick<WaChat, 'id' | 'phone' | 'group'>, people: Map<string, Who>, roles: ChatRoles): 'customer' | 'supplier' | undefined {
  if (whoOf(chat, people) || roles.tags[chat.id]) return undefined;
  const r = roles.ai?.[chat.id];
  return r === 'customer' || r === 'supplier' ? r : undefined;
}

/**
 * The chats the garage does not know (v0.86): a person's chat, not the account's own, no one of the base by its number,
 * no status by hand, not one of its groups, not asked of the AI yet — the newest first.
 */
export function unknownChats(chats: WaChat[], people: Map<string, Who>, roles: ChatRoles): WaChat[] {
  return orderChats(chats.filter((c) => !c.group && !c.self && !whoOf(c, people) && !roles.tags[c.id] && !roles.groups.has(c.id) && !roles.ai?.[c.id] && (!!c.last || !!c.name)));
}

/**
 * What a chat is to the garage, if anything: the person behind its number (a customer, a supplier, a mechanic, a driver —
 * the statuses the base gives by itself), else the status given by hand, else a group the garage writes to («work»).
 */
export function chatRole(chat: Pick<WaChat, 'id' | 'phone' | 'group'>, people: Map<string, Who>, roles: ChatRoles): WhoKind | WaTag | undefined {
  // v0.91.7 (the owner: «смена статуса вручную не работает — выбираю чат, меняю статус, а оно не меняется»): the status given by
  // hand first — before the base's own (a number the app itself made a customer of a request, or a supplier of an ask).
  const hand = roles.tags[chat.id];
  if (hand) return hand;
  if (roles.off?.has(chat.id)) return undefined;
  return whoOf(chat, people)?.kind ?? (roles.groups.has(chat.id) ? 'work' : undefined) ?? aiRoleOf(chat, people, roles);
}

/* ---------- The list ---------- */

export type ChatTab = 'all' | 'unread' | 'customers' | 'suppliers' | 'groups';
export const CHAT_TABS: ChatTab[] = ['all', 'unread', 'customers', 'suppliers', 'groups'];

/**
 * Pinned on top, then the newest first. v0.91.6 (the owner: «главных поставщиков в интегрированном ватсапе закреплять всегда на
 * первые позиции… даже если в настоящем WhatsApp не закреплены»): the garage's main suppliers (`top` — their order) above all.
 */
export function orderChats<T extends Pick<WaChat, 'pinned' | 't' | 'id'>>(chats: T[], top?: Map<string, number>): T[] {
  const rank = (c: T) => top?.get(c.id) ?? Infinity;
  return [...chats].sort((a, b) => rank(a) - rank(b) || Number(b.pinned) - Number(a.pinned) || b.t - a.t || (a.id < b.id ? -1 : 1));
}

const fold = (s: string) => s.toLowerCase().replace(/ё/g, 'е').trim();

/**
 * The chats of a tab, in the list's order. Archived chats are out of every tab (WhatsApp hides them too) — a search
 * finds them. A search goes by the garage's name, WhatsApp's name and the number however it is typed («050 123-45-67»,
 * «+971…», «00971…»).
 */
export function filterChats(chats: WaChat[], opts: { tab: ChatTab; query?: string; people: Map<string, Who>; roles?: ChatRoles; garageOnly?: boolean; top?: Map<string, number>; /** Marked unread on this device (v0.99, audit W6). */ marked?: Set<string>; /** Only the garage's, or only one's own (02/12/2026). */ side?: ChatSide; /** v1.93: what the garage knows of a chat's person (company, cars, plates, VIN…), by number or chat id — `searchWordsOf`. */ extra?: Map<string, string> }): WaChat[] {
  const q = fold(opts.query ?? '');
  const roles = opts.roles ?? NO_ROLES;
  const out = chats.filter((c) => {
    const who = whoOf(c, opts.people);
    const role = chatRole(c, opts.people, roles);
    if (q) {
      if (!chatFound(q, c, who, opts.extra)) return false;
    } else if (c.archived) return false;
    // «Только гараж» (v0.81): the chats that are something to the garage (and oneself). A search keeps to it too (v0.84,
    // «поиск по имени и номеру учитывает текущий фильтр»): the list says how many more the whole list has.
    // v0.99 (audit W1): a new number that wrote and is not read yet stays in sight — a new customer's first words.
    // v0.99 (audit W7): a search goes through every chat — a name that is there was «Ничего не найдено» under the filter.
    if (opts.garageOnly && !q && !role && !c.self && !newNumber(c)) return false;
    if (opts.side && sideOf(c, opts.people, roles) !== opts.side) return false;
    if (opts.tab === 'unread') return c.unread > 0 || !!opts.marked?.has(c.id);
    if (opts.tab === 'customers') return role === 'customer';
    if (opts.tab === 'suppliers') return role === 'supplier' || role === 'service';
    if (opts.tab === 'groups') return c.group;
    return true;
  });
  if (opts.tab === 'suppliers') return orderChats(out, opts.top);
  // v0.99 (audit W3): in «Все» and «Новые» a customer's (or a new number's) unread chat comes first, and the app pins no
  // more than three main suppliers over the rest — fifteen of them put a customer's fresh message below the first screen.
  const top3 = opts.top ? new Map([...opts.top].filter(([, n]) => n < 3)) : undefined;
  const waiting = (c: WaChat) => (c.unread > 0 || !!opts.marked?.has(c.id)) && !c.group && !c.muted && (chatRole(c, opts.people, roles) === 'customer' || (newNumber(c) && !chatRole(c, opts.people, roles)));
  const ordered = orderChats(out, top3);
  return [...ordered.filter(waiting), ...ordered.filter((c) => !waiting(c))];
}

/**
 * Does a search find this chat (v1.93, the owner: «поиск по содержимому сообщений, названиям чатов, именам, номерам телефонов,
 * группам и любым совпадающим ключевым словам»)? Each word typed, in any order, somewhere: the garage's name for the person, WhatsApp's
 * name (a group's too), what the garage knows of them (`extra`: company, TRN, cars, plates, VIN — `searchWordsOf`); a number however
 * it is typed («050 123-45-67», «+971…», «00971…», a part of it) — the whole of it, or a word of digits.
 */
export function chatFound(query: string, c: Pick<WaChat, 'id' | 'name' | 'phone' | 'group'>, who: Who | undefined, extra?: Map<string, string>): boolean {
  const q = fold(query);
  if (!q) return true;
  // Letters in it — a name, not a number («Ali 2» is not «2»).
  const qDigits = /\p{L}/u.test(q) ? '' : searchDigits(q);
  if (qDigits && c.phone.includes(qDigits)) return true;
  const hay = fold(`${who?.name ?? ''} ${c.name} ${extra?.get(c.id) ?? ''} ${(c.phone && extra?.get(c.phone)) || ''}`);
  if (hay.includes(q)) return true;
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length < 2) return false;
  return words.every((w) => {
    if (hay.includes(w)) return true;
    const d = /\p{L}/u.test(w) ? '' : searchDigits(w);
    return !!d && c.phone.includes(d);
  });
}

/** What the garage knows of a person, as words a search finds (v1.93): their company and TRN, their cars — make, model, plate, VIN. */
export function searchWordsOf(p: { name?: string; companyName?: string; trn?: string; nameAr?: string; makes?: string[] }, cars: { make?: string; model?: string; plate?: { code?: string; number?: string }; vin?: string }[] = []): string {
  const parts = [p.name, p.companyName, p.trn, p.nameAr, ...(p.makes ?? [])];
  for (const car of cars) {
    const code = car.plate?.code ?? '';
    const n = car.plate?.number ?? '';
    parts.push(car.make, car.model, n, code && n ? `${code}${n} ${code} ${n}` : '', car.vin);
  }
  return parts.filter(Boolean).join(' ');
}

/** A number that wrote and is nobody to the garage yet, not read (v0.99, audit W1): shown even under «Только гараж». */
// A muted chat is not news, however much it has unread (an old muted stranger was in «Только гараж»).
const newNumber = (c: WaChat) => c.unread > 0 && !c.group && !c.self && !c.archived && !c.muted;

/* ---------- Two folders (design/calm, the owner's series 5–6, 02/12/2026) ----------
   «Две папки»: the list is «Клиенты» and «Поставщики»; «Свои сверху»: the work group, the boss, the wash (and the garage's
   people — mechanics, drivers, chats given «Работа») pinned over the folders; a company's group is in «Клиенты». Everything
   else is out of sight — a search goes through every chat. */
export type ChatFolder = 'customers' | 'suppliers';

/** Where a chat lives in the list: a folder, the pinned own ones, or nowhere (found by a search). */
export function folderOf(chat: WaChat, people: Map<string, Who>, roles: ChatRoles): ChatFolder | 'own' | undefined {
  if (chat.archived) return undefined;
  if (chat.self || roles.own?.includes(chat.id)) return 'own';
  const role = chatRole(chat, people, roles);
  if (role === 'supplier' || role === 'service') return 'suppliers';
  if (role === 'customer') return 'customers';
  // A group the garage writes to that is not its own: a company's (`Customer.waGroup`) — with the customers.
  if (role === 'work') return chat.group && roles.groups.has(chat.id) && !roles.tags[chat.id] ? 'customers' : 'own';
  if (role === 'employee' || role === 'driver') return 'own';
  // A new number's first words (audit W1) — a new customer, most likely; one given «Личный» by hand stays personal.
  if (newNumber(chat) && !roles.off?.has(chat.id)) return 'customers';
  return undefined;
}

/* ---------- The garage's or one's own (the owner, 02/12/2026) ----------
   «Переключатель между чатами гаража и личными: переключил на гараж — только те чаты, которые касаются гаража и работы;
   переключил на личный — только личные чаты, не касающиеся гаража». The garage's — every chat a folder or the own chips
   hold; personal — the rest (family, friends, a number that is nobody to the garage, «Личный» given by hand). */
export type ChatSide = 'garage' | 'personal';

/** Whose a chat is: the garage's (oneself, its own groups, a status of any kind, a new number not read) or the person's. */
export function sideOf(chat: WaChat, people: Map<string, Who>, roles: ChatRoles = NO_ROLES): ChatSide {
  if (chat.self || roles.own?.includes(chat.id) || chatRole(chat, people, roles)) return 'garage';
  return newNumber(chat) && !roles.off?.has(chat.id) ? 'garage' : 'personal';
}

/** The personal chats, as WhatsApp lists them: pinned first, then the newest (archived ones — a search finds them). */
export function personalChats(chats: WaChat[], people: Map<string, Who>, roles: ChatRoles = NO_ROLES): WaChat[] {
  return orderChats(chats.filter((c) => !c.archived && sideOf(c, people, roles) === 'personal'));
}

/** How many chats of each side wait to be read (muted and archived ones do not count). */
export function sideCounts(chats: WaChat[], people: Map<string, Who>, roles: ChatRoles = NO_ROLES): Record<ChatSide, number> {
  const n: Record<ChatSide, number> = { garage: 0, personal: 0 };
  for (const c of chats) if (c.unread && !c.muted && !c.archived) n[sideOf(c, people, roles)]++;
  return n;
}

/**
 * The tabs of the list — a PC's since v1.60.1, a phone's too since v1.83 (feedback #44, the owner: «оставить вкладки клиент, поставщик и личные, работа. Во вкладку «Работа»
 * перенести все чаты со статусом «Работа»»): the two folders, «Личные» and «Работа» — the own chats (the work group, the boss,
 * the wash, the garage's people, chats given «Работа», oneself) as a folder of their own, not chips over the list.
 */
export type DeskFolder = ChatFolder | 'personal' | 'work';
export const DESK_FOLDERS: DeskFolder[] = ['customers', 'suppliers', 'personal', 'work'];

/** The PC's folder a chat is in (v1.93: the quick replies of its kind): customers, suppliers, the own ones («Работа») or personal. */
export function deskFolderOf(chat: WaChat, people: Map<string, Who>, roles: ChatRoles = NO_ROLES): DeskFolder {
  const f = folderOf(chat, people, roles);
  return f === 'own' ? 'work' : f ?? 'personal';
}

/** A folder's chats: suppliers — the main ones first (v0.91.6); customers and the own ones — the unread first (audit W3), then as WhatsApp. */
export function folderChats(chats: WaChat[], opts: { folder: ChatFolder | 'work'; people: Map<string, Who>; roles?: ChatRoles; top?: Map<string, number>; marked?: Set<string> }): WaChat[] {
  const roles = opts.roles ?? NO_ROLES;
  const want = opts.folder === 'work' ? 'own' : opts.folder;
  const out = chats.filter((c) => folderOf(c, opts.people, roles) === want);
  if (opts.folder === 'suppliers') return orderChats(out, opts.top);
  const waiting = (c: WaChat) => (c.unread > 0 || !!opts.marked?.has(c.id)) && !c.muted;
  const ordered = orderChats(out);
  return [...ordered.filter(waiting), ...ordered.filter((c) => !waiting(c))];
}

/** How many chats of each folder wait to be read (the own ones — «work»). */
export function folderCounts(chats: WaChat[], people: Map<string, Who>, roles: ChatRoles = NO_ROLES): Record<ChatFolder | 'work', number> {
  const n: Record<ChatFolder | 'work', number> = { customers: 0, suppliers: 0, work: 0 };
  for (const c of chats) {
    if (!c.unread || c.muted) continue;
    const f = folderOf(c, people, roles);
    if (f === 'customers' || f === 'suppliers') n[f]++;
    else if (f === 'own') n.work++;
  }
  return n;
}

/** How many chats of each tab wait to be read (the tab's number). */
export function tabCounts(chats: WaChat[], people: Map<string, Who>, roles: ChatRoles = NO_ROLES, garageOnly = false): Record<ChatTab, number> {
  const n: Record<ChatTab, number> = { all: 0, unread: 0, customers: 0, suppliers: 0, groups: 0 };
  for (const c of chats) {
    if (c.archived || !c.unread) continue;
    const role = chatRole(c, people, roles);
    if (garageOnly && !role && !c.self && !newNumber(c)) continue;
    n.all++;
    n.unread++;
    if (role === 'customer') n.customers++;
    if (role === 'supplier' || role === 'service') n.suppliers++;
    if (c.group) n.groups++;
  }
  return n;
}

/** Messages waiting to be read, as the app's badge says: muted and archived chats do not count. */
export const unreadTotal = (chats: WaChat[]): number => chats.reduce((n, c) => (c.archived || c.muted ? n : n + c.unread), 0);

/* ---------- A message, in a few words ---------- */

/** «Переслать»: not a deleted message nor a call — WhatsApp has nothing of them to pass on (v1.118). */
export const canForward = (m: { type: string; pending?: boolean; failed?: boolean }) => !m.pending && !m.failed && !['gone', 'call'].includes(kindOf(m.type));

export type WaKind = 'text' | 'photo' | 'video' | 'voice' | 'audio' | 'file' | 'sticker' | 'place' | 'card' | 'call' | 'gone' | 'poll' | 'other';

export function kindOf(type: string): WaKind {
  switch (type) {
    case 'chat':
    case 'hsm':
    case 'list':
    case 'list_response':
    case 'buttons_response':
    case 'template_button_reply':
    case 'groups_v4_invite':
      return 'text';
    case 'image':
      return 'photo';
    case 'video':
    case 'ptv': // a round video message (#83: the app's circles go so)
      return 'video';
    case 'ptt':
      return 'voice';
    case 'audio':
      return 'audio';
    case 'document':
      return 'file';
    case 'sticker':
      return 'sticker';
    case 'location':
      return 'place';
    case 'vcard':
    case 'multi_vcard':
      return 'card';
    case 'call_log':
      return 'call';
    case 'revoked':
      return 'gone';
    case 'poll_creation':
      return 'poll';
    default:
      return 'other';
  }
}

/** «0:07», «12:40» — how long a voice message or a video is. */
export function clock(sec: number | undefined): string {
  const s = Math.max(0, Math.round(sec ?? 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** A message in a line of the list: what kind (the screen draws its symbol and names it) and its own words, if any. */
export function previewOf(last: Pick<WaLast, 'type' | 'text' | 'name' | 'sec'>): { kind: WaKind; words: string } {
  const kind = kindOf(last.type);
  const text = plainWords(last.text).replace(/\s+/g, ' ').trim();
  if (kind === 'text') return { kind, words: text };
  if (kind === 'voice' || kind === 'audio') return { kind, words: last.sec ? clock(last.sec) : text };
  if (kind === 'file') return { kind, words: text || last.name || '' };
  return { kind, words: text };
}

export type Ticks = 'failed' | 'queued' | 'checking' | 'wait' | 'sent' | 'got' | 'read';
/**
 * One's own message's state (v0.84, the brief: «В очереди», «Отправляется», «Отправлено», «Доставлено», «Прочитано»,
 * «Ошибка отправки», «Проверяем отправку»): waiting for the network, on its way, sent, delivered, read — or not sent.
 */
export function ticksOf(m: Pick<WaMessage, 'ack' | 'pending' | 'failed' | 'queued' | 'checking'>): Ticks {
  if (m.failed || m.ack < 0) return 'failed';
  if (m.pending && m.queued) return 'queued';
  if (m.pending && m.checking) return 'checking';
  if (m.pending || m.ack === 0) return 'wait';
  if (m.ack === 1) return 'sent';
  if (m.ack === 2) return 'got';
  return 'read';
}

/** «1,2 МБ», «340 КБ» — the units are the screen's words. */
export function fileSize(bytes: number | undefined): { n: string; unit: 'kb' | 'mb' } | undefined {
  if (!bytes || bytes <= 0) return undefined;
  if (bytes < 1024 * 1024) return { n: String(Math.max(1, Math.round(bytes / 1024))), unit: 'kb' };
  const mb = bytes / 1024 / 1024;
  return { n: mb >= 10 ? String(Math.round(mb)) : mb.toFixed(1), unit: 'mb' };
}

/**
 * Where the unread begin (v0.84, «при первом открытии с непрочитанными дай ориентир на первое непрочитанное»): the first of
 * the last `unread` messages of the other side — WhatsApp counts only theirs. -1: none (or none of them read yet).
 */
export function firstUnread(list: Pick<WaMessage, 'me'>[], unread: number): number {
  if (unread <= 0) return -1;
  let left = unread;
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].me) continue;
    left--;
    if (left === 0) return i;
  }
  // Fewer of theirs read here than WhatsApp counts (older ones not read yet): from the first of them.
  const first = list.findIndex((m) => !m.me);
  return first;
}

/**
 * What a search for a number keeps (v0.84, «поиск номера работает с пробелами, дефисами и международным префиксом»): the
 * digits, without «00» or a leading «0» of the local way of saying it («050 123-45-67» → «501234567», «+971 50…» and
 * «00971 50…» → «97150…»). Fewer than three digits — not a number.
 */
export function searchDigits(query: string): string {
  const d = query.replace(/\D/g, '').replace(/^0+/, '');
  return d.length >= 3 ? d : '';
}

/** The messages by day (Dubai), the oldest first. */
export function groupDays(messages: WaMessage[]): [string, WaMessage[]][] {
  const days: [string, WaMessage[]][] = [];
  for (const m of messages) {
    const d = dubaiDate(new Date(m.t));
    const last = days[days.length - 1];
    if (last && last[0] === d) last[1].push(m);
    else days.push([d, [m]]);
  }
  return days;
}

/* ---------- Words with WhatsApp's marks ---------- */

export interface Mark {
  t: string;
  b?: true;
  i?: true;
  s?: true;
  m?: true;
  /** A link: opened in a new window. */
  href?: string;
  /** A person named with «@» (v1.107). */
  who?: WaMent;
}

const LINK = /\bhttps?:\/\/[^\s<>"']+|\bwww\.[^\s<>"']+\.[a-z]{2,}[^\s<>"']*/gi;
// *bold*, _italic_, ~struck~, `mono`: the mark at a word's edge, no space just inside, on one line.
const STYLE = /(^|[\s([{"'«])([*_~`])(?=\S)([^\n]*?\S)\2(?=$|[\s)\]}.,!?:;"'»])/g;
const STYLE_OF: Record<string, 'b' | 'i' | 's' | 'm'> = { '*': 'b', _: 'i', '~': 's', '`': 'm' };

function styled(text: string): Mark[] {
  const out: Mark[] = [];
  let at = 0;
  STYLE.lastIndex = 0;
  for (let m = STYLE.exec(text); m; m = STYLE.exec(text)) {
    const start = m.index + m[1].length;
    if (start > at) out.push({ t: text.slice(at, start) });
    out.push({ t: m[3], [STYLE_OF[m[2]]]: true });
    at = start + m[2].length * 2 + m[3].length;
    STYLE.lastIndex = at;
  }
  if (at < text.length) out.push({ t: text.slice(at) });
  return out;
}

/* ---------- «@» — people named in the words (v1.107) ----------
 * The owner, 22/12: «в WhatsApp-чатах, если отмечают кого-то символом @, это не обрабатывается приложением». WhatsApp itself writes
 * «@» and the digits of a person's id — lately a hidden one, nobody's number. The garage's server puts the name there
 * (server/whatsapp/rows.mjs); here a name in the words is drawn as one, and what is written with names goes as WhatsApp takes it.
 */

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** «@Name» in the words, a whole one (not «@Ali» in «@Alisher»). */
const atName = (name: string) => new RegExp(`@${esc(name)}(?![\\p{L}\\p{N}])`, 'gu');
const byLength = <T extends { name: string }>(list: readonly T[]): T[] => [...list].filter((p) => p.name).sort((a, b) => b.name.length - a.name.length);

/** Written with names → as WhatsApp takes it: the digits of each person's id, and whom it names. */
export function wireMentions(text: string, people: readonly WaMent[]): { text: string; ids: string[]; ments: WaMent[] } {
  let words = text;
  const ments: WaMent[] = [];
  for (const p of byLength(people)) {
    if (ments.some((x) => x.id === p.id)) continue;
    const next = words.replace(atName(p.name), `@${p.id.split('@')[0]}`);
    if (next !== words) ments.push(p);
    words = next;
  }
  return { text: words, ids: ments.map((p) => p.id), ments };
}

/** Digits → names, for words the server handed over as WhatsApp wrote them (a server from before v1.107): the group's people. */
export function nameMentions<T extends Pick<WaMessage, 'text' | 'ments'>>(m: T, people: readonly WaMent[]): T {
  if (m.ments?.length || !/@\d{5,20}/.test(m.text)) return m;
  const by = new Map(people.filter((p) => p.name).map((p) => [p.id.split('@')[0], p]));
  const ments: WaMent[] = [];
  const text = m.text.replace(/@(\d{5,20})(?!\d)/g, (all, digits: string) => {
    const p = by.get(digits);
    if (!p) return all;
    if (!ments.includes(p)) ments.push(p);
    return `@${p.name}`;
  });
  return ments.length ? { ...m, text, ments } : m;
}

// A name in the words while they are cut into pieces: one character nobody types (a name may have a dot — not a link's).
const SPOT = 0xe000;
function withSpots(text: string, ments: readonly WaMent[]): string {
  let out = text;
  byLength(ments).forEach((p) => {
    out = out.replace(atName(p.name), String.fromCharCode(SPOT + ments.indexOf(p)));
  });
  return out;
}
function outOfSpots(list: Mark[], ments: readonly WaMent[]): Mark[] {
  return list.flatMap((m) => {
    if (!/[\ue000-\ue0ff]/.test(m.t)) return [m];
    return m.t.split(/([\ue000-\ue0ff])/).flatMap((t): Mark[] => {
      if (!t) return [];
      const who = t.length === 1 ? ments[t.charCodeAt(0) - SPOT] : undefined;
      return [who ? { ...m, href: undefined, t: `@${who.name}`, who } : { ...m, t }];
    });
  });
}

/** A message's words in pieces: bold, italic, struck, mono (as WhatsApp marks them), links and people named. Nothing is ever HTML. */
export function marks(text: string, ments?: readonly WaMent[]): Mark[] {
  if (!ments?.length) return pieces(text);
  const few = ments.slice(0, 200);
  return outOfSpots(pieces(withSpots(text, few)), few);
}
function pieces(text: string): Mark[] {
  const out: Mark[] = [];
  let at = 0;
  LINK.lastIndex = 0;
  for (let m = LINK.exec(text); m; m = LINK.exec(text)) {
    // A full stop or a bracket after an address is the sentence's, not the address's.
    const raw = m[0].replace(/[.,!?:;)\]»]+$/, '');
    if (m.index > at) out.push(...styled(text.slice(at, m.index)));
    out.push({ t: raw, href: /^https?:\/\//i.test(raw) ? raw : `https://${raw}` });
    at = m.index + raw.length;
    LINK.lastIndex = at;
  }
  if (at < text.length) out.push(...styled(text.slice(at)));
  return out;
}

/** The words without WhatsApp's marks (v1.83): a line of the list, a quoted message — «*Estimate 351*» reads «Estimate 351» there. */
export const plainWords = (text: string): string =>
  marks(text)
    .map((m) => m.t)
    .join('');

const EMOJI = /\p{RI}\p{RI}|[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\p{EMod})?(?:[\u{E0020}-\u{E007F}]+)?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{EMod})?)*/gu;
/** A message that is one to three emoji and nothing else (v1.83): how many — drawn large, without a bubble; 0 — words. */
export function emojiOnly(text: string): number {
  const s = text.replace(/\s+/g, '');
  if (!s || s.length > 60) return 0;
  const n = s.match(EMOJI)?.length ?? 0;
  return n >= 1 && n <= 3 && !s.replace(EMOJI, '') ? n : 0;
}

/* ---------- Photos sent in a row ---------- */

/** Closer than this to the one before — sent together. */
const ALBUM_MS = 60_000;
// A round video message (#83) is a circle of its own, never in an album.
const inAlbum = (m: WaMessage): boolean => ['photo', 'video'].includes(kindOf(m.type)) && m.type !== 'ptv' && !m.text && !m.quote && !m.fwd && !m.link && !m.failed;

/**
 * A day's messages as the chat draws them (v1.83): photos and videos sent one after another — two and more, one writer, no words of
 * their own — are one album, as WhatsApp shows them (five photos of a car were five screens); all else stays itself. `apart` — a message
 * something stands before («N непрочитанных»): an album does not go over it.
 */
export function albumRows(msgs: WaMessage[], apart?: string): (WaMessage | WaMessage[])[] {
  const out: (WaMessage | WaMessage[])[] = [];
  let run: WaMessage[] = [];
  const end = () => {
    if (run.length > 1) out.push(run);
    else if (run.length) out.push(run[0]);
    run = [];
  };
  for (const m of msgs) {
    const was = run[run.length - 1];
    const same = !!was && was.me === m.me && was.from?.id === m.from?.id && m.t - was.t <= ALBUM_MS && m.id !== apart;
    if (!inAlbum(m)) {
      end();
      out.push(m);
      continue;
    }
    if (!same) end();
    run.push(m);
  }
  end();
  return out;
}

/* ---------- Sending a file ---------- */

export const MAX_FILE_BYTES = 50 * 1024 * 1024;

/** How a file goes: a picture and an mp4 as WhatsApp shows them, a sound as a sound, the rest as a document. */
export function sendKind(file: { type: string; name: string }): 'photo' | 'video' | 'audio' | 'doc' {
  const type = file.type.toLowerCase();
  if (/^image\/(jpeg|png|webp)$/.test(type)) return 'photo';
  if (type === 'video/mp4') return 'video';
  if (/^audio\//.test(type)) return 'audio';
  return 'doc';
}

/* ---------- What WhatsApp says, into the lists ---------- */

export interface WaLists {
  chats: WaChat[];
  /** The messages read so far, by chat (the oldest first). */
  messages: Record<string, WaMessage[]>;
}

export type WaEvent =
  | { t: 'msg'; msg: WaMessage; chat: WaChat | null; was?: boolean }
  | { t: 'ack'; chat: string; id: string; ack: number }
  | { t: 'chat'; chat: WaChat; unread?: number }
  | { t: 'chats'; n: number; unread: number }
  | { t: 'state'; state: WaStatus }
  /** The server did not hear the bridge for a while (v0.87): what is on a screen is read again. */
  | { t: 'gap' }
  /** v0.91.3: the server fetched a chat's older messages from the phone (server/src/waHistory.mjs) — read it again. */
  | { t: 'history'; chat: string }
  /** v0.91.3: where the server's fetching of the older messages stands. */
  | { t: 'historyState'; state: PhoneHistoryState };

/** Where the server's fetching of the older messages from the phone stands (v0.91.3, server/src/waHistory.mjs `summary`). */
export interface PhoneHistoryState {
  /** Chats with older messages on the phone; of them — not given to this device. */
  more: number;
  noAccess: number;
  chats: number;
  /** Chats older messages came for. */
  came: number;
  asks: number;
  /** The phone's last word: gave them; answered without (no access); did not answer; not asked yet. */
  phone: 'gives' | 'noAccess' | 'silent' | 'unknown';
  okAt: number;
  passAt: number;
  running: boolean;
  done: number;
  total: number;
}

/**
 * The same messages, as a screen shows them (v0.87): read again after a gap, a chat whose messages did not change is
 * not drawn again.
 */
export function sameMessages(a: readonly WaMessage[] | undefined, b: readonly WaMessage[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((m, i) => {
    const n = b[i];
    return m.id === n.id && m.ack === n.ack && m.type === n.type && m.text === n.text && !!m.pending === !!n.pending && !!m.failed === !!n.failed && m.file?.here === n.file?.here && !!m.star === !!n.star;
  });
}

/**
 * A message's own key — the third part of its id (`fromMe_chat_KEY`). The same message under a chat's two ids (its
 * number's, and the one WhatsApp hides the number behind — @lid) has the same key.
 *
 * Not the last part (v0.89, the owner: «сообщение… как будто 2 раза отправляется, но в настоящем ватсапе один раз»): an
 * id may go on after the key — a group's message with its author (`…_KEY_971…@c.us`), and every message of the chat with
 * oneself with `_out`. The last part made all of «Вы (себе)» one key: a new message took an older one's place, the chat
 * read again brought both back. An id not of that shape (`p:…` — one being sent) is its own key.
 */
export const msgKey = (id: string): string => {
  const parts = id.split('_');
  return parts.length >= 3 && (parts[0] === 'true' || parts[0] === 'false') && parts[2] ? parts[2] : id;
};

/**
 * A chat's messages with these put in: one of the same id replaces it, the order is the time's. Its ticks only grow
 * (v0.80): an answer that left WhatsApp before its ticks came — the send's own, a list read a moment ago — does not take
 * a tick away («в приложении в ожидании, а в WhatsApp уже отправилось»).
 */
export function mergeMessages(have: WaMessage[], more: WaMessage[]): WaMessage[] {
  if (!more.length) return have;
  const by = new Map(have.map((m) => [m.id, m]));
  for (const m of more) {
    const was = by.get(m.id);
    const ack = was && m.ack >= 0 && was.ack > m.ack ? was.ack : m.ack;
    // Reactions (v1.58.2): as the latest read says — none there is none (taken back while nobody listened).
    by.set(m.id, { ...was, ...m, ack, pending: m.pending, failed: m.failed, local: m.local ?? was?.local, reacts: m.pending ? was?.reacts : m.reacts });
  }
  // (Messages of the same second keep the order they came in: WhatsApp's times are whole seconds.)
  return [...by.values()].sort((a, b) => a.t - b.t);
}

const putChat = (chats: WaChat[], row: WaChat): WaChat[] => (chats.some((c) => c.id === row.id) ? chats.map((c) => (c.id === row.id ? { ...c, ...row } : c)) : [row, ...chats]);

/**
 * The lists after an event: a message goes to its chat (if that chat's messages were read) and to the chat's line; its
 * ticks change in both; a chat's line changes. `was`: a message changed (edited, taken back) — it does not become the
 * chat's last one. Nothing changed — the same lists come back (the screens do not draw again).
 */
/**
 * Where a message of `chat` is kept here: its own chat's messages — or the same chat read under its other id (v0.80: a
 * number's `…@c.us` and WhatsApp's `…@lid`): by the number, or the list that already has `has` (the message, its copy
 * on the way).
 */
function listOf(lists: WaLists, chat: string, row: WaChat | null, sure: (m: WaMessage) => boolean, copy: (m: WaMessage) => boolean = () => false): string {
  const own = lists.messages[chat];
  if (own?.some((m) => sure(m) || copy(m))) return chat;
  // The message itself under the chat's other id: its key is its own.
  const other = Object.keys(lists.messages).find((c) => c !== chat && lists.messages[c].some(sure));
  if (other) return other;
  // The same person under the other id: by the number (the event's chat says it, or the chats read say whose id it is).
  const phone = row?.phone || (chat.endsWith('@c.us') ? chat.split('@')[0] : lists.chats.find((c) => c.id === chat)?.phone);
  const twins = phone ? [`${phone}@c.us`, ...lists.chats.filter((c) => !c.group && c.phone === phone).map((c) => c.id)].filter((c, i, all) => c !== chat && !!lists.messages[c] && all.indexOf(c) === i) : [];
  return twins.find((c) => lists.messages[c].some(copy)) ?? (own ? chat : (twins[0] ?? chat));
}

export function applyEvent(lists: WaLists, ev: WaEvent): WaLists {
  if (ev.t === 'msg') {
    let chats = ev.chat ? putChat(lists.chats, ev.chat) : lists.chats;
    const key = msgKey(ev.msg.id);
    // What was written here and is now on WhatsApp: the waiting copy leaves (the same words, sent within the minute).
    const waitingFor = (m: WaMessage) => ev.msg.me && !!m.pending && !m.failed && m.text === ev.msg.text && (m.type === ev.msg.type || !!m.file === !!ev.msg.file) && Math.abs(m.t - ev.msg.t) < 120_000;
    // The same message under the chat's other id.
    const twinOf = (m: WaMessage) => !m.pending && m.id !== ev.msg.id && m.me === ev.msg.me && msgKey(m.id) === key;
    const at = listOf(lists, ev.msg.chat, ev.chat, (m) => m.id === ev.msg.id || twinOf(m), waitingFor);
    const have = lists.messages[at];
    let list = have;
    if (have) {
      const waiting = have.find(waitingFor);
      const twin = have.find(twinOf);
      const rest = waiting ? have.filter((m) => m !== waiting) : have;
      list = mergeMessages(rest, [{ ...ev.msg, ...(twin ? { id: twin.id } : {}), ...(waiting?.local && !ev.msg.local ? { local: waiting.local } : {}) }]);
    }
    if (!ev.chat && !ev.was) {
      const last: WaLast = { id: ev.msg.id, t: ev.msg.t, me: ev.msg.me, type: ev.msg.type, text: ev.msg.text.slice(0, 160), ack: ev.msg.ack, name: ev.msg.file?.name, sec: ev.msg.file?.sec, from: ev.msg.from?.name };
      chats = chats.map((c) => ((c.id === ev.msg.chat || c.id === at) && ev.msg.t >= c.t ? { ...c, t: ev.msg.t, last } : c));
    }
    return { chats, messages: list === have ? lists.messages : { ...lists.messages, [at]: list! } };
  }
  if (ev.t === 'ack') {
    // A tick for this message, under whichever id its chat is read; ticks only grow (a late smaller one takes none away).
    const key = msgKey(ev.id);
    const is = (id: string) => id === ev.id || (!id.startsWith('p:') && msgKey(id) === key);
    const grows = (ack: number) => ack !== ev.ack && (ev.ack > ack || ev.ack < 0);
    const at = listOf(lists, ev.chat, null, (m) => is(m.id));
    const have = lists.messages[at];
    const hit = have?.some((m) => is(m.id) && grows(m.ack));
    const lineOf = (c: WaChat) => (c.id === ev.chat || c.id === at) && !!c.last && is(c.last.id) && grows(c.last.ack);
    const inList = lists.chats.some(lineOf);
    if (!hit && !inList) return lists;
    return {
      chats: inList ? lists.chats.map((c) => (lineOf(c) ? { ...c, last: { ...c.last!, ack: ev.ack } } : c)) : lists.chats,
      messages: hit ? { ...lists.messages, [at]: have!.map((m) => (is(m.id) && grows(m.ack) ? { ...m, ack: ev.ack } : m)) } : lists.messages,
    };
  }
  if (ev.t === 'chat') return { ...lists, chats: putChat(lists.chats, ev.chat) };
  return lists;
}
