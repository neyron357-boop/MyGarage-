package com.mygarage.scannersync

import com.mygarage.scannersync.engine.Ack
import com.mygarage.scannersync.engine.DiagnosticsApi
import com.mygarage.scannersync.engine.EngineMemory
import com.mygarage.scannersync.engine.ImportMode
import com.mygarage.scannersync.engine.ImportPolicy
import com.mygarage.scannersync.engine.NetworkException
import com.mygarage.scannersync.engine.SessionStore
import com.mygarage.scannersync.engine.StoredSession
import com.mygarage.scannersync.engine.SyncState
import org.json.JSONObject

class MapStore : SessionStore {
    val rows = LinkedHashMap<String, StoredSession>()
    override suspend fun all() = rows.values.toList()
    override suspend fun get(key: String) = rows[key]
    override suspend fun upsert(rows: List<StoredSession>) { rows.forEach { this.rows[it.key] = it } }
    override suspend fun due(now: Long, limit: Int) =
        rows.values.filter { it.state == SyncState.PENDING && it.nextTryAt <= now }.sortedBy { it.startedAt ?: 0 }.take(limit)
    override suspend fun update(row: StoredSession) { rows[row.key] = row }
}

class Memory(override var policy: ImportPolicy = ImportPolicy(ImportMode.NEW_ONLY)) : EngineMemory {
    override var historyPrint: String? = null
    override var vinPrint: String? = null
    override var baselineDone: Boolean = false
}

/** The server, as the tests play it: idempotent by key and hash, like server/src/scanner.mjs. */
class FakeServer : DiagnosticsApi {
    val stored = HashMap<String, String>()
    var writes = 0
    var offline = false
    var dropAnswer = false
    override suspend fun batch(items: List<JSONObject>): List<Ack> {
        if (offline) throw NetworkException("offline")
        val acks = items.map { j ->
            val key = j.getString("key"); val hash = j.getString("hash")
            if (stored[key] != hash) { stored[key] = hash; writes++ }
            Ack(key, hash, true, null)
        }
        // stored, then the connection dropped before the answer came back
        if (dropAnswer) { dropAnswer = false; throw NetworkException("connection lost after write") }
        return acks
    }
}
