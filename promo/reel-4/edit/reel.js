/* Монтаж части 4: seek(t) рисует кадр на секунде t. Слова — words.json (сразу секунды ролика), касания и отметки — из клипов. */
const $ = (s) => document.querySelector(s), clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a + (b - a) * k;
const out = (k) => 1 - Math.pow(1 - clamp(k), 4), io = (k) => ((k = clamp(k)), k < 0.5 ? 8 * k ** 4 : 1 - Math.pow(-2 * k + 2, 4) / 2), p = (t, a, d) => clamp((t - a) / d);
const spring = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : 1 - Math.pow(2, -9 * k) * Math.cos(k * 9.5));
let W, C = {}, EV = [];
const T = (x) => x / W.tempo + W.offset;
/* клипы: [начало, клип, часы, [[t, мс клипа]…], как входит] */
const SEG = () => [
  [13.8, 'fill', '14:08', [[13.8, 0], [14.15, 120], [17.35, 3255]], 'cut'],
  [17.35, 'scroll', '14:09', [[17.35, 0], [17.55, 'tap0'], [18.35, 'tap1'], [20.4, 2362]], 'cut'],
  [23.4, 'open', '14:10', [[23.4, 200], [24.0, 'tap0'], [25.35, 'zam'], [31.2, 7660]], 'cut'],
  [31.2, 'reply', '14:10', [[31.2, 200], [31.65, 'tap0'], [32.55, 'chat'], [33.05, 'tap1'], [33.95, 'ready'], [35.0, 'ready+800'], [38.2, 'tap2'], [39.05, 'tap2+850']], 'cut'],
  [39.05, 'debts', '14:11', [[39.05, 0], [40.35, 'tap0'], [40.85, 'tap0+500'], [43.45, 'tap1'], [44.25, 'tap1+800']], 'cut'],
  [44.25, 'later', '14:12', [[44.25, 0], [45.7, 'tap0'], [48.0, 3026]], 'cut'],
  [50.95, 'end', '14:20', [[50.95, 250], [51.4, 'tap0'], [53.9, 'tap0+2500']], 'cut'],
];
const ms = (c, v) => { if (typeof v === 'number') return v; const [, n, d] = v.match(/^([a-z]+\d*)([+-]\d+)?$/); const b = /^tap/.test(n) ? C[c].taps[+n.slice(3)].t : C[c].marks[n]; if (b == null) throw new Error(c + ' ' + v); return Math.max(0, b + Number(d || 0)); };
/* камера: [когда, за сколько, масштаб, точка экрана → точка кадра, наклон] */
const LOW = [1.7, 195, 422, 540, 2750, 0];
const CAM = [
  [13.8, 0.01, ...LOW], [13.85, 0.6, 2.35, 195, 380, 540, 830, 0], [15.3, 1.9, 2.55, 195, 470, 540, 830, 0], [17.4, 0.6, 2.45, 195, 400, 540, 830, 0], [20.0, 0.4, ...LOW],
  [23.4, 0.01, ...LOW], [23.42, 0.42, 2.15, 195, 300, 540, 830, 0], [24.05, 0.8, 2.4, 195, 330, 540, 850, 0], [26.7, 4.0, 2.55, 195, 300, 540, 820, 0],
  [31.2, 0.4, 2.45, 195, 600, 540, 850, 0], [32.3, 0.5, 2.45, 195, 590, 540, 850, 0], [34.0, 0.6, 2.6, 195, 620, 540, 880, 0],
  [39.05, 0.01, 2.45, 195, 300, 540, 800, 0], [39.95, 0.4, 2.35, 195, 595, 540, 830, 0], [40.55, 0.5, 2.5, 195, 330, 540, 830, 0], [42.55, 0.5, 2.4, 195, 520, 540, 850, 0],
  [44.25, 0.01, 2.4, 195, 340, 540, 800, 0], [45.0, 0.5, 2.4, 195, 600, 540, 850, 0], [47.55, 0.4, ...LOW],
  [50.95, 0.01, ...LOW], [50.97, 0.35, 2.35, 195, 595, 540, 850, 0], [51.65, 0.6, 2.6, 195, 270, 540, 830, 0], [52.3, 0.35, ...LOW],
];
function cam(t) { let s = CAM[0].slice(2); for (const [a, d, ...to] of CAM) { if (t < a) break; const k = io((t - a) / d); s = s.map((x, i) => lerp(x, to[i], k)); } return s; }
const SEG_ON = (t) => (t > 13.8 && t < 20.42) || (t > 23.4 && t < 47.97) || (t > 50.95 && t < 52.67);
/* лицо «Зама» крупно: [с, по, клип, мс клипа в начале, x, y, масштаб] */
const FACE = [[-1, 5.2, 'shout', -1000, 540, 705, 0.76], [5.2, 8.12, 'hi', 0, 540, 665, 0.84], [48.0, 50.85, 'calm', 300, 540, 620, 0.8], [52.5, 56.05, 'laugh', 500, 540, 560, 0.74]];
/* слова-удары: [появление, уход, x, y, ширина, текст, цвет] */
let BIG, RING, RAIN, DARK;
const LIST = [['Тимур', 'Сказать, когда забрать Prado', 1], ['Мария', 'Повторить цену за колодки'], ['Rashid', 'Скинуть фото бампера Camry', 1], ['Rahul', 'Назвать цену заправки AC'], ['Сергей', 'Уточнить, какое масло лить'], ['Олег', 'Записать на развал в субботу'], ['Долги', 'Просрочено 4,200 AED', 1], ['Анна', 'Скинуть фото старых свечей'], ['Hassan', 'Узнать срок по радиатору'], ['Priya', 'Сказать, готова ли машина'], ['Аренда', 'Оплатить гараж', 1], ['Елена', 'Посмотреть кондиционер'], ['Khalid', 'Отправить адрес стоянки'], ['Kite Parts', 'Забрать помпу до вечера', 1], ['Ahmed', 'Как машина?'], ['Desert', 'Выписка за декабрь'], ['Игорь', 'Подобрать диски'], ['Fatima', 'Перенести запись'], ['Склад', 'Заказать фильтры'], ['Омар', 'Вернуть ключ от Tahoe']];
function setup() {
  BIG = [
    [-0.4, 4.95, 70, 1075, 940, 'Тимур ждёт ответа!', '#fff'], [1.95, 4.95, 70, 1218, 940, 'Двое просрочили долг!', '#fff'], [3.8, 4.95, 70, 1346, 940, 'Аренду пора платить!', '#ff9f2e'],
    [5.3, 7.95, 70, 1090, 940, 'Это Зам', '#fff'], [6.56, 7.95, 70, 1390, 940, 'мой ИИ-ассистент', '#ff9f2e'],
    [8.95, 10.02, 70, 250, 940, 'Всё в голове', '#ff9f2e'], [10.24, 13.5, 70, 222, 940, 'Кто ждёт ответа?', '#fff'], [11.42, 13.5, 70, 390, 940, 'Кому скинуть фото?', '#fff'], [12.62, 13.5, 70, 540, 940, 'Кто должен денег?', '#ff9f2e'],
    [48.87, 50.72, 70, 1070, 940, 'Без спроса', '#ff9f2e'], [49.77, 50.72, 70, 1310, 940, 'никому не пишет', '#fff'],
    [53.75, 55.98, 70, 960, 940, 'Нужен такой Зам?', '#fff'], [54.77, 55.98, 70, 1130, 940, 'Напишите «ЗАМ»', '#ff9f2e'], [55.19, 55.98, 70, 1310, 940, 'в комментариях', '#fff'],
  ];
  RING = [[34.95, 36.3, 'bubbles'], [36.95, 38.0, 'fact'], [39.5, 40.15, 'sum'], [41.07, 42.4, 'doc'], [46.35, 47.5, 'toast']];
  DARK = [[-1, 13.6], [20.05, 23.3], [47.6, 50.8], [52.25, 99]];
  const at = [8.2, 8.7, 9.15, 9.55, 9.95, 10.45, 10.95, 11.42, 11.9, 12.35, 12.75, 13.1];
  RAIN = [['Т', 'Тимур', 'Ну что там с машиной?'], ['R', 'Rashid', 'Send photo of bumper'], ['М', 'Мария', 'Сколько стоят колодки?'], ['H', 'Hassan', 'Radiator when?'], ['А', 'Анна', 'Скинете фото свечей?'], ['О', 'Олег', 'Можно в субботу?'], ['K', 'Khalid', 'Send location please'], ['D', 'Daniel', 'I will pay tomorrow'], ['P', 'Priya', 'Is my car ready?'], ['С', 'Сергей', 'Какое масло льёте?'], ['O', 'Omar', 'Next week, inshallah'], ['Е', 'Елена', 'Кондиционер не холодит']].map((x, i) => [at[i], x[0], ['#ffd9b0', '#cfe0ff', '#d6f0dc', '#ffd6d6'][i % 4], x[1], x[2]]);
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
async function seek(t) {
  pend.length = 0;
  const light = 1 - DARK.reduce((m, [a, z]) => Math.max(m, out(p(t, a, 0.35)) * (1 - out(p(t, z, 0.45)))), 0);
  const mix = (a, b) => a.map((x, i) => Math.round(lerp(x, b[i], light))).join(','); $('#bg').style.background = `rgb(${mix([28, 28, 30], [226, 226, 231])})`;
  // лицо
  const fc = $('#fc'), F = FACE.find(([a, z]) => t >= a && t < z);
  if (F) { const [a, z, c, m, x, y, s0] = F; const k = a < 0 ? 1 : spring(p(t, a, 0.5)), g = io(p(t, z - 0.22, 0.22)); img(fc.firstChild, frame(c, m + (t - a) * 1000));
    const yell = c === 'shout' ? [0, 1.98, 3.82].reduce((q, b) => Math.max(q, t >= b ? 1 - p(t, b, 0.45) : 0), 0) : 0; const joy = c === 'laugh' ? Math.abs(Math.sin(t * 9)) * (1 - p(t, a + 1.0, 0.3)) : 0; const swap = c === 'shout' || (c === 'hi' && t < 6);
    show(fc, swap ? 1 : p(t, a, 0.1) * (1 - g)); const s = s0 * (c === 'hi' ? 0.95 + 0.05 * k : lerp(0.6, 1, k)) * (1 + 0.07 * yell) * (1 - 0.12 * g);
    fc.style.transform = `translate(${x - 585 + 12 * yell * Math.sin(t * 80)}px,${y - 1240 - 26 * joy + (c === 'hi' ? 20 * (1 - k) : 0)}px) scale(${s})`; if (c === 'hi') show(fc, 1 - g);
  } else show(fc, 0);
  show($('#part'), 1 - p(t, 4.95, 0.2));
  // сообщения сыплются
  const rn = $('#rain');
  if (t > 8.15 && t < 13.9) {
    html(rn, RAIN.map(([, a, c, w, x]) => `<div class="row"><i style="background:${c}">${a}</i><div><b>${w}</b>${x}</div></div>`).join(''));
    let y = 680; for (let i = RAIN.length - 1; i >= 0; i--) { const a = RAIN[i][0], k = out(p(t, a, 0.2)), e = rn.children[i]; y -= 146 * k; show(e, Math.min(1, k * 1.5)); e.style.transform = `translateY(${y}px) scale(${lerp(0.7, 1, spring(p(t, a, 0.4)))})`; }
    const g = io(p(t, 13.45, 0.35)); show(rn, 1 - p(t, 13.48, 0.22)); rn.style.transform = `translateY(${220 * g}px)`;
  } else show(rn, 0);
  // двадцать дел → пять
  const so = $('#sort'), cn = $('#cnt');
  if (t > 20.2 && t < 23.6) {
    html(so, LIST.map(([a, b, m]) => `<div class="it"><i></i><span><b>${a}</b>&ensp;${b}</span></div>`).join('')); const g = io(p(t, 23.15, 0.3)); show(so, 1 - p(t, 23.18, 0.2)); so.style.transform = `translateY(${-80 * g}px)`;
    let n = 0; [...so.children].forEach((e, i) => { const main = LIST[i][2], q = main ? n++ : 0; const k = out(p(t, 20.24 + 0.022 * i, 0.25)), off = io(p(t, 21.5 + 0.022 * i, 0.3)), up = main ? io(p(t, 21.95 + 0.05 * q, 0.55)) : 0;
      const h = lerp(39, 158, up), y = lerp(488 + 47 * i, 490 + 180 * q, up), fs = lerp(27, 41, up), d = lerp(19, 78, up);
      show(e, k * (main ? 1 : 1 - off)); e.style.cssText += `;top:${y}px;height:${h}px;border-radius:${lerp(14, 44, up)}px;transform:translateX(${-90 * (1 - k) + (main ? 0 : 160 * off)}px)`; e.style.background = `rgb(255,${lerp(255, main ? 255 : 255, off)},255)`;
      const [ic, sp] = e.children; ic.style.cssText = `width:${d}px;height:${d}px;left:${lerp(16, 34, up)}px;top:${(h - d) / 2}px;opacity:${main ? 0.25 + 0.75 * Math.max(off, up) : 0.25};font-size:${d * 0.6}px;line-height:${d * 0.97}px`; html(ic, up > 0.4 ? String(q + 1) : ''); sp.style.cssText = `left:${lerp(50, 138, up)}px;top:${(h - fs * 1.25) / 2 - 1}px;font:500 ${fs}px/1.25 One`; });
    const N = Math.round(lerp(20, 5, io(p(t, 21.5, 0.7)))), k = out(p(t, 20.2, 0.3)); html(cn, `<b style="font-size:210px;${N === 5 ? 'color:#ff9f2e' : ''}">${N}</b><span>${N === 5 ? 'главных<br>и не больше' : 'дел<br>подряд'}</span>`); show(cn, k * (1 - p(t, 23.18, 0.2))); cn.style.transform = `translateY(${-60 + 40 * (1 - k) - 80 * g}px)`; const e = cn.children[0]; e.style.transformOrigin = '0 60%'; e.style.transform = `scale(${1 + 0.16 * Math.sin(Math.PI * p(t, 22.38, 0.35))})`;
  } else { show(so, 0); show(cn, 0); }
  // слова-удары
  html($('#big'), BIG.map((b) => `<div class="t abs" style="left:${b[2]}px;top:${b[3]}px;font-size:${b[7] ||= fit(b)}px;color:${b[6]}">${b[5]}</div>`).join(''));
  [...$('#big').children].forEach((e, i) => { const [a, z] = BIG[i]; const k = out(p(t, a - 0.06, 0.24)), g = p(t, z, 0.18); show(e, t < a - 0.06 ? 0 : Math.min(1, k * 1.6) * (1 - g)); e.style.transform = `translate(${-60 * g}px,${36 * (1 - k)}px) scale(${lerp(1.22, 1, k)})`; });
  // телефон
  const [s, px, py, X, Y, rot] = cam(t); const vis = SEG_ON(t); const ph = $('#phone'); show(ph, vis && Y < 2700 ? 1 : 0);
  if (vis) {
    const drift = 1 + 0.005 * Math.sin(t * 0.9); ph.style.transform = `translate(${X}px,${Y}px) rotate(${rot}deg) scale(${(s * drift) / 3}) translate(${-px * 3}px,${-py * 3}px)`;
    let i = S.length - 1; while (i > 0 && S[i].a > t) i--; const cur = S[i], prev = S[i - 1]; const fr = $('#fr'); if (!fr.children.length) fr.innerHTML = '<img><img>';
    $('#bar').className = 'abs';
    const [A, B] = fr.children; const k = cur.how === 'cut' ? 1 : p(t, cur.a, 0.42), e = out(k);
    if (k < 1 && prev) { img(A, frame(prev.c, mapTo(prev.K, t))); show(A, 1); A.style.transform = `translateX(${-340 * e}px)`; } else show(A, 0);
    img(B, frame(cur.c, mapTo(cur.K, t))); show(B, 1); B.style.transform = cur.how === 'push' ? `translateX(${1170 * (1 - e)}px)` : 'none';
    html($('#clk'), cur.clock);
    const tap = TAPS.find((x) => x.s === cur && t > x.T - 0.34 && t < x.Z + 0.3); const f = $('#fin'), r = $('#rip');
    if (tap) { const near = p(t, tap.T - 0.34, 0.26); let [x, y] = [tap.x, tap.y]; if (tap.path) { const m = mapTo(tap.K, t); const q = tap.path.filter((v) => v[0] <= m).pop() || [0, tap.x, tap.y]; [x, y] = [q[1], q[2]]; }
      const down = t >= tap.T && t <= tap.Z + 0.09; const from = 90 * (1 - out(near)); show(f, Math.min(1, near * 1.7) * (1 - p(t, tap.Z + 0.1, 0.18))); f.style.transform = `translate(${x * 3 - 75 + from}px,${y * 3 - 75 + from * 1.4}px) scale(${down ? 0.8 : lerp(1.25, 1, near)})`;
      const q = p(t, tap.T, 0.38); show(r, !tap.path && q > 0 && q < 1 ? 1 - q : 0); r.style.transform = `translate(${tap.x * 3 - 75}px,${tap.y * 3 - 75}px) scale(${0.8 + 1.5 * out(q)})`; } else { show(f, 0); show(r, 0); }
    const g = RING.find(([a, z]) => t >= a && t < z); const ge = $('#ring'); if (g && BOX[g[2]]) { const [bx, by, bw, bh] = BOX[g[2]]; const k2 = out(p(t, g[0], 0.22)); const o = 24 * (1 - k2); show(ge, k2 * (1 - p(t, g[1] - 0.12, 0.12))); ge.style.borderColor = /fact|sum|doc/.test(g[2]) ? '#ff9f2e' : '#1c1c1e'; ge.style.cssText += `;left:${bx * 3 - o}px;top:${by * 3 - o}px;width:${bw * 3 + 2 * o}px;height:${bh * 3 + 2 * o}px;border-radius:${Math.min(45, bh * 1.5)}px`; } else show(ge, 0);
  }
  html($('#end'), `<div class="abs" style="left:0;top:700px;width:1080px;text-align:center"><img src="../../../app/public/icon-512.png" style="width:250px;border-radius:58px;box-shadow:0 0 0 3px #48484c"><div style="font:800 104px/1.2 One;color:#fff;letter-spacing:-.04em;margin-top:40px">MyGarage</div><div style="font:550 46px/1.4 One;color:#a9a9b0">приложение для автосервиса</div></div>`);
  const lg = out(p(t, 56.25, 0.35)), en = $('#end').firstChild; show(en, lg); en.style.transform = `translateY(${50 * (1 - lg)}px)`;
  // подписи
  const L = W.phrases; let i = -1; L.forEach((x, n) => { if (T(x[1][0][1]) - 0.05 <= t) i = n; }); const c = L[i]; const cz = c && T(c[1].at(-1)[2]) + 0.3; const nx = L[i + 1] && T(L[i + 1][1][0][1]);
  if (c && c[0] !== 'q' && t < Math.max(cz, Math.min(nx || 0, cz + 0.35)) && t < 56) { html($('#cap'), `<div class="${c[0]}">${c[1].map((w) => `<span>${w[0]}</span>`).join('')}</div>`); show($('#cap'), 1); [...$('#cap').firstChild.children].forEach((e, n) => (e.style.opacity = lerp(0.42, 1, p(t, T(c[1][n][1]) - 0.05, 0.09)))); const k = out(p(t, T(c[1][0][1]) - 0.05, 0.16)); $('#cap').style.top = '1452px'; $('#cap').firstChild.style.transform = `scale(${lerp(0.93, 1, k)})`; } else show($('#cap'), 0);
  await Promise.all(pend);
}
window.ready = (async () => {
  W = await (await fetch('words.json')).json(); Object.assign(BOX, await (await fetch('boxes.json')).json()); setup();
  for (const c of new Set([...SEG().map((x) => x[1]), ...FACE.map((x) => x[2])])) { const r = await fetch(`../build/clips/${c}/clip.json`); if (r.ok) C[c] = await r.json(); else console.log('нет клипа ' + c); }
  S = SEG().filter((x) => C[x[1]]).map(([a, c, clock, K, how, dark]) => ({ a, c, clock, how, dark: dark && ms(c, dark), K: K.map(([t, v]) => [t, ms(c, v)]) }));
  S.forEach((s) => s.K.forEach((k, i) => i && k[1] < s.K[i - 1][1] && console.log('нет порядка', s.c, k)));
  TAPS = S.flatMap((s, i) => C[s.c].taps.map((x) => { const e = x.path ? x.path.at(-1)[0] : x.t; return { ...x, K: s.K, T: mapBack(s.K, x.t), Z: mapBack(s.K, e), m: x.t, s }; }).filter((x) => x.m >= s.K[0][1] && x.m < s.K.at(-1)[1] && x.T < (S[i + 1]?.a ?? 99)));
  await Promise.all([document.fonts.load('10px Osw', 'Аa'), document.fonts.load('800 10px One', 'Аa')]); await Promise.all([...document.images].filter((x) => x.src).map((x) => x.decode()));
  const say = (n, t, g = 1) => EV.push([+t.toFixed(3), n, g]);
  TAPS.forEach((x) => say(x.path ? 'swish' : 'tap', x.T, x.path ? 0.35 : 1)); RAIN.forEach((x) => say('pop', x[0], 0.9));
  [0.02, 1.98, 3.82].forEach((a) => say('hit', a, 0.7)); say('whoosh', 4.95, 0.7); say('zam-glad', 5.22, 0.9); say('whoosh', 7.9, 0.5); say('hit', 10.24, 0.4); say('hit', 11.42, 0.4); say('hit', 12.62, 0.5); say('whoosh', 13.45, 0.8);
  C.fill && S[0].K && Object.entries(C.fill.marks).forEach(([, m]) => say('pop', mapBack(S[0].K, m), 0.8)); say('whoosh', 19.95, 0.6); say('swish', 21.5, 1); say('hit', 22.38, 0.7); [0, 1, 2, 3, 4].forEach((i) => say('pop', 22.1 + 0.05 * i, 0.6)); say('whoosh', 23.15, 0.7); say('whoosh', 24.05, 0.35); say('zam-hello', 25.5, 1);
  say('ok', 33.95, 0.7); say('marker', 34.95, 0.4); say('marker', 36.95, 0.4); say('swish', 38.24, 1); say('swish', 43.5, 1); say('zam-done', 43.8, 0.7); say('zam-later', 45.85, 0.7); say('pop', 46.1, 0.8); say('whoosh', 47.55, 0.7); say('zam-ponder', 48.05, 0.55); say('hit', 48.87, 0.5); say('hit', 49.77, 0.6); say('whoosh', 50.7, 0.6); say('ok', 51.75, 0.7);
  say('whoosh', 52.25, 0.6); say('zam-laugh', 52.62, 0.6); say('hit', 53.75, 0.5); say('hit', 54.77, 0.5); say('whoosh', 55.95, 0.5); say('hit', 56.27, 0.6); say('zam-bye', 56.6, 0.6);
  window.EVENTS = EV.sort((a, b) => a[0] - b[0]); return { taps: TAPS.map((x) => [x.s.c, +x.T.toFixed(2), Math.round(x.x), Math.round(x.y), x.path ? 'вести' : '']) };
})();
window.seek = seek;
