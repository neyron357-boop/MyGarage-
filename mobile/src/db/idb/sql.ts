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
  /** What is committed is on the disk itself, whatever becomes of the power (true) — or it could not be made so now. */
  settle(): boolean;
  close(): void;
}

/*
 * `settle` for both drivers: WAL's own copy into the file, asked over a second connection — it goes beside an open transaction of the first
 * and never waits. `checkpoint_fullfsync`: iOS's plain `fsync` leaves the bytes in the disk's own memory.
 */
export const SETTLE_SETUP = 'PRAGMA checkpoint_fullfsync=1;';
export const SETTLE = 'PRAGMA wal_checkpoint(PASSIVE)';
/** Its answer — busy, pages in the log, pages of them in the file: all of them are (−1: the connection knows of no log — that is no yes). */
export const settled = ([busy, log, done]: number[]): boolean => !busy && log >= 0 && log === done;
