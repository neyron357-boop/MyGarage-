/*
 * What the garage's WhatsApp Web asks of the phone (04/12, the owner 04/12: «из ватсапа без остановки приходят такие
 * уведомления каждую секунду — Finished syncing with WhatsApp Business on Google Chrome (macOS)… чтобы ватсап потом из-за
 * этого не забанил»). A linked device asks the phone for data by «peer data operations» (WhatsApp Web's
 * `WAWebSendNonMessageDataRequest.sendPeerDataOperationRequest(type, …)`); every history one is «syncing… / finished
 * syncing» on the phone. This bridge asks only by `/history-sync` (bridge.mjs `askHistory`) — now never more often than
 * `createAskLimit` lets it; and WhatsApp Web's own asks go through `PAGE_PHONE_GUARD`: the history ones only while this
 * bridge's own ask is going (`window.__mgPhoneGate`), the others no more than a few in ten minutes — a loop of WhatsApp
 * Web's (a chunk asked again and again) cannot flood the phone. Every ask and every one held back is counted on the page
 * (`window.__mgPhone`), and the bridge writes them in the log: who asked the phone is known next time.
 */

/** WhatsApp Web's kinds of asks (`WAWebWamEnumPeerDataRequestType`), for the log. */
export const PHONE_ASK_KINDS = {
  0: 'sticker',
  1: 'stickers',
  2: 'link preview',
  3: 'history',
  4: 'message again',
  5: 'linking',
  6: 'state snapshot',
  7: 'history chunk',
  8: 'flow',
  9: 'recent chats',
};

/**
 * How many of each kind WhatsApp Web may ask by itself in `windowMs`: the history kinds (3 — older messages of a chat,
 * 9 — recent chats) never by itself (a person scrolling WhatsApp Web asks them; this one has no person); a state snapshot
 * and a history chunk asked again — a few; a message to be sent again (one that did not decrypt) — as many as come.
 */
export const PHONE_LIMITS = { 3: 0, 9: 0, 6: 4, 7: 6, other: 60 };
export const PHONE_WINDOW_MS = 10 * 60_000;

/**
 * Installed on the page (again after it loads itself): the asks counted, held back above their limit. Returns what was
 * asked and held since the page loaded. Self-contained — it runs inside WhatsApp Web.
 */
export const PAGE_PHONE_GUARD = (limits, windowMs) => {
  const st = (window.__mgPhone = window.__mgPhone || { sent: [], asked: {}, held: {}, at: Date.now() });
  const view = () => ({ asked: { ...st.asked }, held: { ...st.held }, at: st.at });
  let M;
  try {
    M = window.require('WAWebSendNonMessageDataRequest');
  } catch {
    return { installed: false, missing: true, ...view() };
  }
  const cur = M && M.sendPeerDataOperationRequest;
  if (typeof cur !== 'function') return { installed: false, missing: true, ...view() };
  if (cur.__mgGuard) return { installed: false, ...view() };
  const guard = function (op, ...rest) {
    const t = Date.now();
    const ours = typeof window.__mgPhoneGate === 'number' && window.__mgPhoneGate > t;
    st.sent = st.sent.filter((s) => t - s.t < windowMs);
    const limit = ours ? Infinity : op in limits ? limits[op] : limits.other;
    const n = st.sent.reduce((k, s) => k + (s.op === op ? 1 : 0), 0);
    const key = (ours ? 'ours:' : '') + op;
    if (n >= limit) {
      st.held[key] = (st.held[key] || 0) + 1;
      return Promise.reject(new Error('held back by MyGarage: the phone is not asked'));
    }
    st.sent.push({ op, t });
    st.asked[key] = (st.asked[key] || 0) + 1;
    return cur.call(this, op, ...rest);
  };
  guard.__mgGuard = true;
  M.sendPeerDataOperationRequest = guard;
  return { installed: true, ...view() };
};

/**
 * This bridge's own asks of the phone (`/history-sync`): one at least `gapMs` after the last, at most `perHour` in an hour
 * and `perDay` in a day. `take()` — may it ask now (and counts it); `{ ok: false, why }` — not now.
 */
export function createAskLimit({ gapMs = 20_000, perHour = 20, perDay = 60, now = () => Date.now() } = {}) {
  let times = [];
  return {
    gapMs,
    /** How long to wait before the next ask may go (0 — now). */
    wait() {
      return times.length ? Math.max(0, times[times.length - 1] + gapMs - now()) : 0;
    },
    take() {
      const t = now();
      times = times.filter((x) => t - x < 24 * 3_600_000);
      if (times.length >= perDay) return { ok: false, why: 'day' };
      if (times.filter((x) => t - x < 3_600_000).length >= perHour) return { ok: false, why: 'hour' };
      if (times.length && t - times[times.length - 1] < gapMs) return { ok: false, why: 'gap' };
      times.push(t);
      return { ok: true, today: times.length };
    },
  };
}

/** What changed since the last look, for the log: «history 2, state snapshot 1» (asked) and the same for held back. */
export function phoneAsksSaid(before, now) {
  const words = (m0 = {}, m1 = {}) =>
    Object.keys(m1)
      .map((k) => {
        const d = (m1[k] || 0) - ((before && m0[k]) || 0);
        if (d <= 0) return '';
        const ours = k.startsWith('ours:');
        const op = ours ? k.slice(5) : k;
        return `${ours ? 'ours ' : ''}${PHONE_ASK_KINDS[op] ?? `kind ${op}`} ${d}`;
      })
      .filter(Boolean)
      .join(', ');
  const fresh = !before || before.at !== now.at;
  const asked = words(fresh ? {} : before.asked, now.asked);
  const held = words(fresh ? {} : before.held, now.held);
  return { asked, held };
}
