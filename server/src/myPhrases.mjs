import { appMade } from './myReply.mjs';

/*
 * Quick replies on the PC (v1.93, the owner: «умные быстрые ответы (только ПК): анализировать историю моих исходящих сообщений на
 * сервере; находить частые фразы, вопросы и ответы; разделение по категориям чатов (клиенты, поставщики, личные, работа);
 * компактная панель над полем ввода; отправка одним нажатием; сохранение моего естественного стиля и языка»).
 *
 * What he himself typed again and again — the same words in several chats or many times — read from WhatsApp Web through the bridge
 * (the chats the app names for each of its four folders), counted here, given back as his own words (the newest way he wrote them:
 * his style, his language), with what the other side had said just before (a few of its words: the app puts first the phrase that
 * answered such words). No AI. Kept in this server's memory only (12 h) — the chats are never copied (v0.78).
 */

const HOUR = 3600_000;
const KEEP_MS = 12 * HOUR;
const MAX_LEN = 160;
const PER_FOLDER = 24;
export const FOLDERS = ['customers', 'suppliers', 'personal', 'work'];

/** A phrase's key: the same words however they were cased, spaced, stopped («Ок!», «ок», «ОК.», «Ok, will…» and «ok will…» — one). */
export function phraseKey(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[\u{FE0F}\u{200D}]/gu, '')
    .replace(/[.,!?;:…"«»()]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Words of a message, to know what a phrase answered: letters only, 3+ long, the lower case. */
export function wordsIn(text) {
  return [
    ...new Set(
      String(text ?? '')
        .toLowerCase()
        .replace(/ё/g, 'е')
        .split(/[^\p{L}\p{N}]+/u)
        .filter((w) => w.length >= 3 && !/^\d+$/.test(w)),
    ),
  ];
}

/** His own typed words worth a button: a message he wrote (not the app's), short, no link; a number in it — only when repeated as it is. */
const typed = (m) => m && m.me && (m.type === 'chat' || m.type === 'text' || !m.type) && String(m.text ?? '').trim() && !appMade(m.text);
const fits = (text) => {
  const s = String(text).trim();
  return s.length >= 1 && s.length <= MAX_LEN && !/https?:\/\/|www\./i.test(s) && s.split('\n').length <= 3;
};

/**
 * The frequent phrases of a folder's chats: `chats` — each chat's messages (who, when, the kind, the words). A phrase: said twice in
 * two chats, or three times; a phrase with a number of three digits and more (a price, a plate) — only five times as it is.
 */
export function phrasesOf(chats, { now = Date.now(), top = PER_FOLDER } = {}) {
  const by = new Map();
  for (const [chat, rows] of chats) {
    const ms = (Array.isArray(rows) ? rows : []).filter(Boolean).sort((a, b) => a.t - b.t);
    for (let i = 0; i < ms.length; i++) {
      const m = ms[i];
      if (!typed(m) || !fits(m.text)) continue;
      const key = phraseKey(m.text);
      if (!key) continue;
      let p = by.get(key);
      if (!p) by.set(key, (p = { key, text: String(m.text).trim(), n: 0, chats: new Set(), t: 0, after: new Map(), exact: new Map() }));
      p.n++;
      p.chats.add(chat);
      p.exact.set(String(m.text).trim(), (p.exact.get(String(m.text).trim()) ?? 0) + 1);
      if (m.t >= p.t) {
        p.t = m.t;
        p.text = String(m.text).trim();
      }
      // What they said just before (their last message within six hours): the words his phrase answered.
      const prev = ms[i - 1];
      if (prev && !prev.me && m.t - prev.t < 6 * HOUR) for (const w of wordsIn(prev.text)) p.after.set(w, (p.after.get(w) ?? 0) + 1);
    }
  }
  const out = [];
  for (const p of by.values()) {
    const digits = /\d{3,}/.test(p.key);
    const ok = digits ? Math.max(...p.exact.values()) >= 5 : (p.n >= 2 && p.chats.size >= 2) || p.n >= 3;
    if (!ok) continue;
    const ageDays = Math.max(0, (now - p.t) / (24 * HOUR));
    const score = (p.n + 2 * p.chats.size) * (ageDays < 30 ? 1 : ageDays < 120 ? 0.7 : 0.4);
    const after = [...p.after.entries()].filter(([, k]) => k >= 2 || p.n <= 3).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([w]) => w);
    out.push({ text: p.text, n: p.n, chats: p.chats.size, t: p.t, after, score: Math.round(score * 10) / 10 });
  }
  return out.sort((a, b) => b.score - a.score || b.t - a.t).slice(0, top);
}

/**
 * The phrases of the four folders, read through `historyOf` (the bridge): up to 30 chats a folder (the app names them, newest first),
 * 400 messages each, three at a time, within `budgetMs` — what is not read in time waits for the next time. Kept 12 hours.
 */
export function createMyPhrases({ historyOf, now = () => Date.now(), log = () => {} }) {
  let kept = null;
  let running = null;
  async function read(folders, budgetMs) {
    const until = now() + budgetMs;
    const out = {};
    for (const f of FOLDERS) {
      const ids = [...new Set((Array.isArray(folders?.[f]) ? folders[f] : []).map(String).filter((c) => /^[\w.-]+@(c\.us|g\.us|lid)$/.test(c)))].slice(0, 30);
      const got = new Map();
      const queue = [...ids];
      const worker = async () => {
        while (queue.length && now() < until) {
          const c = queue.shift();
          try {
            got.set(c, await historyOf(c, 400));
          } catch {
            // a chat WhatsApp Web cannot open — none of its words
          }
        }
      };
      await Promise.all([worker(), worker(), worker()]);
      out[f] = phrasesOf(got, { now: now() });
    }
    return out;
  }
  return {
    /** `{ folders: { customers: [...], … }, at }` — kept ones while fresh (`fresh` — read again). */
    async phrases({ folders = {}, fresh = false, budgetMs = 90_000 } = {}) {
      if (!fresh && kept && now() - kept.at < KEEP_MS) return kept;
      running ??= read(folders, budgetMs)
        .then((f) => {
          kept = { folders: f, at: now() };
          log(`phrases: ${FOLDERS.map((x) => `${x} ${f[x]?.length ?? 0}`).join(', ')}`);
          return kept;
        })
        .finally(() => {
          running = null;
        });
      return running;
    },
  };
}
