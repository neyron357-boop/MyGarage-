import crypto from 'node:crypto';
import { keyHash } from './relay.mjs';
import { httpError } from './store.mjs';

/*
 * A customer's page of their car (v1.46, the owner: «специальная ссылка для клиента для удобного просмотра информации про
 * его автомобиль и про работы… закупочные цены клиенту нельзя показывать… чат с ИИ-ассистентом в рамках его заказа»).
 *
 * The app makes the page (domain/clientPage.ts: the car, its visits, the work in the customer's words, photos and videos,
 * the job card's points — never a price, a cost, a supplier) and leaves it here under the link's own id: 22 random letters,
 * which only the link holds. This server keeps it as it came and gives it to whoever has the id — and only the files the
 * page names (`media`), nothing else of the garage's. The page finds this server by itself, as the devices do (relay.mjs):
 * its address is left on ntfy.sh, sealed with a key made of the garage's link secret (`clientRelay`, carried by every link
 * after «#» — never sent to a server).
 *
 * The page's questions go to the garage's AI with the page's own facts only (`brief`): a few a minute, a few dozen a day a
 * link, a few hundred a day in all — a link cannot spend the garage's AI.
 */

const ID = /^[A-Za-z0-9_-]{16,64}$/;
const MEDIA_ID = /^[A-Za-z0-9._-]{1,120}$/;
export const PAGE_VARIANTS = new Set(['thumb', 'card', 'blob']);
const MAX_PAGE = 2 * 1024 * 1024;
const MAX_MEDIA = 2000;

/** Money said in words a customer reads: an amount with its currency, either way round. */
const MONEY = /(?:\b(?:aed|dhs?|dirhams?|usd)\s*\d|\$\s*\d|\d[\d.,]*\s*(?:aed|dhs?|dirhams?|usd|درهم|дирх\w*|дрх)(?![a-z]))/i;
export const saysMoney = (s) => MONEY.test(String(s ?? ''));

export function createClientPages({ store, ai, log = () => {}, now = () => Date.now(), relay } = {}) {
  /** The garage's link secret: in every link after «#», the key of the address left for the pages. */
  function secret() {
    let s = store.metaGet('clientRelay');
    if (!s) {
      s = crypto.randomBytes(16).toString('base64url');
      store.metaSet('clientRelay', s);
      // The pages' channel gets the address now, not at the next round of six hours.
      relay?.paired?.(s);
      log('client pages: the link secret made');
    }
    return s;
  }
  /** The pages' channel on the relay, as a device's (relay.mjs `channelOf` of this hash). */
  const relayHash = () => (store.metaGet('clientRelay') ? keyHash(store.metaGet('clientRelay')) : undefined);

  /* ---------- What a link may ask ---------- */
  const perPage = new Map();
  let today = '';
  let todayAll = 0;
  function allowAsk(id) {
    const t = now();
    const day = new Date(t).toISOString().slice(0, 10);
    if (day !== today) {
      today = day;
      todayAll = 0;
      perPage.clear();
    }
    const list = (perPage.get(id) ?? []).filter((x) => x > t - 86_400_000);
    if (list.filter((x) => x > t - 60_000).length >= 8) throw httpError(429, 'too many questions, wait a minute');
    if (list.length >= 40) throw httpError(429, 'enough questions for today');
    if (todayAll >= 500) throw httpError(429, 'the assistant rests until tomorrow');
    list.push(t);
    perPage.set(id, list);
    todayAll++;
  }

  const live = (id) => {
    if (!ID.test(String(id ?? ''))) throw httpError(404, 'no such page');
    const p = store.pageGet(id);
    if (!p) throw httpError(404, 'no such page');
    return p;
  };

  return {
    secret,
    relayHash,

    /** The app leaves a page (or a newer one): its id, the page, the files it shows. The same page again — nothing to write. */
    put(body) {
      const id = String(body?.id ?? '');
      if (!ID.test(id)) throw httpError(400, 'bad page id');
      const page = body?.page;
      if (!page || typeof page !== 'object' || Array.isArray(page)) throw httpError(400, 'no page');
      const json = JSON.stringify(page);
      if (json.length > MAX_PAGE) throw httpError(413, 'page too large');
      const media = new Set((Array.isArray(body.media) ? body.media : []).map(String).filter((m) => MEDIA_ID.test(m)).slice(0, MAX_MEDIA));
      const hash = crypto.createHash('sha256').update(json).update(JSON.stringify([...media].sort())).digest('hex');
      const had = store.pageGet(id);
      if (had && had.hash === hash && !had.off) return { ok: true, same: true };
      store.pagePut(id, page, hash, media);
      return { ok: true, same: false };
    },
    /** The link turned off (or on again): the page says only that, and whom to ask. */
    off(body) {
      const id = String(body?.id ?? '');
      if (!ID.test(id)) throw httpError(400, 'bad page id');
      return { ok: true, had: store.pageOff(id, body?.off !== false) };
    },

    /** The page as the customer reads it; a link turned off — 410, with the garage's name and number only. */
    page(id) {
      const p = live(id);
      if (p.off) throw Object.assign(httpError(410, 'link off'), { body: { ok: false, off: true, garage: p.data?.garage ?? null } });
      return p.data;
    },

    /** A file of the page: only one the page names, in the sizes a page shows. */
    file(id, mediaId, variant) {
      const p = live(id);
      if (p.off || !MEDIA_ID.test(String(mediaId)) || !PAGE_VARIANTS.has(variant) || !p.media.has(String(mediaId))) throw httpError(404, 'no such file');
      // A video's thumb or card that never was: its file itself (a page asks for the small size first).
      const f = store.file(mediaId, variant) ?? (variant !== 'blob' ? store.file(mediaId, 'card') ?? store.file(mediaId, 'blob') : undefined);
      if (!f) throw httpError(404, 'no such file');
      return f;
    },

    /** A question of the page's owner, answered by the garage's AI from the page's own facts. */
    async ask(id, body) {
      const p = live(id);
      if (p.off) throw httpError(410, 'link off');
      if (!ai?.on?.()) throw httpError(503, 'ai off');
      const q = String(body?.q ?? '').trim().slice(0, 500);
      if (!q) throw httpError(400, 'no question');
      const history = (Array.isArray(body?.h) ? body.h : [])
        .slice(-6)
        .map((x) => ({ who: x?.r === 'a' ? 'a' : 'u', text: String(x?.t ?? '').slice(0, 600) }))
        .filter((x) => x.text);
      allowAsk(id);
      const brief = String(p.data?.brief ?? '').slice(0, 14_000);
      let answer = await ai.assistant({ brief, q, history, lang: p.data?.lang === 'ru' ? 'ru' : 'en' });
      // The page holds no price; an amount in the answer is the AI's own — never said.
      if (saysMoney(answer)) answer = p.data?.lang === 'ru' ? 'Цены вам подскажут в мастерской — напишите нам в WhatsApp.' : 'The garage will tell you the prices — please message us on WhatsApp.';
      return { ok: true, a: answer };
    },
  };
}
