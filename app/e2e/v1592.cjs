const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

/*
 * v1.59.2 (the owner 09/12: «транскрибция и перевод голосовых на таджикском… смешанные диалекты, уличный разговор с русскими
 * словами»), as the manager sees it in a customer's chat (phone 390×844, then the PC 1440×900). WhatsApp and the AI are played in
 * the page; every name and word is made up:
 * - a Tajik voice message — «Текст»: the meaning in Russian, «Весь текст» — the words in Tajik Cyrillic and under them the Russian
 *   translation (not the English one, as before);
 * - Tajik typed without its letters, with Russian words — «Перевести» under it, the Russian under it;
 * - a Russian message — nothing to translate;
 * - an Arabic voice whose meaning the AI wrote in Arabic — the meaning not shown as the manager's, its translation is.
 * Screenshots — test-results/v1592/.
 *
 * Usage: start a dev server afresh (npm run dev -- --port 5173), then: node e2e/v1592.cjs (BASE_URL to aim elsewhere).
 */
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const OUT = path.join(__dirname, '..', 'test-results', 'v1592');
fs.mkdirSync(OUT, { recursive: true });

async function launch() {
  for (const channel of [process.env.E2E_BROWSER, undefined, 'chrome', 'msedge'].filter((x, i) => x || i === 1)) {
    try {
      return await chromium.launch(channel ? { channel } : {});
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

/** WhatsApp and the AI played in the page: one Tajik customer's chat. */
async function play(page) {
  await page.evaluate(async () => {
    const { setWaTransport, refreshWa } = await import('/src/services/whatsapp.ts');
    const { setAiTransport } = await import('/src/services/ai.ts');
    const { SyncError } = await import('/src/services/sync/api.ts');
    const chat = '992901112233@c.us';
    const now = Date.now();
    const min = 60_000;
    setWaTransport(async (p) => {
      if (p === 'status') return { ok: true, available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 1, unread: 0 };
      if (p === 'chats') return { chats: [{ id: chat, name: 'Шерали Тест', group: false, phone: '992901112233', unread: 0, t: now, archived: false, pinned: false, muted: false, self: false, last: null }], total: 1, unread: 0 };
      if (p === 'messages')
        return {
          messages: [
            { id: 'false_e2e_tg_voice', chat, t: now - 30 * min, me: false, type: 'ptt', text: '', ack: 0, file: { mime: 'audio/ogg', sec: 18, here: true } },
            { id: 'false_e2e_tg_text', chat, t: now - 20 * min, me: false, type: 'chat', text: 'Брат, запчастхоро заказ кардед? Пагох соати 10 меоям, пулашро наличка медихам', ack: 0 },
            { id: 'false_e2e_ru_text', chat, t: now - 10 * min, me: false, type: 'chat', text: 'Машина готова? Заберу вечером', ack: 0 },
            { id: 'false_e2e_ar_voice', chat, t: now - 5 * min, me: false, type: 'ptt', text: '', ack: 0, file: { mime: 'audio/ogg', sec: 9, here: true } },
          ],
          more: false,
        };
      if (p === 'outbox') return { ok: true, items: [], queued: 0, failed: 0, sent: 0 };
      throw new SyncError(404, 'not found');
    });
    setAiTransport(async (p, body) => {
      if (p === 'voice' && body.id === 'false_e2e_tg_voice')
        return {
          text: 'Брат, мошинаи ман тайёр шуд ё не? Кондиционераш боз кор намекунад, гарм мепартояд. Вечером соати 6 меоям, пулашро наличка медиҳам, ладно?',
          clean: 'Брат, мошинаи ман тайёр шуд ё не? Кондиционераш боз кор намекунад, гарм мепартояд. Вечером соати 6 меоям, пулашро наличка медиҳам, ладно?',
          english: 'Brother, is my car ready or not? The AC is not working again, it blows hot air. I will come at 6 pm and pay cash, okay?',
          translated: 'Брат, моя машина готова или нет? Кондиционер опять не работает, дует горячим. Вечером к 6 приеду, деньги наличкой отдам, ладно?',
          from: 'tg',
          brief: 'Спрашивает, готова ли машина\nКондиционер не работает, дует горячим\nПриедет в 18:00, оплата наличными',
        };
      if (p === 'voice')
        return {
          text: 'السلام عليكم الفحمات الأمامية موجودة الأصلي ب 220 درهم والتجاري ب 120',
          clean: 'السلام عليكم. الفحمات الأمامية موجودة، الأصلي ب 220 درهم والتجاري ب 120.',
          english: 'Peace be upon you. Front brake pads are available: original 220 dirhams, aftermarket 120.',
          translated: 'Здравствуйте. Передние колодки в наличии: оригинал 220 дирхамов, неоригинал 120.',
          from: 'ar',
          brief: 'فحمات أمامية متوفرة: الأصلي بـ 220 درهم',
        };
      if (p === 'translate') return { text: 'Брат, запчасти заказали? Завтра в 10 приду, деньги отдам наличкой', from: 'tg' };
      throw new Error('not played');
    });
    await refreshWa();
  });
}

(async () => {
  const browser = await launch();
  const errors = [];
  const check = (ok, what) => {
    if (!ok) throw new Error('v1.59.2 e2e: ' + what);
    console.log('ok', what);
  };
  const run = async (name, opts, desk) => {
    const ctx = await browser.newContext({ ...opts, locale: 'ru-RU' });
    await ctx.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text()) && errors.push(m.text().slice(0, 200)));
    const top = (sel) => page.locator(desk ? sel : `.screen[data-role="top"] ${sel}`);
    await page.goto(BASE + '#/');
    await page.waitForTimeout(900);
    await play(page);
    await page.goto(BASE + '#/whatsapp/chat/992901112233%40c.us');
    // 1. The Tajik voice: «Текст» — the meaning in Russian first
    const asks = top('[data-wa-extra-ask]');
    await asks.first().waitFor({ timeout: 15000 });
    check((await asks.count()) === 3, `«Текст» under both voices and «Перевести» under the Tajik text only — not the Russian one (${await asks.count()})`);
    await page.waitForTimeout(400);
    await asks.first().click();
    const words = top('.wa-voice-words').first();
    await words.locator('[data-wa-voice-brief]').waitFor({ timeout: 8000 });
    check((await words.locator('[data-wa-voice-brief]').innerText()).includes('готова ли машина'), 'a Tajik voice — its meaning in Russian');
    await page.screenshot({ path: `${OUT}/${name}-01-meaning.png` });
    // (the tap guard drops a quick second tap on what the first put under the finger — ui/tapGuard.ts)
    await page.waitForTimeout(600);
    await words.locator('[data-wa-voice-full]').click();
    await words.locator('[data-wa-voice-text]').waitFor();
    const said = await words.locator('[data-wa-voice-text]').innerText();
    const also = await words.locator('.wa-extra-also').innerText();
    check(/мошинаи ман тайёр шуд/.test(said) && /медиҳам/.test(said), '«Весь текст» — the words in Tajik Cyrillic: ' + said.slice(0, 60));
    check(/моя машина готова/.test(also) && !/Brother/.test(also), 'under them — the Russian translation, not the English one: ' + also.slice(0, 60));
    await words.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/${name}-02-words.png` });

    // 2. Tajik typed without its letters, with Russian words — «Перевести», the Russian under it
    await page.waitForTimeout(500);
    const translate = top('[data-wa-extra-ask]').filter({ hasText: /Перевести/ });
    await translate.click();
    await page.waitForFunction(() => [...document.querySelectorAll('[data-wa-extra="done"]')].some((e) => /Завтра в 10/.test(e.textContent ?? '')), null, { timeout: 8000 });
    check(true, 'Tajik typed on a Russian keyboard — «Перевести» — «Брат, запчасти заказали? Завтра в 10 приду…»');

    // 3. The Arabic voice: its meaning came in Arabic — not shown as the manager's; the Russian translation is
    await page.waitForTimeout(500);
    await top('[data-wa-extra-ask]').filter({ hasNotText: /Перевести/ }).last().click();
    const ar = top('.wa-voice-words').last();
    await ar.locator('[data-wa-voice-text]').waitFor({ timeout: 8000 });
    check((await ar.locator('[data-wa-voice-brief]').count()) === 0, 'an Arabic voice whose meaning the AI wrote in Arabic — no «Суть» in Arabic');
    check(/Передние колодки в наличии/.test(await ar.locator('.wa-extra-also').innerText()), 'its translation in Russian');
    await ar.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/${name}-03-arabic.png` });
    await ctx.close();
  };
  try {
    await run('phone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, false);
    await run('desk', { viewport: { width: 1440, height: 900 } }, true);
    check(errors.length === 0, 'no errors in the console' + (errors.length ? ': ' + errors.join(' | ') : ''));
    console.log('v1.59.2 e2e: all good — screenshots in', OUT);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
