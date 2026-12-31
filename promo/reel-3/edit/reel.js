/* Монтаж части 3: seek(t) рисует кадр на секунде t. Слова — words.json, касания и отметки — из клипов. */
const $ = (s) => document.querySelector(s), clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a + (b - a) * k;
const out = (k) => 1 - Math.pow(1 - clamp(k), 4), io = (k) => ((k = clamp(k)), k < 0.5 ? 8 * k ** 4 : 1 - Math.pow(-2 * k + 2, 4) / 2), p = (t, a, d) => clamp((t - a) / d);
const spring = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : 1 - Math.pow(2, -9 * k) * Math.cos(k * 9.5));
let W, C = {}, EV = [];
const T = (x) => x / W.tempo + W.offset;
/* клипы: [начало, клип, часы, [[t, мс клипа]…], как входит] */
const SEG = () => [
  [16.15, 'home', '17:42', [[16.15, 0], [21.9, 500], [22.4, 'tap0'], [23.1, 'tap0+700'], [27.35, 'tap0+1150']], 'cut'],
  [27.35, 'expense', '17:43', [[27.35, 0], [27.75, 400], [28.0, 'tap0'], [28.55, 'tap0+650'], [28.85, 'tap1'], [29.25, 'tap1+529'], [30.5, 'tap1+900']], 'cut'],
  [30.5, 'paper', '17:43', [[30.5, 200], [30.74, 'tap0'], [31.3, 'tap0+560'], [32.05, 'tap0+1100']], 'cut', 'tap0+330'],
  [32.05, 'month', '17:44', [[32.05, 0], [35.3, 60], [35.62, 'tap0'], [37.5, 2308], [37.85, 2600]], 'cut'],
  [37.85, 'debts', '17:44', [[37.85, 200], [38.2, 'tap0'], [38.75, 'tap0+600'], [40.8, 'tap0+1150']], 'cut'],
  [40.8, 'invoice', '17:45', [[40.8, 200], [41.15, 'tap0'], [41.75, 'tap0+650'], [42.05, 'tap0+1050']], 'cut'],
  [42.05, 'pdf', '17:45', [[42.05, 200], [42.3, 'tap0'], [42.58, 'tap0+270'], [42.66, 'seen-160'], [43.0, 'seen+100'], [45.4, 'seen+800']], 'cut', 'tap0+300'],
];
const ms = (c, v) => { if (typeof v === 'number') return v; const [, n, d] = v.match(/^([a-z]+\d*)([+-]\d+)?$/); const b = /^tap/.test(n) ? C[c].taps[+n.slice(3)].t : C[c].marks[n]; if (b == null) throw new Error(c + ' ' + v); return Math.max(0, b + Number(d || 0)); };
/* камера: [когда, за сколько, масштаб, точка экрана → точка кадра, наклон] */
const LOW = [1.6, 195, 422, 540, 2750, 0];
const CAM = [
  [11.0, 0.01, ...LOW], [11.05, 0.7, 2.05, 195, 422, 540, 1265, 0], [13.15, 0.6, 2.5, 195, 330, 540, 860, 0],
  [16.15, 0.01, 1.72, 195, 422, 540, 1150, 0], [16.2, 1.6, 1.95, 195, 400, 540, 960, 0], [18.2, 0.5, 2.5, 195, 330, 540, 850, 0], [20.75, 0.6, 2.65, 195, 175, 540, 700, 0], [22.65, 0.6, 2.5, 195, 300, 540, 830, 0], [24.2, 2.8, 2.62, 195, 325, 540, 830, 0],
  [27.35, 0.01, 1.9, 195, 420, 540, 930, 0], [27.4, 0.5, 2.0, 195, 420, 540, 900, 0], [28.85, 0.45, 2.4, 195, 545, 540, 850, 0], [30.45, 0.45, 2.3, 195, 380, 540, 830, 0], [31.0, 1.0, 2.6, 195, 440, 540, 830, 0],
  [32.05, 0.01, 1.8, 195, 430, 540, 960, 0], [32.1, 0.7, 2.05, 195, 400, 540, 850, 0], [32.85, 0.5, 2.65, 195, 545, 540, 840, 0], [35.25, 0.45, 2.55, 195, 290, 540, 800, 0],
  [37.85, 0.01, 2.0, 195, 420, 540, 900, 0], [38.35, 0.5, 2.55, 195, 330, 540, 840, 0],
  [40.8, 0.01, 1.95, 195, 430, 540, 940, 0], [41.3, 0.5, 1.93, 195, 732, 540, 1330, 0], [42.5, 0.7, 2.6, 195, 330, 540, 760, 0], [43.4, 1.8, 2.75, 195, 440, 540, 780, 0], [45.05, 0.45, ...LOW],
];
function cam(t) { let s = CAM[0].slice(2); for (const [a, d, ...to] of CAM) { if (t < a) break; const k = io((t - a) / d); s = s.map((x, i) => lerp(x, to[i], k)); } return s; }
const SEG_ON = (t) => t > 11.02 && t < 45.48;
/* слова-удары: [появление, уход, x, y, размер, текст, цвет] */
let BIG, RING, RAIN, DARK, NOTE;
function setup() {
  BIG = [
    [-0.4, 3.72, 70, 372, 940, 'Сколько в кассе?', '#fff'], [T(1.32), 3.72, 70, 548, 940, 'Кто не заплатил?', '#fff'], [T(2.58), 3.72, 70, 724, 940, 'Куда ушли деньги?', '#ff9f2e'],
    [T(53.64), 56.1, 70, 250, 700, 'Что показать', '#fff'], [T(54.34), 56.1, 70, 400, 940, 'в части 4?', '#ff9f2e'], [53.95, 56.1, 70, 1385, 940, 'Цифру — в комментарии', '#fff'],
  ];
  RING = [[T(15.04), T(15.72), 'sum'], [T(15.8), 16.1, 'who'], [T(19.54), T(20.34), 'cash'], [T(20.42), T(21.04), 'month'], [T(21.1), 20.75, 'debts'], [T(25.76), T(26.9), 'was'], [T(26.98), T(27.92), 'came'], [T(28.0), 27.3, 'went'], [29.27, T(31.62), 'car'], [T(31.72), 30.45, 'shop'], [T(35.02), T(35.8), 'part0'], [T(35.88), T(36.64), 'part2'], [T(36.72), 35.4, 'part1'], [T(41.12), 40.7, 'late']];
  NOTE = [[9.95, 11.05, 'Тимур заплатил наличными'], [11.55, 13.05, 'Прошло полминуты']];
  DARK = [[-1, 7.1], [45.15, 99]];
  const c = ['#ffd9b0']; const at = [3.98, 4.3, 4.6, 4.88, 5.12, 5.34, 5.54, 5.72, 5.9, 6.06], h = ['09:05', '09:48', '10:30', '11:12', '12:26', '13:40', '14:55', '15:37', '16:20', '17:08'];
  RAIN = at.map((a, i) => [a, 'В', c[0], 'Владелец', 'Пропущенный · ' + h[i]]);
}
const BOX = window.BOX = { sum: [74, 322, 250, 30], who: [74, 348, 189, 30] };
const fit = (b) => { const e = document.createElement('div'); e.className = 't abs'; e.style.fontSize = '100px'; e.textContent = b[5]; $('#s').append(e); const w = e.offsetWidth; e.remove(); return Math.floor((100 * b[4]) / w); };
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
  // вступление: три вопроса и звонок, потом десять пропущенных
  const rn = $('#rain'), cn = $('#cnt'), cl = $('#call');
  if (t < 4.3) { const k = spring(p(t, -0.25, 0.5)), g = io(p(t, 3.55, 0.35)); show(cl, k * (1 - p(t, 3.7, 0.2))); const ringing = [0, T(1.32), T(2.58)].some((a) => t >= a && t < a + 0.75); cl.style.transform = `translate(${ringing ? 9 * Math.sin(t * 95) : 0}px,${500 * g}px) rotate(${ringing ? 0.7 * Math.sin(t * 95) : 0}deg)`; } else show(cl, 0);
  if (t > 3.85 && t < 7.4) {
    html(rn, RAIN.map(([, a, c, w, x]) => `<div class="row"><i style="background:${c}">${a}</i><div><b>${w}</b>${x}</div></div>`).join(''));
    let y = 820; for (let i = RAIN.length - 1; i >= 0; i--) { const a = RAIN[i][0], k = out(p(t, a, 0.2)), e = rn.children[i]; y -= 146 * k; show(e, Math.min(1, k * 1.5)); e.style.transform = `translateY(${y}px) scale(${lerp(0.7, 1, spring(p(t, a, 0.4)))})`; }
    const g = io(p(t, 6.95, 0.4)); show(rn, 1 - p(t, 6.98, 0.25)); rn.style.transform = `translateY(${220 * g}px)`;
  } else show(rn, 0);
  // счётчик звонков: 10 — раньше, 0 — теперь
  const was = t >= 3.98 && t < 7.4, now = t > 48.35 && t < 50.75;
  if (was || now) { const n = was ? RAIN.filter((r) => t >= r[0]).length : Math.round(lerp(10, 0, io(p(t, 48.7, 0.9)))); html(cn, `<b style="${n ? '' : 'color:#ff9f2e'}">${n}</b><span>${n === 1 ? 'звонок' : n > 1 && n < 5 ? 'звонка' : 'звонков'}<br><em>от владельца</em></span>`); const k = out(p(t, was ? 3.98 : 48.4, 0.3)), g = p(t, was ? 6.95 : 50.45, 0.2); show(cn, k * (1 - g)); cn.style.transform = `translateY(${(was ? 0 : 330) + 40 * (1 - k) - 60 * g}px)`; const e = cn.children[0]; e.style.transformOrigin = '0 60%'; e.style.transform = `scale(${1 + 0.14 * Math.sin(Math.PI * p(t, was ? T(6.26) : 49.62, 0.3))})`; } else show(cn, 0);
  show($('#part'), 1 - p(t, 3.65, 0.2));
  // своё приложение: значок и имя
  const ap = $('#app'); if (t > 7.1 && t < 9.7) { const k = spring(p(t, 7.2, 0.55)), g = io(p(t, 9.2, 0.35)); show(ap, p(t, 7.2, 0.1) * (1 - p(t, 9.3, 0.22))); ap.style.transform = `translateY(${-260 * g}px)`; ap.children[0].style.transform = `scale(${lerp(0.4, 1, k)})`; [1, 2].forEach((i) => { const q = out(p(t, 7.45 + 0.14 * i, 0.3)); show(ap.children[i], q); ap.children[i].style.transform = `translateY(${30 * (1 - q)}px)`; }); } else show(ap, 0);
  // Тимур заплатил
  const pd = $('#paid'), sm = $('#sum'); if (t > 9.25 && t < 11.6) { const k = out(p(t, 9.35, 0.45)), g = io(p(t, 11.0, 0.42)); show(pd, p(t, 9.35, 0.12)); pd.style.transform = `translate(${-1150 * g}px,${420 * (1 - k)}px) rotate(${lerp(4, -1.5, k)}deg) scale(${lerp(0.9, 1, k) + 0.02 * p(t, 9.35, 1.8)})`; const q = spring(p(t, T(10.2) + 0.1, 0.5)); show(sm, p(t, T(10.2) + 0.1, 0.08)); sm.style.transform = `translate(${-1150 * g}px,0) scale(${lerp(0.4, 1, q)})`; } else { show(pd, 0); show(sm, 0); }
  // пояснение над телефоном
  const nt = NOTE.find(([a, z]) => t >= a && t < z + 0.25), ne = $('#note');
  if (nt) { html(ne, nt[3] ? `<div class="t" style="font-size:112px;margin-top:-14px;color:#1c1c1e">${nt[2]}</div>` : `<div class="chip">${nt[2]}</div>`); const k = out(p(t, nt[0], 0.28)), g = p(t, nt[1], 0.18); show(ne, k * (1 - g)); ne.style.transform = `translateY(${36 * (1 - k) - 40 * g}px)`; } else show(ne, 0);
  // слова-удары
  html($('#big'), BIG.map((b) => `<div class="t abs" style="left:${b[2]}px;top:${b[3]}px;font-size:${b[7] ||= fit(b)}px;color:${b[6]}">${b[5]}</div>`).join(''));
  [...$('#big').children].forEach((e, i) => { const [a, z] = BIG[i]; const k = out(p(t, a - 0.06, 0.24)), g = p(t, z, 0.18); show(e, t < a - 0.06 ? 0 : Math.min(1, k * 1.6) * (1 - g)); e.style.transform = `translate(${-60 * g}px,${36 * (1 - k)}px) scale(${lerp(1.22, 1, k)})`; });
  // телефон
  const [s, px, py, X, Y, rot] = cam(t); const vis = SEG_ON(t); const ph = $('#phone'); show(ph, vis && Y < 2700 ? 1 : 0);
  if (vis) {
    const drift = 1 + 0.005 * Math.sin(t * 0.9); ph.style.transform = `translate(${X}px,${Y}px) rotate(${rot}deg) scale(${(s * drift) / 3}) translate(${-px * 3}px,${-py * 3}px)`;
    let i = S.length - 1; while (i > 0 && S[i].a > t) i--; const cur = S[i], prev = S[i - 1]; const fr = $('#fr'); if (!fr.children.length) fr.innerHTML = '<img><img>';
    const lk = $('#lock'), onLock = t < 16.15; show(lk, onLock ? 1 : 0);
    if (onLock) { html($('.h'), t < 12.35 ? '17:41' : '17:42'); const q = $('#push'), k1 = spring(p(t, 13.1, 0.55)); show(q, p(t, 13.1, 0.12)); q.style.transform = `translateY(${-150 * (1 - k1)}px) scale(${lerp(0.86, 1, k1)})`; }
    const wh = onLock || (cur.dark != null && mapTo(cur.K, t) > cur.dark); $('#bar').className = wh ? 'abs w' : 'abs'; $('#home').style.background = wh ? '#fff' : '#111'; $('#isl').style.boxShadow = wh ? '0 0 0 2px #26262a' : 'none';
    const [A, B] = fr.children; const k = cur.how === 'cut' ? 1 : p(t, cur.a, 0.42), e = out(k);
    if (k < 1 && prev) { img(A, frame(prev.c, mapTo(prev.K, t))); show(A, 1); A.style.transform = `translateX(${-340 * e}px)`; } else show(A, 0);
    img(B, frame(cur.c, mapTo(cur.K, t))); show(B, 1); B.style.transform = cur.how === 'push' ? `translateX(${1170 * (1 - e)}px)` : 'none';
    html($('#clk'), onLock ? '' : cur.clock);
    const tap = TAPS.find((x) => x.s === cur && t > x.T - 0.34 && t < x.Z + 0.3); const f = $('#fin'), r = $('#rip');
    if (tap) { const near = p(t, tap.T - 0.34, 0.26); let [x, y] = [tap.x, tap.y]; if (tap.path) { const m = mapTo(tap.K, t); const q = tap.path.filter((v) => v[0] <= m).pop() || [0, tap.x, tap.y]; [x, y] = [q[1], q[2]]; }
      const down = t >= tap.T && t <= tap.Z + 0.09; const from = 90 * (1 - out(near)); show(f, Math.min(1, near * 1.7) * (1 - p(t, tap.Z + 0.1, 0.18))); f.style.transform = `translate(${x * 3 - 75 + from}px,${y * 3 - 75 + from * 1.4}px) scale(${down ? 0.8 : lerp(1.25, 1, near)})`;
      const q = p(t, tap.T, 0.38); show(r, !tap.path && q > 0 && q < 1 ? 1 - q : 0); r.style.transform = `translate(${tap.x * 3 - 75}px,${tap.y * 3 - 75}px) scale(${0.8 + 1.5 * out(q)})`; } else { show(f, 0); show(r, 0); }
    const g = RING.find(([a, z]) => t >= a && t < z); const ge = $('#ring'); if (g && BOX[g[2]]) { const [bx, by, bw, bh] = BOX[g[2]]; const k2 = out(p(t, g[0], 0.22)); const o = 24 * (1 - k2); show(ge, k2 * (1 - p(t, g[1] - 0.12, 0.12))); ge.style.borderColor = /cash|sum|who/.test(g[2]) ? '#ff9f2e' : '#1c1c1e'; ge.style.cssText += `;left:${bx * 3 - o}px;top:${by * 3 - o}px;width:${bw * 3 + 2 * o}px;height:${bh * 3 + 2 * o}px;border-radius:${Math.min(45, bh * 1.5)}px`; } else show(ge, 0);
  }
  // менять — нет, смотреть — да
  const ns = $('#nos'); if (t > 45.4 && t < 48.75) { html(ns, ['Изменить', 'Удалить', 'Смотреть'].map((x, i) => `<div class="no" style="top:${430 + 250 * i}px;${i > 1 ? 'color:#ff9f2e' : ''}">${x}${i < 2 ? '<s></s>' : ''}</div>`).join('')); const g = p(t, 48.2, 0.18); show(ns, 1 - g); ns.style.transform = `translateY(${-60 * g}px)`; [[T(48.42), T(49.12)], [T(48.95), T(49.55)], [T(50.3), 99]].forEach(([a, z], i) => { const e = ns.children[i], k = out(p(t, a - 0.05, 0.25)), x = out(p(t, z, 0.22)); show(e, Math.min(1, k * 1.6) * (i < 2 ? lerp(1, 0.55, p(t, T(50.3), 0.3)) : 1)); e.style.transform = `translateY(${40 * (1 - k)}px) scale(${lerp(1.2, 1, k)})`; e.style.transformOrigin = '0 50%'; if (i < 2) { show(e.lastChild, x > 0 ? 1 : 0); e.lastChild.style.transform = `scaleX(${x})`; } }); } else show(ns, 0);
  // что дальше — выбор цифрой
  const pk = $('#picks'); if (t > 51.9 && t < 56.4) { html(pk, ['ИИ-ассистент', 'Склад', 'Диагностика'].map((x, i) => `<div class="pick" style="top:${705 + 212 * i}px"><b>${i + 1}</b>${x}</div>`).join('')); show(pk, 1 - p(t, 56.1, 0.18)); [...pk.children].forEach((e, i) => { const a = T(55.14) - 0.15 + 0.16 * i, k = spring(p(t, a, 0.45)); show(e, p(t, a, 0.1)); e.style.transform = `translateX(${-160 * (1 - k)}px)`; }); } else show(pk, 0);
  html($('#end'), `<div class="abs" style="left:0;top:700px;width:1080px;text-align:center"><img src="../../../app/public/icon-512.png" style="width:250px;border-radius:58px;box-shadow:0 0 0 3px #48484c"><div style="font:800 104px/1.2 One;color:#fff;letter-spacing:-.04em;margin-top:40px">MyGarage</div><div style="font:550 46px/1.4 One;color:#a9a9b0">приложение для автосервиса</div></div>`);
  const lg = out(p(t, 56.25, 0.35)), en = $('#end').firstChild; show(en, lg); en.style.transform = `translateY(${50 * (1 - lg)}px)`;
  // подписи
  const L = W.phrases; let i = -1; L.forEach((x, n) => { if (T(x[1][0][1]) - 0.05 <= t) i = n; }); const c = L[i]; const cz = c && T(c[1].at(-1)[2]) + 0.3; const nx = L[i + 1] && T(L[i + 1][1][0][1]);
  if (c && c[0] !== 'q' && t < Math.max(cz, Math.min(nx || 0, cz + 0.35)) && t < 56) { html($('#cap'), `<div>${c[1].map((w) => `<span>${w[0]}</span>`).join('')}</div>`); show($('#cap'), 1); [...$('#cap').firstChild.children].forEach((e, n) => (e.style.opacity = lerp(0.42, 1, p(t, T(c[1][n][1]) - 0.05, 0.09)))); const k = out(p(t, T(c[1][0][1]) - 0.05, 0.16)); $('#cap').style.top = '1452px'; $('#cap').firstChild.style.transform = `scale(${lerp(0.93, 1, k)})`; } else show($('#cap'), 0);
  await Promise.all(pend);
}
window.ready = (async () => {
  W = await (await fetch('words.json')).json(); Object.assign(BOX, await (await fetch('boxes.json')).json()); const m = await (await fetch('push.json')).json(); $('#push b').textContent = m.title; $('#push span').textContent = m.body; setup();
  for (const c of new Set(SEG().map((x) => x[1]))) { const r = await fetch(`../build/clips/${c}/clip.json`); if (r.ok) C[c] = await r.json(); else console.log('нет клипа ' + c); }
  S = SEG().filter((x) => C[x[1]]).map(([a, c, clock, K, how, dark]) => ({ a, c, clock, how, dark: dark && ms(c, dark), K: K.map(([t, v]) => [t, ms(c, v)]) }));
  S.forEach((s) => s.K.forEach((k, i) => i && k[1] < s.K[i - 1][1] && console.log('нет порядка', s.c, k)));
  TAPS = S.flatMap((s, i) => C[s.c].taps.map((x) => { const e = x.path ? x.path.at(-1)[0] : x.t; return { ...x, K: s.K, T: mapBack(s.K, x.t), Z: mapBack(s.K, e), m: x.t, s }; }).filter((x) => x.m >= s.K[0][1] && x.m < s.K.at(-1)[1] && x.T < (S[i + 1]?.a ?? 99)));
  await Promise.all([document.fonts.load('10px Osw', 'Аa'), document.fonts.load('800 10px One', 'Аa')]); await Promise.all([...document.images].filter((x) => x.src).map((x) => x.decode()));
  const say = (n, t, g = 1) => EV.push([+t.toFixed(3), n, g]);
  TAPS.forEach((x) => say(x.path ? 'swish' : 'tap', x.T, x.path ? 0.35 : 1)); RAIN.forEach((x) => say('pop', x[0], 0.9));
  [0.02, T(1.32), T(2.58)].forEach((a) => { say('buzz', a, 1); say('hit', a, 0.6); }); say('whoosh', 3.55, 0.6); say('hit', T(6.26), 0.7); say('whoosh', 6.95, 0.8); say('ok', 7.25, 0.9); say('whoosh', 9.2, 0.4); say('cash', T(10.2) + 0.1, 0.8); say('whoosh', 11.0, 0.7); say('ding', 13.1, 1); say('marker', T(15.04), 0.5); say('marker', T(15.8), 0.5); say('whoosh', 16.0, 0.4);
  [19.54, 20.42, 21.1, 25.76, 26.98, 28.0, 30.76, 31.72, 35.02, 35.88, 36.72, 41.12].forEach((a) => say('pop', T(a), 0.7)); say('paper', 31.0, 0.9); say('paper', 42.75, 0.9); say('whoosh', 45.05, 0.7);
  say('marker', T(49.12), 1); say('marker', T(49.55), 1); say('hit', T(50.3), 0.9); say('whoosh', 48.2, 0.4); say('ok', 49.62, 0.8); say('whoosh', 50.5, 0.5); [0, 0.16, 0.32].forEach((d) => say('pop', T(55.14) - 0.15 + d, 1.1)); say('hit', 53.95, 0.6); say('hit', 56.27, 0.6);
  window.EVENTS = EV.sort((a, b) => a[0] - b[0]); return { taps: TAPS.map((x) => [x.s.c, +x.T.toFixed(2), Math.round(x.x), Math.round(x.y), x.path ? 'вести' : '']) };
})();
window.seek = seek;
