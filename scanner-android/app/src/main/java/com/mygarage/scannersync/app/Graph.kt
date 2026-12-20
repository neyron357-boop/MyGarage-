package com.mygarage.scannersync.app

import android.content.Context
import android.os.Build
import com.mygarage.scannersync.data.AppDb
import com.mygarage.scannersync.data.LogEntity
import com.mygarage.scannersync.data.RoomStore
import com.mygarage.scannersync.data.Settings
import com.mygarage.scannersync.data.TokenStore
import com.mygarage.scannersync.engine.CheckResult
import com.mygarage.scannersync.engine.Engine
import com.mygarage.scannersync.engine.NetworkException
import com.mygarage.scannersync.engine.NotPairedException
import com.mygarage.scannersync.engine.SendResult
import com.mygarage.scannersync.engine.workDirOf
import com.mygarage.scannersync.launch.SnapshotTaker
import com.mygarage.scannersync.net.ServerClient
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject
import java.time.ZoneId

/** What the main screen shows — only what really happened. */
data class LiveState(
    val serviceRunning: Boolean = false,
    val working: Boolean = false,
    val lastCheckAt: Long = 0,
    val lastResult: String = "",
    val historyOk: Boolean? = null,
    val vinOk: Boolean? = null,
    val serverOk: Boolean? = null,
    val serverError: String = "",
    val lastSentAt: Long = 0,
)

/** The app's parts, made once. Check and send run one at a time, whichever of service, worker or button asks. */
class Graph private constructor(val ctx: Context) {
    val db = AppDb.of(ctx)
    val settings = Settings(ctx)
    val tokens = TokenStore(ctx)
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val lock = Mutex()
    private val _live = MutableStateFlow(LiveState())
    val live: StateFlow<LiveState> = _live
    @Volatile private var lastHeartbeat = 0L

    val client = ServerClient(
        base = { kotlinx.coroutines.runBlocking { settings.now().serverUrl } },
        token = { tokens.read() },
        allowLocal = com.mygarage.scannersync.BuildConfig.DEBUG,
    )

    fun scannerName(): String = "LAUNCH ${Build.MODEL ?: "X431"}".take(60)

    fun log(level: String, text: String) {
        scope.launch { db.log().add(LogEntity(at = System.currentTimeMillis(), level = level, text = text.take(500))) }
    }

    fun setService(running: Boolean) { _live.value = _live.value.copy(serviceRunning = running) }

    /** One look at LAUNCH's folder, then sending what is due. Returns whether anything changed. */
    suspend fun cycle(force: Boolean = false, send: Boolean = true): Boolean = lock.withLock {
        _live.value = _live.value.copy(working = true)
        val p = settings.now()
        val dir = Folders.source(ctx, p.treeUri, p.directPath)
        var changed = false
        try {
            if (dir == null) {
                _live.value = _live.value.copy(historyOk = false, lastResult = "folder")
            } else {
                val engine = Engine(
                    SnapshotTaker(dir, workDirOf(ctx.noBackupFilesDir)), AndroidOpener, RoomStore(db.sessions()), settings.memory,
                    zone = { ZoneId.systemDefault() }, scannerName = ::scannerName, log = { log("info", it) },
                )
                val r = try { engine.check(force) } catch (e: Exception) { CheckResult.Broken(e.message ?: e.javaClass.simpleName) }
                val vinThere = dir.stat(Engine.VIN) != null
                when (r) {
                    is CheckResult.Read -> {
                        changed = r.changed > 0
                        if (r.newOnes > 0) log("info", "new diagnostics: ${r.newOnes}")
                        _live.value = _live.value.copy(historyOk = true, vinOk = vinThere, lastResult = "read")
                    }
                    CheckResult.NoChange -> _live.value = _live.value.copy(historyOk = true, vinOk = vinThere, lastResult = "same")
                    CheckResult.NoFolder -> _live.value = _live.value.copy(historyOk = false, lastResult = "folder")
                    is CheckResult.Deferred -> _live.value = _live.value.copy(lastResult = "busy")
                    is CheckResult.Broken -> {
                        log("error", "history.db: ${r.reason}")
                        _live.value = _live.value.copy(historyOk = false, lastResult = "broken")
                    }
                }
                settings.set { it.checked(System.currentTimeMillis(), (r as? CheckResult.Broken)?.reason.orEmpty()) }
                if (send && p.serverUrl.isNotBlank() && tokens.read() != null) sendNow(engine)
            }
        } finally {
            _live.value = _live.value.copy(working = false, lastCheckAt = System.currentTimeMillis())
        }
        changed
    }

    private suspend fun sendNow(engine: Engine) {
        var r: SendResult = engine.send(client)
        if (r.error != null && !r.notPaired && r.sent == 0) {
            // the tunnel's address may have changed: look for the new one the server left for this device
            val found = client.findOnRelay()
            val now = settings.now().serverUrl
            if (found != null && found != now) {
                log("info", "server moved to a new address")
                settings.set { it.serverUrl(found) }
                r = engine.send(client)
            }
        }
        when {
            r.notPaired -> { log("error", "the server does not know this scanner any more"); _live.value = _live.value.copy(serverOk = false, serverError = "unpaired") }
            r.error != null -> _live.value = _live.value.copy(serverOk = false, serverError = r.error.take(120))
            else -> _live.value = _live.value.copy(serverOk = true, serverError = "", lastSentAt = if (r.sent > 0) System.currentTimeMillis() else _live.value.lastSentAt)
        }
        if (r.sent > 0) log("info", "sent: ${r.sent}")
        heartbeat()
    }

    /** Tells the server how this scanner is doing — at most every 10 minutes. */
    private suspend fun heartbeat() {
        val t = System.currentTimeMillis()
        if (t - lastHeartbeat < 600_000) return
        try {
            val counts = db.sessions().countsNow().associate { it.state.name to it.n }
            client.heartbeat(
                JSONObject().put("app", "1.0.0").put("model", Build.MODEL ?: "").put("android", Build.VERSION.SDK_INT)
                    .put("pending", counts["PENDING"] ?: 0).put("failed", counts["FAILED"] ?: 0).put("synced", counts["SYNCED"] ?: 0)
                    .put("local", counts["LOCAL"] ?: 0).put("mode", settings.now().mode.name),
            )
            lastHeartbeat = t
        } catch (_: NetworkException) {
        } catch (_: NotPairedException) {
        } catch (_: Exception) {
        }
    }

    companion object {
        @Volatile private var one: Graph? = null
        fun of(ctx: Context): Graph = one ?: synchronized(this) { one ?: Graph(ctx.applicationContext).also { one = it } }
    }
}
