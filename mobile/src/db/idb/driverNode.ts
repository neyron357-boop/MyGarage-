import { DatabaseSync } from 'node:sqlite';
import type { SqlDatabase } from './sql';

/** SQLite of Node: the tests and the measuring. `path` — a file, or `:memory:`. */
export function openNodeSqlite(path: string): SqlDatabase {
  const db = new DatabaseSync(path);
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
    close: () => db.close(),
  };
}
