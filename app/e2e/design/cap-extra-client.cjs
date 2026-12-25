/* The customer's page of their car (car.html) against a played garage server: one invented car at every stage. */
const fs = require('fs');
const http = require('http');
const path = require('path');
const { taker, mediaTheme, APP } = require('./lib.cjs');
const launch = require('./cap-extra-launch.cjs');
const nbsp = require('./cap-extra-nbsp.cjs');
const SITE = `${APP}/dist-site`;
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', woff2: 'font/woff2', woff: 'font/woff' };
const day = (d, hhmm = '09:00') => { const x = new Date(Date.now() + 4 * 3_600_000 + d * 86_400_000).toISOString().slice(0, 10); return new Date(`${x}T${hhmm}:00+04:00`).toISOString(); };
const ago = (min) => new Date(Date.now() - min * 60_000).toISOString();

/* Pictures: the car's reference photo, whole and close to what is spoken of. [x, y, w] of the 720-wide photo, 4:3. */
const CUTS = { cover: [0, 0, 0], grille: [30, 170, 300], lamp: [255, 150, 200], wheel: [355, 225, 170], wheel2: [610, 190, 110], bumper: [15, 265, 330], fog: [270, 260, 130], side: [430, 40, 280], mirror: [490, 60, 150], door: [500, 100, 190], roof: [190, 10, 470], glass: [205, 25, 300], step: [480, 260, 190] };
async function pictures(b) {
  const page = await b.newPage();
  const src = `data:image/jpeg;base64,${fs.readFileSync(`${APP}/public/cars/nissan-patrol.jpg`).toString('base64')}`;
  const got = await page.evaluate(async ({ src, cuts }) => {
    const im = await createImageBitmap(await (await fetch(src)).blob());
    const out = {};
    const url = (c, q = 0.88) => c.toDataURL('image/jpeg', q);
    for (const [k, [x, y, w]] of Object.entries(cuts)) {
      const c = Object.assign(document.createElement('canvas'), { width: 1200, height: 900 });
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      if (!w) { const s = Math.max(1200 / im.width, 900 / im.height); g.drawImage(im, (1200 - im.width * s) * 0.35, (900 - im.height * s) / 2, im.width * s, im.height * s); }
      else g.drawImage(im, x, y, w, w * 0.75, 0, 0, 1200, 900);
      const t = Object.assign(document.createElement('canvas'), { width: 480, height: 360 });
      t.getContext('2d').drawImage(c, 0, 0, 480, 360);
      out[k] = { card: url(c), thumb: url(t) };
    }
    // The round videos: a square of the place, held a few seconds.
    const vids = {};
    for (const k of ['wheel', 'fog', 'lamp', 'step']) {
      const [x, y, w] = cuts[k];
      const c = Object.assign(document.createElement('canvas'), { width: 480, height: 480 });
      const g = c.getContext('2d');
      const draw = () => { g.imageSmoothingQuality = 'high'; g.drawImage(im, x, y, w * 0.8, w * 0.8, 0, 0, 480, 480); };
      draw();
      const rec = new MediaRecorder(c.captureStream(20), { mimeType: 'video/webm;codecs=vp8', videoBitsPerSecond: 2_500_000 });
      const bits = [];
      rec.ondataavailable = (e) => bits.push(e.data);
      rec.start();
      for (let i = 0; i < 30; i++) { draw(); await new Promise((r) => setTimeout(r, 50)); }
      await new Promise((r) => { rec.onstop = r; rec.stop(); });
      const u = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(new Blob(bits)); });
      vids[k] = { video: u, poster: url(c, 0.92) };
    }
    const l = Object.assign(document.createElement('canvas'), { width: 320, height: 320 }), g = l.getContext('2d');
    g.fillStyle = '#1f3a5f'; g.beginPath(); g.roundRect(0, 0, 320, 320, 64); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 20; g.lineCap = 'round'; g.beginPath(); g.moveTo(70, 210); g.lineTo(70, 130); g.lineTo(160, 78); g.lineTo(250, 130); g.lineTo(250, 210); g.stroke(); g.fillStyle = '#f2a33a'; g.beginPath(); g.roundRect(108, 172, 104, 62, 16); g.fill();
    return { out, vids, logo: l.toDataURL('image/png') };
  }, { src, cuts: CUTS });
  await page.close();
  GARAGE.logo = got.logo;
  const bytes = (u) => Buffer.from(u.split(',')[1], 'base64');
  return { photo: Object.fromEntries(Object.entries(got.out).map(([k, v]) => [k, { card: bytes(v.card), thumb: bytes(v.thumb) }])), video: Object.fromEntries(Object.entries(got.vids).map(([k, v]) => [k, { video: bytes(v.video), poster: bytes(v.poster) }])) };
}

/* the invented garage of the other areas (cap-more-seed.cjs) */
const GARAGE = { name: 'MY GARAGE LLC', nameAr: 'ماي كراج ش.ذ.م.م', address: 'Al Quoz Industrial Area 3, Dubai, U.A.E.', phone: '+971505550100', maps: 'https://maps.google.com/?q=Al+Quoz' };
const RU = {
  'You asked for': '', pads: 'Новые колодки: машина тормозит уверенно и без скрипа.', disc: 'Старые диски были ниже допустимой толщины.', oil: 'Свежее масло бережёт мотор в жару.', arm: 'Старый сайлентблок стучал на кочках.',
  sum: 'Меняем передние колодки и диски, масло с фильтром. Нижний рычаг слева — ждём ваш ответ.', old: 'Обслужили кондиционер и проверили тормоза.', complaint: 'Скрип спереди при торможении, замена масла',
};
/** The page at a stage. */
function make(state, lang = 'en') {
  const ru = lang === 'ru';
  const say = (en, k) => (ru ? RU[k] : en);
  const photo = (id, pic, visit, d, t, more = {}) => ({ id: `${id}~${pic}`, kind: 'photo', at: day(d, t), visit, ...more });
  const circle = (id, pic, visit, d, t, title, secs) => ({ id: `${id}~${pic}`, kind: 'video', round: true, poster: true, secs, at: day(d, t), visit, title });
  const media = [
    { id: 'cv~cover', kind: 'photo', at: day(-1, '09:10') },
    photo('a1', 'grille', 'now', -1, '09:12'), photo('a2', 'side', 'now', -1, '09:13'), photo('a3', 'roof', 'now', -1, '09:14'), photo('a4', 'step', 'now', -1, '09:15'),
    photo('l1', 'wheel', 'now', 0, '10:05', { caption: ru ? 'Передние тормоза, до и после' : 'Front brakes, before and after' }), photo('l2', 'fog', 'now', 0, '10:20'), photo('l3', 'lamp', 'now', 0, '10:40'),
    photo('m1', 'bumper', 'now', -1, '09:16', { caption: ru ? 'Царапина на переднем бампере' : 'A scratch on the front bumper' }), photo('m2', 'door', 'now', -1, '09:17'),
    photo('n1', 'wheel', 'now', 0, '09:40', { note: true }), photo('n2', 'glass', 'now', 0, '09:42', { note: true }), photo('n3', 'wheel2', 'now', 0, '10:15', { note: true }), photo('n4', 'fog', 'now', 0, '10:50', { note: true }), photo('n5', 'mirror', 'now', 0, '11:05', { note: true }), photo('n6', 'lamp', 'now', 0, '11:20', { note: true }),
    circle('c1', 'wheel', 'now', 0, '09:35', 'FRONT BRAKE PADS', 14), circle('c2', 'fog', 'now', 0, '10:30', ru ? 'Старые диски' : 'Old discs, worn thin', 22), circle('c3', 'step', 'now', 0, '11:10', 'ENGINE OIL 5W-30', 9),
    circle('c4', 'lamp', 'old', -140, '12:00', 'AC GAS REFILL', 12), photo('o1', 'glass', 'old', -140, '12:20'), photo('o2', 'side', 'old', -140, '12:30'),
  ];
  const has = { booked: 0, in: 1, wait: 2, parts: 3, work: 4, ready: 5, done: 6 }[state];
  const ls = (done) => (has >= 5 ? 'done' : has < 3 ? 'offered' : done ? 'done' : 'work');
  const lines = [
    { n: 1, name: 'FRONT BRAKE PADS', detail: 'GENUINE', kind: 'part', state: ls(true), text: say('New pads: the car stops surely and without the squeal.', 'pads'), media: has >= 4 ? ['l1~wheel', 'l2~fog', 'l3~lamp'] : ['l1~wheel'] },
    { n: 2, name: 'FRONT BRAKE DISCS', detail: 'OEM', kind: 'part', state: ls(true), qty: 2, text: say('The old discs were thinner than they may be.', 'disc'), media: has >= 4 ? ['l2~fog'] : [] },
    { n: 3, name: 'ENGINE OIL 5W-30', detail: 'GENUINE', kind: 'part', state: ls(false), qty: 7, text: say('Fresh oil looks after the engine in the heat.', 'oil'), media: [] },
    { n: 4, name: 'WHEEL ALIGNMENT', kind: 'work', state: ls(false), media: [] },
  ];
  const events = [
    { at: day(-1, '09:05'), kind: 'in' }, { at: day(-1, '09:18'), kind: 'photos', n: 8 }, { at: day(-1, '09:20'), kind: 'marks', n: 2 }, { at: day(-1, '10:30'), kind: 'check' },
    ...(has >= 2 ? [{ at: day(-1, '12:10'), kind: 'quote' }] : []), ...(has >= 3 ? [{ at: day(-1, '13:25'), kind: 'agreed', n: 4 }, { at: day(-1, '13:40'), kind: 'partsOrdered', n: 3 }] : []),
    ...(has >= 4 ? [{ at: day(0, '08:50'), kind: 'partsIn', n: 3 }, { at: day(0, '09:15'), kind: 'work' }, { at: day(0, '10:35'), kind: 'done', name: 'FRONT BRAKE PADS' }, { at: day(0, '11:10'), kind: 'circle' }] : []),
    ...(has >= 5 ? [{ at: day(0, '14:30'), kind: 'qc' }, { at: day(0, '15:10'), kind: 'ready' }] : []), ...(has >= 6 ? [{ at: day(0, '17:40'), kind: 'out' }] : []),
  ];
  const q1 = { id: 'q1', n: 1, at: day(-1, '13:25'), lines: [{ name: 'FRONT BRAKE PADS', detail: 'GENUINE', qty: 1, gross: 47_250 }, { name: 'FRONT BRAKE DISCS', detail: 'OEM', qty: 2, gross: 88_200 }, { name: 'ENGINE OIL 5W-30', detail: 'GENUINE', qty: 7, gross: 33_075 }], vat: 8_025, total: 168_525, file: 'q1' };
  const q2 = { id: 'q2', n: 2, at: day(0, '09:05'), lines: [...q1.lines.slice(0, 1), { name: 'FRONT BRAKE DISCS', detail: 'OEM', qty: 2, gross: 79_800 }, q1.lines[2], { name: 'WHEEL ALIGNMENT', qty: 1, gross: 12_600 }], added: ['WHEEL ALIGNMENT'], repriced: ['FRONT BRAKE DISCS'], before: 172_725, discount: 9_450, vat: 7_775, total: 163_275, file: 'q2' };
  const now = {
    id: 'now', number: 352, at: state === 'booked' ? day(2, '10:00') : day(-1, '09:05'), km: state === 'booked' ? undefined : 84_520, state,
    ...(has >= 6 ? { until: day(0, '17:40') } : {}),
    complaint: say('Squeal from the front when braking, engine oil', 'complaint'),
    ...(has >= 2 ? { summary: has >= 5 ? (ru ? 'Заменили передние колодки и диски, масло; сделали развал.' : 'New front brake pads and discs, fresh engine oil, the wheels aligned.') : say('We are fitting new front pads and discs and changing the oil. The left lower arm is worn too: it is in our recommendations.', 'sum') } : {}),
    lines: has >= 2 ? lines : [],
    media: has ? ['a1~grille', 'a2~side', 'a3~roof', 'a4~step'] : [],
    marks: has ? [
      { id: 'mk1', n: 1, view: 'front', x: 0.32, y: 0.62, type: 'scratch', partWords: ru ? 'Передний бампер' : 'Front bumper', typeWords: ru ? 'Царапина' : 'Scratch', media: ['m1~bumper'] },
      { id: 'mk2', n: 2, view: 'left', x: 0.45, y: 0.5, type: 'dent', partWords: ru ? 'Левая передняя дверь' : 'Front left door', typeWords: ru ? 'Вмятина' : 'Dent', media: ['m2~door'] },
    ] : [],
    events: has ? events : [],
    ...(has >= 5 ? { checks: ru ? ['Утечек нет', 'Уровни проверены', 'Помыта'] : ['No leaks', 'Fluids checked', 'Washed'], testKm: 5 } : {}),
    ...(has >= 3 ? { team: [{ name: 'Rashid', role: ru ? 'Механик' : 'Mechanic' }, { name: 'Bilal', role: ru ? 'Автоэлектрик' : 'Auto electrician' }] } : {}),
    ...(has >= 3 ? { quotes: has >= 4 ? [q1, q2] : [q1], paid: has >= 6 ? 163_275 : 50_000, ...(has >= 6 ? {} : { left: (has >= 4 ? 163_275 : 168_525) - 50_000 }) } : {}),
    ...(has >= 2 ? { advice: [{ name: 'LOWER ARM LEFT', detail: 'OEM', gross: 57_750 }, { name: 'CABIN FILTER' }] } : {}),
  };
  const old = {
    id: 'old', number: 296, at: day(-141, '09:30'), until: day(-140, '16:00'), km: 76_310, state: 'done', complaint: ru ? 'Слабо холодит кондиционер' : 'AC is not cold enough', summary: say('We serviced the air conditioner and checked the brakes.', 'old'),
    lines: [{ n: 1, name: 'AC GAS REFILL', kind: 'work', state: 'done', media: ['o1~glass'] }, { n: 2, name: 'CABIN FILTER', kind: 'part', state: 'done', media: [] }], media: ['o2~side'], marks: [],
    events: [{ at: day(-141, '09:30'), kind: 'in' }, { at: day(-140, '15:00'), kind: 'qc' }, { at: day(-140, '16:00'), kind: 'out' }], checks: ['No leaks'],
  };
  const first = { id: 'first', number: 251, at: day(-330, '10:00'), until: day(-330, '17:00'), km: 68_900, state: 'done', lines: [{ n: 1, name: 'ENGINE OIL SERVICE', kind: 'work', state: 'done', media: [] }], media: [], marks: [], events: [] };
  const shown = media.filter((m) => m.visit !== 'now' || (state === 'booked' ? false : has >= 4 || !/^(n|c)\d/.test(m.id) || (has >= 2 && /^(n1|n2|c1)~/.test(m.id))));
  return {
    v: 2, lang, made: ago(2), garage: GARAGE, customer: { name: ru ? 'Омар Халид' : 'Omar Khalid' },
    car: { title: 'Nissan Patrol', make: 'Nissan', model: 'Patrol', year: 2019, plate: { emirate: 'DXB', code: 'F', number: '48213' }, plateText: 'Dubai F 48213', vin: 'JN8AY2NY5K9000352', color: ru ? 'Белый' : 'White', shape: 'suv', km: 84_520, cover: 'cv~cover' },
    media: shown, visits: [now, old, first],
    next: [{ name: ru ? 'Кондиционер' : 'AC service', at: day(9), state: 'soon', lastAt: day(-140) }, { name: ru ? 'Масло и фильтр' : 'Engine oil & filter', at: day(175), state: 'ok', ...(has >= 5 ? { lastAt: day(0) } : { lastAt: day(-330) }) }, { name: ru ? 'Тормозная жидкость' : 'Brake fluid', at: day(240), state: 'ok' }],
    brief: '',
  };
}

module.exports = async (_part, names) => {
  const b = await launch();
  const pics = await pictures(b);
  let away = false;
  const pages = {};
  const id = (s, lang = 'en') => { const k = `${s}${lang}`.padEnd(10, 'x').slice(0, 10); pages[k] ??= make(s, lang); return k; };
  const srv = http.createServer((q, r) => {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
    const p = decodeURIComponent(q.url.split('?')[0]);
    if (p.startsWith('/g/')) {
      if (away && !p.includes('/f/')) return q.socket.destroy(); // the pictures: the phone keeps them (immutable)
      if (q.method === 'OPTIONS') return r.writeHead(204, cors).end();
      const [, , , , cid, what, file, variant] = p.split('/');
      const json = (s, x) => r.writeHead(s, { ...cors, 'Content-Type': 'application/json' }).end(JSON.stringify(x));
      if (cid === 'Offxxxxxxx') return json(410, { ok: false, off: true, garage: { name: GARAGE.name, phone: GARAGE.phone } });
      if (!pages[cid]) return json(404, {});
      if (!what) return json(200, pages[cid]);
      if (what === 'rate') return json(200, { ok: true });
      if (what === 'ask') return setTimeout(() => json(200, { ok: true, a: 'Your Patrol is in work now. The new front brake pads and discs are already on; the engine oil and the wheel alignment are next. We expect it to be ready this evening and will write to you.' }), 250);
      if (what === 'f') {
        const [k, pic] = file.split('~');
        const v = /^c\d/.test(k) ? pics.video[pic] : undefined;
        if (v) return variant === 'blob' ? r.writeHead(200, { ...cors, 'Content-Type': 'video/webm', 'Content-Length': v.video.length }).end(v.video) : r.writeHead(200, { ...cors, 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable' }).end(v.poster);
        const ph = pics.photo[pic];
        return ph ? r.writeHead(200, { ...cors, 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable' }).end(ph[variant === 'thumb' ? 'thumb' : 'card']) : r.writeHead(404, cors).end();
      }
      return json(404, {});
    }
    const f = path.join(SITE, p === '/' ? 'index.html' : p);
    if (!fs.existsSync(f)) return r.writeHead(404).end();
    r.writeHead(200, { 'Content-Type': TYPES[path.extname(f).slice(1)] ?? 'application/octet-stream' }).end(fs.readFileSync(f));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://localhost:${srv.address().port}`;
  const url = (cid) => `${base}/?server=${encodeURIComponent(`${base}/g`)}#Gr4ge7${cid}`;

  const open = async (cid, { w = 390, h = 844, where = 'phone' } = {}) => {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, locale: 'en-GB', hasTouch: where === 'phone', isMobile: where === 'phone', colorScheme: 'light', reducedMotion: 'reduce', timezoneId: 'Asia/Dubai' });
    await ctx.route((u) => !/^(localhost|127\.0\.0\.1)$/.test(u.hostname) && /^https?:/.test(u.protocol), (r) => r.abort());
    ctx.setDefaultTimeout(9000);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
    await page.goto(url(cid));
    const t = taker(page, where);
    return {
      ctx, page, wait: (ms) => page.waitForTimeout(ms),
      ready: async () => { await page.locator('.cp-head h1').waitFor(); await page.locator('.cp-foot').waitFor(); await page.waitForTimeout(700); },
      /** Only these parts of the page under its bar of links (it sticks to the top): the page scrolled there. */
      only: (sels) => page.addStyleTag({ content: `.cp-brand,.cp-head,.cp-stale,${['section', '.cp-foot'].map((x) => `.cp>${x}${sels.map((s) => `:not(${s})`).join('')}`).join(',')}{display:none!important}` }).then(async (x) => { await page.evaluate(() => scrollTo(0, 0)); return () => x.evaluate((n) => n.remove()); }),
      onLink: (to) => page.evaluate((to) => { document.querySelectorAll('.cp-nav [data-on]').forEach((x) => x.removeAttribute('data-on')); document.querySelector(`.cp-nav [data-to="${to}"]`)?.setAttribute('data-on', ''); }, to),
      snap: async (name, title, { group, code = 'src/client/main.ts', links = [], fit = false, max = 2600, h: hh = 0, ...o } = {}) => {
        if (names.length && !names.includes(name)) return;
        const size = page.viewportSize();
        let H = hh;
        if (fit) {
          for (let i = 0; i < 2; i++) { H = Math.min(max, Math.max(size.height, await page.evaluate(() => document.documentElement.scrollHeight))); await page.setViewportSize({ width: size.width, height: H }); await page.waitForTimeout(500); H = Math.min(max, await page.evaluate(() => { const f = [...document.querySelectorAll('.cp > *')].filter((x) => x.getClientRects().length).pop(); const m = document.querySelector('main'); return Math.ceil(f.getBoundingClientRect().bottom + scrollY + parseFloat(getComputedStyle(m).paddingBottom)); })); H = Math.max(H, size.height); }
          await page.evaluate(() => Promise.all([...document.images].map((i) => { i.loading = 'eager'; return i.decode().catch(() => 0); })));
          await page.waitForTimeout(400);
          await page.setViewportSize(size);
          if (H === size.height) H = 0;
        }
        if (!(await page.evaluate(() => !!window.__mgFlip))) await mediaTheme(page); else await page.evaluate(() => window.__mgFlip('light'));
        await nbsp(page);
        await t.snap(name, { title, group, code, links, h: H, ...o });
      },
    };
  };
  const step = async (name, f) => { if (names.length && !names.some((n) => name.split(' ').includes(n))) return; try { await f(); } catch (e) { console.log(`FAIL ${name}: ${e.message.split('\n').slice(0, 3).join(' ')}`); } };
  const LINKS = [['.cp-hero-slide', 'client-photo'], ['.cp-reel', 'client-circle'], ['.cp-grid .cp-th', 'client-photo'], ['.cp-line .cp-th', 'client-photo'], ['.cp-mark', 'client-photo'], ['.cp-nav [data-to="quotes"]', 'client-quotes'], ['.cp-nav [data-to="advice"]', 'client-quotes'], ['.cp-nav [data-to="photos"]', 'client-videos'], ['.cp-nav [data-to="circles"]', 'client-videos'], ['.cp-nav [data-to="ask"]', 'client-ask'], ['.cp-nav [data-to="now"]', 'client-work'], ['.cp-bar-ask', 'client-ask'], ['.cp-ask-open', 'client-ask'], ['.cp-ask-card .cp-chip', 'client-ask-answer'], ['.cp-q-pdf', 'doc-quotation']];

  const S = 'Машина в мастерской';
  await step('client-work client-videos client-end client-quotes client-photo client-circle client-ask client-ask-answer', async () => {
    const p = await open(id('work'));
    await p.ready();
    await p.onLink('now');
    let undo = await p.page.addStyleTag({ content: '.cp>#circles,.cp>#photos,.cp>#quotes,.cp>#advice,.cp>#next,.cp>#ask,.cp>#rate,.cp>.cp-foot{display:none!important}' });
    await p.snap('client-work', 'В работе', { group: S, links: LINKS, fit: true, max: 2800 });
    await undo.evaluate((n) => n.remove());
    let back = await p.only(['#circles', '#photos']);
    await p.onLink('circles');
    await p.snap('client-videos', 'Видео и фото ремонта', { group: S, code: 'src/client/circles.ts, src/client/main.ts', links: LINKS, fit: true });
    await back();
    back = await p.only(['#quotes', '#advice']);
    await p.onLink('quotes');
    await p.snap('client-quotes', 'Сметы и рекомендации', { group: S, links: LINKS, fit: true });
    await back();
    back = await p.only(['#next', '#ask', '.cp-foot']);
    await p.onLink('ask');
    await p.snap('client-end', 'Следующий сервис, вопрос, подвал', { group: S, code: 'src/client/trust.ts, src/client/chat.ts, src/client/main.ts', links: LINKS, fit: true });
    await back();
    await p.page.evaluate(() => scrollTo(0, 0));
    await p.page.locator('.cp-hero-slide').first().click();
    await p.page.locator('.cv-slide img').first().waitFor();
    await p.wait(700);
    await p.snap('client-photo', 'Фото во весь экран', { group: 'Открыто со страницы', code: 'src/client/viewer.ts', links: [['.cv-close', 'client-work']] });
    await p.page.goBack();
    await p.wait(300);
    await p.page.locator('.cp-reel').first().evaluate((x) => { scrollTo(0, 0); x.click(); });
    await p.page.locator('.rp[data-state="playing"]').waitFor();
    await p.wait(500);
    await p.page.evaluate(() => { const v = document.querySelector('.rp-video'); v.pause(); Object.defineProperty(v, 'duration', { get: () => 14 }); Object.defineProperty(v, 'currentTime', { get: () => 9 }); });
    await p.wait(300);
    await p.page.evaluate(() => document.querySelector('.rp').setAttribute('data-state', 'playing'));
    await p.wait(300);
    await p.snap('client-circle', 'Кружочек', { group: 'Открыто со страницы', code: 'src/client/circles.ts', links: [['.rp-close', 'client-videos']] });
    await p.page.goBack();
    await p.wait(300);
    await p.page.evaluate(() => scrollTo(0, 0));
    await p.page.locator('.cp-bar-ask').click();
    await p.page.locator('.cs-panel').waitFor();
    await p.wait(500);
    await p.page.evaluate(() => { document.activeElement?.blur(); const f = document.querySelector('.cs-field'); f.style.height = `${f.offsetHeight}px`; });
    await p.snap('client-ask', 'Помощник мастерской', { group: 'Открыто со страницы', code: 'src/client/chat.ts', links: [['.cs-close', 'client-work'], ['.cs-chips .cp-chip', 'client-ask-answer']] });
    await p.page.locator('.cs-chips .cp-chip').first().click();
    await p.page.waitForFunction(() => /write to you/.test(document.querySelector('.cs-log')?.textContent ?? ''));
    await p.wait(400);
    await p.page.evaluate(() => document.activeElement?.blur());
    await p.snap('client-ask-answer', 'Ответ помощника', { group: 'Открыто со страницы', code: 'src/client/chat.ts', links: [['.cs-close', 'client-work']] });
    await p.ctx.close();
  });
  for (const [st, title] of [['booked', 'Записан'], ['wait', 'Ждём решения клиента'], ['ready', 'Готова']])
    await step(`client-${st}`, async () => {
      const p = await open(id(st));
      await p.ready();
      const hide = await p.page.addStyleTag({ content: st === 'booked' ? '.none{}' : `.cp>#circles,.cp>#photos,.cp>#next,.cp>#ask,.cp>.cp-foot${st === 'wait' ? '' : ',.cp>#advice'}{display:none!important}` });
      void hide;
      await p.onLink('now');
      await p.snap(`client-${st}`, title, { group: S, links: LINKS, fit: true, max: 3600 });
      await p.ctx.close();
    });
  await step('client-done client-rate client-rated', async () => {
    const p = await open(id('done'));
    await p.ready();
    const hide = await p.page.addStyleTag({ content: '.cp>#circles,.cp>#photos,.cp>#advice,.cp>#quotes{display:none!important}' });
    await p.page.evaluate(() => document.querySelectorAll('.cp-nav [data-on]').forEach((x) => x.removeAttribute('data-on')));
    await p.snap('client-done', 'Выдана: всё готово', { group: 'После выдачи', links: LINKS, fit: true, max: 2800 });
    await hide.evaluate((n) => n.remove());
    const back = await p.only(['#rate', '.cp-foot']);
    await p.page.locator('#rate .cp-star').nth(4).click();
    await p.page.locator('#rate .cp-rate-text').fill('Fast and clean, thank you');
    await p.wait(700);
    await p.page.evaluate(() => { document.activeElement?.blur(); document.querySelectorAll('[data-pop]').forEach((x) => x.removeAttribute('data-pop')); });
    await p.snap('client-rate', 'Оценка работы', { group: 'После выдачи', code: 'src/client/trust.ts', links: [['#rate .cp-btn-ink', 'client-rated']] });
    await p.page.locator('#rate button.cp-btn-ink').click();
    await p.page.locator('#rate .cp-stars[data-done]').waitFor();
    await p.wait(400);
    await p.snap('client-rated', 'Спасибо за оценку', { group: 'После выдачи', code: 'src/client/trust.ts' });
    await back();
    await p.ctx.close();
  });
  await step('client-work-ru', async () => {
    const p = await open(id('work', 'ru'));
    await p.ready();
    await p.onLink('now');
    await p.page.addStyleTag({ content: '.cp>#circles,.cp>#photos,.cp>#quotes,.cp>#advice,.cp>#next,.cp>#ask,.cp>#rate,.cp>.cp-foot{display:none!important}' });
    await p.snap('client-work-ru', 'В работе, по-русски', { group: S, links: LINKS, fit: true, max: 2800 });
    await p.ctx.close();
  });
  for (const [name, title, cid] of [['client-off', 'Ссылка выключена', 'Offxxxxxxx'], ['client-broken', 'Ссылка неполная', '']])
    await step(name, async () => {
      const p = await open(cid);
      await p.page.locator('.cp-note h1').waitFor();
      await p.wait(300);
      await p.snap(name, title, { group: 'Ссылка не открылась' });
      await p.ctx.close();
    });
  await step('client-saved client-away', async () => {
    const p = await open(id('work'));
    await p.ready();
    away = true;
    await p.page.reload();
    await p.page.locator('.cp-stale').waitFor({ timeout: 40_000 });
    await p.wait(900);
    await p.snap('client-saved', 'Нет связи: страница как была', { group: 'Ссылка не открылась', links: LINKS });
    await p.ctx.close();
    const q = await open(id('ready'));
    await q.page.locator('.cp-note h1').waitFor({ timeout: 40_000 });
    await q.wait(300);
    await q.snap('client-away', 'Мастерская не отвечает', { group: 'Ссылка не открылась' });
    await q.ctx.close();
    away = false;
  });
  await step('client-wide', async () => {
    const p = await open(id('work'), { w: 1440, h: 900, where: 'desk' });
    await p.ready();
    await p.page.mouse.move(2, 2);
    await p.onLink('now');
    await p.snap('client-wide', 'На компьютере', { group: 'На компьютере', links: LINKS, fit: true, max: 7000 });
    await p.page.locator('.cp-bar-ask').click().catch(() => p.page.locator('.cp-ask-open').click());
    await p.page.locator('.cs-panel').waitFor();
    await p.wait(500);
    await p.page.locator('.cs-chips .cp-chip').first().click();
    await p.page.waitForFunction(() => /write to you/.test(document.querySelector('.cs-log')?.textContent ?? ''));
    await p.page.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0); });
    await p.page.mouse.move(2, 2);
    await p.wait(400);
    await p.snap('client-wide-ask', 'Помощник на компьютере', { group: 'На компьютере', code: 'src/client/chat.ts', links: [['.cs-close', 'client-wide']] });
    await p.ctx.close();
  });
  await b.close();
  srv.close();
  srv.closeAllConnections();
  process.exit(0);
};
