/**
 * A sheet asked to close in the very frame it opens in (v1.108): «Проверка позиций» that found nothing goes on by itself, a list
 * whose answer was already there… Mantine's own transition lost that closing — the dim (or the sheet itself) came back 0.4 s later
 * and stayed over the app for good. 60 sheets close themselves as they open, each making way for something heavy (the next sheet);
 * none may be left.
 *
 *   node e2e/sheetrace.cjs [http://localhost:5173/]   (a dev server: it takes the app's own modules)
 */
const { chromium } = require('playwright');
const BASE = process.argv[2] || process.env.BASE_URL || 'http://localhost:5173/';

async function launch() {
  for (const channel of [process.env.E2E_BROWSER, undefined, 'chrome', 'msedge'].filter((x, i) => x || i === 1)) {
    try {
      return await chromium.launch(channel ? { channel } : {});
    } catch {
      // next
    }
  }
  throw new Error('no browser');
}

(async () => {
  const browser = await launch();
  try {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
    await page.addInitScript(() => localStorage.setItem('mygarage.feedback', '0'));
    await page.goto(BASE + '#/');
    await page.waitForTimeout(1500);
    const left = await page.evaluate(async () => {
      const src = await (await fetch('/src/ui/lazy.tsx')).text();
      const dep = (name) => {
        const m = src.match(new RegExp(`"(/node_modules/\\.vite/deps/react\\.js\\?v=[^"]+)"`));
        return m[1].replace('react.js', name);
      };
      const React = (await import(dep('react.js'))).default;
      const { createRoot } = (await import(dep('react-dom_client.js'))).default;
      const { MantineProvider, Modal } = await import(dep('@mantine_core.js'));
      const { phoneTheme } = await import('/src/ui/theme.ts');
      const N = 60;
      const sets = [];
      const busy = (ms) => {
        const t = performance.now();
        while (performance.now() - t < ms);
      };
      function Heavy({ ms }) {
        busy(ms);
        return null;
      }
      function One({ n }) {
        const [open, set] = React.useState(false);
        const [next, setNext] = React.useState(false);
        sets[n] = set;
        // What «Проверка позиций» does when there is nothing to say: as soon as it is open — on to the next.
        React.useEffect(() => {
          if (!open) return;
          set(false);
          setNext(true);
        }, [open]);
        if (next) return React.createElement(React.Fragment, null, sheet(n, open), React.createElement(Heavy, { ms: 10 + (n % 30) }));
        return React.createElement(React.Fragment, null, sheet(n, open), null);
      }
      function sheet(n, open) {
        return React.createElement(Modal, { opened: open, onClose: () => undefined, title: `s${n}`, portalProps: { className: `race race-${n}` }, trapFocus: false, returnFocus: false }, 'x');
      }
      const box = document.createElement('div');
      document.body.append(box);
      const root = createRoot(box);
      root.render(React.createElement(MantineProvider, { theme: phoneTheme, forceColorScheme: 'light' }, Array.from({ length: N }, (_, n) => React.createElement(One, { n, key: n }))));
      await new Promise((ok) => setTimeout(ok, 800));
      const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
      for (let n = 0; n < N; n++) {
        sets[n](true);
        await wait(60 + (n % 17));
      }
      await wait(1500);
      const stuck = (sel) => [...document.querySelectorAll('.race')].filter((r) => r.querySelector(sel)).length;
      const out = { dims: stuck('.mantine-Modal-overlay'), sheets: stuck('.mantine-Modal-content') };
      root.unmount();
      box.remove();
      return out;
    });
    console.log(`left on screen of 60: dims ${left.dims}, sheets ${left.sheets}`);
    if (left.dims || left.sheets) {
      console.log('FAIL a sheet closed in the frame it opened in stays on screen');
      process.exitCode = 1;
    } else console.log('ok none left');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
