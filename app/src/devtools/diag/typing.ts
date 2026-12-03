import { clearTimer, doing, frame, idOf, listen, now, push, r0, r1, s, timer } from './core';
import { fieldOf } from './names';
import { INPUT_TYPES } from './schema';

/*
 * Typing (v2), never what is typed: how many changes and of which kind (a letter, a deletion, a replacement from the
 * keyboard's suggestions, a paste, dictation), how many characters went in and out, how late each one showed on the
 * screen (from the key to the frame), and — what a person feels as «цифра исчезла» (v0.89) — whether the app changed the
 * field's text by itself between two keys: a field's length is compared with what the last key left. Lengths only.
 */

interface Sess {
  id: string;
  el: HTMLElement;
  t0: number;
  inputs: number;
  ins: number;
  del: number;
  types: Set<string>;
  lats: number[];
  len: number;
  lastInput: number;
  lastEnter: number;
  appChanges: number;
  check: number;
  lagAt: number;
}

let cur: Sess | null = null;
/** The last tap (any) — an app change right after a tap (a suggestion chosen) is the tap's doing. */
let lastTap = -Infinity;
/** The field typed into last, by its pseudo-id → characters typed in it since the last save (a sheet's «unsaved»). */
const typedSince = new WeakMap<Element, number>();

const lenOf = (el: HTMLElement) => (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value.length : (el.textContent ?? '').length);

function compare(where: 'typing' | 'focus'): void {
  if (!cur || !cur.el.isConnected) return;
  const len = lenOf(cur.el);
  if (len === cur.len) return;
  const t = now();
  const delta = len - cur.len;
  cur.len = len;
  cur.appChanges++;
  push('field.appChange', {
    id: cur.id,
    delta,
    sinceInput: Number.isFinite(cur.lastInput) ? r0(t - cur.lastInput) : null,
    sinceTap: Number.isFinite(lastTap) ? r0(t - lastTap) : null,
    afterEnter: Number.isFinite(cur.lastEnter) ? r0(t - cur.lastEnter) : null,
    focused: document.activeElement === cur.el,
    where,
  });
}

function end(): void {
  const c = cur;
  if (!c) return;
  compare('focus');
  cur = null;
  clearTimer(c.check);
  if (!c.inputs && !c.appChanges) return;
  const lats = [...c.lats].sort((a, b) => a - b);
  push('field.typed', {
    id: c.id,
    ms: r0(now() - c.t0),
    inputs: c.inputs,
    ins: c.ins,
    del: c.del,
    types: [...c.types],
    latMid: lats.length ? r1(lats[Math.floor(lats.length / 2)]) : null,
    latMax: lats.length ? r1(lats[lats.length - 1]) : null,
    appChanges: c.appChanges,
    // v1.41.1: what the field held when the person left it (a length) — typed and deleted all of it is not «lost».
    left: c.el.isConnected ? lenOf(c.el) : null,
  });
}

/**
 * Inputs typed in a sheet since its last save (asked by the sheet's closing), and (v1.41.1) the characters its typed fields
 * still held then — what would be lost; typed and deleted again, nothing is.
 */
export function unsavedIn(dialog: Element): { n: number; left: number } {
  let n = 0;
  let left = 0;
  dialog.querySelectorAll('input, textarea, [contenteditable="true"]').forEach((el) => {
    const k = typedSince.get(el) ?? 0;
    n += k;
    if (k && el instanceof HTMLElement) left += lenOf(el);
  });
  return { n, left };
}

/** A save: what was typed is in it. */
export function typedSaved(): void {
  if (cur) typedSince.set(cur.el, 0);
  document.querySelectorAll('input, textarea').forEach((el) => typedSince.delete(el));
}

export function listenTyping(onTyped: (field: HTMLElement) => void): void {
  const capture = { capture: true, passive: true };
  listen(
    document,
    'focusin',
    (e) => {
      const el = fieldOf(e.target);
      if (!el || !s) return;
      if (cur && cur.el !== el) end();
      if (cur) return;
      cur = { id: idOf('f', el), el, t0: now(), inputs: 0, ins: 0, del: 0, types: new Set(), lats: [], len: lenOf(el), lastInput: -Infinity, lastEnter: -Infinity, appChanges: 0, check: 0, lagAt: -Infinity };
    },
    capture,
  );
  listen(
    document,
    'focusout',
    (e) => {
      if (cur && e.target === cur.el) end();
    },
    capture,
  );
  listen(document, 'pointerdown', () => (lastTap = now()), capture);
  listen(
    document,
    'keydown',
    (e) => {
      const k = e as KeyboardEvent;
      if (!cur || k.target !== cur.el || k.isComposing) return;
      compare('typing');
      if (k.key === 'Enter') {
        cur.lastEnter = now();
        // What Enter did to the field (a line added, the field emptied) — looked at when it settles, not at the next key.
        const c = cur;
        clearTimer(c.check);
        c.check = timer(() => {
          if (cur === c) compare('typing');
        }, 300);
      }
    },
    capture,
  );
  listen(
    document,
    'beforeinput',
    (e) => {
      if (!cur || e.target !== cur.el) return;
      // What the field holds before this key should be what the last key left.
      compare('typing');
    },
    capture,
  );
  listen(
    document,
    'input',
    (e) => {
      if (!s || !cur || e.target !== cur.el) return;
      const ie = e as InputEvent;
      const type = typeof ie.inputType === 'string' && (INPUT_TYPES as readonly string[]).includes(ie.inputType) ? ie.inputType : 'other';
      const len = lenOf(cur.el);
      const d = len - cur.len;
      cur.len = len;
      cur.inputs++;
      if (type.startsWith('delete') || d < 0) cur.del += Math.max(0, -d);
      else cur.ins += Math.max(0, d);
      cur.types.add(type);
      cur.lastInput = now();
      typedSince.set(cur.el, (typedSince.get(cur.el) ?? 0) + 1);
      doing('typing');
      onTyped(cur.el);
      // How late the change showed: from the key (the event's own time) to the next frame.
      const at = ie.timeStamp || now();
      const c = cur;
      frame(() => {
        const lat = now() - at;
        c.lats.push(lat);
        if (lat >= 100 && now() - c.lagAt > 300) {
          c.lagAt = now();
          push('field.lag', { id: c.id, ms: r0(lat), type });
        }
      });
      // A letter that disappears a moment later (the app put the old text back): looked at once things settle.
      clearTimer(cur.check);
      cur.check = timer(() => {
        if (cur === c) compare('typing');
      }, 300);
    },
    capture,
  );
}

/** At «Стоп»: the field being typed in is told. */
export function stopTyping(): void {
  end();
  cur = null;
}
