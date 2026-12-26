import { useSyncExternalStore } from 'react';

/*
 * The PC board, arranged by hand (v0.67, the owner's note on the PC board: «добавить креатив и возможность двигать,
 * перемещать карточки, увеличивать, размещать где угодно, выделить важных, увеличить важные, закреплять»): important cards
 * (a star, a warm line, first in their step) and pinned ones (first on the board). Kept on this computer, like the board's
 * «Вид»: it is how one screen is laid out, not the garage's data.
 *
 * v0.75 (the owner on that board: «пересобрать этот экран полностью. Совсем не нравится»): «Карточки» (one grid, every card one
 * size: the photo 16 : 9, its facts under it) and «Список» (a table by step). v1.88 (the owner's note #71 on «Холст»: «Remove»):
 * the canvas — every card where it was put — is gone.
 *
 * v1.125 (the owner chose of three designs of this screen: «Вариант 1 / Перенесу список слева и заказ справа; телефон не
 * изменится»): «Список и машина» — the cars down the left, the chosen one's job at the right (features/board/BoardSplit.tsx).
 * It is what the board opens with; a board kept from before opens with it once, the choice after that is kept.
 */

export type DeskMode = 'split' | 'cards' | 'list';
export interface DeskBoardState {
  mode: DeskMode;
  important: string[];
  pinned: string[];
}

export const DEFAULT_DESK: DeskBoardState = { mode: 'split', important: [], pinned: [] };

/** The board's looks as they are since v1.125: a way to see it stored before (no such mark) was picked of the two there were. */
const LOOKS = 3;

/**
 * Whatever was stored, made whole: unknown fields dropped (the canvas's places of v0.67–v1.87 too). The way to see the board
 * is the one picked since v1.125; picked before it — «Список и машина», as the owner asked.
 */
export function normalizeDeskBoard(raw: unknown): DeskBoardState {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const ids = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).filter((x): x is string => typeof x === 'string' && !!x))];
  const mode: DeskMode = r.looks === LOOKS && (r.mode === 'list' || r.mode === 'cards') ? r.mode : 'split';
  return { mode, important: ids(r.important), pinned: ids(r.pinned) };
}

/**
 * Whose job stands at the right of «Список и машина» (v1.125): the car chosen — while it is on the board, and a job made a moment
 * ago (a copy) that the board has not read yet (`met` — it was on the board). Gone from the board (handed over, archived,
 * deleted): the car that took its place in the list, the last one at the list's end. Nothing chosen — the first.
 */
export function carInFront({ want, met, board, list, was }: { want?: string; met: boolean; board: ReadonlySet<string>; list: string[]; /** The list as it stood before. */ was: string[] }): string | undefined {
  if (want && (board.has(want) || !met)) return want;
  const at = want ? was.indexOf(want) : -1;
  if (at < 0) return list[0];
  const here = new Set(list);
  return was.slice(at + 1).find((id) => here.has(id)) ?? was.slice(0, at).reverse().find((id) => here.has(id)) ?? list[0];
}

const KEY = 'mygarage.deskBoard';
const EVENT = 'mygarage:deskBoard';

function read(): DeskBoardState {
  try {
    const s = localStorage.getItem(KEY);
    return s ? normalizeDeskBoard(JSON.parse(s)) : DEFAULT_DESK;
  } catch {
    return DEFAULT_DESK;
  }
}

let current: DeskBoardState | undefined;

export function setDeskBoard(patch: Partial<DeskBoardState>): void {
  const next = normalizeDeskBoard({ ...(current ??= read()), ...patch, looks: LOOKS });
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...next, looks: LOOKS }));
  } catch {
    // private mode: for this visit
  }
  current = next;
  window.dispatchEvent(new Event(EVENT));
}

export const deskBoardNow = (): DeskBoardState => (current ??= read());

const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

/** Important: marked — a star and a warm line, first in its step. */
export function toggleImportant(id: string): void {
  const s = deskBoardNow();
  setDeskBoard({ important: toggle(s.important, id) });
}
/**
 * The cars pinned to the top (v0.73 — on a phone too, the owner's note: «добавить в мобильной версии возможность закреплять
 * автомобили первой позиции»; the same pins of this device as the PC's): the pinned ones first — the one pinned last on
 * top, as the iPhone's own apps pin — then the rest in their own order.
 */
export function pinnedFirst<T>(list: T[], idOf: (x: T) => string, pinned: string[]): T[] {
  if (!pinned.length) return list;
  const rank = new Map(pinned.map((id, i) => [id, i]));
  const top = list.filter((x) => rank.has(idOf(x))).sort((a, b) => rank.get(idOf(b))! - rank.get(idOf(a))!);
  return top.length ? [...top, ...list.filter((x) => !rank.has(idOf(x)))] : list;
}

/** Pinned: first on the board. */
export function togglePinned(id: string): void {
  const s = deskBoardNow();
  setDeskBoard({ pinned: toggle(s.pinned, id) });
}

const subscribe = (cb: () => void) => {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
};

export function useDeskBoard(): DeskBoardState {
  return useSyncExternalStore(subscribe, deskBoardNow, () => DEFAULT_DESK);
}
