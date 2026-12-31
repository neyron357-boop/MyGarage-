// node hook3d.cjs [шаг кадров] — машина приложения (ui/car3d) крупно, своей камерой: кадры с прозрачным фоном в build/hook.
// Модуль приложения не меняется: внутренние функции открываются на лету, в ответе dev-сервера.
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
const { BASE } = require('./rec.cjs'); const OUT = path.join(__dirname, '..', 'build', 'hook');
const FPS = 30, SEC = 6.9, step = Number(process.argv[2] || 1);
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1080, height: 1920 } });
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.route(/ui\/car3d\/scene\.ts/, async (r) => { const x = await r.fetch(); await r.fulfill({ response: x, body: (await x.text()) + '\nexport { stage as __stage, tintsOf as __tints, partOfMark as __part };' }); });
  await p.goto(BASE + 'favicon.ico').catch(() => {}); await p.goto(BASE); await p.waitForTimeout(1500);
  await p.evaluate(async () => {
    const m = await import('/src/ui/car3d/scene.ts'); const w = 1620, h = 2880;
    const c = document.createElement('canvas'); c.width = w; c.height = h; const s = m.__stage(c, 'suv', { keep: true, detailed: true });
    s.renderer.setPixelRatio(1); s.renderer.setSize(w, h, false); s.camera.aspect = w / h; s.camera.updateProjectionMatrix();
    await s.built.look({ paint: 'silver', plate: { emirate: 'sharjah', code: '3', number: '45678' } });
    s.built.car.updateMatrixWorld(true);
    const mark = { id: 'a', type: 'scratch', view: 'left', x: 0.2, y: 0.52 }; const a = s.anchorFor(mark);
    const V = s.center.constructor; const out = document.createElement('canvas'); out.width = 1080; out.height = 1920; const g = out.getContext('2d'); g.imageSmoothingQuality = 'high';
    // t, поворот, подъём, приближение, к крылу (0–1), сдвиг картинки вниз (доля высоты)
    const K = [[0, 74, 6, 2.9, 1, 0.14], [1.2, 60, 9, 2.35, 1, 0.15], [1.27, 59, 9, 2.7, 1, 0.15], [1.95, 56, 10, 2.45, 1, 0.14], [2.75, 38, 15, 1.12, 0, 0.1], [5.1, -8, 15, 1.12, 0, 0.08], [6.9, -42, 17, 1.0, 0, 0.08]];
    const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
    const at = (t) => { let i = 0; while (i < K.length - 2 && t > K[i + 1][0]) i++; const A = K[i], B = K[i + 1]; let k = Math.min(1, Math.max(0, (t - A[0]) / (B[0] - A[0]))); k = i === 3 ? ease(k) : k; return A.map((x, j) => x + (B[j] - x) * k); };
    window.__info = { part: m.__part('suv', mark), p: a.point };
    window.__frame = (t) => {
      const [, turn, rise, zoom, near, down] = at(t);
      const hit = t >= 1.2; s.built.tint(hit ? m.__tints('suv', [mark], 'a') : new Map());
      const target = s.center.clone().lerp(new V(a.point.x * 0.7, a.point.y, a.point.z), near);
      s.camera.setViewOffset(w, h, 0, -down * h, w, h); s.place(turn, rise, zoom, target, 0.94);
      s.renderer.render(s.scene, s.camera);
      g.clearRect(0, 0, 1080, 1920); g.drawImage(s.renderer.domElement, 0, 0, 1080, 1920);
      const q = a.point.clone().project(s.camera); const eye = s.camera.position.clone().sub(a.point).normalize();
      return { url: out.toDataURL('image/webp', 0.95), x: (q.x + 1) * 540, y: (1 - q.y) * 960, face: a.normal.dot(eye) };
    };
  });
  console.log(JSON.stringify(await p.evaluate(() => window.__info)));
  const pins = [];
  for (let i = 0; i < SEC * FPS; i += step) { const f = await p.evaluate((t) => window.__frame(t), i / FPS); fs.writeFileSync(`${OUT}/${String(i).padStart(4, '0')}.webp`, Buffer.from(f.url.split(',')[1], 'base64')); pins.push([i, Math.round(f.x), Math.round(f.y), +f.face.toFixed(2)]); }
  fs.writeFileSync(path.join(OUT, 'pins.json'), JSON.stringify(pins)); console.log('hook', pins.length); await b.close();
})();
