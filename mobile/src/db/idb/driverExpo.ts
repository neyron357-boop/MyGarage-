import type { SqlDatabase, SqlValue } from './sql';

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
 * SQLite of the iPhone: `openExpoSqlite(openDatabaseSync('garage.db'))`. Its strings are read as C strings, up to the first U+0000 —
 * neither the keys (keys.ts) nor JSON ever hold one. The statements stay prepared: they are to be finalized before the file is closed.
 */
export function openExpoSqlite(db: ExpoSqlite): SqlDatabase {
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
    close() {
      for (const st of made.splice(0)) st.finalizeSync();
      db.closeSync();
    },
  };
}
