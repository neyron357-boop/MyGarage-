/* Монтаж: seek(t) рисует кадр на секунде t. Кадр — фото верстака, в его экраны вставлены живые записи ПК и телефона (одни часы на двоих); камера ныряет в монитор, телефон поднимается ближе. */
const $ = (s) => document.querySelector(s), clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a + (b - a) * k;
const out = (k) => 1 - Math.pow(1 - clamp(k), 4), io = (k) => ((k = clamp(k)), k < 0.5 ? 8 * k ** 4 : 1 - Math.pow(-2 * k + 2, 4) / 2), p = (t, a, d) => clamp((t - a) / d);
const spring = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : 1 - Math.pow(2, -9 * k) * Math.cos(k * 9.5));
const END = 52.4;
let W, Q, C = {}, EV = [], S;
/* сцены: [с, запись, часы телефона, [[секунда ролика, мс записи]…]]; phN и pcN — касание и щелчок по счёту */
const SEG = [
  [0, 'accept', '10:12', [[0, 0], [2.3, 'ph0'], [3.35, 'there'], [4.6, 'there+1300'], [7.9, 'there+2500']]],
  [7.9, 'arrows', '10:14', [[7.9, 0], [10.95, 'pc0'], [11.45, 'pc1'], [11.85, 'pc2'], [12.25, 'pc3'], [12.7, 'pc3+420']]],
  [12.7, 'add', '10:21', [[12.7, 0], [13.0, 'ph0'], [13.6, 'type'], [14.3, 'pick'], [14.55, 'ph1'], [15.15, 'there'], [16.9, 'there+1900']]],
  [16.9, 'photo', '10:23', [[16.9, 0], [17.35, 'off'], [18.4, 'ph0'], [18.8, 'shot'], [19.05, 'onphone'], [19.75, 'on'], [20.88, 'there-28'], [20.95, 'there'], [22.3, 'there+1500']]],
  [22.3, 'price', '10:26', [[22.3, 0], [22.8, 'pc0'], [23.0, 'sheet'], [23.75, 'save'], [24.0, 'there'], [26.6, 'there+1900']]],
  [26.6, 'chat', '10:48', [[26.6, 0], [27.5, 'pc0'], [28.2, 'pc1'], [28.55, 'beside'], [28.75, 'beside+150'], [29.05, 'pc2'], [29.65, 'pc3'], [30.0, 'sheet'], [30.95, 'pc4'], [31.25, 'closed'], [32.55, 'reply'], [33.2, 'card'], [33.7, 'pc5-190'], [34.1, 'pc5'], [34.65, 'there'], [36.9, 'there+1700']]],
  [36.9, 'pay', '13:05', [[36.9, 0], [37.25, 'pc0'], [37.55, 'sheet'], [38.2, 'pc1'], [38.3, 'paid'], [39.05, 'there-400'], [39.45, 'there'], [41, 'there+2000']]],
  [40.95, 'chat', '13:05', [[40.95, 'there+1600'], [END, 'there+1700']]], // «один заказ» — он же на обоих экранах
];
/* камера ПК: [когда, за сколько, точек кадра на точку экрана, точка экрана → точка кадра] */
const WIDE = [0.68, 720, 450, 540, 805], LINE = [1.9, 830, 400, 540, 540];
const PC = [
  [-1, 0.01, 0.72, 720, 450, 540, 760], [0, 2.2, 0.75, 720, 450, 540, 760], [2.3, 0.75, 2.0, 318, 185, 540, 600], [5.0, 0.95, ...WIDE], [6.0, 2, 0.69, 720, 450, 540, 805], [7.95, 0.65, 1.9, 318, 330, 540, 760], [9.35, 0.6, 1.2, 975, 420, 540, 800], [10.55, 0.5, 1.0, 640, 330, 540, 760],
  [12.42, 0.6, 1.5, 830, 330, 540, 640], [14.7, 0.5, ...LINE], [22.85, 0.4, 1.75, 720, 450, 540, 660], [23.75, 0.45, ...LINE], [26.35, 0.55, 1.85, 310, 430, 540, 795], [28.3, 0.5, 0.8, 735, 500, 540, 800], [29.65, 0.4, 1.6, 720, 450, 540, 760], [31.25, 0.5, 1.6, 1093, 500, 540, 800], [32.95, 0.45, 1.6, 401, 640, 540, 560],
  [36.7, 0.4, 1.15, 560, 420, 540, 700], [37.25, 0.4, 1.7, 720, 455, 540, 760], [38.45, 0.5, 1.15, 720, 450, 540, 440], [40.5, 0.85, ...WIDE], [41.8, 8, 0.69, 720, 450, 540, 805],
];
/* камера телефона так же, последнее — наклон; 'stand' — встал на подставку в кадре */
const DOWN = [1.7, 195, 0, 540, 908, 0];
const PH = [
  [-1, 0.01, 1.2, 195, 422, 540, 1134, 0], [0.45, 1.2, 1.45, 195, 422, 540, 1028, 0], [2.5, 0.6, 1.5, 195, 0, 540, 1120, 0], [4.95, 0.85, 'stand'], [12.45, 0.5, 1.55, 195, 0, 540, 340, 0], [14.7, 0.5, ...DOWN], [16.95, 0.5, 1.95, 195, 0, 540, 270, 0], [19.6, 0.5, ...DOWN],
  [22.25, 0.45, 1.7, 195, 0, 540, 1560, 0], [23.95, 0.45, 2.0, 195, 0, 540, 640, 0], [26.1, 0.45, 'stand'], [34.15, 0.5, 1.9, 195, 0, 540, 870, 0], [36.6, 0.4, 'stand'], [38.3, 0.5, 1.9, 195, 0, 540, 890, 0], [40.5, 0.8, 'stand'],
];
/* когда телефон в руке, а не на подставке */
const HAND = [[-1, 5.8], [12.45, 26.55], [34.15, 37.0], [38.3, 41.3]];
/* рамки на экранах: [с, по, где, x, y, ширина, высота] */
const RING = [[3.45, 5.0, 'pc', 'row'], [15.25, 16.8, 'pc', 'line'], [21.05, 22.2, 'pc', 'thumb'], [25.15, 26.1, 'ph', 'price'], [33.45, 34.12, 'pc', 'agree'], [35.0, 36.5, 'ph', 'state'], [39.5, 40.6, 'ph', 'cash']];
/* перелёт: [с, по, откуда [устройство, x, y], куда] */
const JUMP = [[2.75, 3.38, ['ph', 195, 60], 'row'], [14.75, 15.18, ['ph', 195, 120], 'line'], [20.2, 20.97, ['ph', 78, 360], 'thumb'], [23.78, 24.05, 'line', ['ph', 195, 40]], [34.32, 34.68, ['pc', 593, 640], ['ph', 260, 130]], [38.6, 39.1, ['pc', 834, 260], ['ph', 150, 300]]];
const BIG = [[0.02, 2.35, 90, 208, 900, 'Телефон и компьютер', '#fff'], [0.55, 2.35, 90, 318, 560, 'одновременно', '#ff9f2e'], [41.25, 44.55, 90, 150, 560, 'Один заказ', '#fff'], [41.92, 44.55, 90, 290, 600, 'Два экрана', '#ff9f2e'], [44.75, 50.7, 90, 330, 900, 'А вы где ведёте', '#fff'], [45.4, 50.7, 90, 500, 600, 'заказы?', '#ff9f2e'], [48.7, 50.7, 90, 1390, 780, 'Напишите!', '#fff']];
const CAPY = [[0, 1225], [2.4, 960], [5.0, 1490], [7.8, 1452], [12.5, 1010], [14.75, 770], [16.95, 1452], [19.65, 770], [22.25, 1240], [23.95, 1180], [26.48, 1452, 0.01], [33.7, 735, 0.01], [36.8, 1452, 0.01], [38.35, 770], [40.9, 1490, 0.01]];
const NOCAP = [[38.32, 38.58], [44.7, 99]];
let BOX;
const at = (K, t, d0) => { let s = K[0].slice(2); for (const [a, d, ...to] of K) { if (t < a) break; const k = io((t - a) / d), v = to[0] === 'stand' ? stand(t) : to; s = (s[0] === 'stand' ? stand(t) : s).map((x, i) => lerp(x, v[i], k)); } return s; };
const breathe = (t) => 1 + 0.004 * Math.sin(t * 0.9);
const U = 907.6 / 1440;
const pcCam = (t) => { const [s, x, y, X, Y] = at(PC, t); return [s * breathe(t), x, y, X, Y]; };
const stage = (t) => { const [s, x, y, X, Y] = pcCam(t), z = s / U; return [z, X - (Q.pc[0][0] + x * U) * z, Y - (Q.pc[0][1] + (y * 570.5) / 900) * z]; };
const stand = (t) => { const [z, ox, oy] = stage(t), q = Q.phone, cx = q.reduce((a, b) => a + b[0], 0) / 4, cy = q.reduce((a, b) => a + b[1], 0) / 4; return [0.33 * z, 195, 422, ox + cx * z, oy + cy * z, 5.6, 0.945]; };
const phCam = (t) => at(PH.map((k) => (k.length === 8 ? [...k, 1] : k)), t);
const place = (w, t) => { if (typeof w === 'string') { const b = BOX[w]; w = [b[0], b[1] + b[3] / 2, b[2] + b[4] / 2]; } const [s, x, y, X, Y] = w[0] === 'pc' ? pcCam(t) : phCam(t); return [X + (w[1] - x) * s, Y + (w[2] - y) * s]; };
/** Четыре угла → matrix3d для прямоугольника w×h. */
function quad(w, h, [a, b, c, d]) {
  const [x0, y0] = a, [x1, y1] = b, [x2, y2] = c, [x3, y3] = d, dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3, D = dx1 * dy2 - dx2 * dy1, g = (dx3 * dy2 - dx2 * dy3) / D, i = (dx1 * dy3 - dx3 * dy1) / D;
  return `matrix3d(${[(x1 - x0 + g * x1) / w, (y1 - y0 + g * y1) / w, 0, g / w, (x3 - x0 + i * x3) / h, (y3 - y0 + i * y3) / h, 0, i / h, 0, 0, 1, 0, x0, y0, 0, 1].join(',')})`;
}
const show = (e, o) => { e.style.opacity = o; e.style.visibility = o > 0.003 ? 'visible' : 'hidden'; };
const html = (e, h) => { if (e._h !== h) { e._h = h; e.innerHTML = h; } };
const pend = [], img = (el, src) => { if (el._s === src) return; el._s = src; el.src = src; pend.push(el.decode().catch(() => { throw new Error('нет кадра ' + src); })); };
const frame = (c, d, m) => { const F = C[c][d].frames; let a = 0, b = F.length - 1; while (a < b) { const q = (a + b + 1) >> 1; F[q][0] <= m ? (a = q) : (b = q - 1); } return `../build/clips/${c}-${d}/${F[a][1]}`; };
const mapTo = (K, t) => { let i = 0; while (i < K.length - 2 && t > K[i + 1][0]) i++; return lerp(K[i][1], K[i + 1][1], clamp((t - K[i][0]) / (K[i + 1][0] - K[i][0]))); };
const mapBack = (K, m) => { let i = 0; while (i < K.length - 2 && m > K[i + 1][1]) i++; return lerp(K[i][0], K[i + 1][0], clamp((m - K[i][1]) / (K[i + 1][1] - K[i][1] || 1))); };
const fit = (b) => { const e = document.createElement('div'); e.className = 't'; e.style.fontSize = '100px'; e.textContent = b[5]; $('#s').append(e); const w = e.offsetWidth; e.remove(); return Math.floor((100 * b[4]) / w); };
let TAPS;
const ICON = { phone: '<rect x="28" y="6" width="44" height="88" rx="10"/><path d="M44 80h12"/>', pc: '<rect x="8" y="14" width="84" height="54" rx="8"/><path d="M50 68v18M32 88h36"/>', book: '<path d="M22 10h52a6 6 0 0 1 6 6v68a6 6 0 0 1-6 6H22zM36 10v80M50 32h16M50 48h16"/>' };
async function seek(t) {
  pend.length = 0; let i = S.length - 1; while (i > 0 && S[i].a > t) i--; const cur = S[i], m = mapTo(cur.K, t);
  const phs = cur.c === 'arrows' ? S[0] : cur, pm = cur.c === 'arrows' ? S[0].K.at(-1)[1] : cur.c === 'accept' && t > 2.62 ? Math.max(m, 1280) : m, mp = cur.c === 'pay' ? Math.min(m, C.pay.pc.marks.paid - 10) : m;
  // верстак и экраны
  const [z, ox, oy] = stage(t); $('#stage').style.transform = `translate(${ox}px,${oy}px) scale(${z})`; img($('#pi'), frame(cur.c, 'pc', mp));
  const ph = $('#phone'), pc = phCam(t), h = HAND.find(([a, b]) => t >= a && t < b), sv = !h; show($('#emp'), h ? (h[0] < 0 ? 1 : p(t, h[0], 0.12)) * (1 - p(t, h[1] - 0.18, 0.18)) : 0); img($('#si'), frame(phs.c, 'phone', pm));
  // телефон в руке
  const [s, px, py, X, Y, rot, sy] = pc; const on = !sv; show(ph, on ? 1 : 0);
  if (on) {
    img($('#hi'), frame(phs.c, 'phone', pm)); ph.style.transform = `translate(${X}px,${Y}px) rotate(${rot}deg) scale(${(s * breathe(t + 2)) / 3},${(s * sy * breathe(t + 2)) / 3}) translate(${-px * 3}px,${-py * 3}px)`; html($('#clk'), phs.clock);
    show($('#wifi'), t > 17.3 && t < 19.75 ? 0.18 : 1); $('#wifi').setAttribute('opacity', t > 17.3 && t < 19.75 ? 0.18 : 1);
    const cam = $('#cam'), k = p(t, 18.45, 0.12) * (1 - p(t, 18.98, 0.12)); show(cam, k); cam.firstChild.style.filter = t > 18.76 && t < 18.84 ? 'brightness(0)' : 'none';
  }
  // касание
  const tap = TAPS.find((x) => x.on === 'phone' && t > x.T - 0.34 && t < x.T + 0.3), f = $('#fin'), r = $('#rip');
  if (tap && on) { const n = p(t, tap.T - 0.34, 0.26), g = 90 * (1 - out(n)), q = p(t, tap.T, 0.38); show(f, Math.min(1, n * 1.7) * (1 - p(t, tap.T + 0.12, 0.18))); f.style.transform = `translate(${tap.x * 3 + g}px,${tap.y * 3 + g * 1.4}px) scale(${t >= tap.T && t < tap.T + 0.12 ? 0.8 : lerp(1.25, 1, n)}) translate(-75px,-75px)`; show(r, q > 0 && q < 1 ? 1 - q : 0); r.style.transform = `translate(${tap.x * 3}px,${tap.y * 3}px) scale(${0.8 + 1.5 * out(q)}) translate(-75px,-75px)`; } else { show(f, 0); show(r, 0); }
  // мышь
  const M = C[cur.c].pc.mouse, cu = $('#cur'), rp = $('#rp'); const zs = pcCam(t)[0];
  if (M.length > 2 && cur.c !== 'arrows' && t < 40.95) { let j = 0; while (j < M.length - 1 && M[j + 1][0] <= m) j++; const a = M[j], b = M[j + 1] || a, k = b === a ? 0 : clamp((m - a[0]) / Math.max(1, b[0] - a[0])); const x = lerp(a[1], b[1], b[0] - a[0] > 120 ? 0 : k), y = lerp(a[2], b[2], b[0] - a[0] > 120 ? 0 : k), big = clamp(1.7 / zs, 1, 2.2); show(cu, 1); cu.style.transform = `translate(${x - 5 * big}px,${y - 3 * big}px) scale(${big})`; } else show(cu, 0);
  const ck = TAPS.find((x) => x.on === 'pc' && x.k !== 'key' && t >= x.T && t < x.T + 0.4); if (ck) { const q = p(t, ck.T, 0.4); show(rp, 1 - q); rp.style.transform = `translate(${ck.x}px,${ck.y}px) scale(${0.5 + 1.6 * out(q)}) translate(-22px,-22px)`; } else show(rp, 0);
  // рамки
  const g = RING.find((x) => t >= x[0] && t < x[1]), draw = (e, u) => { const [, x, y, w, h] = BOX[g[3]], k = out(p(t, g[0], 0.24)), o = 14 * (1 - k) + 4; show(e, k * (1 - p(t, g[1] - 0.14, 0.14))); e.style.cssText += `;left:${(x - o) * u}px;top:${(y - o) * u}px;width:${(w + 2 * o) * u}px;height:${(h + 2 * o) * u}px`; };
  html($('#rings'), '<div class="a rg"></div>'); g?.[2] === 'pc' ? draw($('#rings').firstChild, 1) : show($('#rings').firstChild, 0); g?.[2] === 'ph' ? draw($('#phr'), 3) : show($('#phr'), 0);
  // перелёт
  const J = JUMP.find((x) => t >= x[0] && t < x[1] + 0.12);
  if (J) { const [x0, y0] = place(J[2], t), [x1, y1] = place(J[3], t), k = io(p(t, J[0], J[1] - J[0])), k0 = io(p(t, J[0] + 0.12, J[1] - J[0])); const bx = Math.max(x0, x1) + 190, by = (y0 + y1) / 2, P = (q) => [(1 - q) ** 2 * x0 + 2 * q * (1 - q) * bx + q * q * x1, (1 - q) ** 2 * y0 + 2 * q * (1 - q) * by + q * q * y1]; const pts = Array.from({ length: 13 }, (_, n) => P(lerp(k0, k, n / 12)).map((v) => v.toFixed(1)).join(' ')); $('#jp').setAttribute('d', 'M' + pts.join('L')); const [a, b] = P(k); $('#jc').setAttribute('cx', a); $('#jc').setAttribute('cy', b); show($('#jmp'), 1 - p(t, J[1], 0.12)); } else show($('#jmp'), 0);
  // клавиша
  const kk = $('#keys'), ks = TAPS.filter((x) => x.c === 'arrows'); html(kk, '<div class="a key" style="left:445px;top:1190px">↓</div>'); const kv = out(p(t, 10.6, 0.25)) * (1 - p(t, 12.4, 0.12)), kd = ks.reduce((a, x) => Math.max(a, t >= x.T - 0.05 ? 1 - p(t, x.T + 0.07, 0.12) : 0), 0); show(kk.firstChild, kv); kk.firstChild.style.transform = `translateY(${60 * (1 - kv) + 14 * kd}px)`; kk.firstChild.style.boxShadow = `0 ${18 - 14 * kd}px 0 #c4c4cc, 0 ${40 - 20 * kd}px 60px rgba(0,0,0,.35)`;
  // сеть
  const n = $('#net'), off = t < 19.75; const nv = out(p(t, 17.3, 0.25)) * (1 - p(t, 20.75, 0.2)); show(n, t > 17.3 ? nv : 0); html(n, off ? 'Нет интернета' : 'Снова на связи'); n.style.background = off ? '#d70015' : '#1f8a3b'; n.style.cssText += `;left:${540 - n.offsetWidth / 2}px;top:150px`; n.style.transform = `translateY(${-40 * (1 - out(p(t, 17.3, 0.25)))}px) scale(${1 + 0.08 * Math.sin(Math.PI * p(t, 19.75, 0.3))})`;
  // ярлык части
  html($('#tags'), '<div class="a chip" style="left:90px;top:104px">Часть 1 · Версия на ПК</div>'); show($('#tags').firstChild, 1 - p(t, 2.3, 0.18));
  // слова
  show($('#dim'), 0.25 * (1 - p(t, 2.2, 0.4)) + 0.3 * p(t, 41.0, 0.3) + 0.42 * p(t, 44.6, 0.4) + 0.24 * p(t, 50.7, 0.3)); $('#dim').style.zIndex = '';
  html($('#bigs'), BIG.map((b) => `<div class="t a" style="left:${b[2]}px;top:${b[3]}px;font-size:${(b[7] ||= fit(b))}px;color:${b[6]}">${b[5]}</div>`).join(''));
  [...$('#bigs').children].forEach((e, j) => { const [a, y] = BIG[j], k = a < 0.1 ? 1 : out(p(t, a - 0.06, 0.24)), q = p(t, y, 0.18); show(e, t < a - 0.06 && a > 0.1 ? 0 : Math.min(1, k * 1.6) * (1 - q)); e.style.transform = `translate(${-60 * q}px,${36 * (1 - k)}px) scale(${lerp(1.18, 1, k) * (j === BIG.length - 1 && t > 49.1 ? 1 + 0.03 * Math.sin((t - 49.1) * 5.86) ** 2 : 1)})`; });
  html($('#ask'), [['phone', 'Телефон'], ['pc', 'Компьютер'], ['book', 'Тетрадь']].map(([a, b], j) => `<div class="a big" style="top:${760 + j * 200}px"><svg viewBox="0 0 100 100" fill="none" stroke="#1c1c1e" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">${ICON[a]}</svg>${b}</div>`).join(''));
  [...$('#ask').children].forEach((e, j) => { const a = [46.5, 47.15, 47.95][j], k = spring(p(t, a - 0.05, 0.5)); show(e, Math.min(1, k * 2) * (1 - p(t, 50.7, 0.18))); e.style.transform = `scale(${lerp(0.7, 1, k)})`; });
  html($('#end'), '<div class="a" style="left:0;top:660px;width:1080px;text-align:center"><img src="../../../app/public/icon-512.png" style="width:250px;border-radius:58px;box-shadow:0 0 0 3px #48484c"><div style="font:800 104px/1.2 One;color:#fff;letter-spacing:-.04em;margin-top:40px">MyGarage</div><div style="font:600 48px/1.4 One;color:#d4d4da">телефон и ПК для автосервиса</div></div>');
  const lg = out(p(t, 50.85, 0.35)), en = $('#end').firstChild; show(en, lg); en.style.transform = `translateY(${50 * (1 - lg)}px)`;
  // подписи
  const L = W.phrases; let q = -1; L.forEach((x, j) => { if (x[1][0][1] - 0.05 <= t) q = j; }); const c = L[q], cz = c && c[1].at(-1)[2] + 0.3, nx = L[q + 1]?.[1][0][1], cy = CAPY.reduce((a, [b, y, d = 0.4]) => (t < b ? a : lerp(a, y, io(p(t, b, d)))), 1452);
  if (c && t < Math.max(cz, Math.min(nx || 0, cz + 0.35)) && !NOCAP.some(([a, b]) => t >= a && t < b)) { html($('#cap'), `<div>${c[1].map((w) => `<span>${w[0]}</span>`).join('')}</div>`); show($('#cap'), 1); [...$('#cap').firstChild.children].forEach((e, j) => (e.style.opacity = lerp(0.42, 1, p(t, c[1][j][1] - 0.05, 0.09)))); $('#cap').style.top = cy + 'px'; $('#cap').firstChild.style.transform = `scale(${lerp(0.93, 1, out(p(t, c[1][0][1] - 0.05, 0.16))) * Math.min(1, 908 / $('#cap').firstChild.offsetWidth)})`; } else show($('#cap'), 0);
  await Promise.all(pend);
}
window.ready = (async () => {
  const js = async (f) => (await fetch(f)).json(); W = await js('words.json'); Q = await js('plate.json'); BOX = await js('boxes.json');
  for (const [, c] of SEG) { C[c] = { pc: await js(`../build/clips/${c}-pc/clip.json`) }; if (c !== 'arrows') C[c].phone = await js(`../build/clips/${c}-phone/clip.json`); }
  const evs = (c, d) => (C[c][d]?.ev || []).filter((e) => d === 'pc' ? e.k !== 'key' || c === 'arrows' : e.k === 'tap');
  const ms = (c, v) => { if (typeof v === 'number') return v; const [, n, j, d] = v.match(/^([a-z]+)(\d*)([+-]\d+)?$/); const b = j ? evs(c, n === 'ph' ? 'phone' : 'pc')[+j]?.t : C[c].pc.marks[n]; if (b == null) throw new Error(c + ' ' + v); return Math.max(0, b + Number(d || 0)); };
  S = SEG.map(([a, c, clock, K]) => ({ a, c, clock, K: K.map(([t, v]) => [t, ms(c, v)]) })); S.forEach((s) => s.K.forEach((k, i) => i && k[1] < s.K[i - 1][1] && console.log('нет порядка', s.c, k)));
  TAPS = S.flatMap((s, i) => ['pc', 'phone'].flatMap((d) => evs(s.c, d).map((e) => ({ ...e, c: s.c, m: e.t, T: mapBack(s.K, e.t) })).filter((e) => e.m <= s.K.at(-1)[1] && e.m >= s.K[0][1] && e.T < (S[i + 1]?.a ?? 99))));
  $('#pcs').style.transform = quad(1440, 900, Q.pc); $('#phs').style.transform = quad(390, 844, Q.phone) + ' translate(-5px,-5px)';
  await Promise.all([document.fonts.load('10px Osw', 'Аa'), document.fonts.load('800 10px One', 'Аa'), $('#plate').decode(), $('#cam .v').decode()]);
  const say = (n, t, g = 1) => EV.push([+t.toFixed(3), n, g]);
  TAPS.forEach((x) => say(x.k === 'key' ? 'key' : 'tap', x.T, x.k === 'key' ? 1.6 : x.on === 'pc' ? 0.7 : 1));
  for (const [c, d, a, b] of [['add', 'phone', 13.6, 14.3], ['price', 'pc', 23.0, 23.75]]) (C[c][d].ev || []).filter((e) => e.k === 'key').forEach((e) => { const T = mapBack(S.find((s) => s.c === c).K, e.t); if (T >= a - 0.05 && T <= b + 0.05) say('key', T, 0.9); });
  say('hit', 0.02, 0.9); JUMP.forEach(([a, b]) => { say('swish', a, 1); say('ok', b, 0.75); });
  [[2.3, 0.7], [5.0, 0.7], [7.95, 0.5], [9.35, 0.4], [12.45, 0.7], [16.95, 0.5], [22.25, 0.4], [26.3, 0.6], [28.3, 0.6], [31.25, 0.4], [32.95, 0.4], [36.6, 0.5], [40.5, 0.7], [50.7, 0.5]].forEach(([a, g]) => say('whoosh', a, g));
  say('shutter', 18.78, 1); say('buzz', 17.3, 0.7); say('pop', 19.75, 0.9); say('pop', 32.55, 1); say('cash', 39.1, 0.9); say('hit', 41.25, 0.4); say('hit', 41.92, 0.5); say('hit', 44.75, 0.4); [46.5, 47.15, 47.95].forEach((a) => say('pop', a, 1)); say('hit', 50.9, 0.7);
  window.EVENTS = EV.sort((a, b) => a[0] - b[0]); return { taps: TAPS.map((x) => [x.c, x.on, x.k, +x.T.toFixed(2), Math.round(x.x || 0), Math.round(x.y || 0)]) };
})();
window.seek = seek;
