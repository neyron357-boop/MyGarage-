/*
 * A message forwarded as WhatsApp itself forwards it — with its «Пересланное» / «Forwarded» (24/12, note №140, the owner: «при пересылке
 * каких-либо сообщений на обычном ватсапе показывает марку forward, а тут такого нет»). No dependencies: the page's side is a plain
 * function the bridge runs in WhatsApp Web (`pupPage.evaluate`), tested here with a played page (server/test/waForward.test.mjs).
 *
 * What was wrong: every forward failed («Cannot read properties of undefined (reading 'forwardMessages')», 48 of 48 in the log) and the
 * same words and file went as a new message — without the mark. WhatsApp Web keeps its forwarding in a part of the page it fetches only
 * when a person opens «Forward»; the library asks for the module without fetching that part. Read on WhatsApp Web 2.3000.1060690671:
 * `WAWebForwardMessageFlow.react` brings `WAWebChatForwardMessage` (no window opens, nothing is sent).
 *
 * WhatsApp's `forwardMessages` does not throw when a message did not go: it gives back the ones that did not — and says nothing at all
 * of a text. So the word «gone» is the message itself, standing in the other chat and not marked failed there.
 */

/** Nothing of these goes on: a deleted message, a call (WhatsApp Web itself offers no «Forward» on them). */
export const NOT_FORWARDED = new Set(['revoked', 'call_log']);

/** The parts of the page that bring the forwarding, the lightest first; a renamed one — the next. */
export const FORWARD_PARTS = ['WAWebForwardMessageFlow.react', 'WAWebForwardMessageModal.react', 'WAWebMediaForwardMediaMsg'];

/**
 * Run in the page. `none` — WhatsApp's forwarding is not to be had, or not for this message (nothing was sent); `refused` — it did not take
 * the message (`id` — the failed copy left in the chat, if any); `gone` — it stands in the other chat, its first tick on it (`id`); `late` — it
 * stands there without a tick, still on its way (after `sendMs` — a weak network, a large file): WhatsApp sends it itself, a second one would
 * be two; `unsure` — what became of it is not known: neither «sent» nor sent again.
 */
export const PAGE_FORWARD = async (chatId, msgId, parts, partMs, sendMs) => {
  const get = (name) => {
    try {
      return window.require(name) || null;
    } catch {
      return null;
    }
  };
  const tool = () => {
    const m = get('WAWebChatForwardMessage');
    return m && typeof m.forwardMessages === 'function' ? m : null;
  };
  let msg;
  let chat;
  try {
    const Msg = get('WAWebCollections')?.Msg;
    msg = Msg?.get(msgId) || (await Msg?.getMessagesById([msgId]))?.messages?.[0];
    chat = await window.WWebJS.getChat(chatId, { getAsModel: false });
  } catch (e) {
    // (nothing was sent yet)
    return { how: 'none', why: String(e?.message || e).slice(0, 120) };
  }
  if (!msg || !chat) return { how: 'none', why: msg ? 'no chat' : 'no message' };
  // (WhatsApp's own window asks this before it forwards; `forwardMessages` itself does not. Of a circle of another's it says no — and forwards it.)
  const may = () => {
    try {
      return get('WAWebMsgActionCapability')?.canForwardMsg?.(msg) !== false;
    } catch {
      return true;
    }
  };
  if (msg.type !== 'ptv' && !may()) return { how: 'none', why: 'not forwarded' };
  let T = tool();
  const boot = T ? null : get('Bootloader');
  for (const part of T || typeof boot?.loadModules !== 'function' ? [] : parts) {
    await new Promise((done) => {
      const late = setTimeout(done, partMs);
      const end = () => {
        clearTimeout(late);
        done();
      };
      try {
        boot.loadModules([part], end, 'MyGarage');
      } catch {
        end();
      }
    });
    T = tool();
    if (T) break;
  }
  if (!T) return { how: 'none', why: 'no module' };
  const key = (m) => m?.id?._serialized || String(m?.id ?? '');
  const mine = () => (chat.msgs?.getModelsArray?.() ?? []).filter((m) => m?.id?.fromMe);
  const had = new Set(mine().map(key));
  let left = [];
  let why;
  let over;
  const going = Symbol('going');
  try {
    left = await Promise.race([T.forwardMessages({ chat, msgs: [msg], multicast: true, includeCaption: true, appendedText: undefined }), new Promise((ok) => (over = setTimeout(ok, sendMs, going)))]);
  } catch (e) {
    why = String(e?.message || e).slice(0, 120);
    left = [msg];
  } finally {
    clearTimeout(over);
  }
  const late = left === going;
  // (a voice message goes on as a sound: its kind may differ — the one WhatsApp Web marks as forwarded from here comes first)
  const made = mine().filter((m) => !had.has(key(m)));
  const copy = made.findLast((m) => m.forwardedFromWeb) ?? made.findLast((m) => m.type === msg.type);
  if (!copy) return late ? { how: 'unsure', why: 'no answer' } : { how: 'refused', why: why ?? 'no copy' };
  const ack = Number(copy.ack);
  const how = ack >= 1 ? 'gone' : ack < 0 || copy.isSendFailure ? 'refused' : !late && left?.length ? 'unsure' : 'late';
  return { how, id: key(copy), ...(why ? { why } : {}) };
};

/**
 * The mark for the same content sent anew (WhatsApp's forwarding is not to be had) — by WhatsApp's own rule: a message of ours never
 * forwarded before has none; passed on five times — «Forwarded many times» (its 127).
 */
export function forwardMark(m) {
  const was = !!(m?._data?.isForwarded ?? m?.isForwarded);
  if (m?.fromMe && !was) return {};
  const n = (Number(m?.forwardingScore ?? m?._data?.forwardingScore) || 0) + 1;
  return { isForwarded: true, forwardingScore: n >= 5 ? 127 : n };
}
