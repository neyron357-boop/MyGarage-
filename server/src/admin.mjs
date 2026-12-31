import { VERSION } from './config.mjs';

/*
 * The server's own page, for this computer only (http://localhost:8788): is it running, where the data is, the code to
 * pair a phone (and the link to send to it), the paired devices — each can be cut off.
 */

const page = `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>MyGarage — сервер</title>
<style>
  :root { color-scheme: light dark; --bg:#f2f2f7; --card:#fff; --dim:#6e6e73; --acc:#007aff; --red:#ff3b30; --green:#34c759; }
  @media (prefers-color-scheme: dark) { :root { --bg:#000; --card:#1c1c1e; --dim:#98989f; } }
  body { margin:0; background:var(--bg); font:16px/1.4 -apple-system, "Segoe UI", system-ui, sans-serif; }
  main { max-width:720px; margin:0 auto; padding:24px 16px 48px; }
  h1 { font-size:30px; margin:8px 0 18px; } h2 { font-size:15px; color:var(--dim); font-weight:600; margin:22px 4px 8px; }
  .card { background:var(--card); border-radius:18px; padding:16px 18px; }
  .row { display:flex; justify-content:space-between; gap:12px; padding:8px 0; border-bottom:0.5px solid rgba(128,128,128,.25); }
  .row:last-child { border-bottom:0; } .dim { color:var(--dim); }
  .code { font:800 46px/1.1 ui-rounded, -apple-system, system-ui, sans-serif; letter-spacing:6px; }
  button { font:600 15px system-ui; border:0; border-radius:20px; padding:10px 16px; background:var(--acc); color:#fff; cursor:pointer; }
  button.ghost { background:rgba(128,128,128,.16); color:inherit; } button.red { background:transparent; color:var(--red); }
  code, .mono { font-family: ui-monospace, Consolas, monospace; font-size:14px; word-break:break-all; }
  .ok { color:var(--green); } .bad { color:var(--red); }
  table.trust { width:100%; border-collapse:collapse; font-size:14px; margin:6px 0 4px; font-variant-numeric:tabular-nums; }
  table.trust th { text-align:right; font-weight:600; color:var(--dim); padding:4px 0 4px 10px; }
  table.trust td { text-align:right; padding:5px 0 5px 10px; border-top:0.5px solid rgba(128,128,128,.25); }
  table.trust th:first-child, table.trust td:first-child { text-align:left; padding-left:0; }
</style></head><body><main>
<h1>MyGarage — сервер</h1>
<div class="card" id="state">…</div>
<h2>Подключить телефон</h2>
<div class="card">
  <div class="row"><span>Адрес сервера</span><span class="mono" id="addr">…</span></div>
  <div style="padding:12px 0 4px"><div class="dim">Код (15 минут)</div><div class="code" id="code">— — —</div></div>
  <p class="dim" style="margin:6px 0 12px">В приложении: Ещё → Настройки → Данные → Сервер → «Подключить»: адрес и код. Или отправьте себе ссылку ниже и вставьте её в поле адреса.</p>
  <div style="display:flex;gap:8px;flex-wrap:wrap">
    <button onclick="newCode()">Новый код</button>
    <button onclick="partsPin(this)">Сбросить PIN статистики деталей</button>
    <button class="ghost" onclick="copyLink()">Скопировать ссылку для телефона</button>
  </div>
  <p class="mono dim" id="link" style="margin:10px 0 0"></p>
  <p class="dim" id="copied" style="margin:6px 0 0"></p>
</div>
<h2>Доступ из интернета</h2>
<div class="card" id="tunnel">…</div>
<h2>ИИ (Gemini)</h2>
<div class="card" id="ai">…</div>
<h2>Уведомления</h2>
<div class="card" id="push">…</div>
<h2>WhatsApp</h2>
<div class="card" id="wa">…</div>
<h2>Устройства</h2>
<div class="card" id="devices">…</div>
<h2>Копии</h2>
<div class="card" id="copies">…</div>
<h2>Где данные</h2>
<div class="card"><div class="mono" id="folder">…</div><p class="dim" style="margin:8px 0 0">Фото и видео, документы (инвойсы, сметы, акты), база и её ежедневные копии — всё в этой папке.</p></div>
</main>
<script>
// Questions are asked on the page itself, not by confirm()/alert(): a browser built into an app answers them «no» at
// once without showing anything — and the button did nothing.
let code = null, addr = '', asking = false, revoking = '', waAsking = false, waBusy = false, waQr = 0;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const when = (s) => s ? new Date(s).toLocaleString('ru-RU', { timeZone: 'Asia/Dubai' }) : '—';
const mb = (b) => (b / 1024 / 1024).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' МБ';
async function load() {
  const s = await (await fetch('status.json')).json();
  addr = s.publicUrl || '';
  code = s.code;
  document.getElementById('state').innerHTML =
    '<div class="row"><span>Сервер</span><span class="ok">● работает · v' + esc(s.version) + '</span></div>' +
    '<div class="row"><span>Записей</span><span>' + s.records.toLocaleString('ru-RU') + '</span></div>' +
    '<div class="row"><span>Файлов</span><span>' + s.files.toLocaleString('ru-RU') + ' · ' + mb(s.bytes) + '</span></div>' +
    '<div class="row"><span>Копия базы</span><span>' + esc(s.lastBackup || '—') + '</span></div>';
  document.getElementById('addr').textContent = addr || 'появится после «Включить доступ из интернета» (ниже) или Tailscale';
  document.getElementById('code').textContent = code ? code.code.replace(/(\\d{3})(\\d{3})/, '$1 $2') : '— — —';
  document.getElementById('link').textContent = addr && code ? addr + '#pair=' + code.code : '';
  document.getElementById('folder').textContent = s.dataDir;
  document.getElementById('tunnel').innerHTML = tunnelHtml(s.tunnel, s.relay);
  if (!aiTyping) document.getElementById('ai').innerHTML = aiHtml(s.ai);
  document.getElementById('push').innerHTML = pushHtml(s.push);
  document.getElementById('copies').innerHTML = copiesHtml(s.mirror, s.lastBackup);
  // (The QR is the same picture until WhatsApp renews it: not drawn again each time — it would blink.)
  if (!s.wa || s.wa.phase !== 'qr' || s.wa.qrAt !== waQr) document.getElementById('wa').innerHTML = waHtml(s.wa);
  waQr = s.wa && s.wa.phase === 'qr' ? s.wa.qrAt : 0;
  document.getElementById('devices').innerHTML = s.devices.length ? s.devices.map((d) =>
    '<div class="row"><span>' + esc(d.name) + (s.main && s.main.id === d.id ? ' <span class="ok">· главное</span>' : '') + '<br>' + (d.live ? '<span class="ok">● на связи сейчас</span>' : '<span class="dim">был на связи: ' + when(d.last_seen) + '</span>') + '</span>' +
    (d.revoked ? '<span class="bad">отключено</span>' : revoking === d.id
      ? '<span style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:flex-end"><span class="dim">перестанет получать данные</span>' +
        '<button class="red" onclick="revoke(\\'' + d.id + '\\')">Отключить</button><button class="ghost" onclick="askRevoke(\\'\\')">Отмена</button></span>'
      : '<button class="red" onclick="askRevoke(\\'' + d.id + '\\')">Отключить</button>') + '</div>').join('')
    : '<span class="dim">Пока ни одного</span>';
}
function tunnelHtml(t, r) {
  if (!t.available) return '<span class="dim">Здесь — через Tailscale (см. инструкцию сервера).</span>';
  const state = t.url ? '<span class="ok">● включён</span>' : t.on ? '<span class="dim">подключается…</span>' : '<span class="dim">выключен</span>';
  return '<div class="row"><span>Cloudflare (бесплатно)</span>' + state + '</div>' +
    (t.url ? '<div class="row"><span>Адрес</span><span class="mono">' + esc(t.url) + '</span></div>' : '') +
    (r && t.url ? '<div class="row"><span>Новый адрес — устройствам</span>' + (r.at && r.url === t.url ? '<span class="ok">● отправлен ' + esc(when(r.at)) + ' · устройств: ' + r.devices + '</span>'
      : r.error ? '<span class="bad">не отправлен: ' + esc(r.error) + '</span>' : '<span class="dim">отправляется…</span>') + '</div>' : '') +
    '<p class="dim" style="margin:8px 0 12px">Телефон видит сервер из любой сети. Подключиться можно только по коду с этого компьютера. ' +
    'После перезагрузки ПК адрес меняется — подключённые устройства находят новый сами: сервер оставляет его на ntfy.sh зашифрованным. Постоянный адрес — Tailscale.</p>' +
    (t.on ? '<button class="ghost" onclick="setTunnel(0)">Выключить</button>'
      : asking ? '<p style="margin:0 0 12px">Сервер станет доступен из интернета через Cloudflare. Данные можно получить только с устройства, подключённого по коду с этого компьютера. Включить?</p>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap"><button onclick="setTunnel(1)">Включить</button><button class="ghost" onclick="askTunnel(false)">Отмена</button></div>'
      : '<button onclick="askTunnel(true)">Включить доступ из интернета</button>');
}
// The copies (v1.06, mirror.mjs): the base every hour and every day here; a second copy on a disk or in the OneDrive.
function copiesHtml(m, day) {
  if (!m) return '<span class="dim">—</span>';
  const names = { onedrive: 'OneDrive', drive: 'Диск' };
  let h = '<div class="row"><span>База — каждый час</span><span>' + (m.hourlyAt ? '<span class="ok">● ' + esc(when(m.hourlyAt)) + '</span> · последние ' + m.hours : '<span class="dim">через минуту после запуска</span>') + '</span></div>' +
    '<div class="row"><span>База — каждый день</span><span>' + esc(day || '—') + '</span></div>';
  for (const t of m.targets) h += '<div class="row"><span>' + esc(names[t.kind] || t.kind) + '<br><span class="dim mono">' + esc(t.dir) + '</span></span><span>' + (t.error ? '<span class="bad">не вышло: ' + esc(t.error) + '</span>' : '<span class="ok">● ' + esc(when(t.okAt)) + '</span>' + (t.copied > 1 ? ' · новых файлов ' + (t.copied - 1) : '')) + '</span></div>';
  if (!m.targets.length) h += '<div class="row"><span>Вторая копия</span><span class="bad">нет — всё только на этом диске</span></div>';
  h += '<p class="dim" style="margin:8px 0 12px">Вторая копия (база, фото, видео, документы — без WhatsApp и ключа ИИ) обновляется сама каждый час: на флешке или внешнем диске — создайте на нём папку <span class="mono">' + esc(m.folder) + '</span>; в OneDrive — кнопкой ниже (копия в облаке Microsoft, бесплатно до 5 ГБ).</p>';
  if (m.oneDrive) h += m.oneDriveOn ? '<button class="ghost" onclick="setCopies(0)">Выключить копию в OneDrive</button>' : '<button onclick="setCopies(1)">Включить копию в OneDrive</button>';
  return h;
}
// v1.143.5: a command carries the page's own mark — another site open on this computer cannot send it.
const post = (path, body) => fetch(path, { method: 'POST', headers: { 'X-MyGarage-Page': '1', 'Content-Type': 'application/json' }, body });
async function setCopies(on) { await post('mirror?onedrive=' + on); load(); }
// Notifications on the phones (v0.74, push.mjs): who takes them, what is planned, when the last one went.
function pushHtml(p) {
  if (!p) return '<span class="dim">—</span>';
  return '<div class="row"><span>Устройств с уведомлениями</span><span>' + (p.devices ? '<span class="ok">● ' + p.devices + '</span>' : '<span class="dim">нет — включаются в приложении: Ещё → Уведомления</span>') + '</span></div>' +
    '<div class="row"><span>В плане</span><span>' + (p.groups ? p.groups + ' · обновлён ' + esc(when(p.madeAt)) : '<span class="dim">пусто</span>') + '</span></div>' +
    '<div class="row"><span>Последнее отправлено</span><span>' + (p.lastAt ? esc(when(p.lastAt)) + ' · всего ' + p.sent : '<span class="dim">—</span>') + (p.error ? ' <span class="bad">' + esc(p.error) + '</span>' : '') + '</span></div>';
}
// WhatsApp (v0.78, whatsapp.mjs): this computer as a linked device of the garage's account — linked here by the QR
// (or from the app by a code), unlinked here or on the phone.
function waHtml(w) {
  if (!w) return '<span class="dim">—</span>';
  if (!w.installed) return '<span class="dim">Не установлен. В папке сервера <span class="mono">server/whatsapp</span> выполните <span class="mono">npm install</span> и перезапустите сервер.</span>';
  if (!w.browser) return '<span class="bad">Нужен Chrome или Edge на этом компьютере.</span>';
  const names = { off: 'не привязан', starting: 'запускается…', qr: 'ждёт привязки', loading: 'загрузка' + (w.loading ? ' ' + w.loading + ' %' : '…'), ready: 'связан', offline: 'нет связи — пробует снова' };
  const cls = w.phase === 'ready' ? 'ok' : w.phase === 'offline' ? 'bad' : 'dim';
  const busy = waBusy ? ' disabled' : '';
  let h = '<div class="row"><span>Состояние</span><span class="' + cls + '">' + (w.phase === 'ready' ? '● ' : '') + esc(names[w.phase] || w.phase) + '</span></div>';
  if (w.me && w.linked) h += '<div class="row"><span>Номер</span><span>+' + esc(w.me.phone) + (w.me.name ? ' · ' + esc(w.me.name) : '') + '</span></div>';
  if (w.phase === 'ready') h += '<div class="row"><span>Чатов</span><span>' + w.chats + (w.unread ? ' · непрочитанных ' + w.unread : '') + '</span></div>';
  // What goes by itself (v0.79): reports, the boss, the wash, requests to suppliers.
  if (w.outbox && (w.outbox.queued || w.outbox.failed || w.outbox.sent)) h += '<div class="row"><span>Отправляется само</span><span>' + (w.outbox.queued ? 'в очереди ' + w.outbox.queued + ' · ' : '') + (w.outbox.failed ? '<span class="bad">не ушло ' + w.outbox.failed + '</span> · ' : '') + 'ушло ' + w.outbox.sent + '</span></div>';
  if (w.error && w.phase !== 'ready') h += '<div class="row"><span>Причина</span><span class="dim mono">' + esc(w.error) + '</span></div>';
  if (w.phase === 'qr' && w.qr) h += '<div style="padding:14px 0;text-align:center"><img alt="QR" src="' + esc(w.qr) + '" style="width:280px;height:280px;border-radius:12px;background:#fff;padding:8px"><p class="dim" style="margin:10px 0 0">WhatsApp на телефоне → Настройки → Связанные устройства → Привязка устройства → наведите камеру на код.</p></div>';
  h += '<p class="dim" style="margin:8px 0 12px">Этот компьютер — связанное устройство WhatsApp мастерской: приложение показывает чаты и отправляет сообщения и файлы. Переписка не копируется — читается из WhatsApp. Сессия хранится только здесь.</p>';
  if (waAsking) return h + '<p style="margin:0 0 12px">Отвязать этот компьютер от WhatsApp? В приложении чаты пропадут до новой привязки.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="red" onclick="wa(\\'logout\\')"' + busy + '>Отвязать</button><button class="ghost" onclick="waAsk(false)">Отмена</button></div>';
  if (w.phase === 'off') return h + '<button onclick="wa(\\'link\\')"' + busy + '>Привязать WhatsApp</button>';
  return h + '<div style="display:flex;gap:8px;flex-wrap:wrap">' + (w.linked ? '<button class="ghost" onclick="wa(\\'restart\\')"' + busy + '>Перезапустить</button>' : '') + '<button class="red" onclick="waAsk(true)">' + (w.linked ? 'Отвязать' : 'Отмена') + '</button></div>';
}
function waAsk(v) { waAsking = v; waQr = -1; load(); }
async function wa(what) {
  waAsking = false; waBusy = true; waQr = -1;
  try { await post('wa/' + what); } catch {}
  waBusy = false;
  load();
}
// The key is typed or pasted here only: it stays on this computer (Служебное/ai.json), the page shows its last four.
let aiTyping = false;
function aiHtml(a) {
  if (!a) return '<span class="dim">—</span>';
  // What the key paid for (v0.49): questions, tokens in / out / thinking — and the paid Google searches, only on the
  // days before v0.85 that made them (the part search is gone: none since).
  const k = (n) => (n >= 1000 ? (n / 1000).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' тыс.' : String(n));
  const spent = (u) => u ? esc(u.questions + ' вопр.' + (u.searches ? ' · ' + u.searches + ' поиск.' : '') + ' · токены: ' + k(u.in) + ' вход' + (u.cachedIn ? ' (из них ' + k(u.cachedIn) + ' из кеша Gemini)' : '') + ', ' + k(u.out) + ' ответ, ' + k(u.think) + ' размышл.' + (u.saved ? ' · из памяти без токенов: ' + u.saved : '')) : '—';
  return '<div class="row"><span>Ключ</span>' + (a.on ? '<span class="ok">● ' + esc(a.key) + '</span>' : '<span class="dim">не задан</span>') + '</div>' +
    (a.on ? '<div class="row"><span>Последний ответ</span><span>' + (a.lastOk ? when(a.lastOk) : '—') + '</span></div>' +
      '<div class="row"><span>Сегодня</span><span class="dim">' + spent(a.usage && a.usage.today) + '</span></div>' +
      '<div class="row"><span>Этот месяц</span><span class="dim">' + spent(a.usage && a.usage.month) + '</span></div>' +
      (a.why ? '<div class="row"><span>Сейчас</span><span class="bad">не отвечает с ' + esc(when(a.whyAt)) + ' · ' + esc(aiWhy[a.why] || a.why) + '</span></div>' : '') +
      (a.lastError ? '<div class="row"><span>Ошибка</span><span class="bad mono">' + esc(a.lastError) + '</span></div>' : '') +
      trustHtml(a.usage && a.usage.month, a.eval) + modelsHtml(a.usage && a.usage.month, a.cool) : '') +
    '<p class="dim" style="margin:8px 0 12px">VIN — марка, модель, год и двигатель сами; название запчасти — без ошибок; чек поставщика. Ключ хранится только на этом компьютере.</p>' +
    // v1.48 (audit У7): what goes through the key — customers' and suppliers' chats, receipts; on Gemini's free tier Google may use them.
    (a.on ? '<p class="dim" style="margin:0 0 12px">Через ИИ проходят переписка клиентов и поставщиков, чеки и фото. Ключ должен быть платного тарифа Gemini API (в Google AI Studio у проекта включена оплата): запросы бесплатного тарифа Google может использовать для улучшения своих продуктов.</p>' : '') +
    '<div style="display:flex;gap:8px;flex-wrap:wrap"><input id="aikey" type="password" autocomplete="off" placeholder="Ключ Gemini API" onfocus="aiTyping=true" style="flex:1;min-width:220px;font:15px system-ui;padding:9px 12px;border-radius:12px;border:0.5px solid rgba(128,128,128,.4);background:transparent;color:inherit">' +
    '<button onclick="saveKey()">' + (a.on ? 'Заменить ключ' : 'Сохранить ключ') + '</button></div>';
}
// v1.48 (audit У4): why the AI is silent, in words.
const aiWhy = { key: 'ключ не принят', quota: 'лимит Gemini исчерпан', down: 'модели не ответили' };
const aiKinds = { dayVideo: 'Видео владельцу', receipt: 'Чеки и инвойсы', picture: 'Прайсы картинкой', reply: 'Ответы поставщиков', turn: 'Очередь поставщиков', place: 'Локация по просьбе', roles: 'Статусы чатов', request: 'Заявки из WhatsApp', group: 'Рабочая группа', client: 'Чат клиента', voice: 'Голосовые', translate: 'Перевод', lines: 'Строки голосом', name: 'Названия строк', detail: 'Описания строк', labour: 'Слова оплаты труда', labourPrice: 'Цена оплаты труда', labourTime: 'Время работы', vin: 'VIN', car: 'Машина по фото', payment: 'Скриншоты оплаты', story: 'Страница авто', assistant: 'Ассистент страницы', suppliers: 'Подбор поставщиков', label: 'Фото детали', warranty: 'Гарантии аккумуляторов', shelf: 'Полка склада', answer: 'Ответ клиента на смету', draft: 'Черновик ответа клиенту', complaint: 'Жалоба голосом', vinPhoto: 'VIN с фото', plate: 'Номер по фото', mine: 'Ответ как я', todo: 'Дела из WhatsApp', heard: 'Запись разговора', zam: 'Зам — слова', speech: 'Зам — голос', dtc: 'Коды диагностики', lineCheck: 'Проверка позиций', detailAuto: 'Описания из ответов поставщиков', expenseCats: 'Категории расходов', partClarify: 'Уточнение деталей', partWords: 'Слова для механика', partVoice: 'Голос механика', partStory: 'Разбор детали' };
// v1.48 (audit У1, У2): by kind this month — questions; what the AI put and the garage kept, undid, changed by hand; and the last
// check against the made-up examples (npm run ai:eval) of the model asked first.
function trustHtml(m, ev) {
  const trust = (m && m.trust) || {};
  const by = (m && m.byKind) || {};
  const kinds = Object.keys(Object.assign({}, by, trust, ev && ev.results)).filter((k) => aiKinds[k]);
  if (!kinds.length) return '';
  kinds.sort((a, b) => (by[b] || 0) - (by[a] || 0));
  const pct = (t) => (t && t.taken ? Math.round(100 * Math.max(0, t.taken - t.undone - t.edited) / t.taken) + ' %' : '—');
  const check = (k) => { const r = ev && ev.results && ev.results[k]; return r ? r.pass + ' из ' + r.total + (r.wrong ? ' <span class="bad">· неверно ' + r.wrong + '</span>' : '') : '—'; };
  let h = '<table class="trust"><tr><th>Месяц, по видам</th><th>Вопр.</th><th>Взято</th><th>Отменено</th><th>Исправлено</th><th>Без правок</th><th>Проверка</th></tr>';
  for (const k of kinds) {
    const t = trust[k];
    h += '<tr><td>' + esc(aiKinds[k]) + '</td><td>' + (by[k] || 0) + '</td><td>' + (t ? t.taken : '—') + '</td><td>' + (t ? t.undone : '—') + '</td><td>' + (t ? t.edited : '—') + '</td><td>' + pct(t) + '</td><td>' + check(k) + '</td></tr>';
  }
  h += '</table>';
  if (ev && ev.at) h += '<p class="dim" style="margin:4px 0 8px">Проверка ' + esc(when(ev.at)) + (ev.set ? ' · из базы мастерской: ' + ev.set.live + ', придуманных: ' + ev.set.made : '') + ' · npm run ai:eval в папке сервера</p>';
  return h;
}
// v1.86 (the AI audit Н9): each model this month — how often asked and answered, its usual and its slowest answer, why it failed,
// how often it was passed over (and until when it is now), its tokens (in / out with thinking) and their price.
const failWords = { timeout: 'не успела', net: 'сеть', busy: 'занята', quota: 'лимит', gone: 'нет модели', refused: 'отказ', cut: 'ответ обрезан', empty: 'пусто' };
function modelsHtml(m, cool) {
  const ms = (m && m.models) || {};
  const names = Object.keys(ms);
  if (!names.length) return '';
  names.sort((a, b) => (ms[b].usd || 0) - (ms[a].usd || 0) || ms[b].n - ms[a].n);
  const k = (n) => (n >= 1000 ? (n / 1000).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' тыс.' : String(n || 0));
  const sec = (x) => (x ? (x / 1000).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' с' : '—');
  let usd = 0;
  let h = '<table class="trust"><tr><th>Месяц, по моделям</th><th>Вопр.</th><th>Ответила</th><th>Обычно</th><th>Дольше всех</th><th>Сбои</th><th>Пропущена</th><th>Токены</th><th>$</th></tr>';
  for (const n of names) {
    const r = ms[n];
    usd += r.usd || 0;
    const fails = Object.keys(r.fail || {}).map((w) => (failWords[w] || w) + ' ' + r.fail[w]).join(', ');
    const now = cool && cool[n] ? ' <span class="bad">· пропускается до ' + esc(when(cool[n])) + '</span>' : '';
    h += '<tr><td>' + esc(n.replace('gemini-', '')) + now + '</td><td>' + r.n + '</td><td>' + r.ok + '</td><td>' + (r.usual ? (r.usual > 60 ? '> 60 с' : '≤ ' + r.usual + ' с') : '—') + '</td><td>' + sec(r.max) + '</td><td>' + (fails ? '<span class="bad">' + esc(fails) + '</span>' : '—') + '</td><td>' + (r.cool || '—') + '</td><td>' + k(r.in) + ' / ' + k((r.out || 0) + (r.think || 0)) + '</td><td>' + (r.usd || 0).toFixed(2) + '</td></tr>';
  }
  h += '</table><p class="dim" style="margin:4px 0 8px">Всего за месяц по ценам Google: ' + usd.toFixed(2) + ' $ · «не успела», «сеть», «занята» — модель пропускается минуту, «лимит» и «нет модели» — 10 минут</p>';
  return h;
}
async function saveKey() {
  const v = document.getElementById('aikey').value.trim();
  if (!v) return;
  await post('ai-key', JSON.stringify({ key: v }));
  aiTyping = false;
  load();
}
function askTunnel(v) { asking = v; load(); }
function askRevoke(id) { revoking = id; load(); }
async function setTunnel(on) {
  asking = false;
  await post('tunnel?on=' + on);
  load();
}
async function partsPin(b) {
  if (!confirm('Сбросить PIN статистики деталей? Руководитель придумает новый.')) return;
  await post('parts-pin');
  b.textContent = 'PIN сброшен'; b.disabled = true;
}
async function newCode() { await post('code'); load(); }
async function revoke(id) { revoking = ''; await post('revoke?id=' + encodeURIComponent(id)); load(); }
async function copyLink() {
  const t = document.getElementById('link').textContent, note = document.getElementById('copied');
  if (!t) { note.textContent = 'Сначала нужен адрес (доступ из интернета) и код.'; return; }
  let ok = navigator.clipboard ? await navigator.clipboard.writeText(t).then(() => true, () => false) : false;
  if (!ok) {
    const area = document.createElement('textarea');
    area.value = t; document.body.appendChild(area); area.select();
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    area.remove();
  }
  note.textContent = ok ? 'Скопировано. Отправьте себе на телефон и вставьте в поле «Адрес сервера».' : 'Скопируйте ссылку выше вручную.';
}
load(); setInterval(load, 3000);
</script></body></html>`;

/*
 * v1.143.5 (the audit Б-09): this page answers this computer only — and any site open in a browser here is on this computer too. Its
 * form could write records, change the AI's key, unlink WhatsApp; a site that calls itself 127.0.0.1 (DNS rebinding) could read the
 * pairing code. So:
 *  - the name asked for is this computer's own (localhost, 127.0.0.1, [::1], or the address given in ADMIN_HOST);
 *  - a command (POST) from a browser comes from this very page: its Origin, and a header or a JSON body — neither of which a
 *    foreign page can send without leave (it is not given: there is no CORS here). A script on this computer sends JSON, as before.
 */
export function adminRefusal(req, adminHost = '') {
  const host = String(req.headers.host || '').toLowerCase();
  const name = host.replace(/:\d+$/, '');
  const own = ['localhost', '127.0.0.1', '[::1]'];
  if (adminHost && adminHost !== '0.0.0.0' && adminHost !== '::') own.push(String(adminHost).toLowerCase());
  if (!own.includes(name)) return 'this page is for this computer only';
  if (req.method === 'GET' || req.method === 'HEAD') return '';
  const origin = req.headers.origin;
  if (origin !== undefined && String(origin).toLowerCase() !== `http://${host}`) return 'a command from another page';
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin') return 'a command from another page';
  const json = /^application\/json\b/i.test(String(req.headers['content-type'] || ''));
  if (req.headers['x-mygarage-page'] !== '1' && !json) return 'a command without the mark of this page';
  return '';
}

export function createAdmin({ store, config, pairing, publicUrl, tunnel, events, relay, ai, push, wa, mirror, mechanics, log = () => {} }) {
  return async function admin(req, res) {
    // (never inside another site's frame)
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const refused = adminRefusal(req, config?.adminHost);
    const url = new URL(req.url, 'http://local');
    if (refused) {
      if (req.method !== 'GET' && req.method !== 'HEAD') log(`this computer's page: refused ${req.method} ${url.pathname} — ${refused}`);
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify({ ok: false, error: refused }));
    }
    // What was done here is in the journal (the command only — never a key, a code, a record).
    if (req.method === 'POST') log(`this computer's page: ${url.pathname}${/^\/(tunnel|mirror|revoke)$/.test(url.pathname) ? url.search.slice(0, 60) : ''}`);
    const json = (body) => {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(page);
    }
    if (req.method === 'GET' && url.pathname === '/status.json') {
      return json({
        version: VERSION,
        dataDir: config.dataDir,
        publicUrl: publicUrl(),
        code: pairing.current(),
        devices: (() => {
          const live = events?.live() ?? new Set();
          return store.devices().map((d) => ({ ...d, live: live.has(d.id) }));
        })(),
        main: store.mainDevice(),
        lastBackup: store.metaGet('lastBackup'),
        tunnel: { available: !!tunnel && !!config.tunnelExe && tunnel.available(), on: !!tunnel?.on(), url: tunnel?.url() ?? '' },
        relay: relay?.status() ?? null,
        ai: ai?.status() ?? null,
        push: push?.status() ?? null,
        wa: wa?.status() ?? null,
        mirror: mirror?.status() ?? null,
        ...store.counts(),
      });
    }
    if (req.method === 'POST' && url.pathname === '/code') return json(pairing.issue());
    // v1.06: the second copy in the owner's OneDrive — turned on and off only here, on this computer.
    if (req.method === 'POST' && url.pathname === '/mirror' && mirror) {
      mirror.setOneDrive(url.searchParams.get('onedrive') === '1');
      return json({ ok: true });
    }
    // Access from any network: only the owner turns it on, here on this computer.
    if (req.method === 'POST' && url.pathname === '/tunnel' && tunnel && config.tunnelExe) {
      const on = url.searchParams.get('on') === '1';
      store.metaSet('tunnel', on ? 'on' : 'off');
      if (on) tunnel.start();
      else tunnel.stop();
      return json({ ok: true, on });
    }
    // Every job numbered once more (v0.42.3, store.renumber): this computer only, asked by hand — `apply` false says
    // what would change.
    if (req.method === 'POST' && url.pathname === '/renumber') {
      let body = '';
      for await (const c of req) body += c;
      const opts = JSON.parse(body || '{}');
      const r = store.renumber({ fixed: opts.fixed ?? {}, floor: opts.floor, apply: opts.apply === true });
      if (opts.apply === true) events?.changed(r.rev, null);
      return json(r);
    }
    // Records written by the garage itself (v0.42.3: Eaglecart jobs brought in here): this computer only, by hand —
    // every device takes them, as they are.
    if (req.method === 'POST' && url.pathname === '/records') {
      let body = '';
      for await (const c of req) body += c;
      const { changes } = JSON.parse(body || '{}');
      const rev = store.push(null, Array.isArray(changes) ? changes : [], { server: true });
      events?.changed(rev, null);
      return json({ ok: true, rev, n: Array.isArray(changes) ? changes.length : 0 });
    }
    // The AI's key (v0.48): typed on this computer's page only — the page and the key never leave this computer.
    if (req.method === 'POST' && url.pathname === '/parts-pin' && mechanics) {
      mechanics.headPinDrop();
      res.writeHead(204).end();
      return;
    }
    if (req.method === 'POST' && url.pathname === '/ai-key' && ai) {
      let body = '';
      for await (const c of req) body += c;
      const key = String(JSON.parse(body || '{}').key ?? '').trim();
      if (!/^[A-Za-z0-9._-]{20,200}$/.test(key)) {
        res.writeHead(400);
        return res.end();
      }
      ai.setKey(key);
      return json({ ok: true, ai: ai.status() });
    }
    // WhatsApp (v0.78): linked, unlinked, started again — here on this computer, as from the app.
    if (req.method === 'POST' && wa && /^\/wa\/(link|logout|restart)$/.test(url.pathname)) {
      try {
        return json({ ok: true, wa: await wa.admin(url.pathname.slice(4)) });
      } catch (e) {
        return json({ ok: false, error: e.message, wa: wa.status() });
      }
    }
    if (req.method === 'POST' && url.pathname === '/revoke') {
      store.revoke(url.searchParams.get('id') || '');
      events?.drop(url.searchParams.get('id') || '');
      // A device cut off takes no more notifications.
      push?.unsubscribe(url.searchParams.get('id') || '');
      return json({ ok: true });
    }
    res.writeHead(404);
    res.end();
  };
}
