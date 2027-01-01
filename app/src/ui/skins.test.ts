import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { en } from '../i18n/en';
import { ru } from '../i18n/ru';
import { isSkin, SKIN_LOOK, SKINS } from './skin';

/*
 * The skins (v1.165) are CSS over the whole app, and the app's own look must not know of them: every rule stands under its own
 * `html[data-skin='…']`, names of its own for what is global in CSS (an animation, a custom property registered), nothing that moves for ever.
 */
const DIR = new URL('../skins/', import.meta.url);
const css = (f: string) => readFileSync(new URL(f, DIR), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const first = (f: string) => readFileSync(new URL(f, DIR), 'utf8').split('\n')[0];

/** The selectors of a sheet, with what holds them (an @media is looked into, a @font-face and the steps of @keyframes are not). */
function selectors(text: string): { rules: string[]; frames: string[] } {
  const rules: string[] = [];
  const frames: string[] = [];
  const stack: string[] = [];
  let head = '';
  let quote = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
      head += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      head += c;
    } else if (c === '{') {
      const h = head.trim();
      if (/^@keyframes/.test(h)) frames.push(h.replace(/^@keyframes\s+/, ''));
      else if (!h.startsWith('@') && !stack.some((s) => /^@keyframes/.test(s))) rules.push(h);
      stack.push(h);
      head = '';
    } else if (c === '}') {
      stack.pop();
      head = '';
    } else if (c === ';' && !stack.length) head = '';
    else if (c === ';') head = '';
    else head += c;
  }
  expect(stack).toEqual([]);
  return { rules, frames };
}
/** A list of selectors cut at its own commas, not at those inside `:is(…)` or a quoted value. */
function parts(list: string): string[] {
  const out = [''];
  let deep = 0;
  for (const c of list) {
    if (c === '(' || c === '[') deep++;
    if (c === ')' || c === ']') deep--;
    if (c === ',' && !deep) out.push('');
    else out[out.length - 1] += c;
  }
  return out.map((s) => s.trim());
}

describe('the skins', () => {
  it('each has its file, its words and its picture — and no file is left without a skin', () => {
    const files = readdirSync(DIR).filter((f) => f.endsWith('.css')).sort();
    expect(files).toEqual([...SKINS.map((s) => `${s}.css`), 'kit.css'].sort());
    const pics = readdirSync(new URL('pics/', DIR)).sort();
    expect(pics).toEqual(['base', ...SKINS].map((s) => `${s}.webp`).sort());
    for (const s of ['base', ...SKINS] as const) {
      expect(ru.app.skins[s]).toBeTruthy();
      expect(en.app.skins[s]).toBeTruthy();
    }
    expect(isSkin('base')).toBe(false);
    expect(isSkin('toString')).toBe(false);
  });

  it.each([...SKINS])('%s: every rule stands under its own attribute', (s) => {
    const { rules, frames } = selectors(css(`${s}.css`));
    expect(rules.length).toBeGreaterThan(50);
    expect(rules.flatMap(parts).filter((r) => !r.startsWith(`html[data-skin='${s}']`))).toEqual([]);
    expect(frames.filter((f) => !f.startsWith(`${s}-`))).toEqual([]);
  });

  it('the kit speaks only to a skin', () => {
    const { rules, frames } = selectors(css('kit.css'));
    expect(rules.flatMap(parts).filter((r) => !r.startsWith('html[data-skin]'))).toEqual([]);
    expect(frames).toEqual([]);
  });

  it.each([...SKINS])('%s: its ground is the one the app is told of', (s) => {
    expect(first(`${s}.css`)).toContain(`@scheme ${SKIN_LOOK[s].scheme} `);
    expect(SKIN_LOOK[s].bar).toMatch(/^#[0-9a-f]{6}$/);
  });

  it.each([...SKINS, 'kit'])('%s: nothing moves for ever, nothing comes from the network', (s) => {
    const text = css(`${s}.css`);
    expect(text).not.toMatch(/\binfinite\b/);
    // «:has([style*=…])» is counted again at every move of anything on the screen: a job opened twice as slowly
    expect(selectors(text).rules.filter((r) => /:has\([^)]*\[style/.test(r))).toEqual([]);
    expect(text.match(/url\((?!['"]?(?:data:|@fontsource|\.\/fonts\/|#|%23))[^)]*\)/g) ?? []).toEqual([]);
  });
});
