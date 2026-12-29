/*
 * Mechanic parts confirmation (v1.133, the owner: «механик и менеджер одинаково понимали, какая именно запчасть требуется… менеджер
 * открывает карточку детали и за несколько секунд видит, что именно запросили, что подтвердили, кто подтвердил, когда подтвердил, что
 * заказали и что получили»). What was said of a part and done with it is a chain of events that only grows: kept by the garage's server
 * (server/src/parts.mjs, a table nothing may change), read by everyone else. What a part «is» now is always counted from its events
 * (`foldPart`) — never stored apart from them. The same code runs in the app and on the server (app/scripts/owner-server.cjs).
 */

export type PartLang = 'en' | 'ru' | 'hi' | 'ur' | 'ar';
export const PART_LANGS: PartLang[] = ['en', 'ru', 'hi', 'ur', 'ar'];

/** Who did it, as they were then: a name and a position changed later change nothing in the past. */
export interface PartWho {
  kind: 'mechanic' | 'manager' | 'app';
  id?: string;
  name: string;
  role?: string;
  /** The device it was done on: a garage's device by its name, a mechanic's phone by its kind. */
  via?: string;
}

/** The car the part is for, as it was then. */
export interface PartCar {
  id?: string;
  vin?: string;
  plate?: string;
  make?: string;
  model?: string;
  year?: number;
  engine?: string;
}

/** What exactly is needed: this, and nothing else, is what a mechanic confirms. */
export interface PartSpec {
  name: string;
  qty: number;
  unit?: string;
  /** The part's number, when one is given. */
  pn?: string;
  /** What was made clear by answers: a question's key → the answer in English («spot» → «REAR»). */
  attrs?: Record<string, string>;
  car: PartCar;
}

export type SpecField = 'name' | 'qty' | 'pn' | 'attrs' | 'car';

export interface PartVersion {
  n: number;
  spec: PartSpec;
  at: string;
  by: PartWho;
  /** The event that made it. */
  event: string;
  changed: SpecField[];
  why?: string;
}

export interface PartOption {
  v: string;
  /** English, as it goes into the part's name or its characteristics. */
  label: string;
  /** Where it is on the car, a short line. */
  where?: string;
  /** A real photo of this choice (the garage's own); none — «Image unavailable». */
  media?: string;
}

/** One thing not said about the part. Made by the rules or the AI, checked by `cleanQuestions`, drawn as it is by the page. */
export interface PartQuestion {
  k: string;
  label: string;
  kind: 'pick' | 'number' | 'text';
  /** `spot` — where it is (goes into the name); `which` — what part it is (becomes the name); `spec` — a characteristic; `qty`. */
  role: 'spot' | 'which' | 'spec' | 'qty';
  /** Without it the part is not known. */
  need: boolean;
  options?: PartOption[];
  unit?: string;
  min?: number;
  max?: number;
  why?: string;
  by?: 'rules' | 'ai' | 'manager';
}

export interface PartAnswer {
  v: string;
  /** In English — kept in the record. */
  label: string;
}

export type EvidenceKind = 'old' | 'place' | 'damage' | 'diagram' | 'catalogue' | 'sample' | 'marked' | 'box' | 'label' | 'part' | 'compare' | 'voice' | 'document';

export type WrongCode = 'other_part' | 'wrong_side' | 'not_fit' | 'box_differs' | 'modified' | 'damaged' | 'incomplete' | 'other';
export const WRONG_CODES: WrongCode[] = ['other_part', 'wrong_side', 'not_fit', 'box_differs', 'modified', 'damaged', 'incomplete', 'other'];

export type PartEventType =
  | 'requested'
  | 'version'
  | 'number'
  | 'line'
  | 'checked'
  | 'asked'
  | 'answered'
  | 'confirmed'
  | 'corrected'
  | 'rejected'
  | 'oem'
  | 'fitment'
  | 'override'
  | 'ordered'
  | 'order_off'
  | 'received'
  | 'got_off'
  | 'superseded'
  | 'gotcheck'
  | 'installed'
  | 'returned'
  | 'cancelled'
  | 'removed'
  | 'restored'
  | 'evidence'
  | 'dispute_opened'
  | 'dispute_note'
  | 'dispute_closed'
  // the job's own, of no one part
  | 'link_made'
  | 'link_off'
  | 'link_opened'
  | 'pin_set'
  | 'pin_reset'
  | 'refused';

export interface PartEvent {
  /** `<number of the event in the garage>` and a random tail: never given twice. */
  id: string;
  n: number;
  /** The server's time, UTC. */
  at: string;
  part: string;
  job: string;
  /** The version it is about (0 — none yet). */
  ver: number;
  t: PartEventType;
  who: PartWho;
  d: PartEventData;
  prev?: string;
  hash?: string;
}

export interface Shop {
  id?: string;
  name?: string;
}

/** What an event carries; which fields — by its type. */
export interface PartEventData {
  spec?: PartSpec;
  changed?: SpecField[];
  why?: string;
  src?: 'line' | 'mechanic' | 'voice' | 'manager';
  /** The words as they were first said. */
  text?: string;
  lang?: string;
  english?: string;
  /** It was here before the confirmations were: nothing is made up about it. */
  legacy?: boolean;
  /** The line's spec as the job has it. */
  mark?: string;
  /** The line got only a number or a VIN: its name is still from before the mechanic's word. */
  behind?: boolean;
  /** From the garage's own shelf: no shop, no order. */
  stock?: boolean;
  questions?: PartQuestion[];
  note?: string;
  by?: 'rules' | 'ai' | 'manager';
  sum?: string;
  to?: PartWho;
  link?: string;
  until?: string;
  answers?: Record<string, PartAnswer>;
  how?: 'button' | 'all' | 'answer' | 'correction' | 'voice' | 'added';
  statement?: string;
  code?: string;
  reason?: string;
  ok?: boolean;
  pn?: string;
  was?: string;
  source?: string;
  vin?: string;
  name?: string;
  qty?: number;
  kind?: string;
  shop?: Shop;
  /** Ordered while not confirmed: what was missing. */
  unconfirmed?: string[];
  boxPn?: string;
  partPn?: string;
  packed?: 'same' | 'other' | 'none';
  media?: string[];
  evidence?: EvidenceKind;
  /** A marked picture's original; an option's photo. */
  of?: string;
  q?: string;
  v?: string;
  spots?: DiagramSpot[];
  causes?: string[];
  lossFils?: number;
  minutes?: number;
  /** Refused: what was tried. */
  tried?: string;
}

export interface DiagramSpot {
  x: number;
  y: number;
  label: string;
}

export interface PartProof {
  media: string;
  kind: EvidenceKind;
  at: string;
  by: PartWho;
  event: string;
  ver: number;
  of?: string;
  note?: string;
  q?: string;
  v?: string;
  spots?: DiagramSpot[];
}

export interface PartConfirm {
  ver: number;
  at: string;
  by: PartWho;
  event: string;
  how: NonNullable<PartEventData['how']>;
  /** What was on the screen when it was confirmed: not changed by anything after. */
  spec: PartSpec;
}

export interface PartOrder {
  at: string;
  by: PartWho;
  event: string;
  ver: number;
  name: string;
  qty: number;
  pn?: string;
  kind?: string;
  shop?: Shop;
  unconfirmed?: string[];
  src?: 'line' | 'manager';
  /** Taken back (the order undone on the job): stays in the past, no longer the order. */
  off?: boolean;
}

export interface PartGot {
  at: string;
  by: PartWho;
  event: string;
  name?: string;
  pn?: string;
  boxPn?: string;
  partPn?: string;
  packed?: 'same' | 'other' | 'none';
  media: string[];
  note?: string;
  src?: 'line' | 'manager';
}

export interface PartGotCheck {
  ok: boolean;
  at: string;
  by: PartWho;
  event: string;
  code?: WrongCode;
  note?: string;
  media: string[];
}

export interface PartSeal {
  ok: boolean;
  at: string;
  by: PartWho;
  event: string;
  pn?: string;
  vin?: string;
  source?: string;
  note?: string;
}

export interface PartOverride {
  at: string;
  by: PartWho;
  event: string;
  ver: number;
  reason: string;
}

export interface PartDispute {
  open: boolean;
  at: string;
  by: PartWho;
  event: string;
  note?: string;
  closed?: { at: string; by: PartWho; event: string; causes: string[]; note?: string; lossFils?: number; minutes?: number };
}

/** A part as its events make it. */
export interface PartState {
  id: string;
  orderId: string;
  /** Its first words, never changed. */
  first: { text: string; at: string; by: PartWho; lang?: string; english?: string; voice?: string; src: string };
  legacy?: boolean;
  /** Not on the job any more, and why. */
  off?: 'removed' | 'cancelled';
  versions: PartVersion[];
  ver: number;
  spec: PartSpec;
  /** The mark of the job's line as it was last seen; none — the line is not on the job yet (a mechanic's own part). */
  line?: string;
  /** The version that line says; behind `ver` — the mechanic's word is not taken over to the job yet. */
  lineVer: number;
  questions: PartQuestion[];
  /** Who looked at it for what is missing; none — nobody has. */
  checkedBy?: 'rules' | 'ai' | 'manager';
  checkNote?: string;
  answers: Record<string, PartAnswer>;
  asked?: { at: string; by: PartWho; to?: PartWho; ver: number; event: string };
  conf?: PartConfirm;
  confs: PartConfirm[];
  /** A correction in words that no version has taken in yet. */
  correction?: { at: string; by: PartWho; event: string; ver: number; note?: string; media: string[] };
  refusal?: { at: string; by: PartWho; event: string; ver: number; code?: string; reason?: string };
  oem?: PartSeal;
  fit?: PartSeal;
  override?: PartOverride;
  orders: PartOrder[];
  buy: 'none' | 'ordered' | 'received' | 'returned';
  gots: PartGot[];
  /** How many of them came before the last order (a part ordered anew is received anew). */
  gotBefore: number;
  check?: PartGotCheck;
  installed?: { at: string; by: PartWho; event: string };
  returned?: { at: string; by: PartWho; event: string; reason?: string };
  superseded: { from: string; to: string; source?: string; event: string }[];
  proofs: PartProof[];
  dispute?: PartDispute;
  events: PartEvent[];
}

export type PartStatus =
  | 'legacy'
  | 'draft'
  | 'clarify'
  | 'awaiting'
  | 'confirmed'
  | 'correction'
  | 'rejected'
  | 'oem'
  | 'ready'
  | 'ordered'
  | 'received'
  | 'verified'
  | 'installed'
  | 'wrong'
  | 'returned'
  | 'cancelled';
