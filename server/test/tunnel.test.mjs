import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createTunnel, tunnelAddress, tunnelArgs, tunnelsOf } from '../src/tunnel.mjs';

/** What cloudflared writes with no internet, before it stops (28/12, after a reboot). */
const NO_INTERNET =
  'failed to request quick Tunnel: Post "https://api.trycloudflare.com/tunnel": dial tcp: lookup api.trycloudflare.com: no such host\n';

describe('the Cloudflare tunnel', () => {
  it('reads its address from cloudflared’s output', () => {
    const line = '2026-11-18T00:40:00Z INF |  https://quiet-river-lamp-abc.trycloudflare.com                                   |';
    assert.equal(tunnelAddress(line), 'https://quiet-river-lamp-abc.trycloudflare.com');
    assert.equal(tunnelAddress('INF Requesting new quick Tunnel on trycloudflare.com...'), '');
    assert.equal(tunnelAddress(NO_INTERNET), '');
    assert.equal(tunnelAddress(NO_INTERNET + line), 'https://quiet-river-lamp-abc.trycloudflare.com');
    assert.equal(tunnelAddress('https://api-river-lamp.trycloudflare.com'), 'https://api-river-lamp.trycloudflare.com');
  });

  /** A folder as the server keeps it: the program, the tunnel's state and its output. */
  const folder = (state, output) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mg-tunnel-'));
    fs.writeFileSync(path.join(dir, 'cloudflared.exe'), '');
    fs.writeFileSync(path.join(dir, 'tunnel.json'), JSON.stringify(state));
    fs.writeFileSync(path.join(dir, 'cloudflared.log'), output);
    return dir;
  };
  const until = async (ok, ms = 3000) => {
    for (let i = 0; i < ms / 10 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const ADDRESS_LINE = 'INF |  https://late-bay-pen-solo.trycloudflare.com    |\n';
  const NEW_LINE = 'INF |  https://fresh-hill-cup-wren.trycloudflare.com    |\n';

  /**
   * This computer's processes as the tunnel sees them: the cloudflared ones running (`table`), what was stopped and
   * started, in order. A started one writes its address into its output at once.
   */
  const computer = (pids, { line = NEW_LINE } = {}) => {
    const table = new Set(pids);
    const done = [];
    let next = 9000;
    return {
      table,
      done,
      running: async () => [...table],
      alive: (pid) => table.has(pid),
      end: (pid) => {
        done.push(`end ${pid}`);
        table.delete(pid);
      },
      launch: (args, out) => {
        // v1.89: IPv4 only (the IPv6 way failed again and again on the garage's PC)
        assert.deepEqual(args, tunnelArgs(1));
        const pid = next++;
        done.push(`launch ${pid}`);
        table.add(pid);
        fs.writeSync(out, `INF Requesting new quick Tunnel on trycloudflare.com...\n${line}`);
        return { pid, on() {}, unref() {} };
      },
    };
  };
  const tunnelIn = (dir, pc, more = {}) => {
    const logged = [];
    const got = [];
    const t = createTunnel({
      exe: path.join(dir, 'cloudflared.exe'),
      port: 1,
      dir,
      reach: async () => true,
      onUrl: (u) => got.push(u),
      log: (s) => logged.push(s),
      every: 20,
      pause: () => 30,
      ...pc,
      ...more,
    });
    return { t, got, logged };
  };

  it('keeps a running tunnel whose address the server before had stopped waiting for (v0.59.4)', async () => {
    const dir = folder({ pid: 4242, url: '' }, `INF Requesting new quick Tunnel on trycloudflare.com...\n${ADDRESS_LINE}`);
    const pc = computer([4242]);
    const { t, got } = tunnelIn(dir, pc);
    t.start();
    await until(() => t.url());
    t.detach();
    assert.equal(t.url(), 'https://late-bay-pen-solo.trycloudflare.com');
    assert.deepEqual(got, ['https://late-bay-pen-solo.trycloudflare.com']);
    assert.deepEqual(pc.done, []);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'tunnel.json'), 'utf8')), { pid: 4242, url: 'https://late-bay-pen-solo.trycloudflare.com' });
  });

  it('reads the address whenever cloudflared writes it — after a reboot it took 85 s (v0.59.4)', async () => {
    const dir = folder({ pid: 4242, url: '' }, 'INF Requesting new quick Tunnel on trycloudflare.com...\n');
    const pc = computer([4242]);
    const { t, got } = tunnelIn(dir, pc);
    t.start();
    await wait(80);
    // Still starting: kept, not a second tunnel.
    assert.equal(t.url(), '');
    fs.appendFileSync(path.join(dir, 'cloudflared.log'), ADDRESS_LINE);
    await until(() => t.url());
    t.detach();
    assert.equal(t.url(), 'https://late-bay-pen-solo.trycloudflare.com');
    assert.deepEqual(got, ['https://late-bay-pen-solo.trycloudflare.com']);
    assert.deepEqual(pc.done, []);
  });

  it('starts no second tunnel when the check of the running one cannot tell (v0.62.3: 24 at once)', async () => {
    const dir = folder({ pid: 4242, url: 'https://late-bay-pen-solo.trycloudflare.com' }, ADDRESS_LINE);
    const pc = computer([4242]);
    // The old check (tasklist, 5 s) on a busy computer: «not running» of a tunnel that runs.
    const { t, got, logged } = tunnelIn(dir, pc, { alive: () => false });
    t.start();
    await until(() => t.url());
    await wait(300); // fifteen looks at it
    t.detach();
    assert.deepEqual(pc.done, []);
    assert.deepEqual([...pc.table], [4242]);
    // The address never changes: it does not go away and come back.
    assert.deepEqual(got, ['https://late-bay-pen-solo.trycloudflare.com']);
    assert.ok(!logged.some((s) => /stopped/.test(s)), logged.join('\n'));
  });

  it('keeps the one tunnel it had and stops the others left running', async () => {
    const dir = folder({ pid: 4242, url: 'https://late-bay-pen-solo.trycloudflare.com' }, ADDRESS_LINE);
    const pc = computer([8132, 4242, 15620]);
    const { t, got } = tunnelIn(dir, pc);
    t.start();
    await until(() => t.url());
    t.detach();
    assert.deepEqual(pc.done.sort(), ['end 15620', 'end 8132']);
    assert.deepEqual([...pc.table], [4242]);
    assert.deepEqual(got, ['https://late-bay-pen-solo.trycloudflare.com']);
  });

  it('starts a new tunnel only when none is running — the ones left are stopped first', async () => {
    // Its tunnel does not answer, and two more of the same program run beside it.
    const dir = folder({ pid: 4242, url: 'https://late-bay-pen-solo.trycloudflare.com' }, ADDRESS_LINE);
    const pc = computer([4242, 5000, 5001]);
    const { t, got } = tunnelIn(dir, pc, { reach: async () => false });
    t.start();
    await until(() => t.url());
    t.detach();
    assert.deepEqual(pc.done.slice(0, 3).sort(), ['end 4242', 'end 5000', 'end 5001']);
    assert.deepEqual(pc.done.slice(3), ['launch 9000']);
    assert.deepEqual([...pc.table], [9000]);
    assert.equal(t.url(), 'https://fresh-hill-cup-wren.trycloudflare.com');
    assert.deepEqual(got, ['https://fresh-hill-cup-wren.trycloudflare.com']);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'tunnel.json'), 'utf8')), { pid: 9000, url: 'https://fresh-hill-cup-wren.trycloudflare.com' });
  });

  it('a tunnel that stopped is replaced by one — once', async () => {
    const dir = folder({ pid: 4242, url: 'https://late-bay-pen-solo.trycloudflare.com' }, ADDRESS_LINE);
    const pc = computer([4242]);
    const { t, got } = tunnelIn(dir, pc);
    t.start();
    await until(() => t.url());
    pc.table.delete(4242); // cloudflared ended (no network, a crash)
    await until(() => t.url() === 'https://fresh-hill-cup-wren.trycloudflare.com');
    await wait(300);
    t.detach();
    assert.deepEqual(pc.done, ['launch 9000']);
    assert.deepEqual(got, ['https://late-bay-pen-solo.trycloudflare.com', '', 'https://fresh-hill-cup-wren.trycloudflare.com']);
  });

  it('v1.132.1: no internet after a reboot — Cloudflare’s own address is not given to the devices, tried again less and less often', async () => {
    const dir = folder({ pid: 111, url: '' }, '');
    const pc = computer([]);
    const pauses = [];
    let starts = 0;
    const launch = (args, out) => {
      const pid = 7000 + starts++;
      const online = starts > 3;
      fs.writeSync(out, online ? NEW_LINE : NO_INTERNET);
      pc.table.add(pid);
      if (!online) setTimeout(() => pc.table.delete(pid), 5);
      return { pid, on() {}, unref() {} };
    };
    const { t, got, logged } = tunnelIn(dir, pc, { launch, pause: (n) => (pauses.push(n), 10) });
    t.start();
    await until(() => t.url(), 8000);
    assert.deepEqual(got.filter(Boolean), ['https://fresh-hill-cup-wren.trycloudflare.com']);
    assert.deepEqual(pauses, [1, 2, 3]);
    assert.ok(!logged.some((l) => l.includes('api.trycloudflare.com')));
    t.detach();
  });

  it('v1.15.2: a tunnel Cloudflare forgot, its program still running («Tunnel not found») — a new one at once', async () => {
    const dir = folder({ pid: 4242, url: 'https://late-bay-pen-solo.trycloudflare.com' }, ADDRESS_LINE);
    const pc = computer([4242]);
    let asked = 0;
    // answered when the server started; then Cloudflare drops it
    const reach = async (u) => (u.includes('late-bay') ? ++asked === 1 : true);
    const { t, got, logged } = tunnelIn(dir, pc, { reach, reachEvery: 0 });
    t.start();
    await until(() => t.url());
    fs.appendFileSync(path.join(dir, 'cloudflared.log'), 'INF Registered tunnel connection connIndex=0\nERR Register tunnel error from server side error="Unauthorized: Tunnel not found" connIndex=0\n');
    await until(() => t.url() === 'https://fresh-hill-cup-wren.trycloudflare.com');
    await wait(200);
    t.detach();
    assert.deepEqual(pc.done, ['end 4242', 'launch 9000']);
    assert.deepEqual(got, ['https://late-bay-pen-solo.trycloudflare.com', '', 'https://fresh-hill-cup-wren.trycloudflare.com']);
    assert.ok(logged.some((x) => /tunnel not found/.test(x)), logged.join('\n'));
  });

  it('v1.15.2: an address that misses now and then is kept; one that does not answer four times in a row is replaced', async () => {
    const dir = folder({ pid: 4242, url: 'https://late-bay-pen-solo.trycloudflare.com' }, ADDRESS_LINE);
    const pc = computer([4242]);
    // when the server started — answered; then: no, yes, no, yes … — kept
    const answers = [true, false, true, false, true, false, true];
    let k = 0;
    const flaky = tunnelIn(dir, pc, { reach: async () => answers[Math.min(k++, answers.length - 1)], reachEvery: 0 });
    flaky.t.start();
    await until(() => k >= answers.length);
    flaky.t.detach();
    assert.deepEqual(pc.done, []);
    // and silent four times in a row — a new one
    let n = 0;
    const silent = tunnelIn(dir, pc, { reach: async (u) => (u.includes('late-bay') ? ++n === 1 : true), reachEvery: 0 });
    silent.t.start();
    await until(() => silent.t.url() === 'https://fresh-hill-cup-wren.trycloudflare.com');
    silent.t.detach();
    assert.ok(n >= 5, String(n));
    assert.deepEqual(pc.done, ['end 4242', 'launch 9000']);
  });

  it('turned off: no tunnel of the program goes on', async () => {
    const dir = folder({ pid: 4242, url: 'https://late-bay-pen-solo.trycloudflare.com' }, ADDRESS_LINE);
    const pc = computer([4242]);
    const { t } = tunnelIn(dir, pc);
    t.start();
    await until(() => t.url());
    pc.table.add(7777); // started beside it by something else in this folder
    t.stop();
    await until(() => pc.table.size === 0);
    assert.deepEqual([...pc.table], []);
    assert.equal(t.url(), '');
    assert.equal(fs.existsSync(path.join(dir, 'tunnel.json')), false);
  });

  it('is not offered, and does not start, without the program', () => {
    const t = createTunnel({ exe: 'C:\\nowhere\\cloudflared.exe', port: 1 });
    assert.equal(t.available(), false);
    t.start();
    assert.equal(t.url(), '');
    t.stop();
    assert.equal(t.on(), false);
  });

  it('sees only the cloudflared started from its own program', async () => {
    // Nothing runs from a folder just made: an empty list, not «could not be seen».
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mg-tunnel-Служебное-'));
    assert.deepEqual(await tunnelsOf(path.join(dir, 'cloudflared.exe')), []);
  });
});
