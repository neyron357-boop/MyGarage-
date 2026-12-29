import type { PartStatus } from '../domain/parts/types';

/* What the garage's server answers to the mechanic's page (server/src/parts.mjs: `partView`, `jobView`, `mechanic`). */

export interface Photo {
  media: string;
  kind: string;
  /** A drawn-over picture's original. */
  of?: string;
  note?: string;
  /** Points put on it by the manager, and the ovals of a diagram: shares of the picture, 0…1. */
  spots?: { x: number; y: number; label: string }[];
  marks?: { x: number; y: number; rx: number; ry: number }[];
}
export interface Option {
  v: string;
  label: string;
  labelIn?: string;
  where?: string;
  whereIn?: string;
  photo?: string;
}
export interface Question {
  k: string;
  label: string;
  labelIn?: string;
  kind: 'pick' | 'number' | 'text';
  need: boolean;
  unit?: string;
  min?: number;
  max?: number;
  options?: Option[];
}
export interface Part {
  id: string;
  ver: number;
  mark: string;
  status: PartStatus;
  name: string;
  nameIn: string;
  first: { text: string; by: string; at: string };
  qty: number;
  unit: string;
  attrs: string[];
  pn?: string;
  vin: 'none' | 'open' | 'ok' | 'bad';
  kind: '' | 'genuine' | 'used' | 'aftermarket';
  asked: boolean;
  questions: Question[];
  photos: Photo[];
  diagrams: Photo[];
  conf?: { by: string; at: string };
  again: boolean;
  refusal?: { at: string; reason: string };
  correction?: { at: string; note: string };
  got?: { at: string; pn: string; orderedPn: string };
  check?: { ok: boolean; at: string; by: string };
  installed?: string;
}
export interface Job {
  id: string;
  number: number;
  car: { title: string; plate: string; vin: string; color: string; photo?: string };
  complaint: string;
  count: { all: number; wait: number; check: number };
  parts?: Part[];
}
export interface View {
  ok: true;
  me: { name: string; role: string };
  garage: string;
  statement: string;
  ai: boolean;
  /** The link is of one job. */
  one: boolean;
  until: string;
  job?: Job;
  jobs?: Job[];
  /** Some words are being translated: worth asking again soon. */
  more?: boolean;
}
export interface Heard {
  text: string;
  lang: string;
  english: string;
  parts: { name: string; qty: number; note: string }[];
}
