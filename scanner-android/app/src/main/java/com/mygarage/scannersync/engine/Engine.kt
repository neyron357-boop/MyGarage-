package com.mygarage.scannersync.engine

import com.mygarage.scannersync.launch.Fingerprint
import com.mygarage.scannersync.launch.LaunchReader
import com.mygarage.scannersync.launch.Snapshot
import com.mygarage.scannersync.launch.SnapshotTaker
import com.mygarage.scannersync.launch.Sql
import com.mygarage.scannersync.launch.contentHash
import com.mygarage.scannersync.launch.launchInstant
import com.mygarage.scannersync.launch.maskVin
import com.mygarage.scannersync.launch.normalizeVin
import com.mygarage.scannersync.launch.sessionJson
import java.io.File
import java.time.ZoneId

/** Opens a verified private copy read-only, and checks a copy (null — fine, else what is wrong). */
interface SqlOpener {
    fun open(file: File): Sql
    fun quickCheck(file: File): String?
}

/** What the engine remembers between checks (DataStore on the tablet). */
interface EngineMemory {
    var historyPrint: String?
    var vinPrint: String?
    var baselineDone: Boolean
    var policy: ImportPolicy
}

sealed interface CheckResult {
    data object NoChange : CheckResult
    data object NoFolder : CheckResult
    data class Deferred(val reason: String) : CheckResult
    data class Broken(val reason: String) : CheckResult
    data class Read(val total: Int, val changed: Int, val newOnes: Int, val queued: Int, val unknownSystemDtcs: Int) : CheckResult
}

data class SendResult(val sent: Int, val failed: Int, val error: String?, val notPaired: Boolean = false)

/**
 * Finds new and changed diagnostics in LAUNCH's databases and keeps them here; sends what is due to the server.
 * Reads LAUNCH's files only through [SnapshotTaker] (a verified copy); LAUNCH's own files are never opened as databases.
 */
class Engine(
    private val taker: SnapshotTaker,
    private val opener: SqlOpener,
    private val store: SessionStore,
    private val memory: EngineMemory,
    private val zone: () -> ZoneId,
    private val scannerName: () -> String,
    private val log: (String) -> Unit = {},
    private val now: () -> Long = System::currentTimeMillis,
) {
    private fun print(f: Fingerprint?) = f?.let { "${it.size}:${it.modified}:${it.changeCounter}:${it.journal}:${it.wal}" }

    /** One look. [force] reads even if nothing seems changed (Sync now, Import history). */
    suspend fun check(force: Boolean = false): CheckResult {
        val hPeek = try { taker.peek(HISTORY) } catch (e: Exception) { return CheckResult.Broken("history.db: ${e.message}") }
            ?: return CheckResult.NoFolder
        val vPeek = try { taker.peek(VIN) } catch (_: Exception) { null }
        val vinChanged = print(vPeek) != memory.vinPrint
        if (!force && print(hPeek) == memory.historyPrint && !vinChanged) return CheckResult.NoChange

        val hSnap = taker.take(HISTORY) { opener.quickCheck(it) }
        val historyFile = when (hSnap) {
            is Snapshot.Ok -> hSnap.file
            Snapshot.Missing -> return CheckResult.NoFolder
            is Snapshot.Busy -> return CheckResult.Deferred(hSnap.reason).also { log("history.db busy: ${hSnap.reason}") }
            is Snapshot.Bad -> return CheckResult.Broken(hSnap.reason).also { log("history.db: ${hSnap.reason}") }
        }
        val vSnap = if (vPeek != null) taker.take(VIN) { opener.quickCheck(it) } else Snapshot.Missing
        if (vSnap is Snapshot.Busy) {
            taker.clean()
            return CheckResult.Deferred("vin_info.db: ${vSnap.reason}")
        }
        try {
            opener.open(historyFile).use { h ->
                val v = (vSnap as? Snapshot.Ok)?.let { opener.open(it.file) }
                try {
                    val reader = LaunchReader(h, v)
                    val schema = reader.checkHistory()
                    if (!schema.ok) return CheckResult.Broken("history.db: ${schema.problems.joinToString()}")
                    val result = absorb(reader, force || vinChanged)
                    memory.historyPrint = print(hSnap.fingerprint)
                    memory.vinPrint = (vSnap as? Snapshot.Ok)?.fingerprint?.let(::print) ?: print(vPeek)
                    return result
                } finally {
                    v?.close()
                }
            }
        } finally {
            taker.clean()
        }
    }

    private suspend fun absorb(reader: LaunchReader, readAll: Boolean): CheckResult.Read {
        val counts = reader.counts()
        val sigs = reader.signatures()
        val known = store.all()
        val byVid = known.groupBy { it.vid }
        val changed = sigs.filter { (vid, sig) -> readAll || byVid[vid]?.any { it.signature == sig } != true }.keys
        val baseline = !memory.baselineDone
        var newOnes = 0
        var queued = 0
        if (changed.isNotEmpty()) {
            val vinInfo = reader.vinInfo()
            val sessions = reader.sessions(changed, vinInfo)
            val t = now()
            val z = zone()
            val out = ArrayList<StoredSession>(sessions.size)
            val have = known.associateBy { it.key }
            for (s in sessions) {
                val hash = contentHash(s)
                val old = have[s.key]
                if (old != null && old.hash == hash && old.signature == sigs[s.vehicle.vid]) continue
                val startedAt = launchInstant(s.vehicle.timeStamp, z)?.toInstant()?.toEpochMilli()
                val state = when {
                    old == null && baseline -> if (memory.policy.takes(startedAt, t)) SyncState.PENDING else SyncState.LOCAL
                    old == null -> SyncState.PENDING
                    old.state == SyncState.LOCAL -> SyncState.LOCAL
                    old.sentHash == hash -> SyncState.SYNCED
                    else -> SyncState.PENDING
                }
                if (old == null) newOnes++
                if (state == SyncState.PENDING && old?.state != SyncState.PENDING) queued++
                val vin = normalizeVin(s.vehicle.vin)
                val v = s.vehicle
                out += StoredSession(
                    key = s.key, sn = v.sn, vid = v.vid, startedRaw = v.timeStamp, startedAt = startedAt, vin = vin.vin, vinRaw = v.vin,
                    make = v.make ?: s.vinInfo?.carBrand, model = v.model ?: s.vinInfo?.model, year = v.year ?: s.vinInfo?.year,
                    mileageRaw = v.mileage, systems = s.systems.size, dtcs = s.dtcs.size, signature = sigs[v.vid].orEmpty(), hash = hash,
                    sentHash = old?.sentHash, state = state, attempts = if (state == SyncState.PENDING) 0 else old?.attempts ?: 0,
                    nextTryAt = 0, lastError = if (state == SyncState.PENDING) null else old?.lastError,
                    payload = sessionJson(s, hash, z, scannerName()).toString(), firstSeenAt = old?.firstSeenAt ?: t, updatedAt = t,
                    syncedAt = old?.syncedAt,
                )
                if (old != null) log("session ${v.vid} changed (${maskVin(vin.vin)}): ${s.dtcs.size} codes")
            }
            store.upsert(out)
        }
        if (baseline) memory.baselineDone = true
        return CheckResult.Read(sigs.size, changed.size, if (baseline) 0 else newOnes, queued, counts.unknownSystemDtcs)
    }

    /** Sends what is due, a batch at a time. The cursor (a session's sent hash) moves only on the server's word. */
    suspend fun send(api: DiagnosticsApi, batchSize: Int = 20, maxBatches: Int = 50): SendResult {
        var sent = 0
        var failed = 0
        repeat(maxBatches) {
            val due = store.due(now(), batchSize)
            if (due.isEmpty()) return SendResult(sent, failed, null)
            val acks = try {
                api.batch(due.map { org.json.JSONObject(it.payload) })
            } catch (e: NotPairedException) {
                return SendResult(sent, failed, e.message, notPaired = true)
            } catch (e: NetworkException) {
                // no network: everything due waits (not the next batch tried 5 s later)
                later(store.due(now(), Int.MAX_VALUE), e.message ?: "network")
                return SendResult(sent, failed, e.message)
            } catch (e: ServerException) {
                if (e.status in 500..599 || e.status == 429 || e.status == 413) later(due, e.message ?: "server ${e.status}")
                else due.forEach { store.update(it.copy(state = SyncState.FAILED, lastError = e.message, updatedAt = now())) }
                return SendResult(sent, failed + due.size, e.message)
            }
            val byKey = acks.associateBy { it.key }
            for (row in due) {
                val ack = byKey[row.key]
                val current = store.get(row.key) ?: continue
                when {
                    ack == null -> store.update(current.copy(attempts = current.attempts + 1, nextTryAt = now() + backoff(current.attempts + 1), lastError = "no answer for it"))
                    ack.ok && ack.hash != null -> {
                        sent++
                        val same = current.hash == ack.hash
                        store.update(
                            current.copy(
                                sentHash = ack.hash, state = if (same) SyncState.SYNCED else SyncState.PENDING, attempts = 0, nextTryAt = 0,
                                lastError = null, syncedAt = now(), updatedAt = now(),
                            ),
                        )
                    }
                    else -> {
                        failed++
                        store.update(current.copy(state = SyncState.FAILED, lastError = ack.error ?: "refused", updatedAt = now()))
                    }
                }
            }
        }
        return SendResult(sent, failed, null)
    }

    private suspend fun later(rows: List<StoredSession>, why: String) {
        for (r in rows) {
            val c = store.get(r.key) ?: continue
            store.update(c.copy(attempts = c.attempts + 1, nextTryAt = now() + backoff(c.attempts + 1), lastError = why))
        }
    }

    /** Sessions already here, put in the queue: Import history for a period, or Retry for refused ones. */
    suspend fun queue(filter: (StoredSession) -> Boolean): Int {
        val rows = store.all().filter { filter(it) && it.state != SyncState.SYNCED && it.state != SyncState.PENDING }
        rows.forEach { store.update(it.copy(state = SyncState.PENDING, attempts = 0, nextTryAt = 0, lastError = null, updatedAt = now())) }
        return rows.size
    }

    companion object {
        const val HISTORY = "history.db"
        const val VIN = "vin_info.db"
        /** 30 s, 1 min, 2 min … at most an hour. */
        fun backoff(attempt: Int): Long = minOf(3_600_000L, 30_000L shl minOf(attempt - 1, 7))
    }
}

/** Keeps the copy folder per database. */
fun workDirOf(base: File): File = File(base, "snapshots")
