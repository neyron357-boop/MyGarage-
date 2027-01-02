import { loadCloudConfig } from './config.mjs';
import { lockDataDir } from './control.mjs';
import { createCloud, watchFalls } from './server.mjs';

/*
 * The commercial server (`npm run start:cloud`): many garages, each apart, in one process. Settings — the environment (config.mjs,
 * docs/production/server.md). The log — to the output: ids, never a person's words or a key.
 */

const log = (msg) => console.log(`${new Date().toISOString()} ${msg}`);

let cloud;
let unlock;
try {
  const config = loadCloudConfig();
  unlock = lockDataDir(config.dataDir);
  cloud = createCloud({ config, log });
  watchFalls(cloud, log);
  const port = await cloud.start();
  log(`the cloud server: http://${config.host}:${port}, new garages — ${config.signup}`);
} catch (e) {
  log(`the server does not start: ${e?.message || e}`);
  process.exit(1);
}

async function stop() {
  log('stopping');
  await cloud.stop();
  unlock();
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
