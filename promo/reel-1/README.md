# Ролик для Instagram, часть 1 (1080×1920, 60 с)

Настоящее приложение на придуманных данных: спор о царапине → приёмка по номеру → Job card → смета → согласие → инвойс → касса → прибыль.

Собрать заново (Chromium и Playwright глобально, ffmpeg, poppler, Pillow, numpy; `NODE_PATH=$(npm root -g)`):

1. `app/`: `npm run dev -- --port 5173 --strictPort`
2. `capture/`: `node clips.cjs board new` · `node clips.cjs card` · `node clips.cjs quote` · `node clips.cjs agree` · `node clips.cjs finish` (можно по три сразу) и `node hook3d.cjs`
3. Бумаги в `build/doc`: `pdftoppm -r 150 -f 1 -l 1 -png jobcard.pdf doc/jc`, `-r 420 -f 2 -l 2` — вторая страница, `pdftoppm -r 300 -png invoice.pdf doc/inv`
4. `edit/`: `python3 sfx.py` · `node shoot.cjs events` · `node shoot.cjs frames 0 60` · `./mix.sh` → `build/reel.mp4`

Время картинки — `edit/reel.js` (клипы `SEG`, камера `CAM`, рамки `RING`), слова голоса — `edit/words.json`. Посмотреть секунды: `node shoot.cjs look 1.3 20.5` и `python3 grid.py`.
Голос, музыка и снимки машин в `assets/` сделаны ИИ; звуки касаний — синтез (`sfx.py`). Шрифты — OFL.
