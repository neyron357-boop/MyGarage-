/* «Пиксель» (v1.165): Handjet (OFL 1.1, no reserved name) with every letter in one piece → src/skins/fonts/.
   In the original a letter is ~100 separate squares of 40 segments each: Chrome spent ~50 times longer on its text than on any other font.
   Once, in an empty folder: npm i fontkit opentype.js wawoff2 polygon-clipping @fontsource/handjet
   node pixel-font.cjs <that folder> <out folder> */
const { createRequire } = require('module');
const path = require('path');
const fs = require('fs');
const [from, out] = process.argv.slice(2).map((p) => path.resolve(p));
const need = createRequire(path.join(from, 'package.json'));
const fontkit = need('fontkit');
const opentype = need('opentype.js');
const { union } = need('polygon-clipping');
const { compress } = need('wawoff2');

/** One contour of the original is an axis-aligned square with its edges cut into many pieces: its box is the square itself. */
function squares(commands) {
  const all = [];
  let box;
  const add = (x, y) => {
    box.x0 = Math.min(box.x0, x);
    box.x1 = Math.max(box.x1, x);
    box.y0 = Math.min(box.y0, y);
    box.y1 = Math.max(box.y1, y);
  };
  for (const { command, args } of commands) {
    if (command === 'moveTo') all.push((box = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 }));
    for (let i = 0; i < args.length; i += 2) add(args[i], args[i + 1]);
  }
  return all.filter((b) => b.x1 > b.x0 && b.y1 > b.y0).map((b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, Math.round(v)])));
}

function letter(commands) {
  const p = new opentype.Path();
  const parts = squares(commands).map((b) => [[[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1], [b.x0, b.y0]]]);
  if (!parts.length) return p;
  for (const poly of union(...parts))
    for (const ring of poly) {
      ring.slice(0, -1).forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
      p.close();
    }
  return p;
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  for (const weight of [400, 500, 600, 700])
    for (const set of ['cyrillic', 'latin']) {
      const src = fontkit.openSync(path.join(from, `node_modules/@fontsource/handjet/files/handjet-${set}-${weight}-normal.woff2`));
      const glyphs = [new opentype.Glyph({ name: '.notdef', advanceWidth: 3360, path: new opentype.Path() })];
      for (const code of src.characterSet.filter((c) => c >= 32)) {
        const g = src.glyphForCodePoint(code);
        glyphs.push(new opentype.Glyph({ name: `u${code.toString(16)}`, unicode: code, advanceWidth: g.advanceWidth, path: letter(g.path.commands) }));
      }
      const o = src['OS/2'];
      const font = new opentype.Font({
        familyName: 'Garage Pixel',
        styleName: { 400: 'Regular', 500: 'Medium', 600: 'SemiBold', 700: 'Bold' }[weight],
        copyright: 'Copyright 2018 The Handjet Project Authors (https://github.com/rosettatype/Handjet/). Modified: squares joined.',
        license: 'This Font Software is licensed under the SIL Open Font License, Version 1.1. https://scripts.sil.org/OFL',
        licenseURL: 'https://scripts.sil.org/OFL',
        unitsPerEm: src.unitsPerEm,
        ascender: src.ascent,
        descender: src.descent,
        weightClass: weight,
        tables: { os2: { usWeightClass: weight, sTypoAscender: o.typoAscender, sTypoDescender: o.typoDescender, sTypoLineGap: o.typoLineGap, usWinAscent: o.winAscent, usWinDescent: o.winDescent, sxHeight: o.xHeight, sCapHeight: o.capHeight } },
        glyphs,
      });
      const packed = Buffer.from(await compress(Buffer.from(font.toArrayBuffer())));
      fs.writeFileSync(path.join(out, `pixel-${set}-${weight}.woff2`), packed);
      console.log(set, weight, glyphs.length, 'letters', packed.length, 'bytes');
    }
})();
