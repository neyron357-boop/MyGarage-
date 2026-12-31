# Ролик для Instagram, часть 2 — «ИИ читает WhatsApp» (1080×1920, 61 с)

Настоящее приложение на придуманных данных: чат Тимура → заказ → цены трёх магазинов → смета → согласие → фото масла из группы → «Отменить».
Сервер WhatsApp и ответы ИИ подменены в `capture/world.cjs` (имена, номера +971 50 000 00xx, магазины — вымышлены); остальное делает само приложение.

Собрать заново (как часть 1: Chromium и Playwright глобально, ffmpeg, Pillow, numpy; `NODE_PATH=$(npm root -g)`):

1. `app/`: `npm run dev -- --port 5173 --strictPort`
2. `capture/`: `node clips.cjs main` · `node clips.cjs oil` · `node clips.cjs undo` · `node clips.cjs last` (можно сразу все) → `build/clips`
3. Экран владельца — `build/owner.png`: в `app/` `node scripts/site.cjs --owner && node e2e/owner.cjs look`, снимок `test-results/owner/ru-01-home.png` (название гаража в `ownerdata.cjs` на время снимка — «MY GARAGE»)
4. `edit/`: `python3 sfx.py` · `node shoot.cjs events` · `node shoot.cjs frames 0 61` · `./mix.sh` → `build/reel.mp4`

Время картинки — `edit/reel.js` (клипы `SEG`, камера `CAM`, рамки `RING`, пояснения `NOTE`), слова голоса — `edit/words.json`. Запись кадров — общая с частью 1 (`../reel-1/capture/rec.cjs`, папка — `PROMO_BUILD`).
Голос, музыка и снимки в `assets/` сделаны ИИ; звуки касаний — синтез. Шрифты — OFL.
