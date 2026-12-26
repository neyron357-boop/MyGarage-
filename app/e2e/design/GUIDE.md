# How screens are taken for the MyGarage design

Goal: every screen, sheet and important state of the MyGarage app as a **live, editable artboard** (real markup, not a picture) for a design canvas.
The owner will edit the look there, so it must be complete and look exactly like the living app.

Everything is in this folder, `app/e2e/design/`; the big things it makes (`raw/`, `check/`, `o/`, `ds/`) are not committed.
Start a dev server of your own in `app/`: `npm run dev -- --port 5231 --strictPort` (another address — `BASE_URL`). While it takes pictures, do not edit `app/src`: any edit
reloads everybody's pages. NEVER open or read `C:\MyGarage` (the garage's live data). The demo scene is made up; use only it.
What the design is, where its canvases are and how a change comes back into the code — `docs/design/claude-design.md`.

## The tools (read `lib.cjs` first, ~130 lines)
```js
const { open, launch } = require('./lib.cjs');
const b = await launch();
const p = await open(b, 'phone');      // or 'desk' (1440×900). A fresh made-up garage each time (~5 s)
await p.go('#/money?tab=debts', 1200); // hash + ms to settle
await p.sel('.some-class').first().click();   // locator inside the top screen (phone) — everything else is Playwright via p.page
await p.snap('phone-money-debts', { title: 'Долги', group: 'Деньги', code: 'src/features/money/Debts.tsx', fit: true, links: [['.debt-row', 'phone-money-debt']] });
await p.close();                       // Escape: closes sheets and menus
await b.close();
```
- `p.C / p.S / p.G` — ids of the customer / supplier / group chats for `p.open(id)` (WhatsApp). Recipes for reaching almost every screen are in
  `app/e2e/*.cjs` — `shots.cjs`, `walook.cjs`, `v1108.cjs`, `v1122.cjs`, `v1123.cjs`, `v182.cjs`, `v1103.cjs`, `moneyshots.cjs`, `v169.cjs`, `v170.cjs`, `desk.cjs`,
  `smoke.cjs`, `owner.cjs`, `pdfpages.cjs`, `jobtab.cjs`, … — `rg` there for a class name or a word of the screen before inventing a path. The screen's own source tells what states exist.
- `snap(name, opts)`: `title` — the Russian name of the artboard, 2–4 words, as the owner would call it; `group` — the row it stands in; `code` — source file(s) of the screen, relative to `app/`;
  `fit: true` — frame as tall as the content (long pages; not for screens with a composer or bars pinned to the content, and not when a sheet is open); `h: 1200` — an explicit frame height, for
  a sheet that is taller than the phone (sheets are bottom-anchored, max-height follows the frame); `max` — cap for fit (default 2400); `toasts: true` — keep the toast (an «Отменить» banner) in the picture;
  `links` — `[[css selector, artboard name], …]`: what a tap leads to, so that the canvas works as a prototype. The tab bar / PC side menu are linked by themselves.
- Files: `raw/<name>.json` (the markup), `raw/<name>.light.png` / `.dark.png` (the living app, 2×).
- `node check.cjs name1 name2 …` draws the built artboards in both themes and compares with the living app: prints «% of different pixels». Look at `check/<name>.<light|dark>.png`
  and `.diff.png` (red = different). Good is ≤ 1.5 %. Bigger means something was lost: first suspect your capture (an animation caught halfway, a moving thing, a timer) and take it again.
  If it is the serializer's fault (`serialize.js`: an element, a CSS property that it does not carry over), mend it there and check a few other boards again.
- Pages opened by other means (the owner's app, the customer's page): `const { taker, mediaTheme } = require('./lib.cjs')`; open your own Playwright page, `await mediaTheme(page)` (switches
  `prefers-color-scheme` rules by hand), then `const t = taker(page, 'phone'); await t.snap(…)`.

## Names
`phone-…` / `pc-…` / `owner-…` / `client-…` / `doc-…`, latin letters, digits and dashes. Fixed names other areas link to — use exactly these for these screens:
phone-board, phone-search, phone-plus (sheet of «＋»), phone-new-order, phone-job, phone-job-car, phone-job-notes, phone-job-expenses, phone-job-actions, phone-line, phone-add-line, phone-suppliers-ask, phone-buy,
phone-quote-send, phone-payment, phone-handover, phone-invoice, phone-jobcard, phone-gallery, phone-money, phone-money-expenses, phone-money-salaries, phone-money-debts, phone-wa, phone-wa-chat, phone-wa-supplier, phone-wa-group,
phone-zam, phone-todo, phone-notify, phone-more, phone-customers, phone-customer, phone-vehicle, phone-service, phone-warranties, phone-docs, phone-diagnostics, phone-diagnostic, phone-parts, phone-suppliers, phone-stock, phone-shelf, phone-settings,
pc-board, pc-palette, pc-job, pc-money, pc-customers, pc-service, pc-warranties, pc-docs, pc-diagnostics, pc-parts, pc-suppliers, pc-wa, pc-wa-chat, pc-notify, pc-settings, pc-zam, pc-todo.
(Link to a name even if another area takes it.)

## Rules
1. Write `cap-<area>.cjs`. Split it into parts chosen by argument (`node cap-money.cjs cash`), each finishing in about a minute; run two parts at once at most. Fixed waits: short; prefer `waitFor` of a selector. Wrap each screen in its own try/catch that prints
   `FAIL <name>: <message>` and goes on, so one miss does not lose the rest.
2. The pictures must look like a real working day: real-looking rows, no half-loaded skeletons, no focus rings or caret, no hover left (move the mouse away on the PC), no keyboard gap, no blob «undefined»/«NaN». If the demo has no data for a state (a debt, an
   answer of a supplier, a diagnosis…), write it into the page's own base the way the e2e scripts do (`page.evaluate(async () => { const { db } = await import('/src/db/db.ts'); … })`, preferably through `/src/services/*`), with invented names, numbers and sums. Money is integer fils.
3. LOOK at every `raw/<name>.light.png` with the Read tool (they are 2×; that is fine) and at the dark one of the main screens. Check: the right screen and state, nothing covered, nothing empty, no English/Russian mix that the app itself does not have, no overlay left from the previous step.
4. Run `check.cjs` on all your names (in groups of ≤ 8 at once) and look at whatever is above 1.5 %.
5. Take every sheet, menu and state named in your area's list, and what you find beyond it by grepping the area's sources for `<Modal`, `<Menu`, `EmptyState`, tabs and segmented controls — whatever the owner really sees. Do not take: two pictures of the same thing with other data; dev tools; confirmations that are one
   generic dialog (one sample is enough across the area).
6. At the end write `areas/<area>.json`: `{"page": "<name of the canvas page in Russian>", "rows": [{"title": "<Russian row title>", "boards": ["phone-…", …]}, …]}` — rows in the order of the owner's work, 3–10 artboards in a row, main screen first, its sheets after it.
7. Kill only the browsers you launched.

## The boards taken again after the review
`fix-phone-1.cjs`, `fix-phone-2.cjs`, `fix-phone-2-wa.cjs`, `fix-pc-owner.cjs` (each says at its top how it is run): for a board named there this recipe wins over the one in `cap-*.cjs`, and the screens that
the review found missing are only there. They run the page's clock at 25/12/2026, about 20:50 in Dubai, like the rest (`fix2-clock.cjs`). They write into `tmp-fix…/raw`: compare
(`RAW=<that folder> node check.cjs <name>`), then copy into `raw/`.

## From the pictures to the canvases
```
node tokens.cjs                       # colours, type, spacing, radii out of the code → tokens.json, tokens.css
node same.cjs                         # one photo at several sizes becomes one file
SET=a DS=<slug> DSV=<version> node pack.cjs   # a canvas (sets.cjs, pages.cjs: at most 40 boards a page) → o/a/project
node sent.cjs a list                  # which of its files differ from what was sent last; after sending: node sent.cjs a mark
node codemap.cjs                      # docs/design/claude-design-map.md
node ds.cjs                           # the design system → ds/project; look at it: node ds.look.cjs - light,dark
```
What the owner added on a canvas by hand goes into `keep/<set>.json` + `keep/<set>/` before packing, so that it stays.

## A release that only changes colours
`recolor.cjs`: the boards already taken get the new colours, everything else on them stays as it was (a new capture shuffles hours, ids and the played data). Its own top says how; the rules of v1.124.3 — `recolor.rules.cjs`.
