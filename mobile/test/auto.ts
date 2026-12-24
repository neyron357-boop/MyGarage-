import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { openNodeSqlite } from '../src/db/idb/driverNode';
import { IdbFactory, install } from '../src/db/idb/idb';

/**
 * What the web app's tests get instead of `fake-indexeddb/auto` (vitest.app.config.mts): the same database the iPhone has, in a file —
 * a new one for each file of tests.
 */
install(new IdbFactory(openNodeSqlite(join(process.env.MG_IDB_DIR!, `${randomUUID()}.db`))));
