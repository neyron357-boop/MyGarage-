const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');
/*
 * Adding lines and working a job's card on the phone (v1.65, the owner 09/12: «глубокая оптимизация… процесса добавления позиции
 * и управления карточкой заказа… всегда на высоком FPS»). The demo, its closed jobs copied into the past (a garage's history —
 * the suggestions, the labour price read it), and an open job of LINES draft parts; then, at a phone's speed (CPU ×4), each move
 * the manager makes on the job: «Добавить позицию» up with its field, typing, a suggestion tapped, a typed line by Enter, the
 * sheet down, a line's card, «+ Цена» typed and saved, the lines scrolled, picked, one dragged by its grip.
 * For each move, from a Chrome trace: the busiest task (what stands between the tap and its frame) and all the main thread's
 * work; from the page: the frames (the longest gap, those later than 50 ms), React's commits and the components rendered
 * (COUNT=1 — walks the tree at each commit, run apart from the timing), the database's transactions (read · write), and the
 * moments that matter (tap → the field focused, tap → the line on the job, tap → the price on its row).
 *   npm run build && node e2e/addline.cjs dist [otherDist]       LINES=16 HISTORY=300 SLOW=4 RUNS=1 COUNT=0
 * Two builds — each run alternates them (numbers move by 10–20 % from run to run); RUNS=3 — the median of three.
 */
const DIRS = process.argv.slice(2).filter(Boolean);
if (!DIRS.length) DIRS.push('dist');
const SLOW = Number(process.env.SLOW || 4);
const LINES = Number(process.env.LINES || 16);
const HISTORY = Number(process.env.HISTORY || 300);
const RUNS = Number(process.env.RUNS || 1);
const COUNT = process.env.COUNT === '1';
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
// PROFILE=1: a CPU profile of each move instead of the timing — its functions by own time (best on a build without minifying:
// npx vite build --outDir dist-prof --minify false). TOP=25.
const PROFILE = process.env.PROFILE === '1';
// PEEK=1: after each move — what has the focus and which floating parts (popover, dropdown) are on the page.
const PEEK = process.env.PEEK === '1';
// STYLE=1: the move's biggest style recalcs and layouts (elements, ms, what forced them).
const STYLE = process.env.STYLE === '1';
// MUT=1: what the move took off the page and put on it (the biggest subtrees).
const MUT = process.env.MUT === '1';
// TXLOG=1: the move's database transactions — stores and the app's functions that asked (best on dist-prof).
const TXLOG = process.env.TXLOG === '1' || process.env.TXSEQ === '1';
// TXSEQ=1: the same in order, each with its time from the move's tap, and React's commits (with the job's rows) among them.
const TXSEQ = process.env.TXSEQ === '1';
const TOP = Number(process.env.TOP || 25);

/** A CPU profile's functions: own time and total time (with what they call), in ms (as e2e/profile.cjs). */
function tally(profile) {
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
  const parent = new Map();
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const self = new Map();
  const total = new Map();
  // WHO=name: who calls that function — its callers' chains (four up), by time.
  const who = new Map();
  const dt = profile.timeDeltas;
  const name = (n) => `${n.callFrame.functionName || '(anon)'} ${path.basename(n.callFrame.url || '')}:${n.callFrame.lineNumber + 1}`;
  for (let i = 0; i < profile.samples.length; i++) {
    const ms = (dt[i + 1] ?? dt[i] ?? 0) / 1000;
    let id = profile.samples[i];
    const leaf = nodes.get(id);
    self.set(name(leaf), (self.get(name(leaf)) ?? 0) + ms);
    if (process.env.WHO && leaf.callFrame.functionName === process.env.WHO) {
      const chain = [];
      for (let up = parent.get(id); up !== undefined && chain.length < 5; up = parent.get(up)) chain.push(name(nodes.get(up)).replace(/ main-[w-]+.js/, ' '));
      const k = chain.join(' < ');
      who.set(k, (who.get(k) ?? 0) + ms);
    }
    const seen = new Set();
    while (id !== undefined) {
      const k = name(nodes.get(id));
      if (!seen.has(k)) {
        seen.add(k);
        total.set(k, (total.get(k) ?? 0) + ms);
      }
      id = parent.get(id);
    }
  }
  const top = (m) => [...m.entries()].filter(([k]) => !/^((root|program|idle|garbage collector))/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, TOP).map(([k, v]) => `${v.toFixed(1).padStart(8)}  ${k}`);
  if (who.size) console.log(['--- who calls ' + process.env.WHO, ...[...who].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => v.toFixed(1).padStart(8) + '  ' + k)].join(String.fromCharCode(10)));
  return { self: top(self), total: top(total) };
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.wasm': 'application/wasm', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
function serve(dir) {
  const root = path.resolve(dir);
  const server = http.createServer((rq, res) => {
    const url = decodeURIComponent((rq.url || '/').split('?')[0]);
    let file = path.join(root, url === '/' ? 'index.html' : url);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, base: `http://127.0.0.1:${server.address().port}/` })));
}

async function launch() {
  for (const channel of [process.env.E2E_BROWSER, 'chromium', 'chrome', 'msedge'].filter(Boolean)) {
    try {
      return await chromium.launch(channel === 'chromium' ? {} : { channel });
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

/** Before the app: counters of the database's transactions, React's commits (its devtools hook) and the frames. */
function probes(count) {
  window.__mg = { r: 0, w: 0, commits: 0, rendered: 0, frames: [], marks: {} };
  const tx = IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction = function (stores, mode, ...rest) {
    if (mode === 'readwrite') window.__mg.w++;
    else window.__mg.r++;
    if (window.__mg.on && window.__mg.txlog) {
      const SKIP = /^(Dexie|Transaction|Table|Collection|WhereClause|DexiePromise|_promise|tempTransaction|usePSD|newScope|execute|_trans|_read|_write|_idbstore|toArray|first|count|get|bulkGet|equals|anyOf|noneOf|where|each|_iterate|liveQuery|querier|exec|_|Promise|then|callListener|psd|physicalTick|endMicroTickScope|run|runner|step|fulfilled|rejected|nativeAwaitCompatibleWrap|enterScope|switchToZone|finalizePhysicalTick|Object|Array|Function|IDBDatabase|new|async|eval)/;
      const where = (new Error().stack || '')
        .split('\n')
        .slice(2)
        .map((l) => (/at (?:async )?([\w$.]+) /.exec(l) || [])[1])
        .filter((n) => n && !SKIP.test(n))
        .slice(0, 4)
        .join(' < ');
      const at = window.__mg.seq ? String(Math.round(performance.now() - (window.__mg.marks.down ?? performance.now()))).padStart(5) + ' ms  ' : '';
      window.__mg.txlog.push(at + (Array.isArray(stores) ? stores.join(',') : stores) + (mode === 'readwrite' ? ' W' : '') + '  ' + where);
    }
    const made = tx.call(this, stores, mode, ...rest);
    if (window.__mg.on && window.__mg.seq && window.__mg.txlog) {
      const t0 = performance.now();
      const label = (Array.isArray(stores) ? stores.join(',') : stores) + (mode === 'readwrite' ? ' W' : '');
      made.addEventListener('complete', () => { const d = performance.now() - t0; if (d > 40) window.__mg.txlog.push(String(Math.round(performance.now() - (window.__mg.marks.down ?? performance.now()))).padStart(5) + ' ms  ✓ ' + label + ' took ' + Math.round(d) + ' ms'); });
    }
    return made;
  };
  // React's components that rendered in a commit, as its devtools count them: a subtree whose children are the ones it had
  // bailed out (not walked); a function or class component with «performed work» rendered.
  const COMPONENT = new Set([0, 1, 11, 15]);
  const walk = (next, prev) => {
    let n = 0;
    if (COMPONENT.has(next.tag) && (!prev || next.flags & 1)) n++;
    if (prev && next.child === prev.child) return n;
    for (let c = next.child; c; c = c.sibling) n += walk(c, c.alternate);
    return n;
  };
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    renderers: new Map(),
    inject() {
      return 1;
    },
    onCommitFiberRoot(_id, root) {
      window.__mg.commits++;
      if (window.__mg.on && window.__mg.seq && window.__mg.txlog)
        window.__mg.txlog.push(String(Math.round(performance.now() - (window.__mg.marks.down ?? performance.now()))).padStart(5) + ' ms  — commit, rows ' + document.querySelectorAll('.screen[data-role="top"] .job-lines > .list-row').length + ', + Цена ' + document.querySelectorAll('.screen[data-role="top"] .job-lines .price-add').length + (document.querySelector('[role="dialog"]') ? ', sheet' : ''));
      if (count) window.__mg.rendered += walk(root.current, root.current.alternate);
    },
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    checkDCE() {},
  };
  // The frames: every animation frame's time while a move is measured.
  const tick = (t) => {
    if (window.__mg.on) window.__mg.frames.push(t);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  // The first tap of a move (its pointer going down) — the moments are counted from it.
  addEventListener('pointerdown', (e) => window.__mg.on && window.__mg.marks.down === undefined && (window.__mg.marks.down = e.timeStamp), true);
  addEventListener('keydown', (e) => window.__mg.on && window.__mg.marks.down === undefined && (window.__mg.marks.down = e.timeStamp), true);
}

/** The demo's closed jobs copied `n` times into the past (as e2e/moves.cjs HISTORY). */
function grow(page, n) {
  return page.evaluate(async (n) => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('mygarage');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const all = (store) => new Promise((res, rej) => {
      const r = db.transaction(store).objectStore(store).getAll();
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const [orders, items, invoices, events] = await Promise.all(['orders', 'items', 'invoices', 'events'].map(all));
    const done = orders.filter((o) => o.stage === 'closed');
    const id = () => Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    const put = { orders: [], items: [], invoices: [], events: [] };
    for (let k = 0; k < n && done.length; k++) {
      const src = done[k % done.length];
      const oid = id();
      const back = (iso) => (iso ? new Date(new Date(iso).getTime() - (k + 1) * 6 * 3600e3).toISOString() : iso);
      put.orders.push({ ...src, id: oid, number: 100000 + k, createdAt: back(src.createdAt), arrivedAt: back(src.arrivedAt), closedAt: back(src.closedAt), stageChangedAt: back(src.stageChangedAt), archivedAt: undefined });
      for (const it of items.filter((i) => i.orderId === src.id)) put.items.push({ ...it, id: id(), orderId: oid, createdAt: back(it.createdAt) });
      for (const inv of invoices.filter((x) => x.orderId === src.id)) put.invoices.push({ ...inv, id: id(), orderId: oid, number: `H-${k}`, issuedAt: back(inv.issuedAt) });
      for (const e of events.filter((x) => x.orderId === src.id)) put.events.push({ ...e, id: id(), orderId: oid, at: back(e.at) });
    }
    await new Promise((res, rej) => {
      const tx = db.transaction(Object.keys(put), 'readwrite');
      for (const [store, list] of Object.entries(put)) for (const r of list) tx.objectStore(store).put(r);
      tx.oncomplete = res;
      tx.onerror = () => rej(tx.error);
    });
    db.close();
    return put.items.length;
  }, n);
}

/** An open job of the demo given `n` draft parts (half with a photo, as parts get one), straight into the database. */
function longJob(page, n) {
  return page.evaluate(async (n) => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('mygarage');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const all = (store) => new Promise((res, rej) => {
      const r = db.transaction(store).objectStore(store).getAll();
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const [orders, items, invoices] = await Promise.all([all('orders'), all('items'), all('invoices')]);
    const invoiced = new Set(invoices.filter((i) => i.status !== 'credited' && i.type !== 'credit_note').map((i) => i.orderId));
    const open = orders.filter((o) => ['diagnostics', 'intake', 'awaiting_approval'].includes(o.stage) && !o.archivedAt && !invoiced.has(o.id) && !o.lineGroups);
    const job = open.sort((a, b) => items.filter((i) => i.orderId === b.id).length - items.filter((i) => i.orderId === a.id).length)[0];
    const pic = (w, h, bg) => new Promise((res) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d');
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#222';
      for (let i = 0; i < 30; i++) g.strokeRect(10 + i * 7, 10 + ((i * 13) % (h - 60)), 60, 40);
      c.toBlob((b) => res(b), 'image/jpeg', 0.8);
    });
    const [photo, thumb] = await Promise.all([pic(800, 600, '#567'), pic(400, 300, '#567')]);
    const id = () => Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    const now = new Date().toISOString();
    const names = ['AC COMPRESSOR', 'AC CONDENSER', 'EXPANSION VALVE', 'REAR BRAKE PADS', 'SPARK PLUG', 'RADIATOR HOSE', 'FAN BELT', 'LOWER ARM', 'LINK ROD LEFT', 'SHOCK ABSORBER FRONT', 'THERMOSTAT', 'IGNITION COIL', 'ENGINE MOUNT', 'TIE ROD END', 'BALL JOINT', 'CV JOINT'];
    const put = { items: [], media: [], mediaBlobs: [] };
    const start = items.filter((i) => i.orderId === job.id).length;
    for (let k = 0; k < n; k++) {
      const iid = id();
      if (k % 2 === 0) {
        const p = id();
        put.media.push({ id: p, ownerType: 'item', ownerId: iid, slot: 'photo', kind: 'photo', mime: 'image/jpeg', size: photo.size, sha256: p, locked: false, createdAt: now });
        put.mediaBlobs.push({ id: p, blob: photo, thumb, up: 1 });
      }
      put.items.push({ id: iid, orderId: job.id, kind: 'part', block: 'A', titleEn: `${names[k % names.length]}${k >= names.length ? ` ${Math.floor(k / names.length) + 1}` : ''}`, qty: 1, unit: 'pcs', unitPriceFils: k % 3 ? 10000 + k * 500 : 0, vatRateBp: 500, approvalState: 'draft', procurementStatus: 'needed', done: false, position: start + k, createdAt: now, updatedAt: now, ...(k % 2 === 0 ? { mediaIds: [put.media.at(-1).id] } : {}) });
    }
    await new Promise((res, rej) => {
      const tx = db.transaction(Object.keys(put), 'readwrite');
      for (const [store, list] of Object.entries(put)) for (const r of list) tx.objectStore(store).put(r);
      tx.oncomplete = res;
      tx.onerror = () => rej(tx.error);
    });
    db.close();
    return job.id;
  }, n);
}

async function run(dir) {
  const { server, base } = await serve(dir);
  const browser = await launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: false });
  await ctx.addInitScript(() => {
    localStorage.getItem('mygarage.feedback') ?? localStorage.setItem('mygarage.feedback', '0');
    // The talk is not recorded here (no microphone): «Добавить позицию» as on a device where it is off.
    localStorage.setItem('mygarage.linesRec', '0');
  });
  await ctx.addInitScript(probes, COUNT);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('page error:', String(e.message).slice(0, 200)));
  const cdp = await ctx.newCDPSession(page);
  const top = (sel) => page.locator(`.screen[data-role="top"] ${sel}`);
  await page.goto(base + '#/settings?tab=data');
  await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !document.querySelector('button[data-loading]'), null, { timeout: 120000 });
  if (HISTORY) await grow(page, HISTORY);
  const jobId = await longJob(page, LINES);
  await page.goto(base + '#/');
  await top('.job-row').first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(2500);
  if (PROFILE) {
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOW });

  const rows = () => top('.job-lines > .list-row');
  const out = [];
  const peekAt = () =>
    page.evaluate(() => {
      const a = document.activeElement;
      const say = (e) => e && `${e.tagName.toLowerCase()}${e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 3).join('.') : ''}${e.getAttribute('aria-label') ? ' [' + e.getAttribute('aria-label') + ']' : ''}`;
      const floats = [...document.querySelectorAll('.mantine-Popover-dropdown, .mantine-Combobox-dropdown, .mantine-Tooltip-tooltip, [data-floating-ui-portal] > *')].map(say);
      const sheet = document.querySelector('.mantine-Modal-content');
      const nodes = sheet ? sheet.querySelectorAll('*').length : 0;
      const chips = sheet ? sheet.querySelectorAll('.chip').length : 0;
      const styles = [...document.querySelectorAll('style')].filter((x) => /scroll-locked|overflow: hidden/.test(x.textContent || '')).map((x) => (x.textContent || '').slice(0, 80));
      return { focus: say(a), floats, nodes, chips, body: [...document.body.attributes].map((x) => x.name + '=' + x.value).join(' '), styles };
    });
  const measure = async (name, fn, settle = 900) => {
    const skip = ONLY.length && !ONLY.some((o) => name.includes(o));
    await page.waitForTimeout(skip ? 300 : 1000);
    if (skip) return void (await fn(() => {}));
    if (MUT)
      await page.evaluate(() => {
        const say = (n) => n.tagName.toLowerCase() + (typeof n.className === 'string' && n.className ? '.' + n.className.trim().split(/\s+/).slice(0, 3).join('.') : '') + ' (' + (1 + n.querySelectorAll('*').length) + ')';
        window.__mut = { gone: [], made: [] };
        window.__mutObs = new MutationObserver((rs) => {
          for (const r of rs) {
            r.removedNodes.forEach((n) => n instanceof Element && window.__mut.gone.push(say(n)));
            r.addedNodes.forEach((n) => n instanceof Element && window.__mut.made.push(say(n)));
          }
        });
        window.__mutObs.observe(document.body, { childList: true, subtree: true });
      });
    if (PROFILE) {
      await cdp.send('Profiler.start');
      await fn(() => {});
      await page.waitForTimeout(settle);
      if (PEEK) console.log(name, await peekAt());
      const { profile } = await cdp.send('Profiler.stop');
      const t = tally(profile);
      console.log(['', `=== ${name} (CPU ×${SLOW}) — own time, ms`, ...t.self, '--- with what they call, ms', ...t.total].join('\n'));
      return;
    }
    await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline'] });
    await page.evaluate(([log, seq]) => Object.assign(window.__mg, { r: 0, w: 0, commits: 0, rendered: 0, frames: [], marks: {}, on: true, txlog: log ? [] : undefined, seq }), [TXLOG, TXSEQ]);
    const moments = {};
    await fn((k, v) => (moments[k] = v));
    await page.waitForTimeout(settle);
    if (PEEK) console.log(name, await peekAt());
    if (MUT)
      console.log(
        name,
        await page.evaluate(() => {
          window.__mutObs.disconnect();
          const big = (l) => l.sort((a, b) => +b.match(/\((\d+)\)$/)[1] - +a.match(/\((\d+)\)$/)[1]).slice(0, 10);
          return { gone: big(window.__mut.gone), made: big(window.__mut.made), counts: [window.__mut.gone.length, window.__mut.made.length] };
        }),
      );
    const mg = await page.evaluate(() => {
      window.__mg.on = false;
      const { r, w, commits, rendered, frames, marks, txlog } = window.__mg;
      if (txlog && window.__mg.seq) window.__mg.txsum = txlog;
      else if (txlog) {
        const by = new Map();
        for (const t of txlog) by.set(t, (by.get(t) || 0) + 1);
        window.__mg.txsum = [...by].sort((x, y) => y[1] - x[1]).map(([k, n]) => String(n).padStart(4) + '  ' + k);
      }
      return { r, w, commits, rendered, frames, marks, txsum: window.__mg.txsum };
    });
    if (mg.txsum) console.log([name + ' — transactions:', ...mg.txsum].join(String.fromCharCode(10)));
    const events = JSON.parse((await browser.stopTracing()).toString()).traceEvents;
    const names = new Map();
    for (const e of events) if (e.ph === 'M' && e.name === 'thread_name') names.set(`${e.pid}:${e.tid}`, e.args.name);
    const mains = [...names.entries()].filter(([, n]) => n === 'CrRendererMain').map(([k]) => k);
    let best = { cpu: -1, tasks: [] };
    for (const k of mains) {
      const tasks = events.filter((e) => `${e.pid}:${e.tid}` === k && e.name === 'RunTask' && e.ph === 'X');
      const cpu = tasks.reduce((s, e) => s + (e.tdur || 0), 0);
      if (cpu > best.cpu) best = { cpu, k, tasks };
    }
    const big = [...best.tasks].sort((a, b) => (b.tdur || 0) - (a.tdur || 0))[0];
    if (STYLE) {
      const own = events.filter((e) => `${e.pid}:${e.tid}` === best.k && (e.name === 'UpdateLayoutTree' || e.name === 'Layout') && e.ph === 'X');
      const say = (e) => {
        const st = (e.args?.beginData?.stackTrace || []).slice(0, 3).map((f) => f.functionName || '?').join(' < ');
        const n = e.name === 'Layout' ? `${e.args?.beginData?.dirtyObjects}/${e.args?.beginData?.totalObjects}` : e.args?.elementCount;
        return `  ${e.name.padEnd(16)} ${((e.tdur || e.dur || 0) / 1000).toFixed(1).padStart(6)} ms  ${String(n).padStart(9)}  ${st}`;
      };
      console.log([name + ' — style and layout:', ...own.sort((a, b) => (b.tdur || b.dur || 0) - (a.tdur || a.dur || 0)).slice(0, 12).map(say)].join(String.fromCharCode(10)));
    }
    const gaps = mg.frames.slice(1).map((t, i) => t - mg.frames[i]);
    const row = {
      move: name,
      'busiest ms': +((big?.tdur || 0) / 1000).toFixed(1),
      'cpu ms': Math.round(best.cpu / 1000),
      '>50ms': best.tasks.filter((e) => (e.tdur || 0) > 50000).length,
      'worst frame': Math.round(Math.max(0, ...gaps)),
      'late frames': gaps.filter((g) => g > 50).length,
      commits: mg.commits,
      'tx r/w': `${mg.r}/${mg.w}`,
    };
    if (COUNT) row.rendered = mg.rendered;
    for (const [k, v] of Object.entries(moments)) row[k] = v;
    out.push(row);
  };
  /** The moments of a move counted from now (its decisive tap or key, after typing). */
  const fresh = () => page.evaluate(() => (window.__mg.marks.down = undefined));
  /** Waits in the page for `test` and gives the time from the move's first tap (or key). */
  const since = (test, arg) =>
    page
      .waitForFunction(
        ([src, arg]) => {
          // eslint-disable-next-line no-new-func
          const ok = new Function('arg', src)(arg);
          if (!ok) return false;
          // (an array: 0 ms is an answer too)
          return [Math.round(performance.now() - (window.__mg.marks.down ?? performance.now()))];
        },
        [test, arg],
        { timeout: 20000, polling: 'raf' },
      )
      .then(async (h) => (await h.jsonValue())[0]);

  await measure('open the job', async () => {
    await page.evaluate((id) => (location.hash = '#/orders/' + id), jobId);
    await rows().nth(LINES - 1).waitFor({ timeout: 60000 });
  });
  const n0 = await rows().count();
  await measure('«Добавить позицию» up', async (say) => {
    await page.locator('.tab-plus[data-add-line], .screen[data-role="top"] [data-add-line], .page-shell [data-add-line]').click();
    say('→ field ms', await since("const a = document.activeElement; return !!a && !!a.closest('.qa-field')"));
  });
  await measure('type «BRAKE»', async (say) => {
    const field = page.locator('.qa-field input');
    for (const ch of 'BRAKE') await field.press(ch === ' ' ? 'Space' : `Key${ch}`, { delay: 0 }).then(() => page.waitForTimeout(110));
    say('→ list ms', await since("return document.querySelectorAll('.qa-row').length > 1"));
  });
  await measure('tap a suggestion', async (say) => {
    await page.locator('.qa-row:not(.qa-new)').first().click();
    say('→ on job ms', await since(`return document.querySelectorAll('.screen[data-role="top"] .job-lines > .list-row').length > arg`, n0));
  }, 2500);
  const n1 = await rows().count();
  await measure('type + Enter', async (say) => {
    const field = page.locator('.qa-field input');
    await field.pressSequentially('WATER PUMP', { delay: 70 });
    await page.waitForTimeout(150);
    await fresh();
    await field.press('Enter');
    say('→ on job ms', await since(`return document.querySelectorAll('.screen[data-role="top"] .job-lines > .list-row').length > arg`, n1));
  }, 2500);
  await measure('sheet down', async () => {
    await page.locator('.mantine-Modal-close').first().click();
    await page.locator('[role="dialog"]').waitFor({ state: 'detached' });
  });
  await measure('line card up', async (say) => {
    await rows().filter({ hasText: 'FAN BELT' }).first().locator('.title').click();
    await page.locator('[role="dialog"]').waitFor();
    say('→ sheet ms', await since("return !!document.querySelector('[role=dialog]')"));
  });
  await measure('line card down', async () => {
    await page.locator('.mantine-Modal-close').first().click();
    await page.locator('[role="dialog"]').waitFor({ state: 'detached' });
  });
  await measure('«+ Цена» up', async (say) => {
    await top('.job-lines .price-add').first().click();
    await page.locator('[role="dialog"]').waitFor();
    say('→ field ms', await since("const a = document.activeElement; return !!a && a.tagName === 'INPUT' && !!a.closest('[role=dialog]')"));
  });
  await measure('price typed + saved', async (say) => {
    const before = await top('.job-lines .price-add').count();
    await page.keyboard.type('150', { delay: 90 });
    await page.waitForTimeout(150);
    await fresh();
    await page.locator('[role="dialog"] button:has-text("Сохранить")').click();
    await page.locator('[role="dialog"]').waitFor({ state: 'detached' });
    say('→ on row ms', await since(`return document.querySelectorAll('.screen[data-role="top"] .job-lines .price-add').length < arg`, before));
  }, 1500);
  await measure('scroll the lines', async () => {
    await page.evaluate(async () => {
      const el = document.querySelector('.screen[data-role="top"] .screen-scroll');
      await new Promise((done) => {
        let n = 0;
        const tick = () => {
          el.scrollTop += n < 60 ? 30 : -30;
          if (++n < 120) requestAnimationFrame(tick);
          else done();
        };
        requestAnimationFrame(tick);
      });
    });
  });
  await measure('hold → picking', async () => {
    await rows().filter({ hasText: 'SPARK PLUG' }).first().locator('.title').click({ button: 'right' });
    await page.locator('[data-pick-cancel], .sticky-bar button:has-text("Отмена")').first().waitFor();
  });
  await measure('pick another', async () => {
    await rows().filter({ hasText: 'FAN BELT' }).first().locator('.title').click();
    await page.waitForTimeout(200);
  });
  await measure('leave picking', async () => {
    await page.locator('[data-pick-cancel], .sticky-bar button:has-text("Отмена")').first().click();
    await page.waitForTimeout(200);
  });
  await measure('drag a line', async () => {
    const grip = rows().filter({ hasText: 'LOWER ARM' }).first().locator('.sort-grip');
    const box = await grip.boundingBox();
    if (!box) return;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    for (let k = 1; k <= 12; k++) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + k * 12);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
  }, 1500);
  await browser.close();
  server.close();
  return out;
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

(async () => {
  const results = DIRS.map((d) => ({ dir: d, runs: [] }));
  for (let r = 0; r < RUNS; r++) {
    const order = r % 2 ? [...results].reverse() : results;
    for (const x of order) x.runs.push(await run(x.dir));
  }
  for (const x of results) {
    x.rows = x.runs[0].map((row, i) => {
      const out = {};
      for (const [k, v] of Object.entries(row)) out[k] = typeof v === 'number' ? median(x.runs.map((run) => run[i]?.[k] ?? v)) : v;
      return out;
    });
    console.log(`\n${x.dir} (CPU ×${SLOW}, ${LINES} parts, history ×${HISTORY}${RUNS > 1 ? `, median of ${RUNS}` : ''})`);
    console.table(x.rows);
  }
  if (results.length === 2) {
    console.log('\nbusiest · cpu · worst frame, ms: first → second');
    const [a, b] = results;
    for (let i = 0; i < a.rows.length; i++) {
      const p = a.rows[i];
      const q = b.rows[i] ?? {};
      const extra = Object.keys(p).filter((k) => k.startsWith('→')).map((k) => `${k} ${p[k]} → ${q[k]}`).join('  ');
      console.log(`${p.move.padEnd(24)} ${String(p['busiest ms']).padStart(6)} → ${String(q['busiest ms']).padEnd(6)} ${String(p['cpu ms']).padStart(6)} → ${String(q['cpu ms']).padEnd(6)} ${String(p['worst frame']).padStart(5)} → ${String(q['worst frame']).padEnd(5)} ${extra}`);
    }
  }
})().catch((e) => {
  console.error('FAILED:', String((e && e.message) || e).split('\n').slice(0, 3).join(' | '));
  process.exit(1);
});
