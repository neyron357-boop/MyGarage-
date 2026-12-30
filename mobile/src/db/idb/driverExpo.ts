import { SETTLE, SETTLE_SETUP, settled, type SqlDatabase, type SqlValue } from './sql';

/** What is used of `expo-sqlite` (58): given by its `openDatabaseSync(name)`. Named here so that nothing else depends on the package. */
export interface ExpoSqlite {
  execSync(source: string): void;
  prepareSync(source: string): ExpoStatement;
  closeSync(): void;
}
interface ExpoStatement {
  executeSync(params: SqlValue[]): unknown;
  executeForRawResultSync(params: SqlValue[]): { getAllSync(): unknown[] };
  finalizeSync(): void;
}

/**
 * SQLite of the iPhone: `openExpoSqlite((o) => openDatabaseSync('garage.db', o))` — `o` asks for the second connection (`settle`). Its strings are read as C strings, up to the first U+0000 —
 * neither the keys (keys.ts) nor JSON ever hold one. The statements stay prepared: they are to be finalized before the file is closed.
 */
export function openExpoSqlite(open: (o?: { useNewConnection: boolean }) => ExpoSqlite): SqlDatabase {
  const db = open();
  let beside: ExpoSqlite | undefined;
  let ask: ExpoStatement | undefined;
  const made: ExpoStatement[] = [];
  return {
    exec: (sql) => db.execSync(sql),
    prepare(sql) {
      const st = db.prepareSync(sql);
      made.push(st);
      return {
        run: (params) => void st.executeSync(params),
        all: (params) => st.executeForRawResultSync(params).getAllSync() as SqlValue[][],
      };
    },
    settle() {
      if (!ask) {
        beside = open({ useNewConnection: true });
        beside.execSync(SETTLE_SETUP);
        ask = beside.prepareSync(SETTLE);
      }
      return settled((ask.executeForRawResultSync([]).getAllSync() as SqlValue[][])[0].map(Number));
    },
    close() {
      ask?.finalizeSync();
      beside?.closeSync();
      for (const st of made.splice(0)) st.finalizeSync();
      db.closeSync();
    },
  };
}
