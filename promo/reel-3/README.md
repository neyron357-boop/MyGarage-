# Ролик для Instagram, часть 3 — «Глазами владельца» (1080×1920, 57 с)

Настоящее приложение владельца («Garage Money») над настоящим кодом сервера мастерской и придуманным гаражом: оплата Тимура → уведомление → касса → расход с чеком → месяц → долги → инвойс → «только смотреть».
Гараж — `app/e2e/ownerdata.cjs` с заменёнными именами плюс Prado Тимура из части 2 (заказ 359 на 882.00): `capture/world.cjs`. Экран блокировки и звонки нарисованы, слова уведомления — из `src/owner/tell.ts` (`edit/push.json`).

Собрать заново (как часть 1: Chromium и Playwright глобально, ffmpeg, Pillow, numpy; `NODE_PATH=$(npm root -g)`):

1. `app/`: `node scripts/site.cjs --owner` (приложение владельца → `app/dist-site`)
2. `capture/`: `node clips.cjs` (или порознь: `home` `expense` `month` `debts` `invoice` — можно сразу все) → `build/clips`, `edit/boxes.json`, `edit/push.json`
3. `edit/`: `python3 sfx.py` · `node shoot.cjs events` · `node shoot.cjs frames 0 57.4` · `./mix.sh` → `build/reel.mp4`

Время картинки — `edit/reel.js` (клипы `SEG`, камера `CAM`, рамки `RING`), слова голоса — `edit/words.json`. Запись кадров — общая с частями 1–2 (`../reel-1/capture/rec.cjs`), снимки машин — оттуда же.
Голос, музыка и снимки машин сделаны ИИ; чеки нарисованы; звуки — синтез. Шрифты — OFL.
