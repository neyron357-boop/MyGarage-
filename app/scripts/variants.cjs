const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
/*
 * «10 вариантов» (v1.144): the owner picked a place with the pencil and explained nothing — ten options of it, shot in the app itself on
 * the demo data, in one PDF made for a phone (a place on the PC, `screen` from 700 px — pages lying wide, the pictures large): the first page — as it is now and all ten small; the second — what was found (his taps, what is illogical, what can go); then a page an option.
 *
 *   npm run variants -- ../docs/design/variants/<spec>.cjs [more specs]     (the dev server on 5173, or BASE_URL)
 *   ONLY=3,7 — these options alone, while drawing them; the pictures — test-results/variants/<spec>/, the PDF beside them.
 *
 * A spec: how to write one and what makes ten good options — .claude/skills/variants/SKILL.md. The app's code is not touched: an option is
 * CSS and a change of the page (`dom`), put into the running app.
 */
const BASE = (process.env.BASE_URL || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = path.join(__dirname, '..', 'test-results', 'variants');
const ONLY = (process.env.ONLY || '').split(',').map(Number).filter(Boolean);
const KINDS = { place: 'Место', look: 'Вид', act: 'Поведение' };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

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

/** What is wrong with a spec, before anything is drawn. */
function faults(spec) {
  const out = [];
  if (!spec.title || !spec.route || !spec.el || !Array.isArray(spec.variants)) return ['title, route, el, variants are needed'];
  if (spec.variants.length !== 10) out.push(`ten options, not ${spec.variants.length}`);
  for (const k of Object.keys(KINDS)) if (spec.variants.filter((v) => v.kind === k).length < 2) out.push(`at least two options of «${KINDS[k]}»`);
  if (spec.variants.filter((v) => v.pick).length !== 1) out.push('one option — and only one — is the advised (pick)');
  // The owner, 31/12: «чтобы исследовал логику… если есть какая-то нелогичность, всё это должно быть в PDF… логичнее и минималистичнее… историю моих взаимодействий».
  const st = spec.study;
  if (!st || !Array.isArray(st.logic) || !Array.isArray(st.less) || !('taps' in st)) return [...out, 'study: { taps, logic: [{ bad, fix }], less: [...] } — taps null when there are none'];
  st.logic.forEach((x, i) => {
    if (!x.bad || !x.fix) out.push(`finding ${i + 1}: bad and fix`);
    if (!spec.variants.some((v) => v.fixes?.includes(i + 1))) out.push(`finding ${i + 1} is put right by no option (fixes)`);
  });
  spec.variants.forEach((v, i) => {
    if (!v.name || !v.what || !KINDS[v.kind]) out.push(`${i + 1}: name, what, kind`);
    // The owner, 31/12: «от себя добавляет новые идеи, функционал и улучшения… в каждом варианте, это должно присутствовать».
    if (!v.plus) out.push(`${i + 1}: plus — what new it can do; another look alone is not an option`);
    if (!v.css && !v.dom) out.push(`${i + 1}: changes nothing (css or dom)`);
    if (v.kind === 'act' && !v.steps?.length) out.push(`${i + 1}: behaviour is shown by steps — before and after the tap`);
    if ((v.steps?.length ?? 0) > 2) out.push(`${i + 1}: two steps at most`);
  });
  return out;
}

async function shoot(browser, spec, dir) {
  const [w, h] = spec.screen ?? [390, 844];
  const phone = w < 700;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: phone ? 2 : 1.5, isMobile: phone, hasTouch: phone, locale: 'ru-RU', colorScheme: spec.scheme ?? 'light' });
  await ctx.addInitScript((scheme) => {
    localStorage.setItem('mygarage.feedback', '0');
    localStorage.setItem('mygarage.scheme', scheme);
  }, spec.scheme ?? 'light');
  const errors = [];
  const first = await ctx.newPage();
  await first.goto(`${BASE}#/settings?tab=data`);
  await first.getByRole('button', { name: 'Загрузить демо-данные' }).click();
  await first.getByText('Демо-данные загружены').first().waitFor({ timeout: 60000 });
  if (spec.seed) await spec.seed(first);
  await first.close();

  /** The screen of the spec, still: an option is put on a page of its own, so nothing of the one before stays. */
  const open = async () => {
    const page = await ctx.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${BASE}#${spec.route}`);
    if (spec.open) await spec.open(page);
    await page.locator(spec.el).first().waitFor();
    await page.addStyleTag({ content: '.mantine-Notifications-root, .zam-says { display: none !important; }' });
    await page.waitForTimeout(spec.wait ?? 1800);
    return page;
  };
  const snap = async (page, name) => {
    await page.waitForTimeout(500);
    const file = path.join(dir, `${name}.jpg`);
    await page.screenshot({ path: file, type: 'jpeg', quality: 86 });
    return file;
  };

  const now = await open();
  const rect = await now.locator(spec.el).first().boundingBox();
  const base = await snap(now, 'now');
  await now.close();
  const one = async (v, i) => {
    if (ONLY.length && !ONLY.includes(i + 1)) return null;
    const page = await open();
    try {
      if (spec.tools) await page.evaluate(spec.tools);
      if (v.css) await page.addStyleTag({ content: v.css });
      if (v.dom) await page.evaluate(v.dom);
      const frames = [{ file: await snap(page, `${i + 1}`), say: v.say ?? '' }];
      for (const [k, step] of (v.steps ?? []).entries()) {
        await step.do(page);
        frames.push({ file: await snap(page, `${i + 1}-${k + 1}`), say: step.say, cut: step.cut });
      }
      // An option that changes nothing on the screen is an option that did not work.
      if (frames.every((f) => fs.readFileSync(f.file).equals(fs.readFileSync(base)))) throw new Error('the same as now');
      return { ...v, n: i + 1, frames };
    } catch (e) {
      throw new Error(`option ${i + 1} «${v.name}»: ${e.message}`);
    } finally {
      await page.close();
    }
  };
  // Three at a time: ten in about half a minute.
  const done = [];
  const queue = spec.variants.map((v, i) => [v, i]);
  await Promise.all([0, 1, 2].map(async () => { for (let x; (x = queue.shift()); ) done[x[1]] = await one(...x); }));
  await ctx.close();
  if (errors.length) throw new Error(`errors in the page: ${[...new Set(errors)].join(' · ')}`);
  return { w, h, rect, base, list: done.filter(Boolean) };
}

const data = (f) => `data:image/jpeg;base64,${fs.readFileSync(f).toString('base64')}`;

function html(spec, r) {
  const W = 450;
  const H = 974;
  const pic = (file, wide, cut) => {
    const k = wide / r.w;
    const high = cut ? Math.min(cut.h, r.h) : r.h;
    return `<div class="pic" style="width:${wide}px;height:${Math.round(high * k)}px"><img src="${data(file)}" style="width:${wide}px;margin-top:${-Math.round((cut?.y ?? 0) * k)}px"></div>`;
  };
  const tag = (v) => `<span class="tag">${KINDS[v.kind]}</span>${v.pick ? '<span class="tag pick">Мой совет</span>' : ''}`;
  // A frame round what was picked, on «now».
  const nowW = r.w < 700 ? 136 : 414;
  const k = nowW / r.w;
  const box = r.rect ? `<i class="box" style="left:${r.rect.x * k - 2}px;top:${r.rect.y * k - 2}px;width:${r.rect.width * k + 4}px;height:${r.rect.height * k + 4}px"></i>` : '';
  const small = r.w < 700 ? 74 : 76;
  const cover = `<section>
    <h1>${spec.n ? `№${spec.n} · ` : ''}${esc(spec.title)}</h1><p class="sub">${esc(spec.page ?? '')}${spec.feel?.length ? ` · ${esc(spec.feel.join(', '))}` : ''}</p>
    <div class="now"><div style="position:relative">${pic(r.base, nowW)}${box}</div><div><b>Сейчас</b><p>${esc(spec.now ?? '')}</p></div></div>
    <div class="grid">${r.list.map((v) => `<div>${pic((v.frames.at(-1)).file, small, spec.cut)}<b class="n${v.pick ? ' on' : ''}">${v.n}</b><span>${esc(v.name)}</span></div>`).join('')}</div>
    <p class="foot">Ответ — номером: «4» · «4 и 7» · «ещё»</p></section>`;
  const st = spec.study;
  const max = Math.max(1, ...(st.taps?.items ?? []).map((x) => x.n));
  const study = `<section class="study"><h1>Что я нашёл</h1>
    <h3>Как часто вы это нажимаете</h3>${
      st.taps
        ? `<p class="sub">${esc(st.taps.since)}</p>${st.taps.items.map((x) => `<div class="bar"><span>${esc(x.what)}</span><i style="width:${Math.round((x.n / max) * 130)}px"></i><b>${x.n}</b></div>`).join('')}`
        : '<p>Касаний пока нет: счётчик только начал считать. Частоту не выдумываю.</p>'
    }
    <h3>Где нелогично</h3>${st.logic.length ? st.logic.map((x, i) => `<div class="find"><b>${i + 1}</b><p>${esc(x.bad)}<br><span>→ ${esc(x.fix)}</span></p></div>`).join('') : '<p>Нелогичного не нашёл.</p>'}
    <h3>Что можно убрать</h3>${st.less.length ? `<ul>${st.less.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p>Лишнего нет.</p>'}</section>`;
  const pages = r.list.map((v) => {
    const f = v.frames;
    const cut = v.cut ?? spec.cut;
    const top = `<header><b class="big${v.pick ? ' on' : ''}">${v.n}</b><div><h2>${esc(v.name)}</h2><div>${tag(v)}</div></div></header><p class="what">${esc(v.what)}</p><p class="plus"><b>＋ Новое:</b> ${esc(v.plus)}${v.fixes?.length ? ` <span>Исправляет: ${v.fixes.join(', ')}.</span>` : ''}</p>${v.against ? `<p class="against">Против прежнего решения: ${esc(v.against)}</p>` : ''}`;
    const room = H - 40 - (v.against ? 262 : 224);
    let body;
    if (f.length === 1) body = `<div class="mid">${pic(f[0].file, Math.min(414, Math.floor((room * r.w) / r.h)))}</div>`;
    else {
      // The steps one under another, cut to where it happens — as wide as the page lets them be.
      const each = Math.floor(room / f.length) - 30;
      const c = cut ?? { y: 0, h: Math.round((each * r.w) / 414) };
      const wide = Math.min(414, Math.floor((each * r.w) / Math.min(c.h, r.h)));
      body = f.map((x, i) => `<div class="step"><p>${i + 1}. ${esc(x.say || (i ? '' : 'Как стоит'))}</p>${pic(x.file, wide, c)}</div>`).join('');
    }
    return `<section>${top}${body}</section>`;
  });
  return `<!doctype html><meta charset="utf-8"><style>
    @page { size: ${W}px ${H}px; margin: 0 } * { box-sizing: border-box; margin: 0 }
    body { font: 400 15px/1.35 -apple-system, 'Segoe UI', Inter, 'Noto Sans', 'DejaVu Sans', Roboto, sans-serif; color: #1c1c1e; -webkit-print-color-adjust: exact }
    section { width: ${W}px; height: ${H}px; padding: 20px 18px; overflow: hidden; break-after: page; background: #fff } section:last-child { break-after: auto }
    h1 { font-size: 22px; line-height: 1.2 } h2 { font-size: 20px; line-height: 1.2 } .sub { color: #6e6e73; margin-top: 2px }
    .pic { overflow: hidden; border-radius: 12px; border: 1px solid #d8d8dc; flex-shrink: 0 } .pic img { display: block }
    .now { display: flex; gap: 14px; margin: 14px 0 16px } .now p { color: #48484a; margin-top: 4px } .box { position: absolute; border: 2px solid #d70015; border-radius: 5px }
    .grid { display: grid; grid-template-columns: repeat(5, 74px); justify-content: space-between; gap: 14px 0 } .grid > div { position: relative } .grid .pic { border-radius: 8px }
    .grid span { display: block; font-size: 11px; line-height: 1.2; margin-top: 5px } .n { position: absolute; left: -5px; top: -7px; width: 24px; height: 24px; border-radius: 12px; font-size: 13px; line-height: 24px }
    .n, .big { background: #1c1c1e; color: #fff; text-align: center } .on { background: #1e7b3a } .foot { margin-top: 18px; font-weight: 600; font-size: 16px }
    header { display: flex; gap: 12px; align-items: center } .big { width: 48px; height: 48px; border-radius: 24px; font-size: 24px; line-height: 48px; flex-shrink: 0 }
    .tag { display: inline-block; margin: 4px 6px 0 0; padding: 2px 9px; border-radius: 10px; background: #ededf0; font-size: 12px; font-weight: 600 } .pick { background: #e2f6e8; color: #1e7b3a }
    .what { margin: 10px 0 0; font-size: 16px; line-height: 1.32 } .plus { margin-top: 6px; padding: 7px 10px; border-radius: 10px; background: #f2f2f7; font-size: 15px; line-height: 1.3 } .against { margin-top: 5px; font-size: 13px; line-height: 1.3; color: #b25e00 } .mid { display: grid; justify-items: center; margin-top: 12px }
    .step { margin-top: 10px; display: grid; justify-items: center } .step p { justify-self: start; font-weight: 600; font-size: 14px; margin-bottom: 4px }
      .plus span { color: #1e7b3a; font-weight: 600 } h3 { font-size: 16px; margin: 20px 0 6px } .study p, .study li { font-size: 15px; line-height: 1.35 } .study ul { padding-left: 18px } .study li { margin-bottom: 5px }
    .find { display: flex; gap: 10px; margin-bottom: 11px } .find > b { width: 24px; height: 24px; border-radius: 12px; background: #1c1c1e; color: #fff; text-align: center; line-height: 24px; font-size: 13px; flex-shrink: 0 } .find span { color: #1e7b3a }
    .bar { display: flex; align-items: center; gap: 8px; margin-top: 6px; font-size: 15px } .bar span { width: 200px } .bar i { height: 12px; border-radius: 6px; background: #1c1c1e; min-width: 2px }
  </style>${cover}${study}${pages.join('')}`;
}

/** A place on the PC: wide pages, so its words are read — the option's text in a line over one large picture; steps side by side while they stay large, else a page each. */
function wideHtml(spec, r) {
  const [W, H, IN] = [1280, 800, 1232];
  const whole = { x: 0, y: 0, w: r.w, h: r.h };
  const cutOf = (v, f) => ({ ...whole, ...(f?.cut ?? v?.cut ?? spec.cut ?? {}) });
  const scale = (c, w, h) => Math.min(w / c.w, h / c.h, 1.6);
  const pic = (file, c, k, box = '') => `<div class="pic" style="width:${Math.round(c.w * k)}px;height:${Math.round(c.h * k)}px"><img src="${data(file)}" style="width:${r.w * k}px;margin:${-c.y * k}px 0 0 ${-c.x * k}px">${box}</div>`;
  const frame = (c, k) => (r.rect ? `<i class="box" style="left:${(r.rect.x - c.x) * k - 3}px;top:${(r.rect.y - c.y) * k - 3}px;width:${r.rect.width * k + 6}px;height:${r.rect.height * k + 6}px"></i>` : '');
  const tag = (v) => `<span class="tag">${KINDS[v.kind]}</span>${v.pick ? '<span class="tag pick">Мой совет</span>' : ''}`;
  const cell = (file, c, name, n, on, box) => `<div class="cell"><div class="cellpic">${pic(file, c, scale(c, 292, 164), box)}</div><p>${n ? `<b class="n${on ? ' on' : ''}">${n}</b>` : ''}<span>${esc(name)}</span></p></div>`;
  const c0 = cutOf();
  const whole1 = !r.rect || r.rect.width * r.rect.height > r.w * r.h * 0.5;
  const cover = `<section><h1>${spec.n ? `№${spec.n} · ` : ''}${esc(spec.title)}</h1><p class="sub">${esc(spec.page ?? '')}</p><div class="cells">${cell(r.base, c0, 'Сейчас', 0, false, whole1 ? '' : frame(c0, scale(c0, 292, 164)))}${r.list
    .map((v) => cell(v.frames.at(-1).file, cutOf(v, v.frames.at(-1)), v.name, v.n, v.pick))
    .join('')}<div class="cell say"><b>Ответ — номером</b><span>«4» · «4 и 7» · «ещё»</span></div></div></section>`;
  const st = spec.study;
  const max = Math.max(1, ...(st.taps?.items ?? []).map((x) => x.n));
  const study = `<section><h1>Что я нашёл</h1><div class="two"><div><h3>Где нелогично</h3>${st.logic.map((x, i) => `<div class="find"><b>${i + 1}</b><p>${esc(x.bad)}<br><span>→ ${esc(x.fix)}</span></p></div>`).join('') || '<p>Нелогичного не нашёл.</p>'}</div><div><h3>Что можно убрать</h3>${st.less.length ? `<ul>${st.less.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p>Лишнего нет.</p>'}<h3>Как часто вы это нажимаете</h3>${
    st.taps
      ? `<p class="sub">${esc(st.taps.since)}</p>${st.taps.items.map((x) => `<div class="bar"><span>${esc(x.what)}</span><i style="width:${Math.round((x.n / max) * 130)}px"></i><b>${x.n}</b></div>`).join('')}`
      : '<p>Касаний пока нет: счётчик только начал считать. Частоту не выдумываю.</p>'
  }${spec.now ? `<h3>Сейчас</h3><p>${esc(spec.now)}</p>` : ''}</div></div></section>`;
  const head = (v) => `<header><b class="big${v.pick ? ' on' : ''}">${v.n}</b><div><h2>${esc(v.name)}</h2><div>${tag(v)}</div></div><p class="what">${esc(v.what)}</p><p class="plus"><b>＋ Новое:</b> ${esc(v.plus)}${v.fixes?.length ? ` <span>Исправляет: ${v.fixes.join(', ')}.</span>` : ''}</p></header>${v.against ? `<p class="against">Против прежнего решения: ${esc(v.against)}</p>` : ''}`;
  const pages = r.list.flatMap((v) => {
    const room = H - 40 - (v.against ? 150 : 126) - (v.frames.length > 1 ? 26 : 0);
    const n = v.frames.length;
    const cuts = v.frames.map((f) => cutOf(v, f));
    const each = (IN - 16 * (n - 1)) / n;
    const step = (f, i, k) => `<div class="step">${n > 1 ? `<p>${i + 1}. ${esc(f.say || (i ? '' : 'Как стоит'))}</p>` : ''}${pic(f.file, cuts[i], k)}</div>`;
    const beside = Math.min(...cuts.map((c) => scale(c, each, room)));
    if (n === 1 || beside >= 0.6) return [`<section>${head(v)}<div class="steps">${v.frames.map((f, i) => step(f, i, n === 1 ? scale(cuts[0], IN, room) : beside)).join('')}</div></section>`];
    return v.frames.map((f, i) => `<section>${head(v)}<div class="steps">${step(f, i, scale(cuts[i], IN, room))}</div></section>`);
  });
  return `<!doctype html><meta charset="utf-8"><style>
    @page { size: ${W}px ${H}px; margin: 0 } * { box-sizing: border-box; margin: 0 }
    body { font: 400 16px/1.35 -apple-system, 'Segoe UI', Inter, 'Noto Sans', 'DejaVu Sans', Roboto, sans-serif; color: #1c1c1e; -webkit-print-color-adjust: exact }
    section { width: ${W}px; height: ${H}px; padding: 20px 24px; overflow: hidden; break-after: page; background: #fff } section:last-child { break-after: auto }
    h1 { font-size: 26px; line-height: 1.2 } h2 { font-size: 22px; line-height: 1.15 } h3 { font-size: 18px; margin: 16px 0 8px } .sub { color: #6e6e73; margin-top: 2px }
    .pic { position: relative; overflow: hidden; border-radius: 12px; border: 1px solid #d8d8dc; flex-shrink: 0 } .pic img { display: block } .box { position: absolute; border: 3px solid #d70015; border-radius: 8px }
    .cells { display: grid; grid-template-columns: repeat(4, 292px); justify-content: space-between; gap: 20px 0; margin-top: 18px } .cellpic { height: 166px; display: grid; place-items: center; background: #f2f2f7; border-radius: 12px } .cell p { display: flex; align-items: center; gap: 8px; margin-top: 8px; font-weight: 600 }
    .say { display: grid; align-content: center; justify-items: center; gap: 6px; height: 166px; border-radius: 12px; background: #f2f2f7; font-size: 18px } .n { width: 26px; height: 26px; border-radius: 13px; font-size: 14px; line-height: 26px } .n, .big { background: #1c1c1e; color: #fff; text-align: center; flex-shrink: 0 } .on { background: #1e7b3a }
    header { display: grid; grid-template-columns: 48px 210px 1fr 1fr; gap: 14px; align-items: start } .big { width: 48px; height: 48px; border-radius: 24px; font-size: 24px; line-height: 48px }
    .tag { display: inline-block; margin: 4px 6px 0 0; padding: 2px 9px; border-radius: 10px; background: #ededf0; font-size: 13px; font-weight: 600 } .pick { background: #e2f6e8; color: #1e7b3a }
    .what { line-height: 1.32 } .plus { padding: 7px 12px; border-radius: 10px; background: #f2f2f7; line-height: 1.32 } .plus span, .find span { color: #1e7b3a } .plus span { font-weight: 600 } .against { margin-top: 6px; font-size: 14px; color: #b25e00 }
    .steps { display: flex; justify-content: center; gap: 16px; margin-top: 14px } .step p { font-weight: 600; margin-bottom: 4px } .two { display: grid; grid-template-columns: 1.35fr 1fr; gap: 36px } .two p, .two li { line-height: 1.35 } .two ul { padding-left: 20px } .two li { margin-bottom: 6px }
    .find { display: flex; gap: 12px; margin-bottom: 11px } .find > b { width: 26px; height: 26px; border-radius: 13px; background: #1c1c1e; color: #fff; text-align: center; line-height: 26px; font-size: 14px; flex-shrink: 0 }
    .bar { display: flex; align-items: center; gap: 8px; margin-top: 5px } .bar span { width: 230px } .bar i { height: 12px; border-radius: 6px; background: #1c1c1e; min-width: 2px }
  </style>${cover}${study}${pages.join('')}`;
}

(async () => {
  const specs = process.argv.slice(2);
  if (!specs.length) throw new Error('npm run variants -- <spec.cjs>');
  const browser = await launch();
  try {
    for (const file of specs) {
      const spec = require(path.resolve(file));
      const bad = faults(spec);
      if (bad.length) throw new Error(`${path.basename(file)}: ${bad.join(' · ')}`);
      const name = path.basename(file, '.cjs');
      const dir = path.join(OUT, name);
      fs.mkdirSync(dir, { recursive: true });
      const r = await shoot(browser, spec, dir);
      const page = await browser.newPage();
      await page.setContent(r.w < 700 ? html(spec, r) : wideHtml(spec, r), { waitUntil: 'load' });
      // Words that do not fit are words nobody reads: said here, not found by the owner.
      const over = await page.evaluate(() => [...document.querySelectorAll('section')].flatMap((s, i) => (s.scrollHeight > s.clientHeight + 1 ? [i] : [])));
      if (over.length) console.warn(`! does not fit the page: ${over.map((i) => (i > 1 ? (r.w < 700 ? `option ${r.list[i - 2].n}` : `page ${i + 1}`) : i ? 'what was found' : 'the first page')).join(', ')}`);
      const pdf = path.join(dir, `${name}.pdf`);
      await page.pdf({ path: pdf, preferCSSPageSize: true, printBackground: true });
      await page.close();
      console.log(`${pdf} · ${r.list.length} · ${(fs.statSync(pdf).size / 1024 / 1024).toFixed(1)} MB`);
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
