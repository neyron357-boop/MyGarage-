/*
 * WhatsApp и ИИ мастерской, сыгранные прямо на странице: сервера мастерской в облаке нет, а приложение — настоящее. Всё вокруг него
 * вымышлено: чаты, имена, номера, цены. Что приложение делает с сообщениями — его собственный код (services/waRequest, waAsk,
 * customerReply, groupPhotos): здесь только ответы сервера, какими он их даёт.
 */
const play = async (o) => {
  await o.page.evaluate(async () => {
    const wa = await import('/src/services/whatsapp.ts');
    const ai = await import('/src/services/ai.ts');
    const claim = await import('/src/services/claim.ts');
    const { SyncError } = await import('/src/services/sync/api.ts');
    const { db, uid } = await import('/src/db/db.ts');
    const { saveWaAuto } = await import('/src/services/waAuto.ts');
    const T = '971500000011@c.us', S1 = '971500000021@c.us', S2 = '971500000022@c.us', S3 = '971500000023@c.us', G = '120363000000000001@g.us', A = '971500000012@c.us', B = '971500000013@c.us', R = '971500000014@c.us';
    const min = 60_000, now = () => Date.now();
    const files = {};
    const pic = async (n) => {
      const im = await createImageBitmap(await (await fetch('/promo-photo/' + n)).blob());
      const c = Object.assign(document.createElement('canvas'), { width: 30, height: Math.round((30 * im.height) / im.width) });
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      return { url: '/promo-photo/' + n, w: im.width, h: im.height, thumb: c.toDataURL('image/jpeg', 0.6).split(',')[1] };
    };
    const speech = (sec) => {
      const rate = 8000, n = rate * sec, b = new DataView(new ArrayBuffer(44 + n * 2));
      const s = (o, x) => [...x].forEach((ch, i) => b.setUint8(o + i, ch.charCodeAt(0)));
      s(0, 'RIFF'); b.setUint32(4, 36 + n * 2, true); s(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
      b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); s(36, 'data'); b.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++) { const t = i / rate; b.setInt16(44 + i * 2, Math.sin(t * 900) * Math.max(0, Math.sin(t * 5.1) * Math.sin(t * 1.7 + 1) + 0.25 * Math.sin(t * 13)) * 22000, true); }
      return URL.createObjectURL(new Blob([b.buffer], { type: 'audio/wav' }));
    };
    const P = { prado: await pic('prado'), oil: await pic('oil'), parts: await pic('parts') };
    let n = 0;
    const msg = (chat, over) => {
      const m = { id: `${over.me ? 'true' : 'false'}_${chat}_P${++n}`, chat, t: now(), me: false, type: 'chat', text: '', ack: over.me ? 3 : 0, ...over };
      if (over.pic) { const p = P[over.pic]; files[m.id] = p.url; m.type = 'image'; m.file = { mime: 'image/jpeg', size: 210000, w: p.w, h: p.h, thumb: p.thumb, here: true }; delete m.pic; }
      if (over.voice) { files[m.id] = speech(over.voice); m.type = 'ptt'; m.file = { mime: 'audio/wav', sec: over.voice, here: true }; delete m.voice; }
      return m;
    };
    const chat = (id, name, over = {}) => ({ id, name, group: id.endsWith('@g.us'), phone: id.endsWith('@g.us') ? '' : id.split('@')[0], unread: 0, t: 0, archived: false, pinned: false, muted: false, self: false, last: null, ...over });
    // Остальные чаты утра — только строкой в списке (всего непрочитанных 46, с Тимуром — 47).
    const more = [
      ['41', 'Мария', 7, 14, { text: 'Скиньте, пожалуйста, цену ещё раз' }], ['42', 'Hassan', 5, 19, { voice: 41 }], ['43', 'Елена', 3, 33, { text: 'А кондиционер посмотрите заодно?' }],
      ['44', 'Khalid', 4, 48, { voice: 17 }], ['45', 'Олег', 2, 62, { text: 'Буду через час' }], ['46', 'Priya', 6, 75, { text: 'Any update on my car?' }],
    ];
    const w = {
      ids: { T, S1, S2, S3, G, A, B, R }, out: [], asked: [],
      messages: {
        [A]: [msg(A, { t: now() - 9 * min, voice: 24 })],
        [B]: [msg(B, { t: now() - 26 * min, text: 'Доброе утро! Моя машина готова?' })],
        [R]: [msg(R, { t: now() - 41 * min, text: 'bro how much AC gas?' })],
        [G]: [msg(G, { t: now() - 55 * min, text: 'Camry on the lift', from: { id: 'r@lid', name: 'Rashid', phone: '971500000031' } })],
        [S1]: [msg(S1, { t: now() - 3 * 1440 * min, me: true, text: 'Thank you' })],
        [S2]: [msg(S2, { t: now() - 4 * 1440 * min, text: 'ok boss' })],
        [S3]: [msg(S3, { t: now() - 5 * 1440 * min, text: '👍' })],
        [T]: [],
      },
      request: null, group: null,
    };
    w.chats = [chat(T, 'Тимур'), chat(A, 'Анна', { unread: 5 }), chat(B, 'Сергей', { unread: 2 }), chat(R, 'Rahul', { unread: 4 }), chat(G, 'Garage team', { unread: 8 }), chat(S1, 'Kite Parts', { unread: 0 }), chat(S2, 'Dune Spares', { unread: 0 }), chat(S3, 'Camel Auto Parts', { unread: 0 })];
    const face = (m) => (m ? { id: m.id, t: m.t, me: m.me, type: m.type, text: m.text, ack: m.ack, sec: m.file?.sec, from: m.from?.name } : null);
    const list = () => w.chats.filter((c) => w.messages[c.id]?.length).map((c) => { const l = w.messages[c.id].at(-1); return { ...c, t: l.t, last: face(l) }; });
    for (const [k, name, unread, ago, m] of more) { const id = `9715000000${k}@c.us`; w.chats.push(chat(id, name, { unread })); w.messages[id] = [msg(id, { t: now() - ago * min, ...m })]; }
    window.__wa = w;
    // Сообщение приходит, как его говорит сервер.
    w.say = (id, over) => { const m = msg(id, { t: now(), ...over }); (w.messages[id] ??= []).push(m); const c = w.chats.find((x) => x.id === id); if (!m.me) c.unread++; wa.waSaid({ t: 'msg', msg: m, chat: { ...c, t: m.t, last: face(m) }, unread: 12 }); return m.id; };
    const outFace = (x) => ({ key: x.key, state: x.state, at: x.at, title: x.title });
    wa.setWaTransport(async (p, init = {}) => {
      await new Promise((r) => setTimeout(r, 40));
      if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000000@c.us', phone: '971500000000', name: 'MY GARAGE' }, platform: 'smbi', web: '2.3000', error: '', chats: w.chats.length, unread: 12, later: true };
      if (p === 'chats') return { chats: list(), total: w.chats.length, unread: 12 };
      if (p === 'messages') return { messages: [...(w.messages[init.query.chat] ?? [])], more: false };
      if (p === 'number') { const c = w.chats.find((x) => x.phone === init.query.phone); return { ok: true, chat: c?.id ?? `${init.query.phone}@c.us` }; }
      if (p === 'seen') { const c = w.chats.find((x) => x.id === (init.body?.chat ?? init.query?.chat)); if (c) c.unread = 0; return { ok: true, unread: 0 }; }
      if (p === 'presence') return { online: false, typing: null };
      if (p === 'participants') return { people: [] };
      if (p === 'outbox' && init.method === 'POST') {
        for (const x of init.body.items) {
          if (w.out.some((o) => o.key === x.key)) continue;
          const it = { ...x, state: 'sent', at: now() };
          w.out.push(it);
          const id = x.chat ?? `${(x.phone || '').replace(/\D/g, '')}@c.us`;
          for (const part of x.parts) (w.messages[id] ??= []).push(msg(id, { me: true, t: now(), type: part.data ? 'document' : 'chat', text: part.text ?? part.caption ?? '', ...(part.data ? { file: { mime: part.mime, name: part.name, size: 84000, here: true } } : {}) }));
          setTimeout(() => wa.waSaid({ t: 'outbox', item: outFace(it) }), 120);
        }
        return { ok: true, items: init.body.items.map((x) => outFace(w.out.find((o) => o.key === x.key))) };
      }
      if (p === 'outbox') { const keys = (init.query?.keys ?? '').split(',').filter(Boolean); const l = keys.length ? keys.map((k) => w.out.find((o) => o.key === k) ?? { key: k, state: 'none' }) : w.out; return { ok: true, items: l.map(outFace), queued: 0, failed: 0, sent: w.out.length }; }
      if (p === 'send' || p === 'file') { const id = p === 'send' ? init.body.chat : init.query.chat; const m = msg(id, { me: true, ack: 1, type: p === 'send' ? 'chat' : 'document', text: p === 'send' ? init.body.text : init.query.caption ?? '', ...(p === 'file' ? { file: { mime: init.file.type, name: init.query.name, size: init.file.size, here: true } } : {}) }); (w.messages[id] ??= []).push(m); return { ok: true, msg: m }; }
      if (p === 'search' || p === 'chat-media') return { messages: [] };
      throw new SyncError(404, 'not found');
    }, (kind, id) => (kind === 'media' ? files[id] ?? '' : ''));
    // ИИ: только то, что нужно сценам; остальное — «не ответил».
    ai.setAiTransport(async (p, body) => {
      w.asked.push(p);
      if (p === 'status') return { ok: true, on: true };
      if (p === 'voice') { await new Promise((r) => setTimeout(r, 500)); return { text: 'Прадо 2018, номер Дубай F 24618. Помпа течёт, и термостат посмотрите', english: 'Prado 2018, plate Dubai F 24618. The water pump is leaking, and check the thermostat', from: 'ru' }; }
      if (p === 'request') { await new Promise((r) => setTimeout(r, 900)); if (!w.request) return { isRequest: false, cars: [], confidence: 0.9 }; return w.request; }
      if (p === 'group-photos') { await new Promise((r) => setTimeout(r, 600)); return { photos: body.pieces.map((x) => ({ key: x.key, ...w.group })) }; }
      throw new SyncError(503, 'off');
    });
    claim.setClaimTransport(async () => true);
    for (const [id, name] of [[S1, 'Kite Parts'], [S2, 'Dune Spares'], [S3, 'Camel Auto Parts']]) if (!(await db.suppliers.where('name').equals(name).first().catch(() => undefined))) await db.suppliers.add({ id: uid(), name, phone: '+' + id.split('@')[0], createdAt: new Date().toISOString() });
    await saveWaAuto('work', { to: { chat: G, name: 'Garage team' }, on: false, notes: false });
    await wa.refreshWa();
    await wa.loadChats(true);
  });
};
const REQUEST = { isRequest: true, cars: [{ make: 'Toyota', model: 'Prado', year: 2018, plate: { emirate: 'DXB', code: 'F', number: '24618' }, items: [{ name: 'Water pump', kind: 'part' }, { name: 'Thermostat', kind: 'part' }], complaint: 'Engine overheating, water pump leaking' }], confidence: 0.95 };
module.exports = { play, REQUEST };
