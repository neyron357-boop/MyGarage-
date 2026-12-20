package com.mygarage.scannersync.engine

import org.json.JSONObject

/** Where a session stands on this tablet. */
enum class SyncState {
    /** Seen and kept here, not to be sent (history before setup, unless imported). */
    LOCAL,
    /** Waiting to be sent (new, or changed since it was sent). */
    PENDING,
    /** The server confirmed this exact content (its hash). */
    SYNCED,
    /** The server refused it (it says why); not sent again until it changes or is retried by hand. */
    FAILED,
}

/** One session as this app keeps it (its own database, never LAUNCH's). */
data class StoredSession(
    val key: String,
    val sn: String,
    val vid: Long,
    val startedRaw: String?,
    val startedAt: Long?,
    val vin: String?,
    val vinRaw: String?,
    val make: String?,
    val model: String?,
    val year: String?,
    val mileageRaw: String?,
    val systems: Int,
    val dtcs: Int,
    val signature: String,
    val hash: String,
    val sentHash: String?,
    val state: SyncState,
    val attempts: Int,
    val nextTryAt: Long,
    val lastError: String?,
    val payload: String,
    val firstSeenAt: Long,
    val updatedAt: Long,
    val syncedAt: Long?,
)

/** The server's word about one sent session. */
data class Ack(val key: String, val hash: String?, val ok: Boolean, val error: String?)

class NetworkException(message: String, cause: Throwable? = null) : Exception(message, cause)
class NotPairedException(message: String) : Exception(message)
class ServerException(val status: Int, message: String) : Exception(message)

/** The garage's server, as the engine needs it. */
interface DiagnosticsApi {
    /** Sends up to a batch of sessions; one acknowledgement per session. */
    suspend fun batch(items: List<JSONObject>): List<Ack>
}

/** This app's own store of sessions (Room on the tablet, a map in tests). */
interface SessionStore {
    suspend fun all(): List<StoredSession>
    suspend fun get(key: String): StoredSession?
    suspend fun upsert(rows: List<StoredSession>)
    suspend fun due(now: Long, limit: Int): List<StoredSession>
    suspend fun update(row: StoredSession)
}

/** Which sessions already on the scanner are sent at setup (afterwards every new one is). */
enum class ImportMode { NEW_ONLY, TODAY, DAYS_7, DAYS_30, RANGE, ALL }

data class ImportPolicy(val mode: ImportMode, val from: Long? = null, val to: Long? = null) {
    /** Whether a session from before setup goes to the server. [now] and [startedAt] — epoch ms. */
    fun takes(startedAt: Long?, now: Long): Boolean {
        val day = 86_400_000L
        return when (mode) {
            ImportMode.NEW_ONLY -> false
            ImportMode.ALL -> true
            ImportMode.TODAY -> startedAt != null && startedAt >= now - (now % day) - 4 * 3_600_000L
            ImportMode.DAYS_7 -> startedAt != null && startedAt >= now - 7 * day
            ImportMode.DAYS_30 -> startedAt != null && startedAt >= now - 30 * day
            ImportMode.RANGE -> startedAt != null && (from == null || startedAt >= from) && (to == null || startedAt < to)
        }
    }
}
