package com.mygarage.scannersync.app

import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import com.mygarage.scannersync.engine.SqlOpener
import com.mygarage.scannersync.launch.Row
import com.mygarage.scannersync.launch.Sql
import java.io.File

/** A private copy opened read-only (with its WAL copy, if LAUNCH had one, it needs read-write — our own copy only). */
class AndroidSql(file: File) : Sql {
    private val db: SQLiteDatabase = SQLiteDatabase.openDatabase(
        file.path, null,
        if (File(file.path + "-wal").exists()) SQLiteDatabase.OPEN_READWRITE else SQLiteDatabase.OPEN_READONLY or SQLiteDatabase.NO_LOCALIZED_COLLATORS,
    )

    override fun <T> query(sql: String, args: List<String>, map: (Row) -> T): List<T> {
        db.rawQuery(sql, args.toTypedArray()).use { c ->
            val row = object : Row {
                override fun str(i: Int): String? = if (c.isNull(i)) null else c.getString(i)
                override fun long(i: Int): Long? = if (c.isNull(i) || c.getType(i) == Cursor.FIELD_TYPE_STRING && c.getString(i).toLongOrNull() == null) null else c.getLong(i)
            }
            val out = ArrayList<T>(c.count)
            while (c.moveToNext()) out += map(row)
            return out
        }
    }

    override fun close() = db.close()
}

object AndroidOpener : SqlOpener {
    override fun open(file: File): Sql = AndroidSql(file)
    override fun quickCheck(file: File): String? = try {
        AndroidSql(file).use { db -> db.query("PRAGMA quick_check") { it.str(0) }.firstOrNull().takeIf { it != "ok" } }
    } catch (e: Exception) {
        e.message ?: "unreadable"
    }
}
