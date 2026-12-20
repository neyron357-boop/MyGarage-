package com.mygarage.scannersync.data

import android.content.Context
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.mygarage.scannersync.engine.EngineMemory
import com.mygarage.scannersync.engine.ImportMode
import com.mygarage.scannersync.engine.ImportPolicy
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.runBlocking

private val Context.store by preferencesDataStore("settings")

enum class SyncMode { REALTIME, ECO, MANUAL }

/** Everything the app remembers except the device key (that one is in [TokenStore], sealed by Android Keystore). */
data class Prefs(
    val setupDone: Boolean,
    val serverUrl: String,
    val deviceId: String,
    val pairedAs: String,
    val mode: SyncMode,
    val treeUri: String,
    val directPath: String,
    val importMode: ImportMode,
    val importFrom: Long?,
    val importTo: Long?,
    val baselineDone: Boolean,
    val mileageUnit: String,
    val lastCheckAt: Long,
    val lastError: String,
    val language: String,
)

class Settings(private val ctx: Context) {
    private object K {
        val setup = booleanPreferencesKey("setupDone")
        val server = stringPreferencesKey("serverUrl")
        val deviceId = stringPreferencesKey("deviceId")
        val pairedAs = stringPreferencesKey("pairedAs")
        val mode = stringPreferencesKey("mode")
        val tree = stringPreferencesKey("treeUri")
        val direct = stringPreferencesKey("directPath")
        val import = stringPreferencesKey("importMode")
        val from = longPreferencesKey("importFrom")
        val to = longPreferencesKey("importTo")
        val baseline = booleanPreferencesKey("baselineDone")
        val unit = stringPreferencesKey("mileageUnit")
        val hPrint = stringPreferencesKey("historyPrint")
        val vPrint = stringPreferencesKey("vinPrint")
        val lastCheck = longPreferencesKey("lastCheckAt")
        val lastError = stringPreferencesKey("lastError")
        val language = stringPreferencesKey("language")
        val install = stringPreferencesKey("installId")
    }

    val flow: Flow<Prefs> = ctx.store.data.map { p -> read(p) }
    suspend fun now(): Prefs = flow.first()

    private fun read(p: Preferences) = Prefs(
        setupDone = p[K.setup] ?: false,
        serverUrl = p[K.server].orEmpty(),
        deviceId = p[K.deviceId].orEmpty(),
        pairedAs = p[K.pairedAs].orEmpty(),
        mode = p[K.mode]?.let { runCatching { SyncMode.valueOf(it) }.getOrNull() } ?: SyncMode.REALTIME,
        treeUri = p[K.tree].orEmpty(),
        directPath = p[K.direct].orEmpty(),
        importMode = p[K.import]?.let { runCatching { ImportMode.valueOf(it) }.getOrNull() } ?: ImportMode.NEW_ONLY,
        importFrom = p[K.from],
        importTo = p[K.to],
        baselineDone = p[K.baseline] ?: false,
        mileageUnit = p[K.unit] ?: "UNKNOWN",
        lastCheckAt = p[K.lastCheck] ?: 0,
        lastError = p[K.lastError].orEmpty(),
        language = p[K.language] ?: "",
    )

    suspend fun set(block: suspend (Editor) -> Unit) {
        ctx.store.edit { p -> block(Editor(p)) }
    }

    /** The app's own install id: the server knows a re-paired tablet as the same device. */
    suspend fun installId(): String {
        val have = ctx.store.data.first()[K.install]
        if (have != null) return have
        val id = java.util.UUID.randomUUID().toString()
        ctx.store.edit { it[K.install] = id }
        return id
    }

    class Editor(private val p: androidx.datastore.preferences.core.MutablePreferences) {
        fun setupDone(v: Boolean) { p[K.setup] = v }
        fun server(url: String, deviceId: String, pairedAs: String) { p[K.server] = url; p[K.deviceId] = deviceId; p[K.pairedAs] = pairedAs }
        fun serverUrl(url: String) { p[K.server] = url }
        fun mode(m: SyncMode) { p[K.mode] = m.name }
        fun folder(tree: String, direct: String) { p[K.tree] = tree; p[K.direct] = direct; p.remove(K.hPrint); p.remove(K.vPrint) }
        fun import(m: ImportMode, from: Long?, to: Long?) {
            p[K.import] = m.name
            if (from != null) p[K.from] = from else p.remove(K.from)
            if (to != null) p[K.to] = to else p.remove(K.to)
        }
        fun unit(u: String) { p[K.unit] = u }
        fun checked(at: Long, error: String) { p[K.lastCheck] = at; p[K.lastError] = error }
        fun language(l: String) { p[K.language] = l }
        fun unpair() { p.remove(K.server); p.remove(K.deviceId); p.remove(K.pairedAs) }
    }

    /** The engine's memory, kept in the same store (read and written from the engine's own thread). */
    val memory = object : EngineMemory {
        override var historyPrint: String?
            get() = runBlocking { ctx.store.data.first()[K.hPrint] }
            set(v) = runBlocking { ctx.store.edit { if (v == null) it.remove(K.hPrint) else it[K.hPrint] = v } }
        override var vinPrint: String?
            get() = runBlocking { ctx.store.data.first()[K.vPrint] }
            set(v) = runBlocking { ctx.store.edit { if (v == null) it.remove(K.vPrint) else it[K.vPrint] = v } }
        override var baselineDone: Boolean
            get() = runBlocking { ctx.store.data.first()[K.baseline] ?: false }
            set(v) = runBlocking { ctx.store.edit { it[K.baseline] = v } }
        override var policy: ImportPolicy
            get() = runBlocking { now().let { ImportPolicy(it.importMode, it.importFrom, it.importTo) } }
            set(v) = runBlocking { ctx.store.edit { e -> Editor(e).import(v.mode, v.from, v.to) } }
    }
}
