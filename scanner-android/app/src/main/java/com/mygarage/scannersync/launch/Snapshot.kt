package com.mygarage.scannersync.launch

import java.io.File
import java.io.IOException
import java.io.InputStream

/** Size and modification time of one file in LAUNCH's folder. */
data class FileStat(val size: Long, val modified: Long)

/**
 * LAUNCH's historydata folder, read-only: through the Storage Access Framework (a tree the user picked) or, on
 * Android 10 with storage permission, as plain files. Nothing here can write, rename or delete there.
 */
interface SourceDir {
    val label: String
    fun stat(name: String): FileStat?
    fun open(name: String): InputStream
}

/** What the folder holds right now, without copying anything: cheap enough to ask every few seconds. */
data class Fingerprint(val size: Long, val modified: Long, val changeCounter: Long, val journal: Long, val wal: Long)

sealed interface Snapshot {
    /** A verified private copy (and its WAL, if LAUNCH used one) of exactly the [fingerprint] version. */
    data class Ok(val file: File, val fingerprint: Fingerprint) : Snapshot
    data object Missing : Snapshot
    data class Busy(val reason: String) : Snapshot
    data class Bad(val reason: String) : Snapshot
}

/**
 * Takes a consistent copy of a SQLite database another app may be writing to, without touching it:
 *
 * - a hot rollback journal (LAUNCH's journal mode is DELETE: `-journal` with a valid header while a write is under way)
 *   means "busy" — wait, never read half a transaction, never roll it back ourselves;
 * - the header's file change counter (bytes 24..27, bumped by every committed write in rollback mode), size and time are
 *   read before and after the copy; the copy is kept only when all stayed the same and the copy's own counter matches;
 * - then the copy is checked by [verify] (PRAGMA quick_check) — a damaged copy is never read.
 *
 * Copies live only in [workDir] (the app's private storage) and are the only files this class ever deletes.
 */
class SnapshotTaker(
    private val dir: SourceDir,
    private val workDir: File,
    private val sleep: (Long) -> Unit = { Thread.sleep(it) },
    private val tries: Int = 5,
) {
    fun peek(name: String): Fingerprint? {
        val st = dir.stat(name) ?: return null
        val counter = try {
            header(name)?.let { counterOf(it) } ?: -1
        } catch (_: IOException) {
            -1
        }
        return Fingerprint(st.size, st.modified, counter, journalState(name), dir.stat("$name-wal")?.size ?: 0)
    }

    fun take(name: String, verify: (File) -> String?): Snapshot {
        workDir.mkdirs()
        var last = "busy"
        for (attempt in 0 until tries) {
            if (attempt > 0) sleep(minOf(8_000L, 700L shl (attempt - 1)))
            val before = dir.stat(name) ?: return Snapshot.Missing
            val head = try {
                header(name)
            } catch (e: IOException) {
                return Snapshot.Bad("unreadable: ${e.message}")
            } ?: return Snapshot.Bad("empty")
            if (!isSqlite(head)) return Snapshot.Bad("not a SQLite database")
            if (journalState(name) == HOT) { last = "write in progress (journal)"; continue }
            val counter = counterOf(head)
            val walBefore = dir.stat("$name-wal")
            val tmp = File(workDir, "$name.part")
            val tmpWal = File(workDir, "$name.part-wal")
            try {
                copy(name, tmp)
                if (walBefore != null && walBefore.size > 0) copy("$name-wal", tmpWal) else tmpWal.delete()
            } catch (e: IOException) {
                tmp.delete(); tmpWal.delete()
                last = "copy failed: ${e.message}"
                continue
            }
            val after = dir.stat(name)
            val headAfter = try { header(name) } catch (_: IOException) { null }
            val stable = after == before && headAfter != null && counterOf(headAfter) == counter &&
                journalState(name) != HOT && dir.stat("$name-wal") == walBefore &&
                tmp.length() == before.size && counterOf(readHead(tmp)) == counter
            if (!stable) {
                tmp.delete(); tmpWal.delete()
                last = "changed while copying"
                continue
            }
            val problem = verify(tmp)
            if (problem != null) {
                tmp.delete(); tmpWal.delete()
                last = "copy failed the check: $problem"
                continue
            }
            val out = File(workDir, "$name.snapshot")
            val outWal = File(workDir, "$name.snapshot-wal")
            out.delete(); outWal.delete(); File(workDir, "$name.snapshot-shm").delete()
            if (!tmp.renameTo(out)) { tmp.delete(); tmpWal.delete(); return Snapshot.Bad("cannot keep the copy") }
            if (tmpWal.exists()) tmpWal.renameTo(outWal)
            return Snapshot.Ok(out, Fingerprint(before.size, before.modified, counter, journalState(name), walBefore?.size ?: 0))
        }
        return if (last.startsWith("copy failed the check")) Snapshot.Bad(last) else Snapshot.Busy(last)
    }

    /** Our own copies only. */
    fun clean() {
        workDir.listFiles()?.filter { it.name.contains(".snapshot") || it.name.endsWith(".part") || it.name.endsWith(".part-wal") }
            ?.forEach { it.delete() }
    }

    private fun copy(name: String, to: File) {
        dir.open(name).use { input -> to.outputStream().use { input.copyTo(it, 64 * 1024) } }
    }

    private fun header(name: String): ByteArray? = dir.open(name).use { readFully(it, 100) }

    /** 0 — no journal; 1 — a journal that is not live (empty or zeroed header); 2 — hot. */
    private fun journalState(name: String): Long {
        val st = dir.stat("$name-journal") ?: return NONE
        if (st.size == 0L) return COLD
        val head = try { dir.open("$name-journal").use { readFully(it, 8) } } catch (_: IOException) { return HOT }
        return if (head != null && head.contentEquals(JOURNAL_MAGIC)) HOT else COLD
    }

    companion object {
        const val NONE = 0L
        const val COLD = 1L
        const val HOT = 2L
        private val SQLITE_MAGIC = "SQLite format 3\u0000".toByteArray(Charsets.US_ASCII)
        private val JOURNAL_MAGIC = byteArrayOf(0xd9.toByte(), 0xd5.toByte(), 0x05, 0xf9.toByte(), 0x20, 0xa1.toByte(), 0x63, 0xd7.toByte())

        fun isSqlite(head: ByteArray) = head.size >= 16 && head.copyOf(16).contentEquals(SQLITE_MAGIC)
        fun counterOf(head: ByteArray): Long =
            if (head.size < 28) -1 else ((head[24].toLong() and 0xff) shl 24) or ((head[25].toLong() and 0xff) shl 16) or
                ((head[26].toLong() and 0xff) shl 8) or (head[27].toLong() and 0xff)
        fun readHead(f: File): ByteArray = f.inputStream().use { readFully(it, 100) ?: ByteArray(0) }
        private fun readFully(input: InputStream, n: Int): ByteArray? {
            val buf = ByteArray(n)
            var off = 0
            while (off < n) {
                val r = input.read(buf, off, n - off)
                if (r < 0) break
                off += r
            }
            return if (off == 0) null else buf.copyOf(off)
        }
    }
}

/** A plain folder (Android 10 legacy storage, and tests). */
class FileDir(private val root: File) : SourceDir {
    override val label: String get() = root.path
    override fun stat(name: String): FileStat? = File(root, name).takeIf { it.isFile }?.let { FileStat(it.length(), it.lastModified()) }
    override fun open(name: String): InputStream = File(root, name).inputStream()
}
