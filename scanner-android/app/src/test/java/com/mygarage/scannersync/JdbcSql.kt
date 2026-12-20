package com.mygarage.scannersync

import com.mygarage.scannersync.engine.SqlOpener
import com.mygarage.scannersync.launch.Row
import com.mygarage.scannersync.launch.Sql
import java.io.File
import java.sql.Connection
import java.sql.DriverManager

/** The tests' SQLite: sqlite-jdbc, read-only, on copies in a temporary folder. */
class JdbcSql(file: File, readOnly: Boolean = true) : Sql {
    private val c: Connection = DriverManager.getConnection(
        "jdbc:sqlite:${file.absolutePath}" + if (readOnly) "?open_mode=1" else "",
    )

    override fun <T> query(sql: String, args: List<String>, map: (Row) -> T): List<T> {
        c.prepareStatement(sql).use { st ->
            args.forEachIndexed { i, a -> st.setString(i + 1, a) }
            st.executeQuery().use { rs ->
                val row = object : Row {
                    override fun str(i: Int): String? = rs.getString(i + 1)
                    override fun long(i: Int): Long? = rs.getLong(i + 1).let { if (rs.wasNull()) null else it }
                }
                val out = ArrayList<T>()
                while (rs.next()) out += map(row)
                return out
            }
        }
    }

    fun exec(sql: String) = c.createStatement().use { it.executeUpdate(sql) }
    override fun close() = c.close()
}

object JdbcOpener : SqlOpener {
    override fun open(file: File): Sql = JdbcSql(file)
    override fun quickCheck(file: File): String? = try {
        JdbcSql(file).use { db -> db.query("PRAGMA quick_check") { it.str(0) }.firstOrNull().takeIf { it != "ok" } }
    } catch (e: Exception) {
        e.message ?: "unreadable"
    }
}

/** The real databases (never in the repository): -Dlaunch.dir or LAUNCH_DB_DIR. Copied before any test reads them. */
object RealDbs {
    val dir: File? = (System.getProperty("launch.dir") ?: System.getenv("LAUNCH_DB_DIR"))
        ?.takeIf { it.isNotBlank() }?.let(::File)?.takeIf { File(it, "history.db").isFile }

    fun copyTo(target: File): File {
        target.mkdirs()
        listOf("history.db", "vin_info.db").forEach { n -> File(dir, n).takeIf { it.isFile }?.copyTo(File(target, n), overwrite = true) }
        return target
    }
}

