package com.mygarage.scannersync.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.FileObserver
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.mygarage.scannersync.R
import com.mygarage.scannersync.ui.MainActivity
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import java.io.File
import java.text.DateFormat
import java.util.Date

/**
 * REALTIME: a foreground service with a small, quiet notification. Looks at LAUNCH's folder every 5–10 s while there
 * is work, slower (up to a minute) after a long quiet time; a FileObserver wakes it at once when the folder is readable
 * as plain files. A write is given 3 s to settle before the folder is read. Nothing runs after a Force stop — Android
 * does not allow it; the boot receiver starts it again after a restart.
 */
class SyncService : Service() {
    private var loop: Job? = null
    private var observer: FileObserver? = null
    private val nudge = Channel<Unit>(Channel.CONFLATED)

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == STOP) {
            stopSelf()
            return START_NOT_STICKY
        }
        val g = Graph.of(this)
        ServiceCompat.startForeground(
            this, NOTE_ID, note(getString(R.string.note_watching)),
            if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0,
        )
        g.setService(true)
        if (loop == null) loop = g.scope.launch { run(g) }
        nudge.trySend(Unit)
        return START_STICKY
    }

    private suspend fun run(g: Graph) {
        var quietSince = System.currentTimeMillis()
        watchFiles(g)
        while (true) {
            val changed = try { g.cycle() } catch (e: Exception) { g.log("error", "check: ${e.message}"); false }
            val t = System.currentTimeMillis()
            if (changed) quietSince = t
            val live = g.live.value
            val last = if (live.lastSentAt > 0) DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(live.lastSentAt)) else "—"
            update(getString(R.string.note_status, last))
            val quiet = t - quietSince
            val wait = when {
                quiet < 2 * 60_000 -> 5_000L
                quiet < 30 * 60_000 -> 10_000L
                quiet < 2 * 3_600_000 -> 30_000L
                else -> 60_000L
            }
            // a file event cuts the wait; then the write is given time to settle
            if (withTimeoutOrNull(wait) { nudge.receive() } != null) {
                delay(3_000)
                while (nudge.tryReceive().isSuccess) delay(1_000)
                quietSince = System.currentTimeMillis()
            }
        }
    }

    @Suppress("DEPRECATION")
    private suspend fun watchFiles(g: Graph) {
        val p = g.settings.now()
        val path = p.directPath.ifBlank { Folders.pathOf(p.treeUri).orEmpty() }
        val dir = File(path)
        if (path.isBlank() || !dir.canRead()) return
        val mask = FileObserver.CLOSE_WRITE or FileObserver.MODIFY or FileObserver.DELETE or FileObserver.MOVED_TO or FileObserver.CREATE
        observer = object : FileObserver(dir.path, mask) {
            override fun onEvent(event: Int, name: String?) {
                if (name != null && (name.startsWith("history.db") || name.startsWith("vin_info.db"))) nudge.trySend(Unit)
            }
        }.also { it.startWatching() }
    }

    private fun note(text: String): Notification {
        val nm = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL, getString(R.string.note_channel), NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
        }
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        return NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_note)
            .setContentTitle(getString(R.string.app_name))
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setContentIntent(open)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build()
    }

    private fun update(text: String) {
        getSystemService(NotificationManager::class.java).notify(NOTE_ID, note(text))
    }

    override fun onDestroy() {
        observer?.stopWatching()
        loop?.cancel()
        loop = null
        Graph.of(this).setService(false)
        super.onDestroy()
    }

    companion object {
        private const val CHANNEL = "sync"
        private const val NOTE_ID = 7
        private const val STOP = "stop"
        fun start(ctx: Context) = ContextCompat.startForegroundService(ctx, Intent(ctx, SyncService::class.java))
        fun stop(ctx: Context) { ctx.stopService(Intent(ctx, SyncService::class.java)) }
    }
}
