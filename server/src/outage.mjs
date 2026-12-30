import { inHours, localTime } from './push.mjs';

/*
 * A failure said once, when it is over (v1.136, the audit of 30/12/2026, №33: the server was away for hours on 20/12 and 30/12 and
 * nobody knew — a server that is off can tell nothing, and one back on told nothing either).
 *
 * Three things a phone needs are watched, every half a minute:
 *  - this server itself: the time it was last alive is kept in the base — found old at the start (or after the computer slept), it
 *    was not working from then till now;
 *  - the way in: the tunnel's own check (tunnel.mjs `reachable`, as a phone comes to it) — no internet, a dead address;
 *  - the garage's WhatsApp: linked, and not on line.
 * Back — one notification («Связь с сервером вернулась · не было 10:05–12:30»), one for all that was away together: said when
 * the phones reach the server, and WhatsApp is back or five minutes have gone. Shorter than ten minutes of the manager's own hours — nothing: a restart, a night. WhatsApp that
 * will not come back by itself (unlinked, a QR to scan) is said while it is away: it waits for a hand.
 */

const MIN = 60_000;
/** Shorter than this (in the manager's hours) — not worth a word. */
const WORTH = 10 * MIN;
/** The server's own silence between two looks: longer — it was not working (or the computer slept). */
const SILENT = 3 * MIN;
/** After the server's own silence: the way in is asked anew first (the computer woke, its network not yet), then it is said. */
const SETTLE = 3 * MIN;
/** Nobody took the notification (no network yet): tried again this long. */
const RETRY = 2 * 60 * MIN;
/** How long what is back waits for WhatsApp. */
const TOGETHER = 5 * MIN;
const ALIVE = 'outage.alive';
const STATE = 'outage.state';

/** The words, when the app has not given its own with the plan (services/notify.ts). */
const WORDS = { back: '🔌 Связь с сервером вернулась', waBack: '🔌 WhatsApp снова на связи', waOff: '⚠️ WhatsApp отключился — привяжите снова', gone: 'Не было {from}–{to}', since: 'С {from}' };

/** Was it away for ten minutes of the manager's own hours and days (no plan — any)? */
export function worthSaying(plan, from, to) {
  if (to - from < WORTH) return false;
  if (!plan) return true;
  const step = 2 * MIN;
  // (away for a month: its last days are enough to know)
  for (let t = Math.max(from, to - 7 * 1440 * MIN), ms = 0; t < to; t += step) if (inHours(plan, t) && (ms += Math.min(step, to - t)) >= WORTH) return true;
  return false;
}

/** «10:05» — with its day when the span is not of one day. */
function clocks(from, to, tz) {
  const [a, b] = [localTime(from, tz), localTime(to, tz)];
  const hm = (x) => `${String(Math.floor(x.minutes / 60)).padStart(2, '0')}:${String(x.minutes % 60).padStart(2, '0')}`;
  const dm = (x) => `${x.date.slice(8, 10)}/${x.date.slice(5, 7)} `;
  return a.date === b.date ? [hm(a), hm(b)] : [dm(a) + hm(a), dm(b) + hm(b)];
}

/** `reachable()` — true, false, undefined (not asked yet) or null (not used); `whatsapp()` — { on, phase, told: the bridge itself said it }. */
export function createOutage({ store, push, events, log = () => {}, reachable = () => undefined, whatsapp = () => undefined, now = () => Date.now(), every = 30_000 }) {
  const read = () => {
    try {
      return JSON.parse(store.metaGet(STATE) || '{}');
    } catch {
      return {};
    }
  };
  const kept = read();
  /** what → since when it is away; what is back and not said yet; WhatsApp was on line once; its going said (since when). */
  const s = { lost: kept.lost ?? {}, back: kept.back ?? [], waSeen: !!kept.waSeen, waSaid: kept.waSaid ?? 0, untold: kept.untold ?? [] };
  /** Looks in a row at a WhatsApp that waits for a hand (one look may fall between two states). */
  let hand = 0;
  let was = JSON.stringify(s);

  function tell(key, title, body, url) {
    const prefs = store.record('settings', 'main')?.notify;
    if (prefs?.news?.server === false) return;
    const id = `server:${key}`;
    const rev = store.push(null, [{ t: 'news', k: id, d: { id, kind: 'server', title, body, at: new Date(now()).toISOString() } }], { server: true });
    events?.changed?.(rev, null);
    if (prefs?.on === false) return;
    s.untold.push({ key: id, title, body, url, at: now() });
  }

  /** What is not taken by any device yet, sent — again at the next look, until one takes it. */
  let sending = false;
  async function send() {
    if (sending || !s.untold.length) return;
    sending = true;
    try {
      for (const n of [...s.untold]) {
        const r = await Promise.resolve(push?.news?.('', { key: n.key, title: n.title, body: n.body, url: n.url }, { again: true })).catch(() => ({ sent: false }));
        if (r?.sent === false && now() - n.at < RETRY) continue;
        s.untold = s.untold.filter((x) => x !== n);
      }
      save();
    } finally {
      sending = false;
    }
  }
  function save() {
    const is = JSON.stringify(s);
    if (is !== was) store.metaSet(STATE, (was = is));
  }

  function look(what, down) {
    const t = now();
    if (down) s.lost[what] ??= t;
    else if (s.lost[what]) {
      s.back.push({ what, from: s.lost[what], to: t });
      delete s.lost[what];
    }
  }

  function tick() {
    try {
      const t = now();
      const plan = push?.plan?.() ?? null;
      const words = { ...WORDS, ...(plan?.words ?? {}) };
      const alive = Number(store.metaGet(ALIVE)) || 0;
      if (alive && t - alive > SILENT) s.back.push({ what: 'server', from: alive, to: t });
      store.metaSet(ALIVE, String(t));

      const way = reachable();
      if (way === null) delete s.lost.link; // the tunnel turned off by hand: not used
      else if (way !== undefined) look('link', !way);
      const wa = whatsapp() ?? {};
      if (wa.on && wa.phase === 'ready') s.waSeen = true;
      if (!wa.on) delete s.lost.wa; // turned off by hand: nothing is missing
      else if (s.waSeen) look('wa', wa.phase !== 'ready');

      // WhatsApp waiting for a hand: said while it is away, once.
      const since = s.lost.wa;
      hand = since && wa.told !== false && (wa.phase === 'off' || wa.phase === 'qr') ? hand + 1 : 0;
      if (hand >= 3 && s.waSaid !== since && worthSaying(plan, since, t)) {
        s.waSaid = since;
        log('outage: WhatsApp waits to be linked');
        tell(`wa:${since}`, words.waOff, words.since.replace('{from}', clocks(since, t, plan?.tz)[0]), '#/whatsapp');
      }

      // Nothing is «back» while the phones cannot reach it; for WhatsApp alone it waits a little.
      const woke = Math.max(0, ...s.back.filter((x) => x.what === 'server').map((x) => x.to));
      if (s.back.length && !s.lost.link && t - woke >= SETTLE && (!s.lost.wa || t - Math.max(...s.back.map((x) => x.to)) >= TOGETHER)) {
        const gone = s.back.filter((x) => !(x.what === 'wa' && x.from === s.waSaid) && worthSaying(plan, x.from, x.to));
        s.back = [];
        if (gone.length) {
          const from = Math.min(...gone.map((x) => x.from));
          const to = Math.max(...gone.map((x) => x.to));
          const [a, b] = clocks(from, to, plan?.tz);
          log(`outage: over (${gone.map((x) => x.what).join(', ')}), ${Math.round((to - from) / MIN)} min`);
          // (what it is about — in the key: the tunnel and WhatsApp lost at one look are two pieces of news)
          const onlyWa = gone.every((x) => x.what === 'wa');
          tell(`${onlyWa ? 'waBack' : 'back'}:${from}`, onlyWa ? words.waBack : words.back, words.gone.replace('{from}', a).replace('{to}', b), '#/');
        }
      }
      save();
      void send();
    } catch (e) {
      log(`outage: ${e?.message || e}`);
    }
  }

  let timer = null;
  return {
    tick,
    start() {
      if (timer) return;
      tick();
      timer = setInterval(tick, every);
      timer.unref?.();
    },
    stop() {
      clearInterval(timer);
      timer = null;
    },
  };
}
