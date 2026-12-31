/* Монтаж части 5: seek(t) рисует кадр на секунде t. Слова — words.json (секунды ролика), касания и отметки — из клипов, кадры отчёта — build/report. */
const $ = (s) => document.querySelector(s), clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a + (b - a) * k;
const out = (k) => 1 - Math.pow(1 - clamp(k), 4), io = (k) => ((k = clamp(k)), k < 0.5 ? 8 * k ** 4 : 1 - Math.pow(-2 * k + 2, 4) / 2), p = (t, a, d) => clamp((t - a) / d);
const spring = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : 1 - Math.pow(2, -9 * k) * Math.cos(k * 9.5));
let W, C = {}, EV = [];
/* клипы: [начало, клип, часы, [[t, мс клипа]…], как входит] */
const SEG = () => [
  [11.9, 'make', '19:42', [[11.9, 100], [13.3, 'tap0'], [14.35, 'tap1-150'], [15.1, 'tap1+700'], [15.95, 'tap2'], [16.4, 'tap2+330'], [18.95, 'voice'], [19.75, 'draw-120'], [20.7, 'done']], 'cut'],
  [20.75, 'send', '19:42', [[20.75, 0], [21.4, 200]], 'cut'],
  [43.05, 'cash', '19:42', [[43.05, 250], [43.55, 'tap0'], [44.3, 'tap0+700'], [45.5, 2960]], 'push'],
  [45.45, 'send', '19:42', [[45.45, 150], [47.05, 'tap0'], [47.85, 'tap0+950']], 'push'],
  [47.85, 'chat', '19:42', [[47.85, 'go+560'], [48.3, 'go+746'], [49.7, 'go+3000']], 'push'],
];
const ms = (c, v) => { if (typeof v === 'number') return v; const [, n, d] = v.match(/^([a-z]+\d*)([+-]\d+)?$/); const b = /^tap/.test(n) ? C[c].taps[+n.slice(3)].t : C[c].marks[n]; if (b == null) throw new Error(c + ' ' + v); return Math.max(0, b + Number(d || 0)); };
/* камера телефона: [когда, за сколько, масштаб, точка экрана → точка кадра, наклон] */
const LOW = [1.7, 195, 422, 540, 2750, 0];
const CAM = [
  [11.9, 0.01, ...LOW], [11.92, 0.6, 2.35, 195, 440, 540, 850, 0], [13.65, 0.6, 2.35, 195, 400, 540, 800, 0], [14.7, 0.6, 2.4, 195, 620, 540, 900, 0], [16.25, 0.6, 2.4, 195, 430, 540, 800, 0], [18.2, 2.2, 2.6, 195, 430, 540, 800, 0],
  [42.9, 0.01, ...LOW], [43.0, 0.45, 1.7, 195, 422, 540, 1170, 0], [43.8, 0.5, 2.5, 195, 330, 540, 1290, 0],
  [45.45, 0.35, 2.35, 195, 520, 540, 830, 0], [46.3, 0.5, 2.5, 195, 600, 540, 880, 0], [47.85, 0.4, 2.4, 195, 420, 540, 575, 0],
];
function cam(t) { let s = CAM[0].slice(2); for (const [a, d, ...to] of CAM) { if (t < a) break; const k = io((t - a) / d); s = s.map((x, i) => lerp(x, to[i], k)); } return s; }
const SEG_ON = (t) => (t > 11.9 && t < 21.45) || (t > 43.05 && t < 50.05);
const drift = (t) => 1 + 0.005 * Math.sin(t * 0.9);
/** Рамка экрана телефона (точки 390×844) → место в кадре ролика. */
const onPhone = ([x, y, w, h], t) => { const [s, px, py, X, Y] = cam(t), q = s * drift(t); return [X + (x - px) * q, Y + (y - py) * q, w * q, h * q]; };
/* отчёт: [секунда ролика, секунда отчёта]… — между скачками играет подряд */
const REP = [
  [[0, 65.3], [5.3, 69.5]], [[5.3, 69.5], [5.72, 62.2]], [[5.72, 62.2], [6.2, 62.2], [12.6, 68.6]],
  [[20.95, 16.62], [25.9, 21.1], [27.2, 22.4]], [[27.2, 29.95], [28.72, 31.4]], [[28.72, 36.9], [29.58, 38.0]], [[29.58, 44.1], [30.12, 44.95]], [[30.12, 58.4], [31.45, 59.8]],
  [[31.45, 20.2], [36, 23.9]], [[39.1, 82.5], [43.6, 87.0]], [[49.65, 0.2], [55, 5.55], [57, 5.55]],
];
/* где он: [с, за сколько, x, y, масштаб, непрозрачность] — 1080×1920 при масштабе 1; 'player' и 'bubble' — рамка на телефоне */
const POS = [[-1, 0.01, 194, 560, 0.64, 1], [5.25, 0.5, 0, 0, 1, 1], [11.75, 0.5, 324, -1500, 0.4, 1], [20.95, 0.01, 'player', 1], [21.0, 0.55, 0, 0, 1, 1], [31.35, 0.5, 612, 640, 0.36, 1], [35.3, 0.35, 1100, 640, 0.36, 1], [39.38, 0.01, 54, 96, 0.9, 0], [39.39, 0.22, 0, 0, 1, 1], [42.95, 0.25, 0, 0, 1, 0], [49.6, 0.01, 'bubble', 1], [49.65, 0.5, 0, 0, 1, 1]];
const rect = (q, t) => { if (typeof q[0] !== 'string') return q; const [x, y, w] = onPhone(BOX[q[0]], t); return [x, y, w / 1080, q[1]]; };
function where(t) { let s = rect(POS[0].slice(2), t); for (const [a, d, ...to] of POS) { if (t < a) break; const k = io((t - a) / d), r = rect(to, t); s = s.map((x, i) => lerp(x, r[i], k)); } return s; }
/* рамки прямо на отчёте (точки его кадра) */
const MARK = [[7.2, 8.25, [44, 976, 600, 146]], [9.0, 10.15, [44, 884, 680, 80]], [22.32, 23.0, [48, 200, 154, 154]], [23.12, 23.78, [212, 280, 212, 66]], [23.84, 24.7, [48, 512, 984, 712]], [25.95, 27.05, [56, 1360, 540, 146]], [40.0, 42.9, [40, 474, 1000, 126]]];
let BIG, RING;
const DARK = [[-1, 11.9], [21.05, 43.0], [49.65, 99]];
function setup() {
  BIG = [
    [-0.4, 3.3, 70, 262, 940, 'Это видео никто не снимал', '#fff'], [2.12, 3.3, 70, 380, 940, 'и не монтировал', '#ff9f2e'],
    [3.6, 5.2, 70, 250, 600, 'Его сделало', '#fff'], [4.38, 5.2, 70, 392, 800, 'приложение', '#ff9f2e'],
    [31.52, 35.1, 70, 190, 640, 'Говорит ИИ', '#fff'], [33.28, 35.1, 70, 360, 940, 'А цифры — из учёта', '#ff9f2e'],
    [35.55, 39.28, 70, 190, 940, 'А если ошибётся?', '#fff'], [37.5, 39.28, 70, 380, 940, 'Такую фразу не возьмёт', '#ff9f2e'],
    [49.95, 53.95, 70, 470, 860, 'А вы бы смотрели', '#fff'], [50.52, 53.95, 70, 640, 860, 'такой отчёт', '#fff'], [51.18, 53.95, 70, 870, 940, 'каждый вечер?', '#ff9f2e'], [52.17, 53.95, 70, 1440, 940, 'Напишите в комментариях', '#fff'],
  ];
  RING = [[44.35, 45.35, 'cash']];
}
const BOX = {};
const fit = (b) => { const e = document.createElement('div'); e.className = 't abs'; e.style.fontSize = '100px'; e.textContent = b[5]; $('#s').append(e); const w = e.offsetWidth; e.remove(); return Math.floor((100 * b[4]) / w); };
const show = (e, o) => { e.style.opacity = o; e.style.visibility = o > 0.003 ? 'visible' : 'hidden'; };
const html = (e, h) => { if (e._h !== h) { e._h = h; e.innerHTML = h; } };
const pend = [];
function img(el, src) { if (el._s === src) return; el._s = src; el.src = src; pend.push(el.decode().catch(() => { throw new Error('нет кадра ' + src); })); }
const frame = (c, m) => { const F = C[c].frames; let a = 0, b = F.length - 1; while (a < b) { const q = (a + b + 1) >> 1; F[q][0] <= m ? (a = q) : (b = q - 1); } return `../build/clips/${c}/${F[a][1]}`; };
const mapTo = (K, t) => { let i = 0; while (i < K.length - 2 && t > K[i + 1][0]) i++; return lerp(K[i][1], K[i + 1][1], clamp((t - K[i][0]) / (K[i + 1][0] - K[i][0]))); };
const mapBack = (K, m) => { let i = 0; while (i < K.length - 2 && m > K[i + 1][1]) i++; return lerp(K[i][0], K[i + 1][0], clamp((m - K[i][1]) / (K[i + 1][1] - K[i][1] || 1))); };
let S, TAPS;
const WAVE = Array.from({ length: 26 }, (_, i) => 0.35 + 0.65 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6)));
async function seek(t) {
  pend.length = 0;
  const light = 1 - DARK.reduce((m, [a, z]) => Math.max(m, out(p(t, a, 0.35)) * (1 - out(p(t, z, 0.45)))), 0);
  const mix = (a, b) => a.map((x, i) => Math.round(lerp(x, b[i], light))).join(','); $('#bg').style.background = `rgb(${mix([28, 28, 30], [226, 226, 231])})`;
  show($('#part'), 1 - p(t, 5.1, 0.18));
  // отчёт
  const rp = $('#rep'), R = REP.find((K) => t >= K[0][0] && t < K.at(-1)[0]); let [rx, ry, rs, ro] = where(t); const zo = 0.05 * (p(t, 5.8, 4.6) * (1 - io(p(t, 11.1, 0.6))) + 0.5 * p(t, 39.2, 3.6) * (t < 43.5 ? 1 : 0)); rx -= zo * 540; ry -= zo * (t < 20 ? 1030 : 540); rs += zo; const q0 = t > 49.65 ? lerp(1, 0.3, out(p(t, 49.75, 0.5))) * (1 - p(t, 54.0, 0.3)) : 1;
  rp.style.zIndex = (t > 20.95 && t < 31.4) || t > 49.65 ? 1 : '';
  if (R) { img($('#ri'), `../build/report/${String(Math.round(mapTo(R, t) * 30)).padStart(5, '0')}.jpg`); show(rp, ro); $('#ri').style.opacity = q0; $('#ri').style.filter = t > 49.75 ? `blur(${(16 * out(p(t, 49.75, 0.5))).toFixed(1)}px)` : 'none'; rp.style.transform = `translate(${rx}px,${ry}px) scale(${rs})`; const full = clamp((1 - rs) * 12); rp.style.borderRadius = `${(56 * full)}px`; rp.style.boxShadow = full > 0.05 && t < 40 ? `0 0 0 ${3 / rs}px rgba(255,255,255,${0.2 * full})` : 'none'; } else show(rp, 0);
  const mk = $('#mark'), M = MARK.find(([a, z]) => t >= a && t < z);
  if (M && R) { const k = out(p(t, M[0], 0.2)), o = 26 * (1 - k), [x, y, w, h] = M[2]; show(mk, k * (1 - p(t, M[1] - 0.1, 0.1))); mk.style.cssText += `;left:${x - o}px;top:${y - o}px;width:${w + 2 * o}px;height:${h + 2 * o}px;border-radius:${Math.min(44, h * 0.35)}px`; } else show(mk, 0);
  // полоска итога из отчёта — ложится над кассой телефона
  const st = $('#strip'); if (t > 42.9 && t < 45.9) { img(st.firstChild, `../build/report/${String(Math.round(86.6 * 30)).padStart(5, '0')}.jpg`); const k = io(p(t, 42.95, 0.55)), g = io(p(t, 45.4, 0.35)); show(st, p(t, 42.9, 0.05) * (1 - g)); st.style.transform = `translateY(${lerp(0, -206, k) - 300 * g}px)`; st.style.boxShadow = `0 24px 60px rgba(0,0,0,${0.3 * k})`; } else show(st, 0);
  // схема: голос — ИИ, цифры — учёт
  const A = $('#ai'), B = $('#book'), L1 = $('#flow');
  if (t > 31.4 && t < 35.7) {
    const g = io(p(t, 35.2, 0.3)), ka = out(p(t, 31.75, 0.35)), kb = out(p(t, 33.2, 0.35)); show(A, ka * (1 - g)); A.style.transform = `translateX(${-90 * (1 - ka) - 120 * g}px)`; show(B, kb * (1 - g)); B.style.transform = `translateX(${-90 * (1 - kb) - 120 * g}px)`;
    html(A, `<b>ИИ</b><div class="wv">${WAVE.map(() => '<i></i>').join('')}</div><span>голос и названия</span>`); const talk = t > 32 && t < 33.15 ? 1 : 0.55; [...A.children[1].children].forEach((e, i) => (e.style.height = `${14 + 62 * WAVE[i] * talk * (0.45 + 0.55 * Math.abs(Math.sin(t * 9 + i * 0.8)))}px`));
    html(B, `<b>Учёт</b>${[['Помпа', '340.00'], ['Термостат', '95.00'], ['Бензин', '60.00'], ['Токарь', '120.00'], ['Аванс', '300.00']].map(([a, b]) => `<div><span>${a}</span><em>−${b}</em></div>`).join('')}`);
    [...B.children].slice(1).forEach((e, i) => { const h = Math.sin(Math.PI * p(t, 33.75 + i * 0.16, 0.45)); e.style.background = `rgba(255,159,46,${0.55 * h})`; });
    html(L1, `${[0, 1, 2].map(() => '<i class="a"></i>').join('')}${[0, 1, 2, 3, 4].map((i) => `<i class="n">${['340', '95', '60', '120', '300'][i]}</i>`).join('')}`);
    [...L1.children].forEach((e, i) => { const book = i >= 3, k = book ? p(t, 33.85 + (i - 3) * 0.2, 0.5) : ((t * 0.9 + i / 3) % 1), on = book ? (k > 0 && k < 1 ? 1 : 0) : ka; const e2 = io(k); show(e, on * Math.sin(Math.PI * clamp(k)) * (1 - g)); e.style.transform = book ? `translate(${lerp(430, 720, e2)}px,${lerp(1010 + (i - 3) * 74, 900, e2) - 60 * Math.sin(Math.PI * k)}px)` : `translate(${lerp(560, 690, k)}px,${742}px)`; });
  } else { show(A, 0); show(B, 0); [...L1.children].forEach((e) => show(e, 0)); }
  // ошибочная фраза не проходит
  const F1 = $('#bad'), F2 = $('#sum'), F3 = $('#own'), X = $('#ne');
  if (t > 35.4 && t < 39.6) {
    const g = 1 - p(t, 39.35, 0.16), a = out(p(t, 35.75, 0.35)), b = out(p(t, 36.35, 0.35)), hit = p(t, 37.0, 0.3), off = io(p(t, 38.1, 0.45)), c = out(p(t, 38.4, 0.35));
    html(F1, 'Фраза ИИ<div><u>430</u> dirhams went to Kite Parts for a water pump</div>'); html(F2, 'Учёт<div>Помпа<em>340.00</em></div>'); html(F3, 'Фраза приложения<div><u>340</u> dirhams were paid for parts for the Toyota Prado</div>'); html(X, '430 ≠ 340');
    show(F1, a * (1 - off) * g); F1.style.transform = `translate(${1200 * off + 14 * Math.sin(t * 70) * (hit > 0 && hit < 1 ? 1 : 0)}px,${60 * (1 - a)}px) rotate(${9 * off}deg)`; F1.style.borderColor = hit > 0 ? '#ff453a' : 'transparent'; F1.querySelector('u').style.color = hit > 0 ? '#ff453a' : '#ff9f2e';
    show(F3, c * g); F3.style.transform = `translateX(${-160 * (1 - c)}px)`;
    show(F2, b * g); F2.style.transform = `translateY(${60 * (1 - b)}px)`; const n = spring(p(t, 37.0, 0.5)) * (1 - p(t, 38.3, 0.2)); show(X, hit > 0 ? Math.min(1, n * 2) * g : 0); X.style.transform = `scale(${lerp(0.6, 1, n)})`;
  } else [F1, F2, F3, X].forEach((e) => show(e, 0));
  // слова-удары
  html($('#big'), BIG.map((b) => `<div class="t abs" style="left:${b[2]}px;top:${b[3]}px;font-size:${b[7] ||= fit(b)}px;color:${b[6]}">${b[5]}</div>`).join(''));
  [...$('#big').children].forEach((e, i) => { const [a, z] = BIG[i]; const k = out(p(t, a - 0.06, 0.24)), g = p(t, z, 0.18); show(e, t < a - 0.06 ? 0 : Math.min(1, k * 1.6) * (1 - g)); e.style.transform = `translate(${-60 * g}px,${36 * (1 - k)}px) scale(${lerp(1.22, 1, k)})`; });
  const yn = $('#yn'); [...yn.children].forEach((e, i) => { const a = [52.86, 53.5][i], k = spring(p(t, a - 0.05, 0.5)); show(e, Math.min(1, k * 2) * (1 - p(t, 53.98, 0.18))); e.style.transform = `scale(${lerp(0.6, 1, k)})`; });
  // телефон
  const [s, px, py, X0, Y0, rot] = cam(t); const vis = SEG_ON(t); const ph = $('#phone'); show(ph, vis && Y0 < 2700 ? 1 : 0);
  if (vis) {
    ph.style.transform = `translate(${X0}px,${Y0}px) rotate(${rot}deg) scale(${(s * drift(t)) / 3}) translate(${-px * 3}px,${-py * 3}px)`;
    let i = S.length - 1; while (i > 0 && S[i].a > t) i--; const cur = S[i], prev = S[i - 1]; const fr = $('#fr'); if (!fr.children.length) fr.innerHTML = '<img><img>';
    const [A1, B1] = fr.children; const k = cur.how === 'cut' || !prev || t > cur.a + 2 || prev.K.at(-1)[0] < cur.a - 1 ? 1 : p(t, cur.a, 0.42), e = out(k);
    if (k < 1 && prev) { img(A1, frame(prev.c, mapTo(prev.K, t))); show(A1, 1); A1.style.transform = `translateX(${-340 * e}px)`; } else show(A1, 0);
    img(B1, frame(cur.c, mapTo(cur.K, t))); show(B1, 1); B1.style.transform = cur.how === 'push' ? `translateX(${1170 * (1 - e)}px)` : 'none';
    html($('#clk'), cur.clock);
    const tap = TAPS.find((x) => x.s === cur && t > x.T - 0.34 && t < x.Z + 0.3); const f = $('#fin'), r = $('#rip');
    if (tap) { const near = p(t, tap.T - 0.34, 0.26); let [x, y] = [tap.x, tap.y]; if (tap.path) { const m = mapTo(tap.K, t); const q = tap.path.filter((v) => v[0] <= m).pop() || [0, tap.x, tap.y]; [x, y] = [q[1], q[2]]; }
      const down = t >= tap.T && t <= tap.Z + 0.09; const from = 90 * (1 - out(near)); show(f, Math.min(1, near * 1.7) * (1 - p(t, tap.Z + 0.1, 0.18))); f.style.transform = `translate(${x * 3 - 75 + from}px,${y * 3 - 75 + from * 1.4}px) scale(${down ? 0.8 : lerp(1.25, 1, near)})`;
      const q = p(t, tap.T, 0.38); show(r, !tap.path && q > 0 && q < 1 ? 1 - q : 0); r.style.transform = `translate(${tap.x * 3 - 75}px,${tap.y * 3 - 75}px) scale(${0.8 + 1.5 * out(q)})`; } else { show(f, 0); show(r, 0); }
    const g = RING.find(([a, z]) => t >= a && t < z); const ge = $('#ring'); if (g && BOX[g[2]]) { const [bx, by, bw, bh] = BOX[g[2]]; const k2 = out(p(t, g[0], 0.22)); const o = 24 * (1 - k2); show(ge, k2 * (1 - p(t, g[1] - 0.12, 0.12))); ge.style.cssText += `;left:${bx * 3 - o}px;top:${by * 3 - o}px;width:${bw * 3 + 2 * o}px;height:${bh * 3 + 2 * o}px;border-radius:${Math.min(45, bh * 1.5)}px`; } else show(ge, 0);
  }
  html($('#end'), `<div class="abs" style="left:0;top:700px;width:1080px;text-align:center"><img src="../../../app/public/icon-512.png" style="width:250px;border-radius:58px;box-shadow:0 0 0 3px #48484c"><div style="font:800 104px/1.2 One;color:#fff;letter-spacing:-.04em;margin-top:40px">MyGarage</div><div style="font:550 46px/1.4 One;color:#a9a9b0">приложение для автосервиса</div></div>`);
  const lg = out(p(t, 54.2, 0.35)), en = $('#end').firstChild; show(en, lg); en.style.transform = `translateY(${50 * (1 - lg)}px)`;
  // подписи: под кадром телефона и схемой, а на самом отчёте — между суммой и кассой
  const L = W.phrases; let i = -1; L.forEach((x, n) => { if (x[1][0][1] - 0.05 <= t) i = n; }); const c = L[i]; const cz = c && c[1].at(-1)[2] + 0.3; const nx = L[i + 1] && L[i + 1][1][0][1];
  if (c && c[0] !== 'q' && !(t > 39.36 && t < 39.55) && !(c[0] === 'e' && t > 42.92) && t < Math.max(cz, Math.min(nx || 0, cz + 0.35)) && t < 54) { html($('#cap'), `<div class="${c[0]}">${c[1].map((w) => `<span>${w[0]}</span>`).join('')}</div>`); show($('#cap'), 1); [...$('#cap').firstChild.children].forEach((e, n) => (e.style.opacity = c[0] === 'e' ? 1 : lerp(0.42, 1, p(t, c[1][n][1] - 0.05, 0.09)))); const k = out(p(t, c[1][0][1] - 0.05, 0.16)); $('#cap').style.top = t > 11.6 && t < 12.05 ? `${lerp(1134, 1452, io(p(t, 11.6, 0.42)))}px` : (t >= 6.15 && t < 11.7) || (t > 21.05 && t < 31.45) || (t > 39.5 && t < 43) ? '1134px' : t > 5.2 && t < 6.15 ? '1600px' : '1452px'; $('#cap').firstChild.style.transform = `scale(${lerp(0.93, 1, k)})`; } else show($('#cap'), 0);
  await Promise.all(pend);
}
window.ready = (async () => {
  W = await (await fetch('words.json')).json(); Object.assign(BOX, await (await fetch('boxes.json')).json()); setup();
  for (const c of new Set(SEG().map((x) => x[1]))) { const r = await fetch(`../build/clips/${c}/clip.json`); if (r.ok) C[c] = await r.json(); else console.log('нет клипа ' + c); }
  S = SEG().filter((x) => C[x[1]]).map(([a, c, clock, K, how]) => ({ a, c, clock, how, K: K.map(([t, v]) => [t, ms(c, v)]) }));
  S.forEach((s) => s.K.forEach((k, i) => i && k[1] < s.K[i - 1][1] && console.log('нет порядка', s.c, k)));
  TAPS = S.flatMap((s, i) => C[s.c].taps.map((x) => { const e = x.path ? x.path.at(-1)[0] : x.t; return { ...x, K: s.K, T: mapBack(s.K, x.t), Z: mapBack(s.K, e), m: x.t, s }; }).filter((x) => x.m >= s.K[0][1] && x.m < s.K.at(-1)[1] && x.T < (S[i + 1]?.a ?? 99)));
  await Promise.all([document.fonts.load('10px Osw', 'Аa'), document.fonts.load('800 10px One', 'Аa')]);
  const say = (n, t, g = 1) => EV.push([+t.toFixed(3), n, g]);
  TAPS.forEach((x) => say(x.path ? 'swish' : 'tap', x.T, x.path ? 0.35 : 1));
  say('hit', 0.02, 0.9); say('hit', 2.12, 0.6); say('hit', 3.6, 0.45); say('hit', 4.38, 0.6); say('riser', 4.6, 0.45); say('whoosh', 5.25, 0.9); say('whoosh', 11.7, 0.8);
  say('pop', 18.95, 0.6); say('pop', 19.75, 0.6); say('ok', 20.72, 0.9); say('whoosh', 21.0, 0.8);
  say('marker', 7.2, 0.5); say('marker', 9.0, 0.5); say('marker', 22.32, 0.6); say('marker', 23.12, 0.6); say('paper', 23.84, 0.9); say('marker', 25.95, 0.7); [27.2, 28.72, 29.58, 30.12].forEach((a) => say('swish', a, 0.9)); [28.0, 29.2, 29.95, 30.6].forEach((a) => say('tap', a, 0.7));
  say('whoosh', 31.35, 0.7); say('hit', 31.52, 0.45); say('hit', 33.28, 0.6); [0, 1, 2, 3, 4].forEach((i) => say('pop', 34.25 + i * 0.2, 0.55)); say('whoosh', 35.2, 0.6); say('hit', 35.55, 0.45); say('pop', 35.8, 0.5); say('pop', 36.4, 0.5); say('buzz', 37.0, 1); say('hit', 37.5, 0.4); say('whoosh', 38.1, 0.9); say('ok', 38.45, 0.8);
  say('whoosh', 39.33, 0.6); say('marker', 40.0, 0.5); say('swish', 42.95, 1); say('ding', 44.4, 0.8); say('swish', 47.1, 0.9); say('ok', 48.3, 0.8); say('whoosh', 49.6, 0.8); say('hit', 49.92, 0.4); say('hit', 51.18, 0.5); say('pop', 52.86, 1); say('pop', 53.5, 1); say('whoosh', 53.95, 0.5); say('hit', 54.22, 0.7);
  window.EVENTS = EV.sort((a, b) => a[0] - b[0]); return { taps: TAPS.map((x) => [x.s.c, +x.T.toFixed(2), Math.round(x.x), Math.round(x.y), x.path ? 'вести' : '']) };
})();
window.seek = seek;
