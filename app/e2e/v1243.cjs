const path = require('path');
const { spawn } = require('child_process');

/*
 * v1.124.3 (the owner, 26/12: «Нечитаемое — исправлю 19 мест, где текст или значок не виден»): the words and signs that melted into what
 * they stood on — «×» and «Стоит» of the board's picking, the late ones on a chosen tab, a menu's sign, the camera's pill, a tick, the kind
 * of a part, a service's term, a sum on a picked month, the shelf's litres, the PC's pin, the assistant's bubble, a calendar's day,
 * «отправить», «Отмена», «Непрочитано», what was just added, a recording among the garage's notes. Every place is reached on the living
 * screen by the recipe that takes it for the canvas (e2e/design/cap-*.cjs) and measured there, light and dark, off the picture itself
 * (e2e/design/readable.cjs). Everything is made up; nothing leaves the browser.
 *
 * Usage: a dev server, then: BASE_URL=http://localhost:5231/ node e2e/v1243.cjs [board …]     (two recipes at a time, ~8 min; name the boards for less)
 *   The customer's page is read from its own build: `npm run site` before it.
 */
// the recipe, its part, the boards read, the boards it has to pass on the way
const RUNS = [
  ['fix-phone-1.cjs', ['board', 'board'], ['phone-board-pick', 'phone-board-menu']],
  ['fix-phone-1.cjs', ['board', 'tabs'], ['phone-board-mech']],
  ['fix-phone-1.cjs', ['board', 'plus'], ['phone-camera']],
  ['fix-phone-1.cjs', ['board', 'receipt'], ['phone-receipt-done'], ['phone-camera-receipt', 'phone-receipt-reading']],
  ['fix-phone-1.cjs', ['board', 'new1'], ['phone-new-order-reading']],
  ['fix-phone-1.cjs', ['board', 'new2'], ['phone-new-order-time']],
  ['fix-phone-1.cjs', ['job', 'line'], ['phone-line']],
  ['fix-phone-1.cjs', ['job', 'added'], ['phone-add-line-added']],
  ['fix-phone-1.cjs', ['job', 'sheets'], ['phone-job-vin']],
  ['fix-phone-1.cjs', ['job', 'notes'], ['phone-notes-write']],
  ['cap-more.cjs', ['service'], ['phone-service']],
  ['cap-more.cjs', ['stock'], ['phone-shelf-new']],
  ['fix-phone-2.cjs', ['notes'], ['phone-notes-media']],
  ['cap-money.cjs', ['entry'], ['phone-money-in-debt']],
  ['cap-wa.cjs', ['list'], ['phone-wa-swipe-unread']],
  ['cap-pc1.cjs', ['board'], ['pc-board']],
  ['cap-pc1.cjs', ['line'], ['pc-line']],
  ['cap-extra.cjs', ['client', 'client-ask-answer'], ['client-ask-answer']],
];

const { PLACES } = require('./design/readable.cjs');
const asked = process.argv.slice(2);
const runs = RUNS.map(([f, a, names, way = []]) => [f, a, names.filter((n) => !asked.length || asked.includes(n)), way]).filter(([, , names]) => names.length);
const HERE = path.join(__dirname, 'design');
const env = { BASE_URL: 'http://localhost:5231/', ...process.env, SNAP_HOOK: path.join(HERE, 'readable.cjs'), RAW: path.join(__dirname, '..', 'test-results', 'v1243') };

const one = ([file, args, names, way]) =>
  new Promise((done) => {
    const p = spawn(process.execPath, [path.join(HERE, file), ...args], { cwd: HERE, env: { ...env, ONLY: [...way, ...names].join(',') } });
    let out = '';
    for (const s of [p.stdout, p.stderr]) s.on('data', (d) => (out += d));
    p.on('close', () => {
      const said = out.split('\n').filter((l) => /^(ok|FAIL)/.test(l));
      // a place that was never reached is not a place that is fine
      for (const n of names) for (const [what] of PLACES[n]) if (said.filter((l) => l.includes(what)).length < 2) said.push(`FAIL ${what}: экран «${n}» не открылся\n${out.slice(-600)}`);
      const broken = out.split('\n').filter((l) => /PAGE ERROR|pageerror/i.test(l));
      console.log([...said, ...broken.map((l) => `FAIL ${l}`)].join('\n'));
      done(said.filter((l) => l.startsWith('FAIL')).length + broken.length);
    });
  });

(async () => {
  let bad = 0;
  const next = async () => { for (let r; (r = runs.shift()); ) bad += await one(r); };
  await Promise.all([next(), next()]);
  console.log(bad ? `\n${bad} не читается` : '\nвсё читается');
  process.exit(bad ? 1 : 0);
})();
