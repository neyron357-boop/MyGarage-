import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { FORWARD_PARTS, forwardMark, NOT_FORWARDED, PAGE_FORWARD } from '../whatsapp/forward.mjs';

/*
 * 24/12, note №140 (the owner: «на обычном ватсапе показывает марку forward, а тут такого нет»): a message forwarded by WhatsApp's own
 * forwarding, which WhatsApp Web fetches only when asked. WhatsApp Web played: its modules, its loader, a chat's messages.
 */

const MSG = 'false_971500000001@c.us_AA1';
const TO = '971500000002@c.us';

/** `brings` — the part whose loading registers the forwarding; `makes` — what the forwarding does to the chat; `left` — its answer. */
function playPage({ brings = FORWARD_PARTS[0], makes = () => ({ ack: 1 }), left = [], type = 'image', here = false, known = true, may } = {}) {
  const asked = { parts: [], forwards: [] };
  const msgs = [{ id: { _serialized: 'true_971500000002@c.us_OLD', fromMe: true }, type, ack: 3 }];
  const chat = { msgs: { getModelsArray: () => msgs } };
  const msg = { id: { _serialized: MSG, fromMe: false }, type };
  let n = 0;
  const forwarding = {
    forwardMessages: async (o) => {
      asked.forwards.push(o);
      const made = makes();
      if (made) msgs.push({ id: { _serialized: `true_971500000002@c.us_N${++n}`, fromMe: true }, type, forwardedFromWeb: true, ...made });
      return typeof left === 'function' ? left(msg) : left;
    },
  };
  let loaded = here;
  globalThis.window = {
    require: (name) => {
      if (name === 'WAWebChatForwardMessage') return loaded ? forwarding : undefined;
      if (name === 'WAWebMsgActionCapability' && may !== undefined) return { canForwardMsg: () => (typeof may === 'function' ? may() : may) };
      if (name === 'WAWebCollections') return { Msg: { get: () => undefined, getMessagesById: async () => ({ messages: known ? [msg] : [] }) } };
      if (name === 'Bootloader')
        return {
          loadModules: ([part], cb) => {
            asked.parts.push(part);
            if (part === 'throws') throw new Error('unknown component');
            if (part === brings) loaded = true;
            setTimeout(cb, 1);
          },
        };
      throw new Error(`no ${name}`);
    },
    WWebJS: { getChat: async () => chat },
  };
  return { asked, msg, chat, msgs };
}
const go = (parts = FORWARD_PARTS) => PAGE_FORWARD(TO, MSG, parts, 200, 60);

afterEach(() => {
  delete globalThis.window;
});

describe('a message forwarded as WhatsApp forwards it (forward.mjs)', () => {
  it('the part of the page that has the forwarding is fetched, then WhatsApp forwards the message itself, its caption with it', async () => {
    const p = playPage();
    assert.deepEqual(await go(), { how: 'gone', id: 'true_971500000002@c.us_N1' });
    assert.deepEqual(p.asked.parts, [FORWARD_PARTS[0]]);
    assert.equal(p.asked.forwards.length, 1);
    assert.equal(p.asked.forwards[0].chat, p.chat);
    assert.deepEqual(p.asked.forwards[0].msgs, [p.msg]);
    assert.equal(p.asked.forwards[0].includeCaption, true);
  });

  it('already on the page — nothing is fetched; a renamed part — the next one; one that throws does not stop it', async () => {
    const a = playPage({ here: true });
    assert.equal((await go()).how, 'gone');
    assert.deepEqual(a.asked.parts, []);
    const b = playPage({ brings: 'second' });
    assert.equal((await go(['throws', 'first', 'second', 'third'])).how, 'gone');
    assert.deepEqual(b.asked.parts, ['throws', 'first', 'second']);
  });

  it('no forwarding to be had, or no such message — «none», nothing was sent', async () => {
    const p = playPage({ brings: 'nowhere' });
    assert.deepEqual(await go(), { how: 'none', why: 'no module' });
    assert.equal(p.asked.forwards.length, 0);
    playPage({ known: false });
    assert.deepEqual(await go(), { how: 'none', why: 'no message' });
    // the page's error before anything was sent — «none» too, not «not known»
    const q = playPage();
    globalThis.window.WWebJS.getChat = async () => {
      throw new Error('no such chat');
    };
    assert.deepEqual(await go(), { how: 'none', why: 'no such chat' });
    assert.equal(q.asked.forwards.length, 0);
  });

  it('«gone» only when the message stands in the other chat: WhatsApp says nothing of a text that did not go', async () => {
    playPage({ type: 'chat', makes: () => null });
    assert.deepEqual(await go(), { how: 'refused', why: 'no copy' });
    playPage({ makes: () => ({ ack: -1 }), left: (m) => [m] });
    assert.deepEqual(await go(), { how: 'refused', id: 'true_971500000002@c.us_N1' });
    // there, not on its way, and WhatsApp says it did not go — neither «sent» nor sent again
    playPage({ makes: () => ({ ack: 0 }), left: (m) => [m] });
    assert.equal((await go()).how, 'unsure');
    // gone all the same (something after the sending failed)
    playPage({ makes: () => ({ ack: 1 }), left: (m) => [m] });
    assert.equal((await go()).how, 'gone');
  });

  it('a text WhatsApp marks failed is not «gone», though its answer is empty and its ticks are none', async () => {
    playPage({ type: 'chat', makes: () => ({ ack: 0, isSendFailure: true }) });
    assert.deepEqual(await go(), { how: 'refused', id: 'true_971500000002@c.us_N1' });
  });

  it('no answer in time: the copy stands there — «late», WhatsApp sends it itself; failed — «refused»; none — not known', async () => {
    const never = () => new Promise(() => {});
    playPage({ makes: () => ({ ack: 0 }), left: never });
    assert.deepEqual(await go(), { how: 'late', id: 'true_971500000002@c.us_N1' });
    playPage({ makes: () => ({ ack: 1 }), left: never });
    assert.equal((await go()).how, 'gone');
    // no tick yet, and nothing said of it — a text: not «gone» either
    playPage({ type: 'chat', makes: () => ({ ack: 0 }) });
    assert.equal((await go()).how, 'late');
    playPage({ makes: () => ({ ack: 0, isSendFailure: true }), left: never });
    assert.equal((await go()).how, 'refused');
    playPage({ makes: () => null, left: never });
    assert.deepEqual(await go(), { how: 'unsure', why: 'no answer' });
  });

  it('what WhatsApp does not forward (its own window asks first) — «none», nothing was sent', async () => {
    const p = playPage({ may: false });
    assert.deepEqual(await go(), { how: 'none', why: 'not forwarded' });
    assert.equal(p.asked.forwards.length, 0);
    playPage({ may: true });
    assert.equal((await go()).how, 'gone');
    // the question itself fails: it is asked for nothing — the message goes
    playPage({ may: () => { throw new Error('renamed'); } });
    assert.equal((await go()).how, 'gone');
    // a circle: «no» is WhatsApp's word for its window — it goes all the same, a circle, with its mark
    playPage({ may: false, type: 'ptv' });
    assert.equal((await go()).how, 'gone');
    assert.ok(NOT_FORWARDED.has('revoked') && NOT_FORWARDED.has('call_log') && !NOT_FORWARDED.has('chat'));
  });

  it('WhatsApp’s forwarding throws (a blocked contact) — «refused», said why', async () => {
    const p = playPage({ makes: () => { throw new Error('Forwarded to contact is blocked'); } });
    assert.deepEqual(await go(), { how: 'refused', why: 'Forwarded to contact is blocked' });
    assert.equal(p.asked.forwards.length, 1);
  });

  it('a voice message goes on as a sound: another kind, still found', async () => {
    playPage({ type: 'ptt', makes: () => ({ type: 'audio', ack: 1 }) });
    assert.equal((await go()).how, 'gone');
  });

  it('sent anew — the same mark, by WhatsApp’s rule: ours never forwarded has none, the fifth time — «many times»', () => {
    assert.deepEqual(forwardMark({ fromMe: false, forwardingScore: 0, _data: {} }), { isForwarded: true, forwardingScore: 1 });
    assert.deepEqual(forwardMark({ fromMe: false, forwardingScore: 3, _data: { isForwarded: true } }), { isForwarded: true, forwardingScore: 4 });
    assert.deepEqual(forwardMark({ fromMe: false, forwardingScore: 4, _data: { isForwarded: true } }), { isForwarded: true, forwardingScore: 127 });
    assert.deepEqual(forwardMark({ fromMe: true, forwardingScore: 0, _data: { isForwarded: false } }), {});
    assert.deepEqual(forwardMark({ fromMe: true, forwardingScore: 1, _data: { isForwarded: true } }), { isForwarded: true, forwardingScore: 2 });
  });
});
