const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.142: the owner's video — made by a tap from a money in's sheet and from «Отчёт дня», looked at in the app, sent by a tap. Everything is
 * made up; the garage's server is played in the page: its voice — a tone for each line, a silence between them.
 *
 * Usage: the dev server started afresh, then: BASE_URL=http://localhost:5182/ E2E_BROWSER=chrome node e2e/v1142.cjs
 *   PART=plus|day|quiet (all when none; a minute each, may run together)  NOAAC=1 — as an iPhone before iOS 26
 *   W=390 H=844  WHERE=phone|desk  SCHEME=light|dark  LANG_UI=ru|en  OUT=<folder>   (H.264 and AAC — only a branded Chrome or Edge)
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = process.env.OUT || path.join(__dirname, '..', 'test-results', 'v1142');
fs.mkdirSync(OUT, { recursive: true });
const desk = process.env.WHERE === 'desk';
const W = Number(process.env.W || (desk ? 1440 : 390));
const H = Number(process.env.H || (desk ? 900 : 844));
const SCHEME = process.env.SCHEME || 'light';
const L = process.env.LANG_UI || 'ru';

async function launch() {
  for (const channel of [process.env.E2E_BROWSER || 'chrome', 'msedge']) {
    try {
      return await chromium.launch(channel ? { channel } : {});
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what, info) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${what}${ok || info === undefined ? '' : ' ' + JSON.stringify(info)}`);
    if (!ok) errors.push(what);
  };
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: !desk, hasTouch: !desk, locale: 'ru-RU', colorScheme: SCHEME, acceptDownloads: true });
  await ctx.addInitScript(
    ([s, l]) => {
      localStorage.setItem('mygarage.feedback', '0');
      localStorage.setItem('mygarage.scheme', s);
      localStorage.setItem('mygarage.lang', l);
    },
    [SCHEME, L],
  );
  // An iPhone before iOS 26: no AAC of its own (NOAAC=1).
  if (process.env.NOAAC) await ctx.addInitScript(() => delete window.AudioEncoder);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text()) && errors.push(`console: ${m.text().slice(0, 200)}`));
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (name) => page.screenshot({ path: `${OUT}/${desk ? 'desk' : W}-${SCHEME}-${L}-${name}.png` });
  const press = (loc) => (desk ? loc.click() : loc.tap());
  const until = async (fn) => {
    for (let k = 0; k < 60; k++) {
      if (await fn()) return true;
      await wait(200);
    }
    return false;
  };
  try {
    await page.goto(BASE + '#/');
    await wait(1200);
    const ids = await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { ensureSeed } = await import('/src/services/seed.ts');
      const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
      const { checkIn } = await import('/src/services/orders.ts');
      const { addExpense, addPayment, addIncome } = await import('/src/services/money.ts');
      const { saveWaAuto } = await import('/src/services/waAuto.ts');
      const { dubaiDate, shiftDay } = await import('/src/domain/dates.ts');
      await ensureSeed();
      await db.settings.update('main', { cashStartFils: 1150 });
      window.__sent = [];
      setWaTransport(async (p, init) => {
        if (p === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' } };
        if (p === 'chats') return { chats: [], total: 0, unread: 0 };
        if (p === 'messages') return { messages: [], more: false };
        if (p === 'number') return { ok: true, chat: 'x@c.us' };
        if (p === 'send' || p === 'file') {
          const chat = p === 'send' ? init.body.chat : init.query.chat;
          window.__sent.push({ p, chat, doc: init.query?.doc, type: init.blob?.type ?? init.body?.type, text: p === 'send' ? init.body.text : (init.query.caption ?? ''), name: init.query?.name });
          if (window.__slow) await new Promise((ok) => (window.__let = ok));
          return { ok: true, msg: { id: `true_${chat}_${window.__sent.length}`, chat, me: true, t: Date.now(), type: 'document', text: window.__sent.at(-1).text, ack: 1 } };
        }
        return {};
      });
      await refreshWa();
      await saveWaAuto('boss', { to: { chat: '971501230000@c.us', name: 'Omar' }, on: false });
      const cat = async (code) => (await db.expenseCategories.where('code').equals(code).first())?.id;
      const parts = await cat('parts');
      const day = (n) => shiftDay(dubaiDate(), n);
      const paper = (no, shop, rows) => {
        const c = document.createElement('canvas');
        c.width = 1000;
        c.height = 1414;
        const x = c.getContext('2d');
        x.fillStyle = '#fff';
        x.fillRect(0, 0, 1000, 1414);
        x.fillStyle = '#111';
        x.font = 'bold 44px sans-serif';
        x.fillText(shop, 70, 120);
        x.font = '34px sans-serif';
        x.fillText('TAX INVOICE ' + no, 70, 190);
        rows.forEach((r, i) => x.fillText(`${i + 1}.  ${r}`, 70, 320 + i * 60));
        return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.9));
      };
      const job = async (number, make, model, name) => checkIn({ plate: { emirate: 'DXB', code: 'B', number }, make, model, year: 2019, docLanguage: 'en', complaint: '', arrivedNow: true, name, phone: '050 1191' + number.slice(-3) });
      const o1 = await job('11901', 'Toyota', 'Camry', 'Ahmed Saleh');
      const o2 = await job('11902', 'Nissan', 'Patrol', 'Yusuf Karimov');
      // v1.143: the cars' own photos — one large enough, one not to be stretched over the screen.
      const { setCover } = await import('/src/services/cover.ts');
      const { demoPhoto } = await import('/src/services/demoPhotos.ts');
      const car = await createImageBitmap(await demoPhoto('front_left', '#B03A2E'));
      for (const [o, w] of [[o1, 1080], [o2, 480]]) {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = w * 0.75;
        c.getContext('2d').drawImage(car, 0, 0, c.width, c.height);
        await setCover(o.vehicleId, await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.9)), o.id);
      }
      const pay = await addPayment(o1.id, { kind: 'prepayment', method: 'cash', amountFils: 310000, date: day(-3) });
      const card = await addPayment(o2.id, { kind: 'prepayment', method: 'card', amountFils: 45000, date: day(-3) });
      const buy = async (n, fils, vendor, no, rows, more = {}) => (await addExpense({ date: day(n), categoryId: parts, amountFils: fils, vatFils: 0, method: 'cash', vendor, note: no, lines: rows.map((name) => ({ name, qty: 1 })), receipt: await paper(no, vendor, rows), ...more })).id;
      await buy(-3, 81500, 'Star Spares Trading', '#5550101', ['FRONT BUMPER ASSY', 'BUMPER CLIP SET'], { orderId: o1.id });
      await buy(-2, 64000, 'Moon Motors', '#90317', ['RADIATOR'], { orderId: o1.id, method: 'credit' });
      const bare = await buy(-2, 37500, 'Star Spares Trading', '#5550113', ['OIL PUMP', 'GASKET'], { orderId: o2.id, receipt: undefined });
      for (let i = 0; i < 18; i++) await buy(-1, 4100 + i * 1300, i % 3 ? 'Al Noor Al Jadeed Auto Spare Parts and Accessories Trading Company LLC' : 'Moon Motors', '#77' + (100 + i), ['SUSPENSION BUSHING FRONT LOWER CONTROL ARM ' + (i + 1)], { orderId: i % 2 ? o2.id : undefined });
      await addPayment(o2.id, { kind: 'prepayment', method: 'cash', amountFils: 20000, date: day(-1) });
      return { pay: pay.id, card: card.id, bare };
    });

    await page.evaluate(async () => {
      const { setAiTransport } = await import('/src/services/ai.ts');
      window.__ai = [];
      window.__voice = true;
      setAiTransport(async (p, body) => {
        window.__ai.push({ p, n: (body.lines ?? body.steps ?? []).length });
        if (p === 'day-video') return { steps: body.steps.map((s) => ({ title: 'Short words', say: `We paid ${/: ([\d,]+) dirhams/.exec(s)?.[1]} dirhams for it` })) };
        if (p !== 'story-voice') return {};
        if (!window.__voice) throw new Error('no voice');
        const rate = 24000;
        const parts = body.lines.map((l) => Math.round(rate * ((l.length + (l.match(/\d/g)?.length ?? 0) * 5 + 8) / 40)));
        const gap = Math.round(rate * 0.6);
        const n = parts.reduce((s, x) => s + x + gap, 0);
        const b = new DataView(new ArrayBuffer(44 + n * 2));
        const put = (at, t) => [...t].forEach((ch, i) => b.setUint8(at + i, ch.charCodeAt(0)));
        put(0, 'RIFF'); b.setUint32(4, 36 + n * 2, true); put(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
        b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); put(36, 'data'); b.setUint32(40, n * 2, true);
        let at = 0;
        parts.forEach((len) => { for (let i = 0; i < len; i++) b.setInt16(44 + (at + i) * 2, Math.sin(i / 12) * 6000, true); at += len + gap; });
        const u = new Uint8Array(b.buffer);
        let raw = '';
        for (let i = 0; i < u.length; i += 0x8000) raw += String.fromCharCode(...u.subarray(i, i + 0x8000));
        return { type: 'audio/wav', data: btoa(raw) };
      });
    });
    const PART = process.env.PART;
    const spend = () => page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts');
      const { addExpense } = await import('/src/services/money.ts');
      const { dubaiDate } = await import('/src/domain/dates.ts');
      const c = (await db.expenseCategories.toArray()).find((x) => !['parts', 'salaries', 'debts'].includes(x.code));
      await addExpense({ date: dubaiDate(), categoryId: c.id, amountFils: 7150, vatFils: 0, method: 'cash', vendor: 'Test Fuel' });
    });
    const box = page.locator('[data-video-sheet="ready"] video');
    const ready = async () => {
      await box.waitFor({ timeout: 100000 });
      await until(() => box.evaluate((v) => v.readyState >= 2));
      return box.evaluate(async (v) => {
        const buf = await (await fetch(v.src)).arrayBuffer();
        const a = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(buf.slice(0));
        const d = a.getChannelData(0);
        let top = 0;
        for (let i = 0; i < d.length; i += 7) top = Math.max(top, Math.abs(d[i]));
        return { w: v.videoWidth, h: v.videoHeight, dur: v.duration, size: buf.byteLength, sound: a.duration, top };
      });
    };
    const over = async () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

    const again = page.locator('[data-video-again]');
    const whole = () => again.evaluate((e) => { const l = e.querySelector('.mantine-Button-label'); return l.scrollWidth <= l.clientWidth + 1 && l.getBoundingClientRect().left >= e.getBoundingClientRect().left; });
    const block = page.locator('[data-money-trail="ready"]').filter({ visible: true }).first();
    /** v1.163: the video — in the sheet's «…». */
    const video = async () => {
      await press(page.locator('[data-entry-more]').filter({ visible: true }).last());
      await press(page.locator('[data-entry-menu] [data-owner-video]'));
    };
    const toPlus = async () => {
      // (the 1st–3rd of a month: three days ago is the month before)
      await page.evaluate(async () => { const d = await import('/src/domain/dates.ts'); location.hash = '#/money?tab=ledger&month=' + d.shiftDay(d.dubaiDate(), -3).slice(0, 7); });
      await wait(1800);
      await page.locator('input[placeholder]').filter({ visible: true }).first().fill('11901');
      await wait(1200);
      const plus = page.locator('[data-entry], .ledger-row, .list-row, tr').filter({ hasText: '3,100' }).filter({ visible: true }).first();
      await plus.evaluate((e) => e.scrollIntoView({ block: 'center' }));
      await wait(300);
      await press(plus);
      await block.waitFor({ timeout: 10000 });
      await wait(700);
    };
    if (!PART || PART === 'plus') {
    // 1. The plus in the book: its card has the button.
    await toPlus();
    await shot('1-plus');
    check((await page.evaluate(() => window.__ai.length)) === 0, 'nothing is asked before the tap');
    const began = Date.now();
    await video();
    await page.locator('[data-video-stage]').waitFor({ timeout: 10000 });
    await wait(900);
    await shot('2-making');
    const v = await ready();
    console.log('   made in', ((Date.now() - began) / 1000).toFixed(1), 's', JSON.stringify(v));
    check(v.w === 1080 && v.h === 1920 && v.dur > 30 && Math.abs(v.sound - v.dur) < 0.5 && v.top > 0.1, 'a tall video with its sound', v);
    check(v.size < 26e6, 'not heavier than WhatsApp takes', v.size);
    const ai = await page.evaluate(() => window.__ai);
    check(ai.filter((x) => x.p === 'day-video').length === 1 && ai.filter((x) => x.p === 'story-voice').length === 3, 'one question for the words, three for the voice', ai);
    // Those told together are each named too: more is asked about than there are steps.
    check(ai.find((x) => x.p === 'day-video').n > 20, 'each of those told together has its words', ai);
    await shot('3-ready');
    // The car's photo and the lines under a sum, off the video itself.
    const dur = await box.evaluate((e) => e.duration);
    for (let i = 0; i < 6; i++) {
      await box.evaluate((e, t) => new Promise((ok) => ((e.onseeked = ok), (e.currentTime = t))), i ? dur * (0.3 + i * 0.1) : 1);
      await wait(250);
      await box.screenshot({ path: `${OUT}/frame-${i}.png` });
    }
    fs.writeFileSync(`${OUT}/trail.mp4`, Buffer.from(await box.evaluate(async (v) => { const b = await (await fetch(v.src)).blob(); return new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result.split(',')[1]); f.readAsDataURL(b); }); }), 'base64'));
    check((await over()) <= 0, 'nothing sticks out sideways');

    // 2. Closed and opened again — there at once, nothing asked again.
    await page.keyboard.press('Escape');
    await wait(700);
    await video();
    await box.waitFor({ timeout: 4000 });
    check((await page.evaluate(() => window.__ai.length)) === ai.length, 'opened again — nothing asked again');

    // 3. To the owner — only by the tap, as a video.
    check((await page.evaluate(() => window.__sent.length)) === 0, 'nothing went by itself');
    await press(page.locator('[data-video-wa]:not([disabled])'));
    check(await until(() => page.evaluate(() => window.__sent.length > 0)), 'sent');
    const sent = await page.evaluate(() => window.__sent);
    check(sent.length === 1 && sent[0].p === 'file' && sent[0].chat === '971501230000@c.us' && /\.mp4$/.test(sent[0].name) && !Number(sent[0].doc ?? 0) && /Received 3,100\.00/.test(sent[0].text) && !/[а-яё]/i.test(sent[0].text), 'one video to the owner’s chat, its words in English', sent);
    check(await until(async () => (await page.locator('[data-video-sheet]').filter({ visible: true }).count()) === 0), 'the sheet closes');

    // 4. An expense from elsewhere: not the video of before.
    await video();
    await box.waitFor({ timeout: 4000 });
    await spend();
    check(await until(async () => (await again.getAttribute('data-video-again').catch(() => '')) === 'changed'), 'the figures changed — said');
    check(await page.locator('[data-video-wa]').isDisabled(), 'the old one cannot go');
    await shot('4-changed');
    check(await whole(), 'its words whole');
    }
    if (!PART || PART === 'day') {
    // 5. The day's own.
    if (PART) await spend();
    await page.evaluate(() => (location.hash = '#/money?tab=ledger'));
    await wait(1200);
    await page.keyboard.press('Escape');
    await wait(700);
    await page.evaluate(() => (window.__voice = true));
    await press(page.locator('[data-day-report-open]').filter({ visible: true }).first());
    const day = page.locator('[data-day-report]');
    await day.waitFor({ timeout: 8000 });
    await wait(1500);
    // (v1.146: the day's video — under «⋯»)
    const dayVideo = async () => {
      await press(day.locator('[data-day-more]:not([disabled])'));
      await wait(300);
      await press(page.locator('[role="menu"] [data-owner-video]'));
    };
    await shot('6-day');
    await dayVideo();
    const d = await ready();
    check(d.dur > 8 && d.top > 0.1, 'the day’s video', d);
    await box.evaluate((e) => (e.currentTime = e.duration - 1));
    await wait(900);
    await shot('7-day-video');
    // Sent slowly, everything closed and opened again meanwhile: still the one going, not a second.
    const before = await page.evaluate(() => {
      window.__slow = true;
      return window.__sent.length;
    });
    await press(page.locator('[data-video-wa]:not([disabled])'));
    check(await until(() => page.evaluate((n) => window.__sent.length === n + 1, before)), 'on its way');
    await page.keyboard.press('Escape');
    await wait(600);
    await page.keyboard.press('Escape');
    await wait(900);
    await press(page.locator('[data-day-report-open]').filter({ visible: true }).first());
    await dayVideo();
    await box.waitFor({ timeout: 20000 });
    check(await until(async () => (await page.locator('[data-video-wa][data-loading]').count()) === 1), 'opened again — still going, no second one');
    await page.evaluate(() => window.__let());
    check(await until(async () => (await page.locator('[data-video-wa][data-loading]').count()) === 0), 'gone — the button is back');
    check((await page.evaluate(() => window.__sent.length)) === before + 1, 'one video went');
    }
    if (!PART || PART === 'quiet') {
    // 6. No voice: the same video without it, and it says so; a tap tries again.
    await page.evaluate(() => (window.__voice = false));
    // (the day's report and its video of the part before are open still)
    for (let i = 0; i < 3 && (await page.locator('.mantine-Modal-content').filter({ visible: true }).count()); i++) {
      await page.keyboard.press('Escape');
      await wait(700);
    }
    await toPlus();
    await video();
    const quiet = await ready();
    check(quiet.dur > 30 && quiet.top < 0.1 && (await again.getAttribute('data-video-again')) === 'voice', 'no voice — the same video without it, and it says so', quiet);
    await shot('5-quiet');
    check(await whole(), 'its words whole');
    check((await over()) <= 0, 'nothing sticks out sideways');
    }
  } catch (e) {
    errors.push(String(e?.stack ?? e));
    await shot('fail').catch(() => undefined);
  } finally {
    await browser.close();
  }
  if (errors.length) {
    console.log('\nFAILED:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('\nall ok');
})();
