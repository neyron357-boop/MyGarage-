/*
 * A screenshot of a chat (v1.131, note №153, the owner: «функция снятия скриншота как мобильная версия, точь в точь из ватсап веба
 * в оригинальном интерфейсе… скрины как скриншот на телефоне»): WhatsApp Web itself — the page this bridge runs — opened on the
 * chat, given a phone's size, photographed by the browser, put back. Nothing is drawn or put together here: what is on the picture
 * is what WhatsApp shows. Nothing is written to the disk: the picture goes to the app that asked.
 *
 * What must not happen, and what stands against it:
 *  - the other side sees blue ticks for a chat nobody has read — WhatsApp Web's own «read» of the chat being photographed is held
 *    back while it is open here (`PAGE_SHOT_OPEN`); a «read» the app asks for goes as ever;
 *  - the chat stays open, and what comes next is «read» by nobody — it is closed a few seconds after the last picture (`HOLD_MS`:
 *    «выше», «ниже» take another without opening it anew), whatever went wrong meanwhile;
 *  - two pictures at once on one page — one after another (`line`);
 *  - one chat's picture given as another's — what is on the screen is checked to be the chat asked for (`PAGE_SHOT_PLACE`), and a
 *    chat that opened too late, when nobody waits for it, is closed by itself (`run`).
 *
 * No dependency: the server's tests read it.
 */

/** A phone’s screen — a large iPhone’s points: on a smaller one WhatsApp Web cuts a wide photo and the name — and its density. */
export const SHOT = { w: 430, h: 932, scale: 3 };
const HOLD_MS = 8000;
/** A chat that would not close: tried again after this, so many times. */
const AGAIN_MS = 15_000;
const AGAIN = 8;
/** How long a chat's messages are waited for once it is open. */
const ROWS_MS = 6000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shotError = (status, message) => Object.assign(new Error(message), { status });

/**
 * On the page: the chat opened — at the message, or at its end — as a click in WhatsApp Web's list does. WhatsApp's own «read» of
 * this chat is held back until the guard is taken off (`PAGE_SHOT_CLOSE`) or `ms` pass.
 */
export const PAGE_SHOT_OPEN = async (chatId, msgId, ms, run) => {
  // `hold` — whose «read» is held back, until when; `asks` — whose the app itself asks for now; `run` — whom the page is opened for.
  const g = (window.__mgShot = window.__mgShot || { chat: '', run: 0, hold: {}, asks: {}, held: 0 });
  g.run = run;
  const C = window.require('WAWebCollections');
  const Cmd = window.require('WAWebCmd').Cmd;
  let msg = null;
  if (msgId) {
    msg = C.Msg.get(msgId) || ((await C.Msg.getMessagesById([msgId])) || {}).messages?.[0];
    if (!msg) return { ok: false, why: 'message' };
  }
  const chat = (msg && C.Chat.get(msg.id.remote)) || (await window.WWebJS.getChat(chatId, { getAsModel: false }));
  if (!chat) return { ok: false, why: 'chat' };
  // (the server has given up waiting meanwhile, or asks for another)
  if (g.run !== run) return { ok: false, why: 'late' };

  const key = chat.id._serialized;
  g.chat = key;
  g.hold[key] = Date.now() + ms;
  let quiet = true;
  try {
    const U = window.require('WAWebUpdateUnreadChatAction');
    for (const name of ['sendSeen', 'sendSeenDebounced']) {
      const was = U[name];
      if (typeof was !== 'function' || was.__mgShot) continue;
      const held = function (a, ...rest) {
        const id = (a?.chat ?? a)?.id?._serialized;
        if (id && !g.asks[id] && Date.now() < (g.hold[id] ?? 0)) {
          g.held++;
          return Promise.resolve();
        }
        return was.call(this, a, ...rest);
      };
      held.__mgShot = true;
      U[name] = held;
      if (U[name] !== held) quiet = false;
    }
    // The app's own «read» (and the library's, after a message is sent) goes through.
    const W = window.WWebJS;
    const asks = W.sendSeen;
    if (typeof asks === 'function' && !asks.__mgShot) {
      const passed = async (...a) => {
        // (a phone's id and WhatsApp's hidden one are the same chat: named as the chat itself is)
        const of = (await W.getChat(a[0], { getAsModel: false }).catch(() => null))?.id?._serialized ?? String(a[0]);
        g.asks[of] = (g.asks[of] ?? 0) + 1;
        try {
          return await asks(...a);
        } finally {
          g.asks[of]--;
        }
      };
      passed.__mgShot = true;
      W.sendSeen = passed;
    }
    if (typeof U.sendSeen !== 'function' || !U.sendSeen.__mgShot) quiet = false;
  } catch {
    quiet = false;
  }
  // (what cannot be held back would tell the other side it was read: a chat with unread messages is not opened then)
  if (!quiet && chat.unreadCount) {
    g.hold[key] = 0;
    return { ok: false, why: 'unread' };
  }

  g.opening = key;
  if (msg) {
    const ctx = window.require('WAWebChatMessageSearch').getSearchContext({ chat, msgKey: msg.id });
    // (not lit and not slid to: a still picture)
    await Cmd.openChatAt({ chat, msgContext: { ...ctx, highlightMsg: false, enableAnimation: false } });
  } else await Cmd.openChatBottom({ chat });
  for (let k = 0; k < 40 && g.run === run && !document.querySelector('#main'); k++) await new Promise((r) => setTimeout(r, 100));
  if (g.opening === key) g.opening = '';
  if (g.run !== run) {
    // (opened when nobody waits for it any more; its «read» stays held back until it is surely gone)
    g.hold[key] = Date.now() + ms;
    Cmd.closeChat(chat);
    return { ok: false, why: 'late' };
  }
  return document.querySelector('#main') ? { ok: true } : { ok: false, why: 'page' };
};

/** On the page: only the chat is seen, over the whole window — as on a phone. True — it does take the whole window. */
export const PAGE_SHOT_DRESS = () => {
  const main = document.querySelector('#main');
  if (!main) return false;
  if (!document.getElementById('mg-shot-style')) {
    const s = document.createElement('style');
    s.id = 'mg-shot-style';
    s.textContent = `
      [data-mg-shot="off"] { display: none !important; }
      [data-mg-shot="up"] { position: static !important; transform: none !important; filter: none !important; perspective: none !important; contain: none !important; will-change: auto !important; opacity: 1 !important; }
      [data-mg-shot="main"] { position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; min-width: 0 !important; max-width: none !important; max-height: none !important; margin: 0 !important; transform: none !important; border-radius: 0 !important; z-index: 2147483000 !important; }
      [data-mg-shot="main"], [data-mg-shot="main"] * { scroll-behavior: auto !important; }`;
    document.head.appendChild(s);
  }
  for (const el of document.querySelectorAll('[data-mg-shot]')) el.removeAttribute('data-mg-shot');
  main.setAttribute('data-mg-shot', 'main');
  for (let el = main; el.parentElement && el !== document.body; el = el.parentElement) {
    if (el !== main) el.setAttribute('data-mg-shot', 'up');
    for (const other of el.parentElement.children) if (other !== el && !/^(SCRIPT|STYLE|LINK)$/.test(other.tagName)) other.setAttribute('data-mg-shot', 'off');
  }
  const r = main.getBoundingClientRect();
  return Math.abs(r.x) < 1 && Math.abs(r.y) < 1 && Math.abs(r.width - innerWidth) < 1.5 && Math.abs(r.height - innerHeight) < 1.5;
};

/**
 * On the page: scrolled to the message (none — to the end), and `by` px from there (below zero — older). `row: false` — the message
 * is not on the page, or what is on it is not the chat asked for; `older` — wanted above what WhatsApp Web has shown so far, more is on its way.
 */
export const PAGE_SHOT_PLACE = (msgId, by) => {
  const main = document.querySelector('#main');
  // (looked through for minutes: «read» is held back for as long as the chat is open)
  const g = window.__mgShot;
  if (!g?.chat) return { ok: false, row: false };
  g.hold[g.chat] = Math.max(g.hold[g.chat] ?? 0, Date.now() + 90_000);
  const rows = main ? [...main.querySelectorAll('[data-id]')] : [];
  const scrolls = (el) => /auto|scroll|overlay/.test(getComputedStyle(el).overflowY);
  let box = rows[0]?.parentElement ?? null;
  while (box && box !== main && !scrolls(box)) box = box.parentElement;
  if (!box || box === main) return { ok: false, row: false };
  // This very chat's messages, not those of one still (or again) on the screen: a picture may be somebody's «yes».
  const chat = window.require('WAWebCollections').Chat.get(g.chat);
  const its = new Set((chat?.msgs?.getModelsArray?.() ?? []).flatMap((m) => {
    // (a message's id says itself as `_serialized`, lately as `$1`)
    const id = String(m.id?._serialized || m.id?.$1 || '');
    return id ? [id, id.split('_')[2]] : [];
  }));
  if (!rows.some((r) => its.has(r.dataset.id) || r.dataset.id.split('_').some((x) => its.has(x)))) return { ok: false, row: false };
  // A row says its message's whole id, or only the key in it («true_<chat>_<key>[_<who>]»).
  const key = msgId ? msgId.split('_')[2] : '';
  const row = msgId ? rows.find((r) => r.dataset.id === msgId || r.dataset.id === key || r.dataset.id.split('_').includes(key)) : null;
  if (msgId && !row) return { ok: false, row: false };
  let base = box.scrollHeight - box.clientHeight;
  if (row) {
    const r = row.getBoundingClientRect();
    const top = r.top - box.getBoundingClientRect().top - box.clientTop + box.scrollTop;
    const free = box.clientHeight - r.height;
    // The answer low on the screen, what it answers above it; one taller than the screen — from its beginning.
    base = free > 40 ? Math.min(base, Math.max(0, top - free * 0.72)) : top - 12;
  }
  const want = base + by;
  const more = chat.msgs.msgLoadState?.noEarlierMsgs === false;
  box.scrollTop = Math.max(0, want);
  const at = box.scrollTop;
  return { ok: true, row: true, by: Math.round(at - base), older: want < -4 && more, up: at > 4 || more, down: at < box.scrollHeight - box.clientHeight - 4 };
};

/** On the page: until the pictures in sight are loaded and nothing moves (or `ms` pass). */
export const PAGE_SHOT_SETTLE = async (ms) => {
  const till = Date.now() + ms;
  const wait = (n) => new Promise((r) => setTimeout(r, n));
  let was = '';
  let still = 0;
  while (Date.now() < till) {
    await wait(120);
    const main = document.querySelector('#main');
    if (!main) return false;
    const inSight = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.bottom > 0 && r.top < innerHeight;
    };
    const imgs = [...main.querySelectorAll('img')].filter(inSight);
    const busy = imgs.some((i) => !i.complete) || [...main.querySelectorAll('[role="progressbar"], progress')].some(inSight);
    const now = `${imgs.length}/${main.querySelectorAll('[data-id]').length}/${[...main.querySelectorAll('[data-id]')].reduce((s, r) => s + r.offsetHeight, 0)}`;
    still = !busy && now === was ? still + 1 : 0;
    was = now;
    if (still >= 2) return true;
  }
  return false;
};

/** On the page: as it was — nothing hidden, no chat open, WhatsApp's own «read» its own again. True — no chat is open. */
export const PAGE_SHOT_CLOSE = async () => {
  for (const el of document.querySelectorAll('[data-mg-shot]')) el.removeAttribute('data-mg-shot');
  document.getElementById('mg-shot-style')?.remove();
  const g = window.__mgShot;
  // (one still being opened is not wanted any more)
  if (g) g.run = 0;
  const gone = async () => {
    for (let k = 0; k < 15; k++) {
      if (!document.querySelector('#main')) return true;
      await new Promise((r) => setTimeout(r, 100));
    }
    return false;
  };
  let shut = false;
  try {
    const Cmd = window.require('WAWebCmd').Cmd;
    const chat = g?.chat ? window.require('WAWebCollections').Chat.get(g.chat) : null;
    if (chat) Cmd.closeChat(chat);
    if (!(await gone())) Cmd.closeActiveChat();
    shut = await gone();
    return shut;
  } finally {
    // (it would not close, or is about to open after all: still nobody reads it here)
    if (g?.chat) g.hold[g.chat] = shut && g.opening !== g.chat ? 0 : Infinity;
  }
};

/**
 * `take(page, { chat, id, by })` → `{ bytes, by, up, down }`. `before(page)` — what is done on the page before a chat is opened (the
 * guard over asks of the phone).
 */
export function createShooter({ within, log = () => {}, before = async () => {}, holdMs = HOLD_MS, againMs = AGAIN_MS, openMs = 25_000, rowsMs = ROWS_MS } = {}) {
  let line = Promise.resolve();
  /** The chat open for pictures now, and the page it is on. */
  let open = null;
  let timer = null;
  let runs = 0;

  const inLine = (fn) => {
    const run = line.then(fn);
    line = run.catch(() => undefined);
    return run;
  };

  async function close() {
    clearTimeout(timer);
    const was = open;
    open = null;
    if (!was) return;
    // (each on its own: the size put back though the chat would not close, and the other way round)
    const shut = await within(was.page.evaluate(PAGE_SHOT_CLOSE), 10_000, 'shot close').catch((e) => (log(`shot: ${e?.message || e}`), false));
    await within(was.page.setViewport(null), 10_000, 'shot size').catch((e) => log(`shot: ${e?.message || e}`));
    if (shut || was.page.isClosed?.()) return;
    log('shot: the chat did not close');
    const tries = (was.tries ?? 0) + 1;
    if (tries > AGAIN) return;
    // (`chat: null` — no picture is taken of it as it is; the next one opens anew)
    const left = (open = { page: was.page, chat: null, at: '', tries });
    timer = setTimeout(() => void inLine(() => (open === left ? close() : undefined)), againMs);
    timer.unref?.();
  }

  async function begin(page, chat, id) {
    if (open && (open.page !== page || open.chat !== chat)) await close();
    clearTimeout(timer);
    await before(page);
    // (said open before it is: whatever fails from here on, it is closed)
    open = { page, chat, at: id || '' };
    const r = await within(page.evaluate(PAGE_SHOT_OPEN, chat, id || '', holdMs + 90_000, ++runs), openMs, 'shot open');
    if (!r?.ok) throw r?.why === 'chat' || r?.why === 'message' ? shotError(404, `no ${r.why}`) : shotError(502, `shot: ${r?.why || 'not opened'}`);
    await within(page.setViewport({ width: SHOT.w, height: SHOT.h, deviceScaleFactor: SHOT.scale }), 10_000, 'shot size');
    await sleep(150);
    if (!(await within(page.evaluate(PAGE_SHOT_DRESS), 10_000, 'shot dress'))) throw shotError(502, 'shot: the chat does not fill the screen');
  }

  async function shoot(page, { chat, id, by }) {
    // (opened at an old message, the end of what is on the page is not the chat's end)
    const place = () => within(page.evaluate(PAGE_SHOT_PLACE, id || '', by), 10_000, 'shot place');
    /** The chat opened, its messages waited for: WhatsApp Web shows the chat before them. */
    const anew = async () => {
      await begin(page, chat, id);
      for (const till = Date.now() + rowsMs; ; await sleep(250)) {
        const at = await place();
        if (at.ok || Date.now() > till) return at;
      }
    };
    const fresh = !open || open.page !== page || open.chat !== chat || (!id && open.at);
    let at = fresh ? await anew() : (clearTimeout(timer), await place());
    // Not among the messages on the page (another place of the chat was open): opened at it.
    if (!at.ok && !fresh) at = await anew();
    // Older ones: WhatsApp Web loads them as the top is reached.
    for (let k = 0; k < 8 && at.ok && at.older; k++) {
      await sleep(500);
      at = await place();
    }
    if (!at.ok) throw shotError(404, 'no message');
    await within(page.evaluate(PAGE_SHOT_SETTLE, 3000), 10_000, 'shot settle');
    // (pictures that came in moved the rest: placed once more)
    at = await place();
    if (!at.ok) throw shotError(404, 'no message');
    await sleep(120);
    const bytes = await within(page.screenshot({ type: 'jpeg', quality: 88, captureBeyondViewport: false }), 20_000, 'shot');
    return { bytes: Buffer.from(bytes), by: at.by, up: at.up, down: at.down };
  }

  return {
    take: (page, ask) =>
      inLine(async () => {
        try {
          const r = await shoot(page, ask);
          timer = setTimeout(() => void inLine(close), holdMs);
          timer.unref?.();
          return r;
        } catch (e) {
          await close();
          throw e;
        }
      }),
    /** The page is gone with its browser: nothing to put back. */
    forget() {
      clearTimeout(timer);
      open = null;
    },
    close: () => inLine(close),
  };
}
