import { afterEach, describe, expect, it, vi } from 'vitest';
import { bestVoice, onSpokenWord, prosodyOf, speakParts, speechSentences, speechText, voiceScore, type VoiceLike } from './speak';

/*
 * v1.92 (замечание №81: «сделай покачественнее озвучку без ИИ»): the device's own voice — the best one it has, sentence by sentence
 * with a tone of its own, money and numbers as said, every word told (its mouth moves with it), a failing voice replaced.
 */

const v = (name: string, lang: string, localService = true, isDefault = false): VoiceLike => ({ name, lang, localService, default: isDefault });

describe('speechText — words as said', () => {
  it('money: «4,200 AED» — dirhams, in the words of its language', () => {
    expect(speechText('Долг 4,200 AED', 'ru-RU')).toBe('Долг 4200 дирхамов');
    expect(speechText('Оплатил 1 AED и 22 AED', 'ru-RU')).toBe('Оплатил 1 дирхам и 22 дирхама');
    expect(speechText('Осталось 687.50 AED', 'ru-RU')).toBe('Осталось 687 дирхамов 50 филсов');
    expect(speechText('Owes 1,240.00 AED', 'en-US')).toBe('Owes 1240 dirhams');
    expect(speechText('Paid AED 500', 'en-US')).toBe('Paid 500 dirhams');
  });
  it('a phone number, a VIN, a link, a picture — not read out', () => {
    expect(speechText('Check balance and internet on the number +60169243578', 'en-US')).toBe('Check balance and internet on the number');
    expect(speechText('VIN JTDBR32E720123456 — Camry', 'en-US')).toBe('VIN — Camry');
    expect(speechText('See https://example.test/x 🚗 now', 'en-US')).toBe('See now');
  });
  it('the app\'s separators — a pause; no comma left hanging', () => {
    expect(speechText('Toyota Camry · Q 12345 · Ahmed', 'en-US')).toBe('Toyota Camry, Q 12345, Ahmed');
    expect(speechText('· Ahmed', 'en-US')).toBe('Ahmed');
  });
});

describe('sentences and their tone', () => {
  it('a text — its sentences; a very long one — at a comma', () => {
    expect(speechSentences('Добрый вечер. Главное сейчас — 3 дела! Что дальше? Всё.')).toEqual(['Добрый вечер.', 'Главное сейчас — 3 дела!', 'Что дальше?', 'Всё.']);
    const long = `${'Toyota Camry ждёт ответа клиента, '.repeat(8)}конец.`;
    const parts = speechSentences(long);
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(180);
    expect(parts.join(' ').replace(/\s+/g, ' ')).toBe(long.replace(/\s+/g, ' ').trim());
    expect(speechSentences(' . ')).toEqual([]);
  });
  it('a question rises, an exclamation is brighter, the first greets, the last settles', () => {
    const plain = prosodyOf('Машина готова.', 1, 3);
    expect(prosodyOf('Готово?', 1, 3).pitch).toBeGreaterThan(plain.pitch);
    expect(prosodyOf('Готово!', 1, 3).pitch).toBeGreaterThan(plain.pitch);
    expect(prosodyOf('Добрый вечер.', 0, 3).pitch).toBeGreaterThan(1);
    expect(prosodyOf('Всё.', 2, 3).rate).toBeLessThan(1);
    for (const s of ['a.', 'b?', 'c!']) for (const i of [0, 1, 2]) {
      const p = prosodyOf(s, i, 3);
      expect(p.pitch).toBeGreaterThanOrEqual(0.9);
      expect(p.pitch).toBeLessThanOrEqual(1.2);
      expect(p.rate).toBeGreaterThanOrEqual(0.9);
      expect(p.rate).toBeLessThanOrEqual(1.1);
    }
  });
});

describe('the best voice', () => {
  it('iPhone: the enhanced one, not the compact one; never a novelty voice', () => {
    const list = [v('Milena', 'ru-RU', true, true), v('Milena (Enhanced)', 'ru-RU'), v('Samantha', 'en-US'), v('Zarvox', 'en-US')];
    expect(bestVoice(list, 'ru-RU')?.name).toBe('Milena (Enhanced)');
    expect(bestVoice(list, 'en-US')?.name).toBe('Samantha');
    expect(voiceScore(v('Zarvox', 'en-US'), 'en-US')).toBeLessThan(voiceScore(v('Samantha', 'en-US'), 'en-US'));
  });
  it('a PC: Edge\'s natural one first, Chrome\'s Google one before the old Windows one', () => {
    const chrome = [v('Microsoft Irina - Russian (Russia)', 'ru-RU', true, true), v('Google русский', 'ru-RU', false)];
    expect(bestVoice(chrome, 'ru-RU')?.name).toBe('Google русский');
    const edge = [...chrome, v('Microsoft Svetlana Online (Natural) - Russian (Russia)', 'ru-RU', false)];
    expect(bestVoice(edge, 'ru-RU')?.name).toMatch(/Svetlana Online/);
  });
  it('a voice that failed here — the next one; no voice of the language — none', () => {
    const chrome = [v('Microsoft Irina - Russian (Russia)', 'ru-RU'), v('Google русский', 'ru-RU', false)];
    expect(bestVoice(chrome, 'ru-RU', new Set(['Google русский']))?.name).toMatch(/Irina/);
    expect(bestVoice(chrome, 'ar-AE')).toBeUndefined();
    expect(bestVoice([v('Milena', 'ru_RU')], 'ru-RU')?.name).toBe('Milena');
  });
});

/* A phone's speech, played: each utterance «said» at once, its words told. */
function fakeSpeech(o: { failVoice?: string; silent?: boolean } = {}) {
  const said: { text: string; voice?: string; pitch: number; rate: number }[] = [];
  const voices = [v('Google русский', 'ru-RU', false), v('Milena (Enhanced)', 'ru-RU'), v('Samantha', 'en-US')];
  const synth = {
    paused: false,
    getVoices: () => voices,
    cancel: vi.fn(),
    resume: () => undefined,
    speak(u: { text: string; voice?: VoiceLike; pitch: number; rate: number; onstart?: () => void; onend?: () => void; onerror?: (e: { error: string }) => void; onboundary?: (e: { name: string }) => void }) {
      if (o.silent) return;
      setTimeout(() => {
        if (u.voice?.name === o.failVoice) return u.onerror?.({ error: 'network' });
        said.push({ text: u.text, voice: u.voice?.name, pitch: u.pitch, rate: u.rate });
        u.onstart?.();
        for (const _ of u.text.split(' ')) u.onboundary?.({ name: 'word' });
        u.onend?.();
      }, 1);
    },
  };
  function Utterance(this: { text: string }, text: string) {
    this.text = text;
  }
  vi.stubGlobal('window', { speechSynthesis: synth, SpeechSynthesisUtterance: Utterance, setTimeout, clearTimeout });
  vi.stubGlobal('SpeechSynthesisUtterance', Utterance);
  return said;
}

describe('speakParts', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('sentence by sentence in the best voice, each word told, then the end', async () => {
    const said = fakeSpeech();
    let words = 0;
    const off = onSpokenWord(() => words++);
    const voice: boolean[] = [];
    await new Promise<void>((done) => speakParts([{ text: 'Добрый вечер. Должны 4,200 AED!' }], { onVoice: (x) => voice.push(x), onEnd: done }));
    off();
    expect(said.map((s) => s.text)).toEqual(['Добрый вечер.', 'Должны 4200 дирхамов!']);
    expect(said.every((s) => s.voice === 'Milena (Enhanced)')).toBe(true);
    expect(said[1].pitch).toBeGreaterThan(said[0].pitch - 0.05);
    expect(words).toBe(5);
    expect(voice.at(-1)).toBe(false);
  });

  it('a voice that fails (a network one offline) — the sentence said again by the next one, and the rest too', async () => {
    const said = fakeSpeech({ failVoice: 'Milena (Enhanced)' });
    await new Promise<void>((done) => speakParts([{ text: 'Раз. Два.' }], { onEnd: done }));
    expect(said.map((s) => `${s.text} ${s.voice}`)).toEqual(['Раз. Google русский', 'Два. Google русский']);
  });

  it('a phone that would not speak (no tap woke it) — said so, after a while', async () => {
    vi.useFakeTimers();
    fakeSpeech({ silent: true });
    const blocked = vi.fn();
    const end = vi.fn();
    speakParts([{ text: 'Добрый вечер.' }], { onBlocked: blocked, onEnd: end });
    vi.advanceTimersByTime(4100);
    expect(blocked).toHaveBeenCalledOnce();
    expect(end).not.toHaveBeenCalled();
  });

  it('stopped — nothing more said, no end', async () => {
    const said = fakeSpeech();
    const end = vi.fn();
    const stop = speakParts([{ text: 'Раз. Два. Три.' }], { onEnd: end });
    stop();
    await new Promise((r) => setTimeout(r, 20));
    expect(said.length).toBeLessThanOrEqual(1);
    expect(end).not.toHaveBeenCalled();
  });
});
