/* Монтаж части 2: seek(t) рисует кадр на секунде t. Слова — words.json, касания и отметки — из клипов. */
const $ = (s) => document.querySelector(s), clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a + (b - a) * k;
const out = (k) => 1 - Math.pow(1 - clamp(k), 4), io = (k) => ((k = clamp(k)), k < 0.5 ? 8 * k ** 4 : 1 - Math.pow(-2 * k + 2, 4) / 2), p = (t, a, d) => clamp((t - a) / d);
const spring = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : 1 - Math.pow(2, -9 * k) * Math.cos(k * 9.5));
let W, C = {}, EV = [];
const T = (x) => x / W.tempo + W.offset;
/* клипы: [начало, клип, часы, [[t, мс клипа]…], как входит] */
const SEG = () => [
  [7.1, 'request', '09:14', [[7.1, 0], [10.1, 650], [10.25, 'msg'], [10.95, 'msg+650'], [11.75, 'tap0'], [12.35, 'chat'], [13.1, 'voice-420'], [13.5, 'voice'], [14.15, 'tap1'], [14.45, 'tap1+650'], [15.35, 'toast-150'], [15.75, 'toast+350'], [16.2, 'tap2-250'], [16.62, 'tap2'], [17.3, 'tap2+900'], [18.45, 'tap2+1700']], 'cut'],
  [18.45, 'words', '09:14', [[18.45, 0], [19.5, 480]], 'cut'],
  [19.5, 'request', '09:14', [[19.5, 'tap2+1700'], [21.6, 'tap2+1950']], 'cut'],
  [21.5, 'ask', '09:15', [[21.5, 0], [22.6, 420], [22.95, 'tap0'], [23.5, 'sheet-300'], [24.0, 'sheet-40'], [24.5, 'tap1'], [25.1, 'tap1+620'], [26.1, 'tap2-300'], [26.5, 'tap2'], [27.4, 'tap2+1100']], 'cut'],
  [30.5, 'replies', '09:21', [[30.5, 0], [31.2, 'a'], [32.0, 'a+850'], [32.25, 'c'], [33.0, 'c+900'], [35.6, 'c+1900']], 'cut'],
  [35.6, 'send', '09:22', [[35.6, 0], [36.1, 420], [36.4, 'tap0'], [36.8, 'sheet-900'], [37.15, 'sheet'], [37.45, 'tap1'], [37.9, 'tap1+400']], 'cut'],
  [39.8, 'agree', '09:31', [[39.8, 'row+500'], [40.05, 'row+850'], [40.4, 'tap0'], [40.95, 'agreed-500']], 'cut'],
  [40.95, 'agree', '10:40', [[40.95, 'agreed-500'], [41.35, 'tap1'], [42.05, 'tap1+1300']], 'cut'],
  [42.05, 'oil', '11:40', [[42.05, 0], [42.75, 400], [43.5, 'photo+800'], [44.75, 'photo+1400']], 'push'],
  [44.75, 'oilread', '11:40', [[44.75, 0], [45.05, 'toast-200'], [45.55, 'toast+300'], [46.4, 'tap0-250'], [46.72, 'tap0'], [47.4, 'tap0+900'], [48.05, 'tap0+1900']], 'cut'],
  [48.05, 'last', '11:52', [[48.05, 0], [51.9, 480]], 'cut'],
  [53.3, 'undo', '12:05', [[53.3, 'toast-120'], [53.75, 'toast+350'], [54.3, 'tap0-250'], [54.68, 'tap0'], [55.3, 'tap0+800'], [55.95, 'tap0+1450']], 'cut'],
];
const ms = (c, v) => { if (typeof v === 'number') return v; const [, n, d] = v.match(/^([a-z]+\d*)([+-]\d+)?$/); const b = /^tap/.test(n) ? C[c].taps[+n.slice(3)].t : C[c].marks[n]; if (b == null) throw new Error(c + ' ' + v); return Math.max(0, b + Number(d || 0)); };
/* камера: [когда, за сколько, масштаб, точка экрана → точка кадра, наклон] */
const LOW = [1.6, 195, 422, 540, 2750, 0];
const CAM = [
  [7.0, 0.01, ...LOW], [7.1, 0.7, 1.72, 195, 422, 540, 1150, 0], [8.5, 1.3, 2.15, 195, 330, 540, 900, 0], [10.1, 0.5, 2.6, 195, 300, 540, 810, 0],
  [11.8, 0.6, 2.5, 195, 585, 540, 850, 0], [14.05, 0.5, 2.95, 178, 690, 540, 900, 0], [15.35, 0.4, 2.5, 195, 600, 540, 860, 0], [16.75, 0.6, 2.75, 185, 140, 540, 700, 0], [18.45, 0.01, 2.5, 195, 600, 540, 850, 0], [18.5, 0.9, 2.95, 195, 640, 540, 850, 0], [19.5, 0.01, 2.5, 195, 470, 540, 850, 0], [20.4, 0.9, 1.72, 195, 422, 540, 1150, 0],
  [22.0, 0.65, 2.45, 195, 400, 540, 850, 0], [23.05, 0.6, 1.8, 195, 440, 540, 870, 0], [25.35, 0.6, 2.35, 195, 670, 540, 980, 0], [26.8, 0.5, ...LOW],
  [30.4, 0.01, ...LOW], [30.45, 0.55, 1.72, 195, 422, 540, 1150, 0], [31.0, 0.6, 2.45, 195, 440, 540, 850, 0], [33.75, 0.5, 2.45, 195, 440, 540, 1045, 0], [35.55, 0.4, 1.95, 195, 560, 540, 930, 0], [36.5, 0.45, 1.9, 195, 520, 540, 960, 0], [37.55, 0.4, ...LOW],
  [39.75, 0.01, ...LOW], [39.8, 0.45, 2.35, 195, 440, 540, 850, 0], [40.85, 0.4, 1.95, 195, 560, 540, 920, 0], [41.45, 0.35, 2.5, 195, 280, 540, 800, 0], [42.1, 0.5, 2.0, 195, 500, 540, 900, 0], [43.4, 0.9, 2.5, 195, 560, 540, 830, 0], [45.2, 0.4, 2.7, 195, 640, 540, 880, 0], [46.85, 0.55, 2.45, 195, 400, 540, 850, 0],
  [48.05, 0.01, 1.8, 195, 440, 540, 960, 0], [48.3, 1.5, 2.75, 195, 660, 540, 930, 0], [51.4, 0.45, ...LOW],
  [53.2, 0.01, ...LOW], [53.25, 0.45, 2.0, 195, 560, 540, 1000, 0], [54.74, 0.4, 2.35, 195, 310, 540, 800, 0], [55.42, 0.42, ...LOW],
];
function cam(t) { let s = CAM[0].slice(2); for (const [a, d, ...to] of CAM) { if (t < a) break; const k = io((t - a) / d); s = s.map((x, i) => lerp(x, to[i], k)); } return s; }
const SEG_ON = (t) => (t > 7.05 && t < 27.35) || (t > 30.42 && t < 37.98) || (t > 39.78 && t < 51.88) || (t > 53.22 && t < 55.86);
/* слова-удары: [появление, уход, x, y, размер, текст, цвет] */
let BIG, RING, RAIN, DARK, NOTE;
function setup() {
  BIG = [
    [T(55.76), 53.2, 70, 500, 165, 'Последнее', '#fff'], [T(56.3), 53.2, 70, 681, 165, 'слово — за', '#fff'], [T(56.78), 53.2, 70, 863, 165, 'человеком', '#ff9f2e'],
    [T(60.1), 58.95, 70, 235, 230, 'Часть 3', '#fff'], [T(61.16), 58.95, 74, 500, 84, 'Глазами владельца', '#ff9f2e'],
  ];
  RING = [[T(18.76), T(19.42), 'car'], [14.6, 15.4, 'heard'], [T(19.5), 18.45, 'plate'], [18.55, 19.5, 'words'], [19.55, 20.5, 'parts'], [T(35.34), T(36.2), 'who'], [34.4, 35.45, 'pump'], [T(38.38) + 0.1, 36.15, 'ready'], [41.62, 42.05, 'work'], [45.6, 46.55, 'cam'], [47.25, 48.05, 'oil'], [T(52.8), 51.4, 'btn']];
  NOTE = [[7.55, 8.75, 'Читает ИИ', 1], [40.95, 42.0, '10:40 · Тимур приехал'], [53.6, 54.72, 'Клиент просто спросил цену']];
  DARK = [[-1, 7.1], [27.0, 30.5], [37.6, 39.8], [51.45, 53.25], [55.45, 99]];
  const C1 = 'Клиент', M = 'Магазин', H = 'Механик';
  RAIN = [ // [когда, буква, цвет, от кого, текст | секунды голосового]
    [-3.5, 'Н', '#c9f0cf', C1, 14], [-3, 'S', '#ffc4d0', H, 'Which car first?'], [-2.5, 'Е', '#ffd9b0', C1, 'Вы открыты?'], [-2, 'А', '#bfe6ff', C1, 'Доброе утро! Моя готова?'], [-1.5, 'B', '#d9d3ff', M, 32], [-1, 'К', '#ffd9b0', C1, 'А сколько стоит?'], [0.12, 'R', '#ffc4d0', H, 'Boss, oil finish'], [0.42, 'М', '#c9f0cf', C1, 'Скиньте цену ещё раз'], [0.74, 'О', '#bfe6ff', C1, 24], [1.04, 'D', '#d9d3ff', M, 'org or copy?'], [1.3, 'S', '#ffc4d0', H, 'No space, boss'], [1.56, 'Е', '#ffd9b0', C1, 'Кондей посмотрите заодно?'], [1.8, 'П', '#c9f0cf', C1, 41], [2.6, 'И', '#bfe6ff', C1, 'Ну что там?'],
    [T(3.72), 'Т', '#ff9f2e', 'Клиент', 'Можно сегодня заехать?', 1], [T(4.52), 'F', '#ff9f2e', 'Магазин', 'pump 340 boss', 1], [T(5.3), 'R', '#ff9f2e', 'Механик', 'Need filter', 1],
    [T(6.2), 'А', '#bfe6ff', C1, 24], [T(6.42), 'К', '#ffd9b0', C1, 58], [T(6.64), 'H', '#ffc4d0', H, 17], [T(6.88), 'B', '#d9d3ff', M, 41], [T(7.12), 'М', '#c9f0cf', C1, 73],
  ];
}
const BOX = window.BOX = { pump: [18, 391, 354, 88], heard: [10, 706, 326, 52], car: [56, 50, 180, 54], plate: [132, 164, 82, 30], words: [24, 614, 342, 60], work: [138, 119, 146, 22], parts: [20, 434, 350, 118], who: [18, 391, 354, 158], ready: [18, 324, 354, 66], cam: [44, 729, 146, 30], oil: [18, 390, 354, 122], btn: [22, 700, 346, 56] };
const show = (e, o) => { e.style.opacity = o; e.style.visibility = o > 0.003 ? 'visible' : 'hidden'; };
const html = (e, h) => { if (e._h !== h) { e._h = h; e.innerHTML = h; } };
const pend = [];
function img(el, src) { if (el._s === src) return; el._s = src; el.src = src; pend.push(el.decode().catch(() => { throw new Error('нет кадра ' + src); })); }
const frame = (c, m) => { const F = C[c].frames; let a = 0, b = F.length - 1; while (a < b) { const q = (a + b + 1) >> 1; F[q][0] <= m ? (a = q) : (b = q - 1); } return `../build/clips/${c}/${F[a][1]}`; };
const mapTo = (K, t) => { let i = 0; while (i < K.length - 2 && t > K[i + 1][0]) i++; return lerp(K[i][1], K[i + 1][1], clamp((t - K[i][0]) / (K[i + 1][0] - K[i][0]))); };
const mapBack = (K, m) => { let i = 0; while (i < K.length - 2 && m > K[i + 1][1]) i++; return lerp(K[i][0], K[i + 1][0], clamp((m - K[i][1]) / (K[i + 1][1] - K[i][1] || 1))); };
const wave = (n) => Array.from({ length: 26 }, (_, i) => `<u style="height:${10 + Math.round(38 * Math.abs(Math.sin(i * 1.7 + n) * Math.cos(i * 0.6 + n * 2)))}px"></u>`).join('');
let S, TAPS;
async function seek(t) {
  pend.length = 0;
  const light = 1 - DARK.reduce((m, [a, z]) => Math.max(m, out(p(t, a, 0.35)) * (1 - out(p(t, z, 0.45)))), 0);
  const mix = (a, b) => a.map((x, i) => Math.round(lerp(x, b[i], light))).join(','); $('#bg').style.background = `rgb(${mix([28, 28, 30], [226, 226, 231])})`;
  // вступление: чаты сыплются, счётчик растёт
  const go = io(p(t, 7.0, 0.5)), rn = $('#rain'), cn = $('#cnt');
  if (t < 7.55) {
    html(rn, RAIN.map(([, a, c, w, x]) => `<div class="row"><i style="background:${c}">${a}</i><div><b>${w}</b>${typeof x === 'number' ? `<span class="vo"><s></s>${wave(x)}<em>0:${String(x % 60).padStart(2, '0')}</em></span>` : x}</div></div>`).join(''));
    let y = 820; for (let i = RAIN.length - 1; i >= 0; i--) { const [a, , , , , hot] = RAIN[i]; const k = out(p(t, a, 0.24)); const e = rn.children[i]; y -= 146 * k; show(e, k * 1.5 > 1 ? 1 : k * 1.5); e.style.transform = `translateY(${y}px) scale(${lerp(0.7, 1, spring(p(t, a, 0.45)))})`; if (hot) e.lastChild.style.boxShadow = `0 0 0 ${7 * k}px #ff9f2e`; }
    const n = Math.min(47, Math.round(lerp(31, 47, p(t, 0, T(2.02))))); html(cn, `<p>Часть 2 · ИИ читает WhatsApp</p><b>${n}</b><span>непрочитанных<br><em>в WhatsApp</em></span>`); show(cn, 1 - p(t, 6.95, 0.25)); const bump = 1 + 0.12 * Math.sin(Math.PI * p(t, T(2.02), 0.28)); cn.children[1].style.transform = `scale(${bump})`; cn.children[1].style.transformOrigin = '0 60%'; cn.style.transform = `translateY(${-80 * go}px)`;
    show(rn, 1 - p(t, 7.12, 0.3)); rn.style.transform = `translateY(${260 * go}px) scale(${1 - 0.45 * go})`; rn.style.transformOrigin = '50% 70%';
  } else { show(rn, 0); show(cn, 0); }
  // ответы магазинов: сырые слова → что понято
  const sh = $('#shops');
  if (t > 27.1 && t < 30.9) {
    html(sh, `<div class="shop" style="top:330px"><b>Kite Parts</b><div>pump <span>org</span> 340 / <span>copy</span> 180</div><p>оригинал</p><p>копия</p></div><div class="shop" style="top:720px"><b>Camel Auto Parts</b><div><span>no have</span> boss</div><p>нет в наличии</p></div><div class="shop" style="top:1090px"><b>Dune Spares</b><div>thermostat 95</div></div>`);
    const g = p(t, 30.45, 0.25); show(sh, 1 - g); sh.style.transform = `translateY(${-140 * io(g)}px)`;
    [27.28, 28.0, 28.35].forEach((a, i) => { const e = sh.children[i]; show(e, p(t, a, 0.1)); e.style.transform = `scale(${lerp(0.6, 1, spring(p(t, a, 0.5)))})`; });
    const sp = sh.querySelectorAll('div>span'), lb = sh.querySelectorAll('p'); [T(30.96), T(31.62), T(32.34)].forEach((a, i) => { sp[i].style.setProperty('--k', out(p(t, a, 0.22))); const k = spring(p(t, a + 0.06, 0.45)); show(lb[i], p(t, a + 0.06, 0.1)); const w = sp[i].offsetLeft + sp[i].offsetWidth / 2 + (i === 1 ? 0 : 0); lb[i].style.top = '206px'; lb[i].style.left = Math.max(10, w - lb[i].offsetWidth / 2) + 'px'; lb[i].style.transform = `scale(${lerp(0.5, 1, k)})`; });
  } else show(sh, 0);
  // ответ клиента
  const ys = $('#yes'); if (t > 37.7 && t < 40.2) { const typing = t < T(41.3); html(ys, typing ? '<b>Тимур</b><div class="dots"><i></i><i></i><i></i></div>' : '<b>Тимур</b><div>Давай, делай!</div>'); if (typing) [...ys.lastChild.children].forEach((e, i) => { e.style.transform = `translateY(${-16 * Math.max(0, Math.sin(t * 11 - i * 0.9))}px)`; }); const k = typing ? spring(p(t, 37.95, 0.4)) : 0.6 + 0.4 * spring(p(t, T(41.3), 0.45)); const g = p(t, 39.68, 0.2); show(ys, p(t, 37.9, 0.1) * (1 - g)); const b = 1 + 0.045 * Math.sin(Math.PI * p(t, T(42.32), 0.3)); ys.style.transform = `translateY(${-160 * io(g)}px) scale(${lerp(0.55, 1, k) * b})`; } else show(ys, 0);
  // наценка
  const ca = $('#calc'); if (t > 33.8 && t < 35.9) { html(ca, '<div><small>Помпа, магазин</small>340</div><div><em>→</em></div><div><small>Клиенту, с VAT</small><em>393.75</em></div>'); const k = out(p(t, 33.95, 0.35)), g = p(t, 35.5, 0.2); show(ca, k * (1 - g)); ca.style.transform = `translateY(${-70 * (1 - k) - 60 * g}px)`; [...ca.children].forEach((e, i) => show(e, i ? p(t, T(36.9) + 0.1 * i, 0.12) : 1)); } else show(ca, 0);
  // пояснение над телефоном
  const nt = NOTE.find(([a, z]) => t >= a && t < z + 0.25), ne = $('#note');
  if (nt) { html(ne, nt[3] ? `<div class="t" style="font-size:112px;margin-top:-14px;color:#1c1c1e">${nt[2]}</div>` : `<div class="chip">${nt[2]}</div>`); const k = out(p(t, nt[0], 0.28)), g = p(t, nt[1], 0.18); show(ne, k * (1 - g)); ne.style.transform = `translateY(${36 * (1 - k) - 40 * g}px)`; } else show(ne, 0);
  // слова-удары
  html($('#big'), BIG.map((b) => `<div class="t abs" style="left:${b[2]}px;top:${b[3]}px;font-size:${b[4]}px;color:${b[6]}">${b[5]}</div>`).join(''));
  [...$('#big').children].forEach((e, i) => { const [a, z] = BIG[i]; const k = out(p(t, a - 0.06, 0.24)), g = p(t, z, 0.18); show(e, t < a - 0.06 ? 0 : Math.min(1, k * 1.6) * (1 - g)); e.style.transform = `translate(${-60 * g}px,${36 * (1 - k)}px) scale(${lerp(1.22, 1, k)})`; });
  // телефон
  const [s, px, py, X, Y, rot] = cam(t); const vis = SEG_ON(t); const ph = $('#phone'); show(ph, vis && Y < 2700 ? 1 : 0);
  if (vis) {
    const drift = 1 + 0.005 * Math.sin(t * 0.9); ph.style.transform = `translate(${X}px,${Y}px) rotate(${rot}deg) scale(${(s * drift) / 3}) translate(${-px * 3}px,${-py * 3}px)`;
    let i = S.length - 1; while (i > 0 && S[i].a > t) i--; const cur = S[i], prev = S[i - 1]; const fr = $('#fr'); if (!fr.children.length) fr.innerHTML = '<img><img>';
    const [A, B] = fr.children; const k = cur.how === 'cut' ? 1 : p(t, cur.a, 0.42), e = out(k);
    if (k < 1 && prev) { img(A, frame(prev.c, mapTo(prev.K, t))); show(A, 1); A.style.transform = `translateX(${-340 * e}px)`; } else show(A, 0);
    img(B, frame(cur.c, mapTo(cur.K, t))); show(B, 1); B.style.transform = cur.how === 'push' ? `translateX(${1170 * (1 - e)}px)` : 'none';
    html($('#clk'), cur.clock);
    const tap = TAPS.find((x) => x.s === cur && t > x.T - 0.34 && t < x.Z + 0.3); const f = $('#fin'), r = $('#rip');
    if (tap) { const near = p(t, tap.T - 0.34, 0.26); let [x, y] = [tap.x, tap.y]; if (tap.path) { const m = mapTo(tap.K, t); const q = tap.path.filter((v) => v[0] <= m).pop() || [0, tap.x, tap.y]; [x, y] = [q[1], q[2]]; }
      const down = t >= tap.T && t <= tap.Z + 0.09; const from = 90 * (1 - out(near)); show(f, Math.min(1, near * 1.7) * (1 - p(t, tap.Z + 0.1, 0.18))); f.style.transform = `translate(${x * 3 - 75 + from}px,${y * 3 - 75 + from * 1.4}px) scale(${down ? 0.8 : lerp(1.25, 1, near)})`;
      const q = p(t, tap.T, 0.38); show(r, !tap.path && q > 0 && q < 1 ? 1 - q : 0); r.style.transform = `translate(${tap.x * 3 - 75}px,${tap.y * 3 - 75}px) scale(${0.8 + 1.5 * out(q)})`; } else { show(f, 0); show(r, 0); }
    if (t > 49.3 && t < 51.6) { const k3 = out(p(t, 49.75, 0.45)), k4 = io(p(t, 50.65, 0.5)); show(f, k3 * (1 - p(t, 50.95, 0.25))); f.style.transform = `translate(${330 * 3 - 75 + 120 * (1 - k3) + 150 * k4}px,${728 * 3 - 75 + 260 * (1 - k3) + 330 * k4 + 7 * Math.sin(t * 6)}px) scale(1.15)`; } // палец подошёл к кнопке и ушёл, не нажав
    const g = RING.find(([a, z]) => t >= a && t < z); const ge = $('#ring'); if (g && BOX[g[2]]) { const [bx, by, bw, bh] = BOX[g[2]]; const k2 = out(p(t, g[0], 0.22)); const o = 24 * (1 - k2); show(ge, k2 * (1 - p(t, g[1] - 0.12, 0.12))); ge.style.cssText += `;left:${bx * 3 - o}px;top:${by * 3 - o}px;width:${bw * 3 + 2 * o}px;height:${bh * 3 + 2 * o}px;border-radius:${Math.min(45, bh * 1.5)}px`; } else show(ge, 0);
  }
  // часть 3: телефон владельца, затем знак
  const ow = $('#own'); if (t > 55.6 && t < 59.35) { const k = out(p(t, 55.72, 0.65)), g = io(p(t, 58.9, 0.38)); show(ow, 1); const sc = lerp(1.02, 1.1, p(t, 55.5, 3.6)); ow.style.transform = `translate(${540 - 390 * sc}px,${lerp(2000, 760, k) + 1300 * g}px) scale(${sc})`; } else show(ow, 0);
  html($('#end'), `<div class="abs" style="left:0;top:700px;width:1080px;text-align:center"><img src="../../../app/public/icon-512.png" style="width:250px;border-radius:58px;box-shadow:0 0 0 3px #48484c"><div style="font:800 104px/1.2 One;color:#fff;letter-spacing:-.04em;margin-top:40px">MyGarage</div><div style="font:550 46px/1.4 One;color:#a9a9b0">приложение для автосервиса</div></div>`);
  const lg = out(p(t, 59.2, 0.35)), en = $('#end').firstChild; show(en, lg); en.style.transform = `translateY(${50 * (1 - lg)}px)`;
  // подписи
  const L = W.phrases; let i = -1; L.forEach((x, n) => { if (T(x[1][0][1]) - 0.05 <= t) i = n; }); const c = L[i]; const cz = c && T(c[1].at(-1)[2]) + 0.3; const nx = L[i + 1] && T(L[i + 1][1][0][1]);
  if (c && c[0] !== 'q' && t < Math.max(cz, Math.min(nx || 0, cz + 0.35)) && t < 59.22) { html($('#cap'), `<div>${c[1].map((w) => `<span>${w[0]}</span>`).join('')}</div>`); show($('#cap'), 1); [...$('#cap').firstChild.children].forEach((e, n) => (e.style.opacity = lerp(0.42, 1, p(t, T(c[1][n][1]) - 0.05, 0.09)))); const k = out(p(t, T(c[1][0][1]) - 0.05, 0.16)); $('#cap').style.top = '1452px'; $('#cap').firstChild.style.transform = `scale(${lerp(0.93, 1, k)})`; } else show($('#cap'), 0);
  await Promise.all(pend);
}
window.ready = (async () => {
  W = await (await fetch('words.json')).json(); const b = await fetch('boxes.json'); if (b.ok) Object.assign(BOX, await b.json()); setup();
  for (const c of new Set(SEG().map((x) => x[1]))) { const r = await fetch(`../build/clips/${c}/clip.json`); if (r.ok) C[c] = await r.json(); else console.log('нет клипа ' + c); }
  S = SEG().filter((x) => C[x[1]]).map(([a, c, clock, K, how]) => ({ a, c, clock, how, K: K.map(([t, v]) => [t, ms(c, v)]) }));
  S.forEach((s) => s.K.forEach((k, i) => i && k[1] < s.K[i - 1][1] && console.log('нет порядка', s.c, k)));
  TAPS = S.flatMap((s, i) => C[s.c].taps.map((x) => { const e = x.path ? x.path.at(-1)[0] : x.t; return { ...x, K: s.K, T: mapBack(s.K, x.t), Z: mapBack(s.K, e), m: x.t, s }; }).filter((x) => x.m >= s.K[0][1] && x.m < s.K.at(-1)[1] && x.T < (S[i + 1]?.a ?? 99)));
  await Promise.all([document.fonts.load('10px Osw', 'Аa'), document.fonts.load('800 10px One', 'Аa')]); await Promise.all([...document.images].filter((x) => x.src).map((x) => x.decode()));
  const say = (n, t, g = 1) => EV.push([+t.toFixed(3), n, g]);
  TAPS.forEach((x) => say(x.path ? 'swish' : 'tap', x.T, x.path ? 0.35 : 1)); RAIN.forEach((x) => x[0] > 0 && say('pop', x[0], x[5] ? 1.2 : 0.7));
  say('hit', T(2.02), 0.9); say('whoosh', 6.95, 0.9); say('pop', 10.25, 1.2); say('pop', 13.12, 1); say('pop', 13.5, 1); say('ok', 15.4, 0.8); say('ok', 14.5, 0.5); say('whoosh', 26.75, 0.7); [27.28, 28.0, 28.35].forEach((a) => say('pop', a, 1.2)); [30.96, 31.62, 32.34].forEach((a) => say('marker', T(a), 0.6)); say('whoosh', 30.4, 0.6); say('cash', T(37.36), 0.5); say('whoosh', 37.5, 0.7); say('pop', 37.95, 0.8); say('pop', T(41.36), 1.4); say('hit', T(42.32), 0.7); say('ok', 40.75, 0.7); say('whoosh', 42.0, 0.4); say('pop', 42.8, 1.2); say('ok', 45.05, 0.7); say('whoosh', 51.35, 0.7); say('hit', T(56.78), 0.9); say('whoosh', 53.2, 0.5); say('swish', 54.8, 1); say('whoosh', 55.42, 0.7); say('hit', T(60.1), 0.5); say('hit', 59.25, 0.5);
  window.EVENTS = EV.sort((a, b) => a[0] - b[0]); return { taps: TAPS.map((x) => [x.s.c, +x.T.toFixed(2), Math.round(x.x), Math.round(x.y), x.path ? 'вести' : '']) };
})();
window.seek = seek;
