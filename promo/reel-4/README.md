# Ролик для Instagram, часть 4 — «Зам», ИИ-ассистент (1080×1920, 58 с)

Настоящее приложение с придуманным днём: дела из чатов → пять главных → «Зам» рассказывает → ответ Тимуру одним касанием → напоминания о долгах с выпиской → «Потом» → «Это всё главное».
День, чаты и «ответы ИИ» разыграны (`capture/world.cjs`, к Gemini съёмка не ходит). Лицо крупно — живой компонент приложения `ZamFace`, звуки «Зама» — его же (`renderZamSound`).
Голос «Зама» в ролике сгенерирован: в приложении он говорит голосом телефона.

Собрать заново (как часть 1: Chromium и Playwright глобально, ffmpeg, Pillow, numpy; `NODE_PATH=$(npm root -g)`; в `app/` — `npm run dev -- --port 5173 --strictPort`):

1. `capture/`: `node clips.cjs face · list · open · reply · debts · later · end` (порознь, по две-три сразу) → `build/clips`; `node clips.cjs sounds` → `assets/sound/zam-*.wav`
2. `edit/`: `python3 sfx.py` · `node shoot.cjs events` · `node shoot.cjs frames 0 57.9` · `./mix.sh` → `build/reel.mp4`

Время картинки — `edit/reel.js` (клипы `SEG`, лицо `FACE`, камера `CAM`, рамки `RING` по `edit/boxes.json`), слова обоих голосов — `edit/words.json` (секунды ролика). Запись кадров — общая (`../reel-1/capture/rec.cjs`).
Голоса и музыка сделаны ИИ; звуки касаний — синтез. Шрифты — OFL.
