const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
/*
 * e2e/smoke.cjs in three independent parts at once (v1.108): the same steps, a third of the time. Each part loads the demo itself.
 * Usage: start the dev server afresh, then: BASE_URL=http://localhost:5181/ node e2e/smokeparts.cjs [1,2,3]
 * The logs — test-results/e2e/part-N.log, the shots — test-results/e2e/part-N/.
 */
const OUT = path.join(__dirname, '..', 'test-results', 'e2e');
fs.mkdirSync(OUT, { recursive: true });
const parts = (process.argv[2] || '1,2,3').split(',');
Promise.all(
  parts.map(
    (n) =>
      new Promise((done) => {
        const log = path.join(OUT, `part-${n}.log`);
        const p = spawn(process.execPath, [path.join(__dirname, 'smoke.cjs'), path.join(OUT, `part-${n}`)], { env: { ...process.env, PART: n }, stdio: ['ignore', fs.openSync(log, 'w'), 'inherit'] });
        p.on('exit', (code) => {
          const said = fs.readFileSync(log, 'utf8');
          console.log(`part ${n}: ${(said.match(/^OK/gm) ?? []).length} ok${code ? ` — FAILED\n${said.split('\n').filter((l) => /^FAIL|FAILED|pageerror|console:/.test(l)).join('\n')}` : ''}`);
          done(code);
        });
      }),
  ),
).then((codes) => process.exit(codes.some(Boolean) ? 1 : 0));
