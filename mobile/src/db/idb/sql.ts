/**
 * The SQLite this database stands on, as little of it as is needed: two drivers give it — `node:sqlite` (tests, driverNode.ts) and
 * `expo-sqlite` (the iPhone, driverExpo.ts). Everything is synchronous: a request of IndexedDB is a statement or two, and one open
 * transaction of SQLite must never be cut in two by somebody else's statement.
 */
export type SqlValue = string | number | null | Uint8Array;

export interface SqlStatement {
  run(params: SqlValue[]): void;
  /** Rows as arrays, in the order of the columns. */
  all(params: SqlValue[]): SqlValue[][];
}

export interface SqlDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqlStatement;
  close(): void;
}
