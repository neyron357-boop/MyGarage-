/*
 * The details of the garage this app was first made for, as hashes: its name, tax number, phone, address, mail, logo and the people its
 * books named. None of them is in the candidate — src/cleanProfile.test.ts looks through the sources, scripts/clean-check.cjs through the
 * build. Only the hashes are here: the words themselves are nobody's business. A new one — `node scripts/clean-marks.cjs "<words>"`.
 */
const { createHash } = require('node:crypto');
const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 24);

/** Small capitals (the signature of a message) are letters too. */
const SMALL = { ᴀ: 'a', ʙ: 'b', ᴄ: 'c', ᴅ: 'd', ᴇ: 'e', ꜰ: 'f', ɢ: 'g', ʜ: 'h', ɪ: 'i', ᴊ: 'j', ᴋ: 'k', ʟ: 'l', ᴍ: 'm', ɴ: 'n', ᴏ: 'o', ᴘ: 'p', ʀ: 'r', ꜱ: 's', ᴛ: 't', ᴜ: 'u', ᴠ: 'v', ᴡ: 'w', ʏ: 'y', ᴢ: 'z' };
const plain = (text) =>
  text
    .replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/[ᴀ-ᴢɢɪɴʀʏʙʜʟꜰꜱ]/g, (c) => SMALL[c] ?? c)
    .normalize('NFKC')
    .toLowerCase();

/** One, two, three and four words in a row («a name», «a street number»), digit runs however they are spaced, mails, long data. */
function* tokens(text, only) {
  const t = plain(text);
  const words = t.match(/\p{L}+|\d+/gu) ?? [];
  const seen = new Set();
  const fresh = (x) => (!only || only.has(quick(x))) && !seen.has(x) && seen.add(x);
  for (let i = 0; i < words.length; i++) {
    let x = '';
    for (let n = 0; n < 4 && i + n < words.length; n++) {
      x = n ? `${x} ${words[i + n]}` : words[i];
      if (fresh(x)) yield x;
    }
  }
  for (const [m] of t.matchAll(/\d(?:[ \u00a0().-]{0,2}\d){8,}/g)) {
    const d = m.replace(/\D/g, '');
    if (fresh(d)) yield d;
    if (fresh(d.slice(-9))) yield d.slice(-9);
  }
  for (const [m] of t.matchAll(/(?<![\w.+-])[\w.+-]{1,64}@[\w-]{1,64}\.[\w.]+/g)) if (fresh(m)) yield m;
  // (a picture kept as text: its first letters are enough, past the header every PNG has)
  for (const [m] of text.matchAll(/[A-Za-z0-9+/]{400,}/g)) if (fresh(m.slice(60, 160))) yield m.slice(60, 160);
}

const MARKS = new Set([
  '82dccb06fbdf4660d3db39db',
  'c367b9a6f1edcd921920ee6b',
  'fd5aa35aa4bab01bdb1049a8',
  'b05e83d6119e4d7676380eec',
  '9f1358953c4be86a94c8017d',
  '45289249a3828b5b5faeaa4a',
  '1e2f2196532882fecb2ceb37',
  'dd25d67dd6deb84ddcc8f563',
  '588330cf8ec4f9485da48a4c',
  'af8d61b17ca02309973a3e44',
  '93441f199c2ba902734b0a82',
  'fd97ea22755fe8dfbd39452f',
  '7b813584e9f3490cab8e488e',
  '84a73a01998497feec31bd6c',
  '4ae4daa839c44c126a93da2a',
  '1d2ba40013b332914ac9355a',
  '36d2eeb74ea403351e26857c',
  '6f1f7d86c2cdff9aaf02b03b',
  'd3aad6177fa7094ec3ebe27b',
  '7239b7926cd93547c27d044a',
  '6cf8b5440b16989ef1e2b0c1',
]);
/** Marks that are words of other things too (a designer's name in a comment): only in what the code itself says. */
const CODE_MARKS = new Set([
  '06ad80f227a00a27fbfcb410',
  '52094e9d0e8ba42f2bb6e11a',
]);

/** A quick look first: twelve bits of a cheap hash let one word of a hundred through to the real one. */
const quick = (s) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h ^ (h >>> 12)) & 0xfff;
};
const QUICK = new Set([25, 54, 63, 295, 343, 426, 502, 876, 906, 1293, 1398, 1472, 1725, 1772, 2110, 2337, 2387, 2470, 2696, 2919, 3448, 3604, 3712]);

/** The hashes of `text` that are marks — never the words. `code` — without its comments. */
function marksIn(text, { code = false } = {}) {
  const found = [];
  const set = code ? CODE_MARKS : MARKS;
  for (const x of tokens(text, QUICK)) {
    const h = hash(x);
    if (set.has(h)) found.push(h);
  }
  return found;
}

module.exports = { marksIn, quick, hash, tokens, MARKS, CODE_MARKS };
if (require.main === module) for (const w of process.argv.slice(2)) console.log([...tokens(w)].map((x) => `${hash(x)}  (${x.split(' ').length} words, ${x.length} letters)`).join('\n'));
