import { describe, expect, it } from 'vitest';
import { pickReplies, scriptOf, type Phrase } from './quickReplies';

const p = (text: string, score: number, after: string[] = []): Phrase => ({ text, n: 3, chats: 2, t: 0, after, score });

describe('quick replies (v1.93): which of his phrases over this chat’s field', () => {
  const list = [p('Ok, will check and call you back', 9, ['ready', 'car']), p('Send me the car photo please', 8, ['price', 'much']), p('Хорошо, сейчас проверю', 7, ['готова', 'машина']), p('👍', 6)];
  it('the most used when nothing was said', () => {
    expect(pickReplies(list, { n: 2 }).map((x) => x.text)).toEqual(['Ok, will check and call you back', 'Send me the car photo please']);
  });
  it('first what answered such words, in their script', () => {
    expect(pickReplies(list, { said: 'How much is the price for brakes?', n: 1 })[0].text).toBe('Send me the car photo please');
    expect(pickReplies(list, { said: 'Машина готова?', n: 1 })[0].text).toBe('Хорошо, сейчас проверю');
  });
  it('none — none', () => {
    expect(pickReplies(undefined)).toEqual([]);
    expect(scriptOf('مرحبا')).toBe('arab');
    expect(scriptOf('123')).toBe('');
  });
});
