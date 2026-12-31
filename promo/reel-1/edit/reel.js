/* Монтаж ролика: одна функция seek(t) рисует кадр на секунде t. Время слов — edit/words.json, касания — из клипов. */
const $ = (s) => document.querySelector(s), clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a + (b - a) * k;
const out = (k) => 1 - Math.pow(1 - clamp(k), 4), io = (k) => ((k = clamp(k)), k < 0.5 ? 8 * k ** 4 : 1 - Math.pow(-2 * k + 2, 4) / 2), p = (t, a, d) => clamp((t - a) / d);
const spring = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : 1 - Math.pow(2, -9 * k) * Math.cos(k * 9.5));
let W, C = {}, PINS, EV = [];
const T = (x) => (x < 27.6 ? x : x - (W.cut[1] - W.cut[0])) / W.tempo + W.offset;
/* ---- клипы: [начало, клип, часы, [[t, мс клипа]…], как входит] ---- */
const SEG = () => [
  [5.35, 'board', '10:12', [[5.35, 0], [7.0, 1500]], 'cut'],
  [6.75, 'new', '10:12', [[6.75, 0], [7.4, 402], [7.75, 847], [8.02, 1343], [8.16, 1565], [8.68, 2172], [9.2, 2300], [9.9, 2900], [12.6, 3824], [12.95, 4325], [13.6, 4345]], 'up'],
  [13.08, 'card', '10:15', [[13.08, 60], [13.62, 500], [14.05, 1000], [14.35, 1800], [15.0, 2500], [15.35, 3000], [16.0, 3700], [16.45, 4600], [16.8, 'tap1'], [17.3, 'tap1+500'], [19.55, 'named'], [20.0, 'photo'], [20.25, 'tap2'], [21.32, 'shot'], [21.6, 'shot+500']], 'push'],
  [28.9, 'quote', '10:31', [[28.9, 0], [29.5, 300], [30.35, 'tap0'], [31.45, 'sheet'], [31.7, 'tap1'], [32.35, 'tap2'], [33.6, 'tap2+1500']], 'cut'],
  [33.6, 'agree', '10:41', [[33.6, 0], [34.15, 'tap0'], [35.3, 'agreed'], [35.55, 'tap1'], [37.9, 'history'], [38.1, 'tap2'], [38.6, 'tap3'], [39.2, 'tap4'], [40.0, 'tap5-60'], [40.25, 'tap5'], [42.4, 'tap5+1900']], 'cut'],
  [42.4, 'finish', '14:03', [[42.4, 0], [43.62, 'tap0'], [44.3, 'tap1'], [45.4, 'tap1+1300']], 'fade'],
  [47.3, 'pay', '14:03', [[47.3, 0], [47.75, 'tap0'], [48.75, 'tap1'], [49.3, 'tap1+400']], 'cut'],
  [49.25, 'cash', '14:04', [[49.25, 0], [50.6, 1500]], 'push'],
  [50.4, 'gone', '14:04', [[50.4, 0], [51.6, 1100]], 'push'],
  [51.45, 'profit', '14:04', [[51.45, 0], [52.35, 'tap0'], [55.3, 'tap0+1900']], 'push'],
];
const ms = (c, v) => { if (typeof v === 'number') return v; const [, n, d] = v.match(/^([a-z]+\d*)([+-]\d+)?$/); const b = /^tap/.test(n) ? C[c].taps.filter((x) => !x.path)[+n.slice(3)].t : C[c].marks[n]; return b + Number(d || 0); };
/* ---- камера: [когда, за сколько, масштаб, точка экрана x,y → точка кадра x,y, наклон] ---- */
const CAM = [
  [5.2, 0.01, 1.72, 195, 422, 540, 2700, 0], [5.45, 0.75, 1.72, 195, 422, 540, 1150, 0],
  [7.55, 0.7, 2.35, 195, 235, 540, 760, 0], [9.0, 0.65, 2.55, 195, 400, 540, 880, 0], [9.75, 2.5, 2.7, 195, 425, 540, 880, 0], [12.4, 0.5, 1.85, 195, 640, 540, 1010, 0],
  [13.25, 0.7, 1.72, 195, 422, 540, 1150, 0], [14.5, 0.7, 2.35, 195, 305, 540, 850, 0], [16.35, 0.75, 3.0, 175, 335, 540, 850, 0], [17.3, 0.65, 2.4, 195, 590, 540, 785, 0], [20.0, 0.5, 2.4, 195, 560, 540, 713, 0], [21.32, 0.35, 1.72, 195, 422, 540, 1150, 0], [21.7, 0.6, 1.5, 195, 422, 540, 2750, 0],
  [29.0, 0.01, 1.72, 195, 422, 540, 2700, 0], [29.05, 0.6, 1.85, 195, 640, 540, 1010, 0], [30.55, 0.6, 2.15, 195, 470, 540, 820, 0], [31.45, 0.45, 2.1, 195, 700, 540, 1090, 0], [32.55, 0.6, 2.45, 195, 330, 540, 800, 0],
  [33.55, 0.5, 1.9, 195, 660, 540, 1030, 0], [34.4, 0.55, 2.4, 195, 230, 540, 760, 0], [35.7, 0.65, 2.7, 195, 470, 540, 850, 0], [37.85, 0.5, 2.1, 195, 330, 540, 860, 0], [38.75, 0.6, 2.6, 195, 200, 540, 760, 0],
  [42.35, 0.5, 1.9, 195, 660, 540, 1030, 0], [43.75, 0.4, 2.3, 195, 430, 540, 850, 0], [44.45, 0.42, 1.6, 195, 422, 540, 2750, 0],
  [47.0, 0.01, 1.72, 195, 422, 540, 2700, 0], [47.05, 0.55, 1.9, 195, 660, 540, 1030, 0], [49.2, 0.55, 2.2, 195, 560, 540, 775, 0], [50.35, 0.5, 1.72, 195, 422, 540, 1150, 0],
  [51.5, 0.6, 2.35, 195, 560, 540, 740, 0], [55.05, 0.6, 1.6, 195, 422, 540, 2750, 0],
];
function cam(t) { let s = CAM[0].slice(2); for (const [a, d, ...to] of CAM) { if (t < a) break; const k = io((t - a) / d); s = s.map((x, i) => lerp(x, to[i], k)); } return s; }
/* ---- слова-удары: [появление, уход, x, y, размер, текст, цвет] ---- */
let BIG, TTL, RING;
function setup() {
  BIG = [
    [T(0), 2.95, 70, 250, 178, '«Этой', '#fff'], [T(0.4), 2.95, 70, 440, 178, 'царапины', '#fff'], [T(0.96), 2.95, 70, 630, 178, 'не было!»', '#ff9f2e'],
    [T(31.98), 29.1, 70, 420, 200, '«Вы', '#fff'], [T(32.14), 29.1, 70, 635, 200, 'называли', '#fff'], [T(32.66), 29.1, 70, 850, 200, 'другую', '#fff'], [T(33.14), 29.1, 70, 1065, 200, 'цену!»', '#ff9f2e'],
    [T(30.38), T(31.66), 70, 540, 200, 'Второй', '#fff'], [T(30.76), T(31.66), 70, 755, 200, 'любимый', '#fff'], [T(31.24), T(31.66), 70, 970, 200, 'спор', '#fff'],
    [T(61.74), 60, 70, 330, 250, 'Часть 2', '#fff'], [T(63.1), 60, 70, 630, 100, 'ИИ читает WhatsApp', '#fff'],
  ];
  TTL = [[6.12, 7.6, 'Узнаёт по номеру'], [13.75, 14.65, 'До ремонта'], [50.8, 51.5, 'Заказ закрыт']];
  RING = [[T(10.7), T(12.8), 'car'], [T(12.88), 12.78, 'known'], [T(19.76), 19.45, 'part'], [T(41.66), 37.85, 'hist'], [T(46.68), 42.3, 'ask'], [T(55.5), 50.3, 'cash'], [52.6, 53.4, 'earn'], [T(59.8), 55.0, 'cost'], [32.75, 33.5, 'sent']];
}
const BOX = window.BOX = { known: [18, 440, 354, 58], hist: [18, 408, 354, 100], ask: [14, 146, 362, 34], cash: [16, 200, 358, 90], earn: [200, 600, 170, 60], cost: [20, 600, 170, 60], sent: [18, 535, 354, 66] };
const show = (e, o) => { e.style.opacity = o; e.style.visibility = o > 0.003 ? 'visible' : 'hidden'; };
const html = (e, h) => { if (e._h !== h) { e._h = h; e.innerHTML = h; } };
const pend = [];
function img(el, src) { if (el._s === src) return; el._s = src; el.src = src; pend.push(el.decode().catch(() => { throw new Error('нет кадра ' + src); })); }
const frame = (c, m) => { const F = C[c].frames; let a = 0, b = F.length - 1; while (a < b) { const q = (a + b + 1) >> 1; F[q][0] <= m ? (a = q) : (b = q - 1); } return `../build/clips/${c}/${F[a][1]}`; };
const mapTo = (K, t) => { let i = 0; while (i < K.length - 2 && t > K[i + 1][0]) i++; return lerp(K[i][1], K[i + 1][1], clamp((t - K[i][0]) / (K[i + 1][0] - K[i][0]))); };
const mapBack = (K, m) => { let i = 0; while (i < K.length - 2 && m > K[i + 1][1]) i++; return lerp(K[i][0], K[i + 1][0], clamp((m - K[i][1]) / (K[i + 1][1] - K[i][1] || 1))); };
let S, TAPS;
function paper(el, t, a, z, keys, H = 842) { // бумага: точка листа (pt) → точка кадра, масштаб px/pt
  if (t < a || t > z) return show(el, 0); show(el, 1); let s = keys[0].slice(2); for (const [b, d, ...to] of keys) { if (t < b) break; const k = io((t - b) / d); s = s.map((x, i) => lerp(x, to[i], k)); }
  const [q, x, y, X, Y, r] = s; el.style.width = 595.28 + 'px'; el.style.height = H + 'px'; el.style.transform = `translate(${X}px,${Y}px) rotate(${r}deg) scale(${q}) translate(${-x}px,${-y}px)`;
}
function marks(el, t, L) { L.forEach(([x, y, w, h, a, d], i) => { let m = el.querySelectorAll('.mk')[i]; if (!m) { m = document.createElement('div'); m.className = 'mk'; el.appendChild(m); m.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px`; } m.style.transform = `scaleX(${out(p(t, a, d))})`; }); }
async function seek(t) {
  pend.length = 0;
  // фон: спор — графит, ответ — светлый
  const light = out(p(t, 6.0, 0.55)) * (1 - out(p(t, 25.95, 0.35))) + out(p(t, 29.0, 0.5)) * (1 - out(p(t, 55.1, 0.5)));
  const mix = (a, b) => a.map((x, i) => Math.round(lerp(x, b[i], light))).join(','); $('#bg').style.background = `rgb(${mix([28, 28, 30], [226, 226, 231])})`;
  // вступление: машина
  const hk = $('#hook'); if (t < 6.4) { const n = Math.min(206, Math.round(t * 30)); img(hk, `../build/hook/${String(n).padStart(4, '0')}.webp`); show(hk, 1 - p(t, 5.75, 0.4)); const sh = t > 1.23 && t < 1.6 ? Math.sin((t - 1.23) * 95) * 16 * (1 - p(t, 1.23, 0.37)) : 0; hk.style.transform = `translate(${sh}px,${sh * 0.6 - 520 * io(p(t, 5.45, 0.75))}px)`;
    const q = PINS[n]; const k = spring(p(t, 1.2, 0.45)); show($('#pin'), t > 1.2 && q[3] > 0.02 ? 1 - p(t, 5.5, 0.25) : 0); $('#pin').style.transform = `translate(${q[1] - 60 + sh}px,${q[2] - 60 + sh * 0.6}px) scale(${lerp(3.2, t > 2 ? lerp(1, 0.72, io(p(t, 2, 0.8))) : 1, k)})`;
    const r = p(t, 1.25, 0.6); show($('#rp'), r > 0 && r < 1 ? 1 - r : 0); $('#rp').style.transform = `translate(${q[1] - 60}px,${q[2] - 60}px) scale(${1 + 5 * out(r)})`;
  } else { show(hk, 0); show($('#pin'), 0); show($('#rp'), 0); }
  // слова-удары
  html($('#big'), BIG.map((b) => `<div class="t abs" style="left:${b[2]}px;top:${b[3]}px;font-size:${b[4]}px;color:${b[6]}">${b[5]}</div>`).join(''));
  [...$('#big').children].forEach((e, i) => { const [a, z] = BIG[i]; const k = out(p(t, a - 0.06, 0.24)); const g = z < 60 ? p(t, z, 0.18) : 0; show(e, t < a - 0.06 ? 0 : Math.min(1, k * 1.6) * (1 - g)); e.style.transform = `translate(${-60 * g}px,${36 * (1 - k)}px) scale(${lerp(1.22, 1, k)})`; });
  // заголовок сцены
  const h = TTL.find(([a, z]) => t >= a && t < z + 0.3); const te = $('#ttl');
  if (h) { html(te, h[2]); te.style.left = '70px'; te.style.top = '225px'; te.style.fontSize = '108px'; te.style.color = '#1c1c1e'; const k = out(p(t, h[0], 0.35)), g = p(t, h[1], 0.22); show(te, k * (1 - g)); te.style.transform = `translateY(${40 * (1 - k) - 60 * g}px)`; } else show(te, 0);
  // телефон
  const [s, px, py, X, Y, rot] = cam(t); const vis = SEG_ON(t); const ph = $('#phone'); show(ph, vis && Y < 2690 ? 1 : 0);
  if (vis) {
    const drift = 1 + 0.004 * Math.sin(t * 0.9); ph.style.transform = `translate(${X}px,${Y}px) rotate(${rot}deg) scale(${(s * drift) / 3}) translate(${-px * 3}px,${-py * 3}px)`;
    let i = S.length - 1; while (i > 0 && S[i].a > t) i--; const cur = S[i], prev = S[i - 1]; const fr = $('#fr'); if (!fr.children.length) fr.innerHTML = '<img><img>';
    const [A, B] = fr.children; const k = cur.how === 'cut' ? 1 : p(t, cur.a, cur.how === 'fade' ? 0.22 : 0.42); const e = out(k);
    if (k < 1 && prev) { img(A, frame(prev.c, mapTo(prev.K, t))); show(A, 1); A.style.transform = cur.how === 'push' ? `translateX(${-340 * e}px)` : 'none'; A.style.filter = cur.how === 'push' ? `brightness(${1 - 0.12 * e})` : 'none'; } else show(A, 0);
    img(B, frame(cur.c, mapTo(cur.K, t))); show(B, cur.how === 'fade' ? e : 1); B.style.transform = cur.how === 'push' ? `translateX(${1170 * (1 - e)}px)` : cur.how === 'up' ? `translateY(${2532 * (1 - e)}px)` : 'none';
    html($('#clk'), cur.clock);
    // палец
    const tap = TAPS.find((x) => x.s === cur && t > x.T - 0.34 && t < x.Z + 0.3); const f = $('#fin'), r = $('#rip');
    if (tap) { const near = p(t, tap.T - 0.34, 0.26); let [x, y] = [tap.x, tap.y]; if (tap.path) { const m = mapTo(tap.K, t); const q = tap.path.filter((v) => v[0] <= m).pop() || [0, tap.x, tap.y]; [x, y] = [q[1], q[2]]; }
      const down = t >= tap.T && t <= tap.Z + 0.09; const from = 90 * (1 - out(near)); show(f, Math.min(1, near * 1.7) * (1 - p(t, tap.Z + 0.1, 0.18))); f.style.transform = `translate(${x * 3 - 75 + from}px,${y * 3 - 75 + from * 1.4}px) scale(${down ? 0.8 : lerp(1.25, 1, near)})`;
      const q = p(t, tap.T, 0.38); show(r, !tap.path && q > 0 && q < 1 ? 1 - q : 0); r.style.transform = `translate(${tap.x * 3 - 75}px,${tap.y * 3 - 75}px) scale(${0.8 + 1.5 * out(q)})`; } else { show(f, 0); show(r, 0); }
    const g = RING.find(([a, z]) => t >= a && t < z); const ge = $('#ring'); if (g && BOX[g[2]]) { const [bx, by, bw, bh] = BOX[g[2]]; const k2 = out(p(t, g[0], 0.3)); const o = 24 * (1 - k2); show(ge, k2 * (1 - p(t, g[1] - 0.15, 0.15))); ge.style.cssText += `;left:${bx * 3 - o}px;top:${by * 3 - o}px;width:${bw * 3 + 2 * o}px;height:${bh * 3 + 2 * o}px`; } else show(ge, 0);
  }
  // снимок царапины: вспышка → фото летит в плитку
  const sh0 = 20.42; show($('#flash'), t >= sh0 && t < sh0 + 0.3 ? 0.9 * (1 - p(t, sh0, 0.3)) : 0);
  if (t >= sh0 && t < 21.45) { const a = out(p(t, sh0, 0.3)), g = io(p(t, 21.0, 0.42)); show($('#photo'), 1 - p(t, 21.3, 0.12)); $('#photo').style.transform = `translate(${lerp(90, -222, g)}px,${lerp(480, 568, g)}px) rotate(${lerp(-3, 0, g)}deg) scale(${lerp(lerp(1.12, 1, a), 0.16, g)})`; } else show($('#photo'), 0);
  // бумаги
  paper($('#p1'), t, 21.55, 23.0, [[21.55, 0.01, 1.6, 297, 300, 540, 2500, 5], [21.55, 0.62, 1.72, 297, 330, 540, 900, -1.5], [22.45, 0.5, 1.72, 297, 330, -700, 860, -9]]);
  paper($('#p2'), t, 22.35, 26.3, [[22.35, 0.01, 1.72, 297, 300, 1700, 900, 6], [22.38, 0.55, 1.9, 297, 290, 540, 850, 1], [23.2, 0.75, 5.7, 112, 176, 540, 800, 0], [T(26.0), 0.9, 5.7, 215, 176, 540, 800, 0], [25.82, 0.46, 5.2, 215, 176, 540, -3700, 0]]);
  marks($('#p2'), t, [[78, 169, 66.5, 12, T(25.4), 0.75], [243, 169, 57, 12, T(26.34), 0.95]]);
  paper($('#p3'), t, 44.4, 47.6, [[44.4, 0.01, 1.7, 297, 300, 540, 2500, 5], [44.4, 0.5, 1.75, 297, 310, 540, 850, -1.5], [45.12, 0.6, 3.95, 431, 425, 540, 850, 0], [47.05, 0.5, 3.6, 431, 425, 540, -1700, 0]]);
  marks($('#p3'), t, [[314, 414, 238, 17, T(50.92), 0.7]]);
  // конец: чат мастерской и знак
  html($('#end'), `<div class="bub abs" style="left:70px;top:850px">Салам! Прадо греется.</div><div class="bub abs" style="left:70px;top:985px">Можно сегодня заехать?</div><div class="abs" id="lg" style="left:0;top:700px;width:1080px;text-align:center"><img src="../../../app/public/icon-512.png" style="width:250px;border-radius:58px;box-shadow:0 0 0 3px #48484c"><div style="font:800 104px/1.2 One;color:#fff;letter-spacing:-.04em;margin-top:40px">MyGarage</div><div style="font:550 46px/1.4 One;color:#a9a9b0">приложение для автосервиса</div></div>`);
  const en = $('#end').children; [[T(62.46), 0], [T(63.1), 1]].forEach(([a, i]) => { const k = spring(p(t, a, 0.6)); show(en[i], t > a ? 1 - p(t, 58.15, 0.2) : 0); en[i].style.transform = `scale(${lerp(0.7, 1, k)})`; });
  const lg = out(p(t, 58.3, 0.45)); show(en[2], lg); en[2].style.transform = `translateY(${50 * (1 - lg)}px)`; if (t > 58.1) [...$('#big').children].slice(-2).forEach((e) => show(e, 1 - p(t, 58.12, 0.2)));
  // подписи
  const L = W.phrases; let i = -1; L.forEach((x, n) => { if (T(x[1][0][1]) - 0.05 <= t) i = n; }); const c = L[i]; const cz = c && T(c[1].at(-1)[2]) + 0.3; const nx = L[i + 1] && T(L[i + 1][1][0][1]);
  if (c && c[0] !== 'q' && t < Math.max(cz, Math.min(nx || 0, cz + 0.35))) { html($('#cap'), `<div>${c[1].map((w) => `<span>${w[0]}</span>`).join('')}</div>`); show($('#cap'), 1); [...$('#cap').firstChild.children].forEach((e, n) => (e.style.opacity = lerp(0.42, 1, p(t, T(c[1][n][1]) - 0.05, 0.09)))); const k = out(p(t, T(c[1][0][1]) - 0.05, 0.16)); $('#cap').style.top = '1452px'; $('#cap').firstChild.style.transform = `scale(${lerp(0.93, 1, k)})`; } else if (c && c[0] === 'q' && i > 5 && !(t > 25.9 && t < 29.6)) { html($('#cap'), `<div style="background:#ff9f2e;color:#1c1c1e;font-size:92px;padding:18px 44px 26px;border-radius:40px">${c[1].map((w) => `<span>${w[0]}</span>`).join('')}</div>`); show($('#cap'), t < cz + 0.35 ? 1 : 0); [...$('#cap').firstChild.children].forEach((e, n) => (e.style.opacity = t > T(c[1][n][1]) - 0.05 ? 1 : 0.35)); $('#cap').style.top = '1400px'; } else show($('#cap'), 0);
  await Promise.all(pend);
}
const SEG_ON = (t) => (t > 5.3 && t < 22.4) || (t > 28.95 && t < 45.1) || (t > 46.95 && t < 55.75);
window.ready = (async () => {
  W = await (await fetch('words.json')).json(); const b = await fetch('boxes.json'); if (b.ok) Object.assign(BOX, await b.json()); setup(); PINS = await (await fetch('../build/hook/pins.json')).json();
  for (const c of ['board', 'new', 'card', 'quote', 'agree', 'finish', 'pay', 'cash', 'gone', 'profit']) { const r = await fetch(`../build/clips/${c}/clip.json`); if (r.ok) C[c] = await r.json(); else console.log('нет клипа ' + c); }
  S = SEG().filter((x) => C[x[1]]).map(([a, c, clock, K, how]) => ({ a, c, clock, how, K: K.map(([t, v]) => [t, ms(c, v)]) }));
  TAPS = S.flatMap((s, i) => C[s.c].taps.map((x) => { const e = x.path ? x.path.at(-1)[0] : x.t; return { ...x, K: s.K, T: mapBack(s.K, x.t), Z: mapBack(s.K, e), m: x.t, s }; }).filter((x) => x.m >= s.K[0][1] && x.m < s.K.at(-1)[1] && x.T < (S[i + 1]?.a ?? 99)));
  await Promise.all([document.fonts.load('10px Osw', 'Аa'), document.fonts.load('800 10px One', 'Аa')]); await Promise.all([...document.images].filter((x) => x.src).map((x) => x.decode()));
  const say = (n, t, g = 1) => EV.push([+t.toFixed(3), n, g]);
  TAPS.forEach((x) => say(x.path ? 'swish' : 'tap', x.T, x.path ? 0.35 : 1)); for (const [k, m] of Object.entries(C.new.marks)) if (/^key/.test(k)) say('key', mapBack(S.find((x) => x.c === 'new').K, m), 0.8);
  say('riser', 0.08, 0.7); say('hit', 1.22, 1.1); say('whoosh', 1.95, 0.6); say('whoosh', 5.4, 0.8); say('ok', T(9.82), 0.5); say('shutter', 20.4, 1); say('paper', 21.5, 0.9); say('paper', 22.35, 0.8); say('marker', T(25.4), 0.8); say('marker', T(26.34), 0.8); say('hit', T(30.38), 0.7); say('hit', T(33.14), 1); say('whoosh', 28.95, 0.7); say('ok', 34.2, 0.6); say('hit', T(46.68), 0.6); say('paper', 44.42, 0.9); say('marker', T(50.92), 0.8); say('whoosh', 46.95, 0.6); say('cash', 48.85, 0.8); say('whoosh', 50.25, 0.5); say('ok', 52.45, 0.55); say('whoosh', 55.0, 0.8); say('tap', T(62.46), 0.6); say('tap', T(63.1), 0.6); say('hit', 58.25, 0.55);
  window.EVENTS = EV.sort((a, b) => a[0] - b[0]); return { taps: TAPS.map((x) => [x.s.c, +x.T.toFixed(2), Math.round(x.x), Math.round(x.y), x.path ? 'вести' : '']) };
})();
window.seek = seek;
