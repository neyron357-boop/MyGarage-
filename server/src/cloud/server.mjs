import fs from 'node:fs';
import { createServer } from 'node:http';
import { createCloudApi } from './api.mjs';
import { openControl } from './control.mjs';
import { createGarages, scope } from './garages.mjs';

/*
 * The commercial server put together: the control base, the garages, the front. Started and stopped by main.mjs — and by the tests, many
 * in one process.
 */
export function createCloud({ config, log = () => {}, now, limits, fetchImpl, retryMs, openOne, accounts }) {
  fs.mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });
  const control = openControl(config.dataDir, { now, fresh: config.startEmpty });
  const garages = createGarages({ config, control, log, now, fetchImpl, retryMs, openOne });
  let state = 'starting';
  const ready = () => {
    try {
      return state === 'ready' && control.alive();
    } catch {
      return false;
    }
  };
  const api = createCloudApi({ config, control, garages, log, now, limits, ready, ...(accounts ? { accounts: accounts({ config, control, garages, log, now, limits }) } : {}) });
  const server = createServer((req, res) => {
    // Stopping: nothing new is begun, the connection is not kept.
    if (state === 'stopping') {
      const origin = config.origins.includes(req.headers.origin) ? { 'Access-Control-Allow-Origin': req.headers.origin, Vary: 'Origin' } : {};
      res.writeHead(503, { 'Content-Type': 'application/json', Connection: 'close', ...origin });
      return res.end('{"ok":false,"code":"stopping","error":"the server is being restarted"}');
    }
    return api(req, res);
  });
  server.keepAliveTimeout = 65_000;
  // A request's body comes in a quarter of an hour at most (a film — in parts); an answer may last (the streams).
  server.headersTimeout = 30_000;
  server.requestTimeout = 15 * 60_000;

  let stopped;
  return {
    config,
    control,
    garages,
    server,
    ready,
    async start() {
      await new Promise((ok, no) => {
        server.once('error', no);
        server.listen(config.port, config.host, () => {
          server.off('error', no);
          ok();
        });
      });
      await garages.openAll();
      garages.start();
      if (state === 'starting') state = 'ready';
      return server.address().port;
    },
    /** What is being done is finished (at most `grace`), then everything is closed. */
    stop(grace = 10_000) {
      stopped ??= (async () => {
        state = 'stopping';
        garages.hush();
        const done = new Promise((ok) => server.close(ok));
        // (one whose question is answered only now is idle a moment later)
        const idle = setInterval(() => server.closeIdleConnections(), 50);
        server.closeIdleConnections();
        const late = setTimeout(() => server.closeAllConnections(), grace);
        await done;
        clearTimeout(late);
        clearInterval(idle);
        garages.closeAll();
        control.close();
      })();
      return stopped;
    },
  };
}

/**
 * Something fell where nobody waited for it. In a garage's own work — that garage is closed and tried again; anywhere else the server
 * ends, and is started anew by whoever runs it. A promise no one waited for is written down, as in the single-garage server.
 */
export function watchFalls(cloud, log) {
  process.on('uncaughtException', (e) => {
    const garage = scope.getStore()?.garage;
    log(`uncaught${garage ? ` [${garage.slice(0, 9)}]` : ''}: ${e?.stack || e}`);
    try {
      if (garage) return cloud.garages.fell(garage, e);
    } catch (x) {
      log(`closing it: ${x?.stack || x}`);
    }
    process.exit(1);
  });
  process.on('unhandledRejection', (e) => log(`unhandled: ${e?.stack || e}`));
}
