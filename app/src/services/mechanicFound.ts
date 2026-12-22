import { db } from '../db/db';
import { canMarkDone, itemTitle, lineName } from '../domain/items';
import { notDraft } from '../domain/lineGroups';
import type { JobNote, OrderItem } from '../domain/types';
import { aiTrust } from './aiTrust';
import { addItem, ensureLabourLine } from './estimate';
import { lineDone, removeLines } from './flow';
import { syncLabourNames } from './labourName';

/*
 * What the mechanics said in the work group, as proposals on the job (v1.49, AI audit Н9, Н10; DESIGN.md §3а «чипы… по словам
 * механика»): the garage's AI, reading the group's talk into the job's notes (services/workNotes.ts), says too what the car needs
 * that is not on the job yet («помпа течёт» — WATER PUMP) and which of its agreed lines they finished («колодки поменяли»). The job
 * shows them under its lines (MechanicRow): «Добавить» — the found ones as draft lines (the labour charge follows), the finished
 * ones marked done — one tap, with «Отменить»; × — not needed. Nothing is put by itself.
 */

export interface MechanicOffer {
  noteId: string;
  /** The talk's time («10:02–10:15»). */
  span: string;
  found: { name: string; kind: 'part' | 'work' }[];
  /** The agreed lines they said are done, still not marked. */
  done: OrderItem[];
}

const key = (s: string) => lineName(s).replace(/[^\p{L}\p{N}]+/gu, '');

/** The job's open proposals — the newest first: what is still not on it, and what is still not marked done. */
export async function mechanicOffersOf(orderId: string): Promise<MechanicOffer[]> {
  const notes = (await db.notes.where('orderId').equals(orderId).toArray()).filter((n) => n.ai?.from === 'work' && !n.ai.handled && !n.replyTo && (n.ai.found?.length || n.ai.done?.length));
  if (!notes.length) return [];
  // (v1.108: a line of the manager's draft is not on the job yet)
  const [order, all] = await Promise.all([db.orders.get(orderId), db.items.where('orderId').equals(orderId).toArray()]);
  const items = order ? notDraft(order, all) : all;
  const here = new Set(items.flatMap((i) => [i.titleEn, i.titleRu].filter((x): x is string => !!x).map(key)));
  const byId = new Map(items.map((i) => [i.id, i]));
  return notes
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((n) => ({
      noteId: n.id,
      span: n.ai!.span,
      found: (n.ai!.found ?? []).filter((f) => !here.has(key(f.name))),
      done: (n.ai!.done ?? []).map((id) => byId.get(id)).filter((i): i is OrderItem => !!i && canMarkDone(i) && !i.done),
    }))
    .filter((o) => o.found.length || o.done.length);
}

/** What «Добавить» did — for its «Отменить». */
export interface MechanicTaken {
  noteId: string;
  added: string[];
  done: string[];
}

/** «Добавить»: the found ones as draft lines, the finished ones marked done; the proposal taken. */
export async function takeMechanicOffer(orderId: string, offer: MechanicOffer): Promise<MechanicTaken> {
  const added: string[] = [];
  for (const f of offer.found) {
    const item = await addItem(orderId, { kind: f.kind === 'work' ? 'labor' : 'part', block: 'A', qty: 1, titleEn: f.name });
    added.push(item.id);
  }
  if (added.length) {
    await ensureLabourLine(orderId);
    await syncLabourNames(orderId);
  }
  const done: string[] = [];
  for (const i of offer.done) {
    await lineDone(i.id, true);
    done.push(i.id);
  }
  await handled(offer.noteId, 'took');
  aiTrust('group', 'taken', added.length + done.length);
  return { noteId: offer.noteId, added, done };
}

/** «Отменить» after «Добавить»: the lines added go (into the job's bin), the marks come off; the proposal shows again. */
export async function undoMechanicOffer(t: MechanicTaken): Promise<void> {
  if (t.added.length) await removeLines(t.added);
  for (const id of t.done) await lineDone(id, false);
  await handled(t.noteId, undefined);
  aiTrust('group', 'undone', t.added.length + t.done.length);
}

/** × — not needed (the note stays in the job's history). */
export async function dismissMechanicOffer(noteId: string): Promise<void> {
  await handled(noteId, 'dismissed');
  aiTrust('group', 'undone');
}

/** «Отменить» after ×. */
export async function undismissMechanicOffer(noteId: string): Promise<void> {
  await handled(noteId, undefined);
}

async function handled(noteId: string, how: 'took' | 'dismissed' | undefined): Promise<void> {
  const n = await db.notes.get(noteId);
  if (!n?.ai) return;
  const ai: NonNullable<JobNote['ai']> = { ...n.ai };
  if (how) ai.handled = how;
  else delete ai.handled;
  await db.notes.update(noteId, { ai });
}

/** How a found line is said on the job — as its name (the job's own spelling: capitals). */
export const foundName = (f: { name: string }) => lineName(f.name);
/** A line's name in the documents' language. */
export const doneName = (i: OrderItem, lang: 'ru' | 'en') => itemTitle(i, lang);
