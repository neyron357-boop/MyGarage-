package com.mygarage.scannersync.app

import android.content.Context
import android.net.Uri
import android.os.Environment
import android.provider.DocumentsContract
import com.mygarage.scannersync.launch.FileDir
import com.mygarage.scannersync.launch.FileStat
import com.mygarage.scannersync.launch.SourceDir
import java.io.File
import java.io.FileNotFoundException
import java.io.InputStream

/** LAUNCH's folder as the user picked it (Storage Access Framework, read permission only). */
class SafDir(private val ctx: Context, private val tree: Uri) : SourceDir {
    override val label: String get() = tree.lastPathSegment ?: tree.toString()

    private fun children(): Map<String, Triple<Uri, Long, Long>> {
        val docId = DocumentsContract.getTreeDocumentId(tree)
        val kids = DocumentsContract.buildChildDocumentsUriUsingTree(tree, docId)
        val out = HashMap<String, Triple<Uri, Long, Long>>()
        ctx.contentResolver.query(
            kids,
            arrayOf(
                DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_SIZE, DocumentsContract.Document.COLUMN_LAST_MODIFIED,
            ),
            null, null, null,
        )?.use { c ->
            while (c.moveToNext()) {
                val name = c.getString(1) ?: continue
                out[name] = Triple(DocumentsContract.buildDocumentUriUsingTree(tree, c.getString(0)), if (c.isNull(2)) 0 else c.getLong(2), if (c.isNull(3)) 0 else c.getLong(3))
            }
        }
        return out
    }

    override fun stat(name: String): FileStat? = children()[name]?.let { FileStat(it.second, it.third) }

    override fun open(name: String): InputStream {
        val uri = children()[name]?.first ?: throw FileNotFoundException(name)
        return ctx.contentResolver.openInputStream(uri) ?: throw FileNotFoundException(name)
    }

    fun canRead(): Boolean = ctx.contentResolver.persistedUriPermissions.any { it.uri == tree && it.isReadPermission }
}

object Folders {
    /** Where LAUNCH X431Pro keeps its history on the tablet. */
    val DEFAULT: File get() = File(Environment.getExternalStorageDirectory(), "CNLAUNCH/X431Pro/DIAGNOSTIC/historydata")

    /** The folder to read: the picked tree first; else the plain path (Android 10 with storage permission). */
    fun source(ctx: Context, tree: String, direct: String): SourceDir? {
        if (tree.isNotBlank()) {
            val d = SafDir(ctx, Uri.parse(tree))
            if (d.canRead()) return d
        }
        if (direct.isNotBlank()) {
            val f = File(direct)
            if (File(f, "history.db").canRead()) return FileDir(f)
        }
        return null
    }

    /** A tree's real path, when it is on the primary storage (for FileObserver, when plain reading works). */
    fun pathOf(tree: String): String? = try {
        val id = DocumentsContract.getTreeDocumentId(Uri.parse(tree))
        if (id.startsWith("primary:")) File(Environment.getExternalStorageDirectory(), id.removePrefix("primary:")).path else null
    } catch (_: Exception) {
        null
    }
}
