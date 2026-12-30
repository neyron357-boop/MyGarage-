import { DatabaseSync } from 'node:sqlite';
import { SETTLE, SETTLE_SETUP, settled, type SqlDatabase } from './sql';

/** SQLite of Node: the tests and the measuring. `path` — a file, or `:memory:`. */
export function openNodeSqlite(path: string): SqlDatabase {
  const db = new DatabaseSync(path);
  let beside: DatabaseSync | undefined;
  return {
    exec: (sql) => db.exec(sql),
    prepare(sql) {
      const st = db.prepare(sql);
      st.setReturnArrays(true);
      return {
        run: (params) => void st.run(...params),
        all: (params) => st.all(...params) as unknown as ReturnType<ReturnType<SqlDatabase['prepare']>['all']>,
      };
    },
    settle() {
      if (path === ':memory:') return true;
      if (!beside) (beside = new DatabaseSync(path)).exec(SETTLE_SETUP);
      return settled(Object.values(beside.prepare(SETTLE).get()!).map(Number));
    },
    close() {
      beside?.close();
      db.close();
    },
  };
}
