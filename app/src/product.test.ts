import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import product from '../product.json';
import { en } from './i18n/en';
import { ru } from './i18n/ru';
import { carPage, mechanicPage, pageUrl } from './pages';
import { garageNamed, OWNER_APP, PRODUCT, PRODUCT_FILE } from './product';
import { SIGN } from './ui/ProductSign';

/*
 * The product's name is written in one file (../product.json): the name of before and the addresses of somebody's own site are not in
 * the sources as words a person sees. A name inside — a storage key, the file's format — stays what it is: the list below.
 */
const app = join(__dirname, '..');
const walk = (at: string): string[] => (statSync(at).isDirectory() ? readdirSync(at).flatMap((f) => walk(join(at, f))) : [at]);
const SHOWN = ['index.html', 'car.html', 'owner.html', 'mechanic.html', 'vite.config.ts', 'product.json', 'public/push-sw.js', 'public/icon.svg', 'scripts/site.cjs', 'scripts/product.cjs', 'owner', 'src'];
const sources = SHOWN.flatMap((f) => walk(join(app, f)))
  .filter((f) => /\.(tsx?|cjs|js|html|json|svg|css|webmanifest)$/.test(f) && !/\.test\.tsx?$/.test(f))
  .map((f) => ({ name: relative(app, f).replace(/\\/g, '/'), text: readFileSync(f, 'utf8') }));

/** Without what only a programmer reads. */
const code = (text: string) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .split('\n')
    .filter((l) => !/^\s*(\/\/|\*)/.test(l))
    .join('\n');

/** What scripts/product.cjs does with a file's text. */
type Fill = (text: string, words?: Record<string, string>) => string;

/** Not a word on the screen: the settings of a base from before held this name as «not named yet» — read, never written. */
const INSIDE = [
  { file: 'src/product.ts', has: "['MyGarage', product.name].includes" },
  { file: 'src/devtools/feedback/report.ts', has: "app: 'MyGarage'," }, // the notes' file format (annotations.json)
];
const found = (what: RegExp, allow: { file: string; has: string }[] = []) =>
  sources.flatMap(({ name, text }) =>
    code(text)
      .split('\n')
      .filter((l) => what.test(l) && !allow.some((a) => a.file === name && l.includes(a.has)))
      .map((l) => `${name}: ${l.trim().slice(0, 140)}`),
  );

describe('the product’s name', () => {
  it('is in product.json and nowhere else', () => {
    expect(found(/My\s?Garage|Garage Money/, INSIDE)).toEqual([]);
    const words = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const name = new RegExp(`\\b${words(product.name)}\\b`);
    expect(found(name).filter((l) => !/^(product\.json|public\/icon\.svg):/.test(l))).toEqual([]);
    expect(found(new RegExp(words(product.developer))).filter((l) => !l.startsWith('product.json:'))).toEqual([]);
  });

  it('no address of a site in the code', () => {
    expect(found(/github\.io|github\.com\/[\w-]+\/[\w-]+\.git/)).toEqual([]);
    expect(product.pages).toEqual({ app: '', car: '', mechanic: '' });
  });

  it('the app’s worker leaves the pages beside it alone, asked with a query too', () => {
    const { NOT_THE_APP } = createRequire(import.meta.url)('../scripts/product.cjs') as { NOT_THE_APP: RegExp[] };
    const left = (at: string) => NOT_THE_APP.some((r) => r.test(at));
    for (const at of ['/car.html', '/car.html?x=1', '/app/mechanic.html?a=b&c', '/app/owner/', '/mechanic/?x=1']) expect(left(at), at).toBe(true);
    for (const at of ['/', '/?x=1', '/index.html', '/app/', '/car.html5']) expect(left(at), at).toBe(false);
  });

  it('every %WORD% of the pages and manifests is put in', () => {
    const { fillHtml, fillJson } = createRequire(import.meta.url)('../scripts/product.cjs') as { fillHtml: Fill; fillJson: Fill };
    const said = (s: string) => fillHtml('%X%', { X: s });
    const read = (f: string) => readFileSync(join(app, f), 'utf8');
    for (const f of ['index.html', 'car.html', 'mechanic.html', 'owner.html']) {
      const html = fillHtml(read(f));
      expect(html, f).not.toMatch(/%[A-Z_]+%/);
      expect(html, f).toContain(`<meta name="author" content="${said(PRODUCT.developer)}" />`);
    }
    expect(fillHtml(read('index.html'))).toContain(`<title>${said(PRODUCT.name)}</title>`);
    expect(fillHtml(read('owner.html'))).toContain(`<title>${said(OWNER_APP)}</title>`);
    for (const f of ['app', 'ios']) expect(JSON.parse(fillJson(read(`owner/${f}.webmanifest`)))).toMatchObject({ name: OWNER_APP, short_name: OWNER_APP });
    // A name with a quote or an «&» breaks neither.
    expect(fillHtml('<i title="%X%">', { X: 'A&B "C"' })).toBe('<i title="A&amp;B &quot;C&quot;">');
    expect(JSON.parse(fillJson('{"a":"%X%"}', { X: `O'Neil "C"` }))).toEqual({ a: `O'Neil "C"` });
  });

  it('is said by the words of the app', () => {
    for (const w of [ru, en]) {
      expect(JSON.stringify(w)).toContain(JSON.stringify(PRODUCT.name).slice(1, -1));
      expect(JSON.stringify(w)).not.toContain('MyGarage');
    }
    expect(PRODUCT_FILE).toMatch(/^[\p{L}\p{N}-]+$/u);
  });

  it('is not the garage’s name', () => {
    for (const n of ['', '  ', undefined, 'MyGarage', product.name]) expect(garageNamed(n)).toBe(false);
    expect(garageNamed('Test Garage LLC')).toBe(true);
  });
});

describe('the pages beside the app', () => {
  const at = (href: string) => ({ href });
  it('no address said: beside the app, wherever it is', () => {
    expect(carPage(at('https://garage.example/app/?x=1#/orders/1'))).toBe('https://garage.example/app/car.html');
    expect(carPage(at('https://garage.example/index.html'))).toBe('https://garage.example/car.html');
    expect(mechanicPage(at('http://localhost:5173/#/'))).toBe('http://localhost:5173/mechanic.html');
  });
  it('an address said: it, but for this computer', () => {
    const said = 'https://pages.example/car';
    expect(pageUrl('car.html', said, at('https://garage.example/'))).toBe('https://pages.example/car/');
    expect(pageUrl('car.html', `${said}.html`, undefined)).toBe('https://pages.example/car.html');
    expect(pageUrl('car.html', said, at('http://localhost:5173/#/x'))).toBe('http://localhost:5173/car.html');
    expect(pageUrl('car.html', said, at('https://localhost.example/'))).toBe('https://pages.example/car/');
  });
});

describe('a notification with no title', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('says the app’s name', async () => {
    const shown: string[] = [];
    const on: Record<string, (e: unknown) => void> = {};
    const self = { PRODUCT_NAME: PRODUCT.name, addEventListener: (k: string, f: (e: unknown) => void) => (on[k] = f), registration: { showNotification: async (t: string) => void shown.push(t) }, navigator: {} };
    new Function('self', readFileSync(join(app, 'public', 'push-sw.js'), 'utf8'))(self);
    for (const d of [{}, { title: 'Заказ 12' }]) {
      let done: Promise<unknown> | undefined;
      on.push({ data: { json: () => d }, waitUntil: (p: Promise<unknown>) => (done = p) });
      await done;
    }
    expect(shown).toEqual([PRODUCT.name, 'Заказ 12']);
  });
});

describe('the brand', () => {
  const brand = (f: string) => readFileSync(join(app, '..', 'docs', 'production', 'brand', f));
  it('the icons are its own files', () => {
    const { FILES } = createRequire(import.meta.url)('../scripts/app-icon.cjs') as { FILES: Record<string, string> };
    for (const [from, to] of Object.entries(FILES)) expect(readFileSync(join(app, 'public', to)).equals(brand(from)), to).toBe(true);
  });
  it('the sign in the app is the sign', () => {
    const css = readFileSync(join(__dirname, 'ui', 'productSign.css'), 'utf8');
    for (const f of ['sign-light.svg', 'sign-dark.svg']) {
      const svg = brand(f).toString('utf8');
      expect([...svg.matchAll(/ d="([^"]+)"/g)].map((m) => m[1])).toEqual([SIGN.bolt, SIGN.letter]);
      expect(svg).toContain(`viewBox="${SIGN.box}"`);
      for (const [, c] of svg.matchAll(/fill="(#\w+)"/g)) expect(css).toContain(c.toLowerCase());
    }
  });
});
