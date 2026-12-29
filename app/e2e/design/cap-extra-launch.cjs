/* The browser of these screens: words drawn in greys (an artboard is a layer of its own — there Chrome never colours their edges). */
const { req } = require('./lib.cjs');
const { chromium } = req('playwright');
module.exports = async () => {
  const args = ['--disable-lcd-text', '--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader'];
  for (const channel of [undefined, 'chrome', 'msedge']) try { return await chromium.launch(channel ? { channel, args } : { args }); } catch {}
  throw new Error('no browser');
};
