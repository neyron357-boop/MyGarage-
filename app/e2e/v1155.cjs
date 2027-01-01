const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * v1.155 — №29 «Одна рука»: the car's photo full screen. A phone: the top says whose visit the photo is of, everything else is at the foot — close, turn (a tap — left,
 * a hold — right), the camera (a tap — the camera, a hold — the phone's photos), share, «…» («Из фото», «Повернуть вправо», «Удалить»).
 * Taken again — «Фото заменено · Вернуть»: the one before comes back as it was. Another visit's photo is not taken off from here. VIN and Mulkiya — the same row.
 * A PC keeps its bar: the turn to the right beside the left one, the line over its buttons, Ctrl+Z.
 *   node e2e/v1155.cjs [base]        ONLY=390|390en|320|desk — one of them
 * Shots — test-results/v1155/. Invented data only; the photos are drawn.
 */
const BASE = (process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'v1155');
const SCREENS = [
  { name: '390', w: 390, h: 844, lang: 'ru', scheme: 'light' },
  // the owner's iPhone: its own bars taken off the screen (the home bar's 34, the top's 47)
  { name: '390en', w: 390, h: 797, lang: 'en', scheme: 'light', inset: { top: 47, bottom: 34 } },
  { name: '320', w: 320, h: 640, lang: 'en', scheme: 'dark' },
  { name: 'desk', w: 1440, h: 900, lang: 'ru', scheme: 'light', desk: true },
].filter((s) => !process.env.ONLY || process.env.ONLY === s.name);
const W = {
  ru: { now: 'Этот визит', last: 'Прошлый визит', swapped: 'Фото заменено', back: 'Вернуть', gallery: 'Из фото', right: 'Повернуть вправо', del: 'Удалить', example: 'Пример фото модели' },
  en: { now: 'This visit', last: 'Last visit', swapped: 'Photo replaced', back: 'Undo', gallery: 'From photos', right: 'Rotate right', del: 'Delete', example: 'Example photo of the model' },
};
const failed = [];

async function launch() {
  for (const how of [{}, { executablePath: '/opt/pw-browsers/chromium' }, { channel: 'chrome' }, { channel: 'msedge' }]) {
    try {
      return await chromium.launch(how);
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

/** A drawn photo of a car held upright; a red mark in its top left corner tells how it is turned. */
const draw = async ({ kind, w = 1080, h = 1440 }) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  const sky = { then: '#a9b8c6', now: '#8fa37e', better: '#c9b18f', light: '#ffffff' }[kind] ?? '#dfe3e6';
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  g.fillStyle = kind === 'light' ? '#f4f4f2' : '#5b5d61';
  g.fillRect(0, h * 0.62, w, h * 0.38);
  const im = new Image();
  im.src = '/cars/mitsubishi-lancer.jpg';
  await im.decode().catch(() => undefined);
  if (im.naturalWidth) g.drawImage(im, 0, h * 0.28, w, (w * im.naturalHeight) / im.naturalWidth);
  g.fillStyle = '#e02020';
  g.fillRect(0, 0, w * 0.12, w * 0.12);
  return c.toDataURL('image/jpeg', 0.85).split(',')[1];
};

async function seed(page) {
  return page.evaluate(async (drawn) => {
    const draw = (0, eval)(`(${drawn})`);
    const { ensureSeed } = await import('/src/services/seed.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { addItem } = await import('/src/services/estimate.ts');
    const { setCover, setVinPhoto, setMulkiya } = await import('/src/services/cover.ts');
    const { db } = await import('/src/db/db.ts');
    await ensureSeed();
    const blob = async (o) => new Blob([Uint8Array.from(atob(await draw(o)), (c) => c.charCodeAt(0))], { type: 'image/jpeg' });
    const plate = { emirate: 'DXB', code: 'K', number: '30517' };
    const car = { plate, make: 'Mitsubishi', model: 'Lancer', year: 2014, name: 'Test Client', phone: '+971500000055', docLanguage: 'en', arrivedNow: true };
    const at = (d) => new Date(Date.now() - d * 864e5).toISOString();
    const was = await checkIn({ ...car, complaint: 'Oil service' });
    await setCover(was.vehicleId, await blob({ kind: 'then' }), was.id, { takenAt: at(121) });
    await db.orders.update(was.id, { stage: 'closed', outcome: 'done', createdAt: at(121), arrivedAt: at(121) });
    const now = await checkIn({ ...car, vehicleId: was.vehicleId, complaint: 'Front bumper scratch' });
    await addItem(now.id, { kind: 'part', block: 'A', titleEn: 'FRONT BUMPER CLIPS', qty: 1, unitPriceFils: 4000 });
    await setVinPhoto(was.vehicleId, await blob({ kind: 'paper', w: 1400, h: 900 }));
    await setMulkiya(was.vehicleId, 'mulkiya', await blob({ kind: 'paper', w: 1400, h: 900 }));
    const bare = await checkIn({ ...car, plate: { ...plate, number: '30518' }, make: 'Toyota', model: 'Camry', phone: '+971500000056', complaint: 'Noise' });
    return { was: was.id, now: now.id, car: was.vehicleId, bare: bare.id };
  }, draw.toString());
}

async function screen(browser, S) {
  const w = W[S.lang];
  const say = [];
  const errors = [];
  const check = (is, m, info) => {
    say.push(`${is ? '✓' : '✗'} [${S.name}] ${m}${is || info === undefined ? '' : ` ${JSON.stringify(info)}`}`);
    if (!is) failed.push(`[${S.name}] ${m}`);
  };
  const ctx = await browser.newContext({ viewport: { width: S.w, height: S.h }, deviceScaleFactor: 2, locale: 'ru-RU', colorScheme: S.scheme, isMobile: !S.desk, hasTouch: !S.desk });
  await ctx.addInitScript(([s, l]) => {
    localStorage.setItem('mygarage.feedback', '0');
    localStorage.setItem('mygarage.scheme', s);
    localStorage.setItem('mygarage.lang', l);
  }, [S.scheme, S.lang]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR|8787/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  const cdp = await ctx.newCDPSession(page);
  if (S.inset) await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: S.inset }).catch((e) => say.push(`- safe areas not played: ${e.message.slice(0, 80)}`));
  const press = (loc) => (S.desk ? loc.click() : loc.tap());
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${S.name}-${n}.png`) });
  const go = async (h) => (await page.evaluate((x) => void (location.hash = x), h), wait(900));
  const top = (sel) => page.locator(S.desk ? `${sel}:visible` : `.screen[data-role="top"] ${sel}`);
  /** A finger held still on it. */
  const hold = async (loc, ms = 700) => {
    const b = await loc.boundingBox();
    const p = [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: p });
    await wait(ms);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const files = {};
  const choose = async (act, file) => {
    const [fc] = await Promise.all([page.waitForEvent('filechooser', { timeout: 6000 }), act()]);
    await fc.setFiles(file ? { name: `${file}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(files[file], 'base64') } : []);
    return { camera: !!(await fc.element().getAttribute('capture')) };
  };
  /** The photo a job shows: its record, and where its red corner is. */
  const shown = (job) =>
    page.evaluate(async (id) => {
      const { db } = await import('/src/db/db.ts');
      const { coverOf } = await import('/src/services/cover.ts');
      // (one look at the base: a turn puts the turned copy in and takes the other out — read in between, the photo had no file)
      const { m, all, file } = await db.transaction('r', db.tables, async () => {
        const o = await db.orders.get(id);
        const m = await db.media.get((await coverOf(o.vehicleId, o)) ?? '');
        const all = (await db.media.where('ownerId').equals(o.vehicleId).toArray()).filter((x) => x.slot === 'cover').length;
        return { m, all, file: m && (await db.mediaBlobs.get(m.id))?.blob };
      });
      if (!file) return { all };
      const im = await createImageBitmap(file);
      const c = document.createElement('canvas');
      c.width = im.width;
      c.height = im.height;
      const g = c.getContext('2d');
      g.drawImage(im, 0, 0);
      const red = (x, y) => { const d = g.getImageData(x, y, 1, 1).data; return d[0] > 170 && d[1] < 90; };
      const corner = red(20, 20) ? 'tl' : red(im.width - 20, 20) ? 'tr' : red(20, im.height - 20) ? 'bl' : red(im.width - 20, im.height - 20) ? 'br' : '?';
      return { id: m.id, sha: m.sha256, takenAt: m.takenAt, createdAt: m.createdAt, visit: m.visit, corner, all };
    }, job);
  const until = async (job, is, what) => {
    let s;
    for (let i = 0; i < 80; i++) if (is((s = await shown(job)))) return s;
      else await wait(100);
    throw new Error(`${what}: ${JSON.stringify(s)}`);
  };
  const view = page.locator('.viewer');
  const title = () => view.locator('.cam-title-main').innerText();
  const settled = () => page.waitForFunction(() => document.querySelector('.viewer-img')?.naturalWidth > 200 && !document.querySelector('.viewer-turn:disabled'));
  const open = async () => {
    await wait(450);
    await press(top('.job-cover').first());
    await view.waitFor();
    await settled();
    await wait(450);
  };
  /** Every button of the foot inside the screen, ≥ 44 pt, none over another; no words cut; the photo not under the row. */
  const fits = async (what) => {
    const bad = await page.evaluate(() => {
      const out = [];
      const v = document.querySelector('.viewer');
      const bs = [...v.querySelectorAll('.viewer-bottom button')].map((b) => [b.getAttribute('aria-label') || b.innerText, b.getBoundingClientRect(), b]);
      // (a compact pill is pressed 44 high — styles.css, its ::after)
      for (const [n, r, b] of bs) {
        if (!document.documentElement.classList.contains('desk') && !/compact|day-pill/.test(b.dataset.size + b.className) && (r.width < 43.5 || r.height < 43.5)) out.push(['small', n, r.width, r.height]);
        if (r.left < 8 || r.right > innerWidth - 8 || r.bottom > innerHeight - 8) out.push(['edge', n, r.left, r.right, r.bottom]);
      }
      bs.forEach(([n, a], i) => bs.slice(i + 1).forEach(([m, b]) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom && out.push(['over', n, m])));
      for (const e of v.querySelectorAll('.cam-title-main, .viewer-swapped span, .viewer-swapped button')) if (e.scrollWidth > e.clientWidth + 1) out.push(['cut', e.innerText]);
      const img = v.querySelector('.viewer-img')?.getBoundingClientRect();
      const zoom = v.querySelector('.viewer-zoom')?.getBoundingClientRect();
      const line = v.querySelector('.viewer-swapped')?.getBoundingClientRect();
      if (zoom && line && line.bottom > zoom.top && line.top < zoom.bottom) out.push(['over the zoom', line.bottom, zoom.top]);
      const foot = v.querySelector('.viewer-hand')?.getBoundingClientRect();
      if (img && foot && img.bottom > foot.top + 1) out.push(['photo under the row', img.bottom, foot.top]);
      return out;
    });
    check(!bad.length, `${what}: every button 44 and in its place, nothing cut`, bad);
  };
  const more = async () => {
    await press(view.locator('[data-viewer-more]'));
    await page.locator('.mantine-Menu-dropdown').waitFor();
    await wait(350);
    return (await page.locator('.mantine-Menu-item').allInnerTexts()).map((x) => x.trim());
  };

  try {
    await page.goto(BASE + '#/');
    await wait(2500);
    const ids = await seed(page);
    for (const kind of ['now', 'better', 'light']) files[kind] = await page.evaluate(draw, { kind });
    const old = await shown(ids.was);

    /* ---------- another visit's photo ---------- */
    await go(`#/orders/${ids.now}`);
    await open();
    check((await title()) === w.last, 'no photo of its own: said to be of the last visit', await title());
    check(/\d\d\/\d\d\/\d{4} \d\d:\d\d/.test(await view.locator('.cam-title-sub').innerText()), 'with its date');
    await fits('last visit');
    await shot('1-last-visit');
    if (S.desk) {
      check((await view.getByRole('button', { name: w.del }).count()) === 0, 'another visit’s photo: no «Удалить»');
    } else {
      check((await view.locator('.viewer-top button').count()) === 0, 'nothing to press at the top');
      const list = await more();
      check(JSON.stringify(list) === JSON.stringify([w.gallery, w.right]), '«…»: no «Удалить» for another visit’s photo', list);
      await shot('1a-more');
      await page.touchscreen.tap(S.w / 2, 200);
      await page.locator('.mantine-Menu-dropdown').waitFor({ state: 'detached' });
      await wait(450);
      check((await view.getAttribute('data-chrome')) === 'true', 'a tap beside «…» only closes it');
    }

    /* ---------- the first of this visit: nothing replaced, the old job keeps its own ---------- */
    const camera = S.desk ? view.getByRole('button', { name: 'Переснять' }) : view.locator('[data-viewer-shot]');
    const got = await choose(() => press(camera), 'now');
    check(got.camera, 'a tap — the camera');
    const first = await until(ids.now, (s) => s.visit === ids.now && s.id !== old.id, 'the visit’s first photo');
    await settled();
    await wait(300);
    check((await title()) === w.now, 'now it is this visit’s', await title());
    check((await page.locator('[data-photo-swapped]').count()) === 0, 'nothing was replaced — nothing said');
    check((await shown(ids.was)).id === old.id, 'the old job keeps its photo');

    /* ---------- taken again → brought back as it was ---------- */
    await choose(() => press(camera), 'better');
    await until(ids.now, (s) => s.id !== first.id, 'taken again');
    await page.locator('[data-photo-swapped]').waitFor();
    await settled();
    await wait(400);
    check((await page.locator('[data-photo-swapped]').innerText()).replace(/\s+/g, ' ').trim() === `${w.swapped} ${w.back}`, '«Фото заменено · Вернуть»', await page.locator('[data-photo-swapped]').innerText());
    await fits('replaced');
    await shot('2-replaced');
    // (Ctrl+Z on a PC — the same for its 8 seconds, as any «Отменить»; the line stays for as long as the photo is open)
    if (S.desk) await page.keyboard.press('Control+z');
    else await press(page.locator('[data-photo-back]'));
    const back = await until(ids.now, (s) => s.id === first.id, 'brought back');
    check(JSON.stringify(back) === JSON.stringify(first), 'back as it was: the record, its dates, its turn, nothing else left', { back, first });
    await page.locator('[data-photo-swapped]').waitFor({ state: 'detached' });

    /* ---------- from the photos, turned both ways, and back all the same ---------- */
    await settled();
    await wait(450);
    const fromPhotos = S.desk ? await choose(() => view.getByRole('button', { name: w.gallery }).click(), 'light') : await choose(() => hold(camera), 'light');
    check(!fromPhotos.camera, S.desk ? '«Из фото» — a file' : 'a hold — the phone’s photos');
    const light = await until(ids.now, (s) => s.id !== first.id, 'from the photos');
    await settled();
    await wait(400);
    await shot('3-light');
    const turn = view.locator('.viewer-turn').first();
    await press(turn);
    const left = await until(ids.now, (s) => s.id !== light.id, 'turned left');
    check(left.corner === 'bl', 'a tap — to the left', left.corner);
    await settled();
    await wait(450);
    await (S.desk ? view.locator('[data-turn-right]').click() : hold(turn));
    const straight = await until(ids.now, (s) => s.id !== left.id, 'turned right');
    check(straight.corner === 'tl', S.desk ? 'the button beside it — to the right' : 'a hold — to the right, once', straight.corner);
    await settled();
    await wait(900);
    check((await shown(ids.now)).id === straight.id, 'let go — not turned once more');
    await press(page.locator('[data-photo-back]'));
    check(JSON.stringify(await until(ids.now, (s) => s.id === first.id, 'back after turning')) === JSON.stringify(first), 'turned since — back all the same');

    /* ---------- «Из фото» by its word; closed — the new one stays ---------- */
    await settled();
    await wait(450);
    if (S.desk) await choose(() => press(camera), 'better');
    else {
      check(JSON.stringify(await more()) === JSON.stringify([w.gallery, w.right, w.del]), '«…» of this visit’s photo: «Удалить» last');
      await shot('4-more');
      const word = await choose(() => press(page.locator('[data-viewer-gallery]')), 'better');
      check(!word.camera, '«Из фото» in «…» — the same as the hold');
    }
    const kept = await until(ids.now, (s) => s.id !== first.id, 'taken again');
    await wait(400);
    await press(view.locator('.cam-icon').first());
    await view.waitFor({ state: 'detached' });
    const after = await until(ids.now, (s) => s.all === 2, 'the one under it gone');
    check(after.id === kept.id, 'closed — the new photo is the one, the one before is gone');
    check((await page.locator('.undo-toast').count()) === 0, 'no message after it');

    /* ---------- taken off, and back ---------- */
    await open();
    if (S.desk) await view.getByRole('button', { name: w.del }).click();
    else {
      await more();
      await press(page.locator('[data-viewer-delete]'));
    }
    await view.waitFor({ state: 'detached' });
    const off = await until(ids.now, (s) => s.id === old.id, 'taken off');
    check(off.all === 1, 'taken off: the job shows the last visit’s again, the old job keeps it');
    await press(page.locator('.undo-toast .undo-btn').last());
    check((await until(ids.now, (s) => s.id === kept.id, 'put back')).visit === ids.now, '«Отменить» — back');

    /* ---------- held on the job itself: a message with the way back ---------- */
    await wait(900);
    const tile = top('.job-cover').first();
    await choose(() => (S.desk ? tile.click({ button: 'right' }) : hold(tile)), 'now');
    await page.locator('.undo-toast').filter({ hasText: w.swapped }).waitFor();
    await shot('5-toast');
    await press(page.locator('.undo-toast .undo-btn').last());
    check((await until(ids.now, (s) => s.id === kept.id, 'back from the message')).all === 2, 'replaced from the job: the message brings it back');

    /* ---------- …and the new one deleted: the one before, shown again, stays (v1.164.1 — a minute later it went for good) ---------- */
    await wait(900);
    // (a minute of the app — eight seconds here)
    await page.evaluate(() => {
      const own = window.setTimeout;
      window.ownTimeout = own;
      window.setTimeout = (f, ms, ...a) => own(f, ms === 60_000 ? 8000 : ms, ...a);
    });
    await choose(() => (S.desk ? tile.click({ button: 'right' }) : hold(tile)), 'now');
    await until(ids.now, (s) => s.id !== kept.id, 'replaced from the job');
    await open();
    if (S.desk) await view.getByRole('button', { name: w.del }).click();
    else {
      await more();
      await press(page.locator('[data-viewer-delete]'));
    }
    await view.waitFor({ state: 'detached' });
    await until(ids.now, (s) => s.id === kept.id, 'the one before shown again');
    await wait(17_500);
    const stays = await shown(ids.now);
    check(stays.id === kept.id && stays.all === 2, 'the new one deleted: the one before stays on the job', stays);
    check((await page.evaluate(() => localStorage.getItem('mygarage.photosUnder'))) === null, '…and nothing waits to wipe it');
    await shot('5a-one-before-stays');
    await page.evaluate(() => void (window.setTimeout = window.ownTimeout));

    /* ---------- the model's example; VIN; Mulkiya ---------- */
    await go(`#/orders/${ids.bare}`);
    await wait(450);
    await press(top('.job-cover-view').first());
    await view.waitFor();
    await wait(700);
    check((await view.innerText()).includes(w.example) && (await view.locator('.viewer-turn').count()) === 0, 'the model’s example: said so, not turned, not shared');
    await fits('example');
    await shot('6-example');
    await press(view.locator('.cam-icon').first());
    await view.waitFor({ state: 'detached' });
    await go(`#/orders/${ids.now}${S.desk ? '' : '?tab=car'}`);
    for (const [n, label] of [['7-vin', /Фото VIN|VIN photo/], ['8-mulkiya', /^Mulkiya$/]]) {
      await wait(450);
      await press(top('button').and(page.getByRole('button', { name: label })).first());
      await view.waitFor();
      await settled();
      await wait(500);
      await fits(n);
      await shot(n);
      if (n === '7-vin') {
        await choose(() => press(S.desk ? view.getByRole('button', { name: 'Переснять' }) : view.locator('[data-viewer-shot]')), 'better');
        await page.locator('[data-photo-swapped]').waitFor();
        await settled();
        await wait(500);
        await fits('VIN replaced');
        await shot('7a-vin-replaced');
        await press(page.locator('[data-photo-back]'));
        await page.locator('[data-photo-swapped]').waitFor({ state: 'detached' });
        const vins = await page.evaluate(async (car) => (await (await import('/src/db/db.ts')).db.media.where('ownerId').equals(car).toArray()).filter((m) => m.slot === 'vin').length, ids.car);
        check(vins === 1, 'VIN: brought back, one photo');
        await settled();
      }
      await press(view.locator('.cam-icon').first());
      await view.waitFor({ state: 'detached' });
    }
  } catch (e) {
    failed.push(`[${S.name}] ${e.message.split('\n')[0]}`);
    say.push(`✗ [${S.name}] ${e.message.slice(0, 700)}`);
    await shot('fail').catch(() => undefined);
  }
  check(!errors.length, 'no console errors', errors.slice(0, 5));
  await ctx.close();
  return say;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launch();
  const all = await Promise.all(SCREENS.map((S) => screen(browser, S)));
  await browser.close();
  console.log(all.flat().join('\n'));
  console.log(failed.length ? `\n${failed.length} FAILED` : '\nall good');
  process.exit(failed.length ? 1 : 0);
})();
