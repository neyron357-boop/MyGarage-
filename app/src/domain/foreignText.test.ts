import { describe, expect, it } from 'vitest';
import { inLanguage, looksTajik, voiceWords, worthTranslating } from './foreignText';

describe('v1.59.2: Tajik in the chat', () => {
  it('knows Tajik — by its letters, typed without them, mixed with Russian, in Latin', () => {
    expect(looksTajik('Бародар, запчастҳоро заказ кардед? Клиент звонит кард, гуфт срочно лозим')).toBe(true);
    expect(looksTajik('Ака салом, мошина кай тайёр мешад? Пагох соати 10 омада метонам ми?')).toBe(true);
    expect(looksTajik('брат машинаро кай медихед')).toBe(true);
    expect(looksTajik('Пулашро наличка медихам, ладно')).toBe(true);
    expect(looksTajik('salom aka, mashinai man tayyor shud mi?')).toBe(true);
    expect(looksTajik('Мошинаи ман тайёр шуд ё не? Хабар деҳ, рӯз')).toBe(true);
  });

  it('Russian stays Russian — even with a word Tajiks say or a verb that starts like theirs', () => {
    for (const ru of [
      'Машина готова? Заберу вечером',
      'Ака, когда машина будет?',
      'Меняем колодки и мешаем масло, быстро и хорошо',
      'Он сказал, что утром привезёт, на бале не был',
      'Рахмат',
      'Намекаю: скоро метро закроют',
      'ok thanks brother, see you tomorrow',
    ])
      expect(looksTajik(ru), ru).toBe(false);
  });

  it('worth translating: Arabic, Hindi, Tajik, Uzbek — not Russian or English', () => {
    expect(worthTranslating('السيارة جاهزة؟')).toBe(true);
    expect(worthTranslating('गाड़ी कब तैयार होगी')).toBe(true);
    expect(worthTranslating('Мошина кай тайёр мешавад?')).toBe(true);
    expect(worthTranslating('Машина қачон тайёр бўлади?')).toBe(true);
    expect(worthTranslating('Машина готова?')).toBe(false);
    expect(worthTranslating('Car ready?')).toBe(false);
    expect(worthTranslating('')).toBe(false);
  });

  it('the AI’s words are shown as the manager’s only when they are in his language', () => {
    expect(inLanguage('Передние колодки: оригинал 220, копия 120', 'ru')).toBe(true);
    expect(inLanguage('فحمات أمامية متوفرة: الأصلي بـ 220', 'ru')).toBe(false);
    expect(inLanguage('Фحمات أمامية', 'ru')).toBe(false);
    expect(inLanguage('Мошинаи ман тайёр шуд ё не?', 'ru')).toBe(false);
    // a Russian translation keeps the greeting and the form of address
    expect(inLanguage('Ассалому алейкум, ака. Передние колодки на Камри есть, короче, набери мне.', 'ru')).toBe(true);
    expect(inLanguage('Front pads 220', 'en')).toBe(true);
    expect(inLanguage('', 'ru')).toBe(false);
  });

  it('a Tajik voice reads on in Russian; any other as said', () => {
    expect(voiceWords({ text: 'Мошинаи ман тайёр шуд?', translated: 'Моя машина готова?', english: 'Is my car ready?', from: 'tg' })).toBe('Моя машина готова?');
    expect(voiceWords({ text: 'Мошинаи ман тайёр шуд?', translated: '', english: 'Is my car ready?', from: 'tg' })).toBe('Is my car ready?');
    expect(voiceWords({ text: 'Колодки пришли', translated: '', from: 'ru' })).toBe('Колодки пришли');
    expect(voiceWords({ text: 'نعم موافق', translated: 'Да, согласен', from: 'ar' })).toBe('نعم موافق');
    expect(voiceWords(undefined)).toBe('');
  });
});
