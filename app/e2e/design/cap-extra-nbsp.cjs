/* serialize.js:486 turns U+00A0 into a plain space (\s) unless the white space is kept: said on those elements, the words break where they did. */
module.exports = (page) =>
  page.evaluate(() => {
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n = 0;
    for (let t = w.nextNode(); t; t = w.nextNode()) {
      if (!t.data.includes('\u00a0')) continue;
      const e = t.parentElement;
      if ([...e.childNodes].some((c) => c.nodeType === 3 && (/[ \t\r\n\f]{2}|[\t\r\n\f]/.test(c.data) || (/^ | $/.test(c.data) && e.childNodes.length === 1)))) continue;
      e.style.whiteSpaceCollapse = 'preserve';
      n++;
    }
    return n;
  });
