package com.mygarage.scannersync.launch

/** One row of a query, by column position. NULL stays null. */
interface Row {
    fun str(i: Int): String?
    fun long(i: Int): Long?
}

/**
 * Read-only access to one SQLite file — always a private, verified copy of LAUNCH's database, never the original
 * (Android: SQLiteDatabase opened OPEN_READONLY; tests: sqlite-jdbc).
 */
interface Sql : AutoCloseable {
    fun <T> query(sql: String, args: List<String> = emptyList(), map: (Row) -> T): List<T>
}
