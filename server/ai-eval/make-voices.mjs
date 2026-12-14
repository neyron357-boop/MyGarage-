import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAi, joinWav, pcmOf } from '../src/ai.mjs';
import { loadConfig } from '../src/config.mjs';

/*
 * v1.59.2 (the owner 09/12: «транскрибция и перевод голосовых на таджикском… смешанные диалекты, уличный разговор, смешанный с
 * русскими словами»): voice messages in a language Windows has no voice for, spoken by Gemini's own speech model with the key of
 * this computer — made once, kept in media/ beside the Windows ones (make-media.cjs). Every word, name, car and price is made up:
 * never a real chat.
 *
 *   node server/ai-eval/make-voices.mjs            (ONLY=voice-tg-1.wav — just this one; OUT=<folder> — made there, not in media/)
 *
 * v1.78.1: the speech model may say the words of how to speak aloud too (14/12: «Say in Russian, as a calm… exactly these words:»
 * was heard back word for word; the files of 09/12 are clean). Each file made is heard back by the garage's AI at once: the
 * direction heard in it — made again (three tries), else not kept: a test voice that begins with English is no test.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.env.OUT ? path.resolve(process.env.OUT) : path.join(here, 'media');
const TTS = 'gemini-3.8-flash-tts';

/** Tajik as it is spoken in the garages of the UAE: dialects, street words, Russian in the middle of a sentence. */
const VOICES = [
  {
    file: 'voice-tg-1.wav',
    voice: 'Charon',
    how: 'A Tajik car-parts seller from the south of Tajikistan (Kulob), casual and quick, on WhatsApp',
    say: 'Ассалому алейкум ака, колодкаи пеши Камри ҳаст. Оригиналаш сад-у ҳаштод дирҳам, копияш навад-у панҷ. Агар лозим шавад гӯед, пагоҳ саҳар худам мерасонам. Короче, звонит кунед.',
  },
  {
    file: 'voice-tg-2.wav',
    voice: 'Puck',
    how: 'A young Tajik man from the north of Tajikistan (Khujand), street speech mixed with Russian, a bit annoyed, on WhatsApp',
    say: 'Брат, мошинаи ман тайёр шуд ё не? Кондиционераш боз кор намекунад, гарм мепартояд. Вечером соати шаш меоям, пулашро наличка медиҳам, ладно?',
  },
  {
    file: 'voice-tg-3.wav',
    voice: 'Fenrir',
    how: 'A Tajik car mechanic in a garage, informal, mixing Russian words, to his manager on WhatsApp',
    say: 'Устои, ин Ниссани сафед масло мехӯрад. Прокладкаи клапанӣ рафтагӣ, дигар ҳеҷ гап не. Запчастша заказ кунем ё не? Хабар деҳ.',
  },
  // Russian with car slang — must stay Russian (not taken for Tajik: a Tajik voice is heard twice, the second time by the strong model).
  {
    file: 'voice-ru-1.wav',
    voice: 'Orus',
    how: 'A Russian-speaking car mechanic, casual, on WhatsApp',
    lang: 'Russian',
    say: 'Слушай, на Камри передние колодки пришли, ставим сегодня? Клиент сказал, после обеда заберёт, часа в три.',
  },
  // Arabic — put into Russian for the manager (before v1.59.2 the chat showed English under it).
  {
    file: 'voice-ar-1.wav',
    voice: 'Algenib',
    how: 'An Arab car-parts seller in Sharjah, casual, on WhatsApp',
    lang: 'Arabic',
    say: 'السلام عليكم، الفحمات الأمامية موجودة، الأصلي بمئتين وعشرين درهم، والتجاري بمئة وعشرين.',
  },
];

const { dataDir } = loadConfig();
let saved = {};
try {
  saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'Служебное', 'ai.json'), 'utf8'));
} catch {
  // the key from the environment, then
}
const key = String(process.env.GEMINI_API_KEY || saved.key || '').trim();
if (!key) {
  console.error('Нет ключа Gemini: страница сервера → «ИИ (Gemini)» или GEMINI_API_KEY.');
  process.exit(1);
}

/** What the speech model gave: a WAV (14/12 — the model sends one) or bare PCM — written as one WAV, never a WAV inside a WAV. */
const wavOf = (data, mime) => {
  const p = pcmOf(Buffer.from(data, 'base64'), mime);
  return p ? joinWav([p]) : undefined;
};

/** The words of a direction heard in a voice made: the file is no test. */
const SPOKEN_DIRECTION = /\b(say|exactly|these words|naturally|whatsapp|seller|mechanic|casual|informal|annoyed)\b/i;
const ears = createAi({ dataDir, env: { GEMINI_API_KEY: key } });

const only = (process.env.ONLY ?? '').split(',').filter(Boolean);
fs.mkdirSync(out, { recursive: true });
for (const v of VOICES.filter((x) => !only.length || only.includes(x.file))) {
  let made;
  for (let tryNo = 1; tryNo <= 3 && !made; tryNo++) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${TTS}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: `${v.how}. Say in ${v.lang ?? 'Tajik'}, exactly these words, naturally:\n${v.say}` }] }],
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: v.voice } } } },
      }),
    });
    if (!res.ok) {
      console.error(v.file, res.status, (await res.text()).slice(0, 300));
      break;
    }
    const j = await res.json();
    const part = (j.candidates?.[0]?.content?.parts ?? []).find((p) => p.inlineData?.data);
    const file = part && wavOf(part.inlineData.data, part.inlineData.mimeType);
    if (!file) {
      console.error(v.file, 'no audio');
      break;
    }
    // heard back: only the words, nothing of how to say them
    const heard = await ears.heard({ audio: { type: 'audio/wav', data: file.toString('base64') }, to: 'ru', key: `make-voices:${v.file}:${tryNo}:${Date.now()}` });
    const said = String(heard.text ?? '');
    if (heard.speech !== 'words' || SPOKEN_DIRECTION.test(said)) {
      console.error(v.file, `try ${tryNo}: the direction was said too (or nothing was) — made again`, said.replace(/\s+/g, ' ').slice(0, 160));
      continue;
    }
    made = file;
  }
  if (!made) {
    console.error(v.file, 'not kept');
    continue;
  }
  const file = path.join(out, v.file);
  fs.writeFileSync(file, made);
  console.log(v.file, fs.statSync(file).size);
}
