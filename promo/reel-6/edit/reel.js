/* Монтаж части 6: seek(t) рисует кадр на секунде t. Два телефона: A — менеджера, B — механика; их экраны — живые записи из build/clips. Слова — words.json. */
const $ = (s) => document.querySelector(s), clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a + (b - a) * k;
const out = (k) => 1 - Math.pow(1 - clamp(k), 4), io = (k) => ((k = clamp(k)), k < 0.5 ? 8 * k ** 4 : 1 - Math.pow(-2 * k + 2, 4) / 2), p = (t, a, d) => clamp((t - a) / d);
const spring = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : 1 - Math.pow(2, -9 * k) * Math.cos(k * 9.5));
const END = 59.1; let W, C = {}, EV = [], S = {}, TAPS = [], BOX = {}, BIG;
/* записи: [с, клип, часы, [[t, мс клипа]…]] */
const SEG = {
  A: [
    [8.4, 'type', '11:20', [[8.4, 0], [10.5, 'tap0'], [11.2, 'type'], [13.12, 'typed'], [13.3, 'tap1'], [13.95, 'there'], [16.3, 'there+850']]],
    [16.3, 'ask', '11:22', [[16.3, 200], [16.75, 'tap0'], [17.1, 'gate'], [19.0, 'gate+800'], [19.15, 'tap1'], [19.45, 'parts']]],
    [19.45, 'ask', '11:22', [[19.45, 'who'], [20.72, 'tap3'], [20.95, 'tap3+20']]], // касание «Запросить подтверждение» на листе — пропущено
    [20.95, 'ask', '11:26', [[20.95, 'tap3+130'], [22.6, 'tap3+131']]],
    [30.3, 'journal', '11:27', [[30.3, 0], [31.45, 'tap0'], [32.0, 'hist'], [34.97, 'hist+600']]],
    [34.97, 'recv', '15:40', [[34.97, 0], [36.3, 'shot-6'], [36.42, 'shot+60'], [36.62, 'tap0'], [36.95, 'type'], [37.5, 'red'], [37.98, 'red+260'], [38.36, 'tap1'], [39.0, 'got']]],
    [41.3, 'cmp', '15:41', [[41.3, 0], [42.15, 'tap0'], [42.75, 'cmp'], [49.45, 'scroll'], [50.0, 'cause'], [52, 'cause+250']]],
  ],
  B: [
    [21.0, 'mech', '11:26', [[21.0, 0], [23.0, 'tap0'], [23.3, 'tap1'], [23.6, 'tap2'], [23.95, 'tap3'], [24.42, 'tap4'], [24.68, 'tap5'], [24.94, 'tap6'], [25.2, 'tap7'], [25.5, 'tap8'], [25.78, 'list'], [27.6, 'tap9'], [27.86, 'picked'], [28.12, 'tap10'], [28.36, 'sheet'], [28.62, 'tap11'], [29.6, 'done'], [31.2, 'done+5']]],
    [38.4, 'mred', '15:40', [[38.4, 0], [39.18, 'wake'], [39.2, 'red+300'], [41.9, 'red+1000']]],
  ],
};
const ms = (c, v) => { if (typeof v === 'number') return v; const [, n, d] = v.match(/^([a-z]+\d*)([+-]\d+)?$/); const b = /^tap/.test(n) ? C[c].taps[+n.slice(3)]?.t : C[c].marks[n]; if (b == null) throw new Error(c + ' ' + v); return Math.max(0, b + Number(d || 0)); };
/* камера телефона: [когда, за сколько, масштаб, точка экрана → точка кадра, наклон] */
const CAM = {
  A: [
    [-1, 0.01, 1.7, 195, 422, 540, 2750, 0], [8.42, 0.75, 1.62, 195, 422, 540, 890, 0], [9.95, 0.6, 2.1, 195, 640, 540, 1000, 0], [10.75, 0.5, 2.5, 195, 700, 540, 1020, 0], [13.4, 0.5, 2.6, 195, 360, 540, 860, 0], [16.05, 0.5, 2.5, 195, 480, 540, 880, 0], [16.85, 0.45, 2.45, 195, 650, 540, 860, 0], [19.2, 0.4, 2.45, 195, 600, 540, 860, 0],
    [20.95, 0.6, 1.12, 195, 422, 275, 860, -3], [22.2, 0.5, 1.12, 195, 422, -420, 860, -8],
    [30.2, 0.01, 1.9, 195, 422, -560, 860, 0], [30.36, 0.46, 2.45, 195, 330, 540, 800, 0], [31.75, 0.5, 2.2, 195, 0, 540, 244, 0], [34.8, 0.2, 2.4, 195, 600, 540, 880, 0], [36.48, 0.42, 3.4, 195, 480, 540, 1115, 0], [37.46, 0.34, 2.4, 195, 600, 540, 880, 0], [38.42, 0.5, 1.12, 195, 422, 275, 860, -3], [39.35, 0.5, 1.12, 195, 422, -420, 860, -8],
    [41.2, 0.01, 1.9, 195, 422, -560, 860, 0], [41.36, 0.46, 2.3, 195, 380, 540, 860, 0], [42.5, 0.5, 2.2, 195, 530, 540, 870, 0], [47.4, 0.5, 2.1, 195, 0, 540, 446, 0], [51.62, 0.32, 1.9, 195, 0, 540, 2100, 0],
  ],
  B: [
    [-1, 0.01, 1.12, 195, 422, 1500, 860, 8], [20.95, 0.6, 1.12, 195, 422, 805, 860, 3], [22.2, 0.5, 1.85, 195, 330, 540, 830, 0], [25.6, 0.5, 2.45, 195, 640, 540, 880, 0], [28.75, 0.45, 2.45, 195, 330, 540, 760, 0], [30.36, 0.46, 2.1, 195, 330, 1640, 760, 6],
    [38.2, 0.01, 1.12, 195, 422, 1500, 860, 8], [38.42, 0.5, 1.12, 195, 422, 805, 860, 3], [39.3, 0.5, 2.3, 195, 600, 540, 850, 0], [41.36, 0.46, 2.1, 195, 600, 1640, 850, 6],
  ],
};
const ON = { A: [[8.4, 22.75], [30.3, 39.9], [41.3, 52.2]], B: [[20.95, 30.95], [38.3, 41.95]] };
const cam = (w, t) => { const K = CAM[w]; let s = K[0].slice(2); for (const [a, d, ...to] of K) { if (t < a) break; const k = io((t - a) / d); s = s.map((x, i) => lerp(x, to[i], k)); } return s; };
const drift = (t) => 1 + 0.005 * Math.sin(t * 0.9);
const onPhone = (w, x, y, t) => { const [s, px, py, X, Y] = cam(w, t), q = s * drift(t); return [X + (x - px) * q, Y + (y - py) * q, q]; };
/* рамки: [с, по, телефон, рамка] */
const RING = [[14.35, 16.0, 'A', 'ask0'], [17.45, 19.0, 'A', 'step'], [26.05, 27.4, 'B', 'opts'], [28.98, 30.35, 'B', 'okay'], [39.7, 41.3, 'B', 'mwrong'], [43.32, 44.25, 'A', 'row0'], [44.32, 45.35, 'A', 'row1'], [45.44, 46.18, 'A', 'row2'], [46.24, 47.35, 'A', 'row3'], [50.15, 51.62, 'A', 'cause']];
/* чёрный полный кадр: снимок с крючком, два сальника, вопрос */
const DARK = [[-1, 8.6], [51.64, 99]];
const TWO = [[2.8, 0.01, 1.32, 538, 1244, 540, 1105], [2.85, 1.7, 1.25, 538, 1244, 540, 1090], [4.62, 0.55, 1.72, 538, 604, 540, 1020], [5.2, 2.0, 1.8, 538, 604, 540, 1040], [7.2, 0.5, 1.0, 540, 960, 540, 960], [51.6, 0.01, 1.0, 540, 960, 540, 960], [51.64, 7.6, 1.06, 540, 960, 540, 960]];
const twoCam = (t) => { let s = TWO[0].slice(2); for (const [a, d, ...to] of TWO) { if (t < a) break; const k = d > 1.5 ? p(t, a, d) : io((t - a) / d); s = s.map((x, i) => lerp(x, to[i], k)); } return s; };
const EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round"><path d="M4 4l16 16M9.900 5.200A10 10 0 0 1 12 5c5 0 8.500 4 10 7a17 17 0 0 1-2.600 3.600M6.500 6.800A16 16 0 0 0 2 12c1.500 3 5 7 10 7a10 10 0 0 0 4.800-1.300M9.900 9.900a3 3 0 0 0 4.200 4.200"/></svg>';
const LOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.400" stroke-linecap="round"><rect x="4.500" y="10.500" width="15" height="10" rx="2.500"/><path d="M8 10.500V7.500a4 4 0 0 1 8 0v3"/></svg>', OKI = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M4.500 12.500l5 5L20 7"/></svg>', NOI = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>', LINK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.400" stroke-linecap="round"><path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.700-5.700l-1.300 1.300M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.700 5.700l1.300-1.300"/></svg>';
/* плашки: [с, по, x, y, фон, цвет, html] — x < 0: по центру */
const G = '#1f9d4d', PILL = [
  [16.5, 17.5, -1, 96, G, '#fff', OKI + 'Клиент и владелец согласны'], [19.55, 20.8, -1, 96, '#1c1c1e', '#fff', 'Main seal — сальник коленвала'],
  [22.5, 25.55, 70, 96, '#1c1c1e', '#fff', 'Телефон механика'], [22.36, 25.55, 570, 96, '#ff9f2e', '#1c1c1e', EYE + 'Цен не видит'],
  [32.05, 34.8, -1, 92, '#1c1c1e', '#fff', LOCK + 'Удалить нельзя'],
  [39.72, 41.3, 70, 96, '#1c1c1e', '#fff', 'Телефон механика'],
  [47.68, 51.62, 70, 96, G, '#fff', OKI + 'Механик прав'], [48.8, 51.62, 70, 206, G, '#fff', OKI + 'Менеджер прав'], [49.85, 51.62, 70, 316, '#e5342b', '#fff', NOI + 'Поставщик прислал другое'],
];
const NOCAP = [[0, 8.92], [34.86, 35.18], [41.45, 41.9], [47.5, 99]], CAPY = [[0, 1452], [22.2, 1512], [25.6, 1452]];
const show = (e, o) => { e.style.opacity = o; e.style.visibility = o > 0.003 ? 'visible' : 'hidden'; };
const html = (e, h) => { if (e._h !== h) { e._h = h; e.innerHTML = h; } };
const pend = []; const img = (el, src) => { if (el._s === src) return; el._s = src; el.src = src; pend.push(el.decode().catch(() => { throw new Error('нет кадра ' + src); })); };
const frame = (c, m) => { const F = C[c].frames; let a = 0, b = F.length - 1; while (a < b) { const q = (a + b + 1) >> 1; F[q][0] <= m ? (a = q) : (b = q - 1); } return `../build/clips/${c}-phone/${F[a][1]}`; };
const mapTo = (K, t) => { let i = 0; while (i < K.length - 2 && t > K[i + 1][0]) i++; return lerp(K[i][1], K[i + 1][1], clamp((t - K[i][0]) / (K[i + 1][0] - K[i][0]))); };
const mapBack = (K, m) => { let i = 0; while (i < K.length - 2 && m > K[i + 1][1]) i++; return lerp(K[i][0], K[i + 1][0], clamp((m - K[i][1]) / (K[i + 1][1] - K[i][1] || 1))); };
const fit = (txt, w) => { const e = document.createElement('div'); e.className = 't abs'; e.style.fontSize = '100px'; e.textContent = txt; $('#s').append(e); const q = e.offsetWidth; e.remove(); return Math.floor((100 * w) / q); };
function setup() {
  BIG = [[0.02, 2.75, 70, 226, 700, 'Привезли', '#fff'], [0.6, 2.75, 70, 392, 940, 'не ту деталь!', '#ff9f2e'], [7.44, 8.62, 70, 150, 940, 'Кто платит?', '#ff9f2e'], [51.98, 57.2, 90, 150, 460, 'А у вас', '#fff'], [52.56, 57.2, 90, 330, 900, 'кто платит', '#fff'], [53.16, 57.2, 90, 575, 900, 'за не ту деталь?', '#ff9f2e'], [56.44, 57.2, 90, 1405, 900, 'Напишите!', '#fff']];
  html($('#big'), BIG.map((b) => `<div class="t abs" style="left:${b[2]}px;top:${b[3]}px;font-size:${fit(b[5], b[4])}px;color:${b[6]}">${b[5]}</div>`).join(''));
  html($('#pills'), PILL.map((b) => `<div class="pill abs" style="${b[2] < 0 ? '' : `left:${b[2]}px;`}top:${b[3]}px;background:${b[4]};color:${b[5]}">${b[6]}</div>`).join('') + `<div class="pill abs" id="link" style="background:#30b35a;color:#fff">${LINK}Ссылка</div>`);
  [...$('#pills').children].forEach((e, i) => { if (PILL[i]?.[2] < 0) e.style.left = (1080 - e.offsetWidth) / 2 + 'px'; });
  html($('#labs'), '<div class="say l abs" style="left:70px;top:96px"><i>Механик</i><b>Я просил задний!</b></div><div class="say g abs" style="right:70px;top:300px"><i>Менеджер</i><b>Ты сказал<br>просто «сальник»!</b></div><div class="lab abs">ЗАДНИЙ<br>нужен был</div><div class="lab abs">ПЕРЕДНИЙ<br>привезли</div>');
  html($('#opts'), ['Механик', 'Менеджер', 'Магазин'].map((x, i) => `<div class="opt abs" style="top:${800 + i * 184}px">${x}</div>`).join(''));
  html($('#end'), '<div class="abs" style="left:0;top:640px;width:1080px;text-align:center"><img src="../../../app/public/icon-512.png" style="width:250px;border-radius:58px;box-shadow:0 0 0 3px #48484c"><div style="font:800 104px/1.2 One;color:#fff;letter-spacing:-.04em;margin-top:40px">MyGarage</div><div style="font:550 46px/1.4 One;color:#a9a9b0">приложение для автосервиса</div></div>');
}
function phone(w, t) {
  const e = $('#' + w), on = ON[w].some(([a, z]) => t >= a && t < z); show(e, on ? 1 : 0); if (!on) return;
  const [s, px, py, X, Y, rot] = cam(w, t), L = S[w], q = (a) => e.querySelector(a); const buzz = w === 'A' && t > 37.72 && t < 38.02 ? 13 * Math.sin((t - 37.72) * 75) * (1 - p(t, 37.72, 0.3)) : w === 'B' && t > 39.2 && t < 39.5 ? 9 * Math.sin((t - 39.2) * 75) : 0;
  e.style.transform = `translate(${X + buzz}px,${Y}px) rotate(${rot}deg) scale(${(s * drift(t)) / 3}) translate(${-px * 3}px,${-py * 3}px)`;
  let i = L.length - 1; while (i > 0 && L[i].a > t) i--; const cur = L[i]; img(q('.f'), frame(cur.c, mapTo(cur.K, t))); html(q('.clk'), cur.clock);
  const tap = TAPS.filter((x) => x.s === cur && t > x.T - x.lead && t < x.T + 0.3).pop(), f = q('.fin'), r = q('.rip');
  if (tap) { const near = p(t, tap.T - tap.lead, tap.lead * 0.8), down = t >= tap.T && t <= tap.T + 0.09, d = 90 * (1 - out(near)); show(f, Math.min(1, near * 1.7) * (1 - p(t, tap.T + 0.1, 0.18))); f.style.transform = `translate(${tap.x * 3 - 75 + d}px,${tap.y * 3 - 75 + d * 1.4}px) scale(${down ? 0.8 : lerp(1.25, 1, near)})`;
    const k = p(t, tap.T, 0.38); show(r, k > 0 && k < 1 ? 1 - k : 0); r.style.transform = `translate(${tap.x * 3 - 75}px,${tap.y * 3 - 75}px) scale(${0.8 + 1.5 * out(k)})`; } else { show(f, 0); show(r, 0); }
  const g = RING.find((v) => t >= v[0] && t < v[1] && v[2] === w && BOX[v[3]]), ge = q('.rg'); if (g) { const [bx, by, bw, bh] = BOX[g[3]], k = out(p(t, g[0], 0.22)), o = 26 * (1 - k) + 12; show(ge, k * (1 - p(t, g[1] - 0.12, 0.12))); ge.style.cssText += `;left:${bx * 3 - o}px;top:${by * 3 - o}px;width:${bw * 3 + 2 * o}px;height:${bh * 3 + 2 * o}px;border-radius:${Math.min(48, bh * 1.5)}px`; } else show(ge, 0);
}
async function seek(t) {
  pend.length = 0; $('#bg').style.background = '#e2e2e7'; show($('#part'), 1 - p(t, 2.62, 0.18)); phone('A', t); phone('B', t);
  // тёмный полный кадр
  const F = $('#full'), dk = DARK.find(([a, z]) => t >= a && t < z + 0.5);
  if (dk) { const inn = t > 50 ? io(p(t, 51.64, 0.32)) : 1, gone = t > 50 ? 0 : io(p(t, 8.6, 0.45)); show(F, 1); F.style.transform = `translateY(${t > 50 ? 1920 * (1 - inn) : -1920 * gone}px)`;
    const v = t < 2.78; show($('#labs'), v ? 0 : 1); if (v) [...$('#labs').children].forEach((e) => show(e, 0)); show($('#fi'), v ? 1 : 0); show($('#ft'), v ? 0 : 1);
    if (v) { const m = t < 1.85 ? t * 0.95 : 3.98 + (t - 1.85) * 1.05; img($('#fi'), `../build/hook/${String(clamp(Math.round(m * 30) + 1, 1, HOOK)).padStart(3, '0')}.jpg`); const z = 1.02 + 0.03 * t + 0.05 * (1 - out(p(t, 1.85, 0.3))) * (t > 1.85 ? 1 : 0); $('#fi').style.transform = `translate(${540 * (1 - z)}px,${1100 * (1 - z)}px) scale(${z})`; $('#shade').style.background = 'linear-gradient(rgba(12,12,14,.72),rgba(12,12,14,0) 46%)'; }
    else { const [z, x, y, X, Y] = twoCam(t); $('#ft').style.transform = `translate(${X - x * z}px,${Y - y * z}px) scale(${z})`; const d = t > 50 ? 0.8 : lerp(0.12, 0.3, p(t, 7.2, 0.4)); $('#shade').style.background = `rgba(16,16,18,${d})`;
      const [m, n, big, small] = $('#labs').children, k1 = spring(p(t, 2.95, 0.5)), k2 = spring(p(t, 5.46, 0.5)), g = 1 - p(t, 7.2, 0.18); show(m, t < 50 ? Math.min(1, k1 * 2) * g : 0); m.style.transform = `scale(${lerp(0.7, 1, k1)})`; show(n, t < 50 ? Math.min(1, k2 * 2) * g : 0); n.style.transform = `scale(${lerp(0.7, 1, k2)})`;
      [[big, 538, 1244, 3.4, 1], [small, 538, 604, 5.9, 0.62]].forEach(([e, bx, by, a, q0]) => { const k = out(p(t, a, 0.25)); show(e, t < 50 ? k : 0); const q = z * q0 * 1.0; e.style.transform = `translate(${X + (bx - x) * z}px,${Y + (by - y) * z}px) translate(-50%,-50%) scale(${q})`; }); } } else show(F, 0);
  // снимок коробки падает в приёмку
  const sn = $('#snap'); if (t > 34.84 && t < 36.5) { const k = io(p(t, 34.9, 0.42)), g = io(p(t, 36.0, 0.42)), [tx, ty, q] = onPhone('A', 76, 443, t), x = lerp(540, tx, g), y = lerp(780, ty, g), z = lerp(lerp(2.7, 1, k), (64 * q) / 1000, g); show(sn, p(t, 34.84, 0.08) * (1 - p(t, 36.4, 0.08))); sn.style.transform = `translate(${x - 500}px,${y - 375}px) rotate(${lerp(-3, 0, g)}deg) scale(${z})`; } else show(sn, 0);
  [...$('#big').children].forEach((e, i) => { const [a, z] = BIG[i], k = out(p(t, a - 0.06, 0.24)), g = p(t, z, 0.16); show(e, t < a - 0.06 ? 0 : Math.min(1, k * 1.6) * (1 - g)); e.style.transform = `translate(${-60 * g}px,${36 * (1 - k)}px) scale(${lerp(1.22, 1, k)})`; });
  PILL.forEach(([a, z], i) => { const e = $('#pills').children[i], k = spring(p(t, a - 0.05, 0.45)); show(e, Math.min(1, k * 2.2) * (1 - p(t, z, 0.16))); e.style.transform = `scale(${lerp(0.72, 1, k)})`; });
  // ссылка летит от менеджера к механику
  const ln = $('#link'); if (t > 20.78 && t < 22.1) { const [ax, ay] = onPhone('A', 195, 655, t), [bx, by] = onPhone('B', 195, 330, t), k = io(p(t, 21.25, 0.55)), q = spring(p(t, 20.78, 0.4)); show(ln, Math.min(1, q * 2) * (1 - p(t, 21.9, 0.16))); ln.style.transform = `translate(${lerp(ax, bx, k) - 130}px,${lerp(ay, by, k) - 45 - 130 * Math.sin(Math.PI * k)}px) scale(${lerp(0.7, 1, q)})`; } else show(ln, 0);
  [...$('#opts').children].forEach((e, i) => { const a = [54.12, 54.86, 55.56][i], k = spring(p(t, a - 0.05, 0.5)); show(e, Math.min(1, k * 2) * (1 - p(t, 57.2, 0.16))); e.style.transform = `scale(${lerp(0.7, 1, k)})`; });
  const lg = out(p(t, 57.32, 0.35)), en = $('#end').firstChild; show(en, lg); en.style.transform = `translateY(${50 * (1 - lg)}px)`;
  // подписи
  const L = W.phrases; let i = -1; L.forEach((x, n) => { if (x[1][0][1] - 0.05 <= t) i = n; }); const c = L[i], cz = c && c[1].at(-1)[2] + 0.3, nx = L[i + 1]?.[1][0][1], cap = $('#cap');
  if (c && !NOCAP.some(([a, z]) => t >= a && t < z) && t < Math.max(cz, Math.min(nx || 0, cz + 0.35))) { html(cap, `<div class="${/^Не.тот/.test(c[1][0][0]) ? 'r' : ''}">${c[1].map((w) => `<span>${w[0]}</span>`).join('')}</div>`); show(cap, 1); [...cap.firstChild.children].forEach((e, n) => (e.style.opacity = lerp(0.42, 1, p(t, c[1][n][1] - 0.05, 0.09)))); const k = out(p(t, c[1][0][1] - 0.05, 0.16)); let y = CAPY[0][1]; for (const [a, v] of CAPY) if (t >= a) y = lerp(y, v, io(p(t, a, 0.3))); cap.style.top = y + 'px'; cap.firstChild.style.transform = `scale(${lerp(0.93, 1, k) * Math.min(1, 880 / cap.firstChild.offsetWidth)})`; } else show(cap, 0);
  await Promise.all(pend);
}
let HOOK = 149;
window.ready = (async () => {
  W = await (await fetch('words.json')).json(); BOX = await (await fetch('boxes.json')).json(); await Promise.all([document.fonts.load('10px Osw', 'Аa'), document.fonts.load('800 10px One', 'Аa')]); setup();
  for (const w of ['A', 'B']) for (const [, c] of SEG[w]) { const r = await fetch(`../build/clips/${c}-phone/clip.json`); if (!r.ok) { console.log('нет клипа ' + c); continue; } C[c] = await r.json(); C[c].taps = C[c].ev.filter((e) => e.k === 'tap'); }
  for (const w of ['A', 'B']) { S[w] = SEG[w].filter((x) => C[x[1]]).map(([a, c, clock, K]) => ({ a, c, w, clock, K: K.map(([t, v]) => [t, ms(c, v)]) })); S[w].forEach((s) => s.K.forEach((k, i) => i && k[1] < s.K[i - 1][1] && console.log('нет порядка', s.c, k, s.K[i - 1])));
    TAPS.push(...S[w].flatMap((s, i) => C[s.c].taps.map((x) => ({ x: x.x, y: x.y, T: mapBack(s.K, x.t), m: x.t, s })).filter((x) => x.m >= s.K[0][1] && x.m < s.K.at(-1)[1] && x.T < (S[w][i + 1]?.a ?? 99)))); }
  TAPS.forEach((x) => { const pr = TAPS.filter((y) => y.s === x.s && y.T < x.T).pop(); x.lead = pr ? Math.min(0.34, (x.T - pr.T) * 0.75) : 0.34; });
  const say = (n, t, g = 1) => EV.push([+t.toFixed(3), n, g]); TAPS.forEach((x) => say('tap', x.T, x.lead < 0.3 ? 0.7 : 1));
  const ty = (a, z, n) => { for (let i = 0; i < n; i++) say('key', lerp(a, z, i / n), 0.9); }; ty(11.2, 13.1, 17); ty(36.95, 37.48, 7);
  say('hit', 0.02, 0.9); say('hit', 0.6, 0.6); say('whoosh', 1.75, 0.5); say('whoosh', 2.7, 0.7); say('pop', 2.95, 1); say('whoosh', 4.62, 0.6); say('pop', 5.46, 1); say('whoosh', 7.15, 0.5); say('hit', 7.44, 0.7); say('whoosh', 8.55, 0.9); say('pop', 13.95, 0.7); say('marker', 14.35, 0.7); say('buzz', 17.25, 0.55); say('marker', 17.45, 0.6);
  say('pop', 20.78, 0.7); say('swish', 21.25, 1); say('ding', 21.8, 0.6); say('whoosh', 22.2, 0.6); say('pop', 22.36, 0.8); say('swish', 25.6, 0.7); say('marker', 26.05, 0.6); say('ok', 28.8, 1); say('marker', 28.98, 0.5); say('whoosh', 30.45, 0.7); say('pop', 32.05, 0.9); 
  say('shutter', 34.92, 1); say('swish', 36.0, 0.9); say('buzz', 37.72, 1); say('hit', 37.72, 0.6); say('whoosh', 38.35, 0.6); say('buzz', 39.2, 0.8); say('marker', 39.7, 0.6); say('whoosh', 41.45, 0.7); [43.32, 44.32, 45.44, 46.24].forEach((a) => say('marker', a, 0.6)); say('ok', 47.68, 0.7); say('ok', 48.8, 0.7); say('hit', 49.85, 0.6); say('swish', 49.5, 0.7); say('marker', 50.15, 0.5);
  say('whoosh', 51.55, 0.9); say('hit', 51.98, 0.4); say('hit', 53.16, 0.6); [54.12, 54.86, 55.56].forEach((a) => say('pop', a, 1)); say('hit', 56.44, 0.4); say('whoosh', 57.15, 0.5); say('hit', 57.34, 0.8);
  window.EVENTS = EV.sort((a, b) => a[0] - b[0]); return { taps: TAPS.map((x) => [x.s.c, +x.T.toFixed(2), Math.round(x.x), Math.round(x.y)]) };
})();
window.seek = seek;
