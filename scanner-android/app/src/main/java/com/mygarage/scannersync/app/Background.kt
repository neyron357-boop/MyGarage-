package com.mygarage.scannersync.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.mygarage.scannersync.data.SyncMode
import kotlinx.coroutines.runBlocking
import java.util.concurrent.TimeUnit

/** ECO: WorkManager every 15 minutes (Android's shortest) — reads the folder and sends what waits. */
class EcoWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result = try {
        Graph.of(applicationContext).cycle()
        Result.success()
    } catch (_: Exception) {
        Result.retry()
    }
}

/** Sends the queue as soon as the network is back (any mode): one-time work with a network constraint. */
class SendWhenOnline(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result {
        Graph.of(applicationContext).cycle(force = false)
        return Result.success()
    }
}

object Modes {
    private const val ECO = "eco"
    private const val ONLINE = "online"

    /** Puts the chosen mode in place (and takes the others away). */
    fun apply(ctx: Context, mode: SyncMode) {
        val wm = WorkManager.getInstance(ctx)
        when (mode) {
            SyncMode.REALTIME -> {
                wm.cancelUniqueWork(ECO)
                SyncService.start(ctx)
            }
            SyncMode.ECO -> {
                SyncService.stop(ctx)
                wm.enqueueUniquePeriodicWork(
                    ECO, ExistingPeriodicWorkPolicy.UPDATE,
                    PeriodicWorkRequestBuilder<EcoWorker>(15, TimeUnit.MINUTES).build(),
                )
            }
            SyncMode.MANUAL -> {
                SyncService.stop(ctx)
                wm.cancelUniqueWork(ECO)
            }
        }
        whenOnline(ctx)
    }

    fun whenOnline(ctx: Context) {
        WorkManager.getInstance(ctx).enqueueUniqueWork(
            ONLINE, androidx.work.ExistingWorkPolicy.KEEP,
            OneTimeWorkRequestBuilder<SendWhenOnline>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setInitialDelay(30, TimeUnit.SECONDS)
                .build(),
        )
    }
}

/** After a restart (or an update of this app) the chosen mode starts again by itself. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        val p = runBlocking { Graph.of(ctx).settings.now() }
        if (p.setupDone) Modes.apply(ctx, p.mode)
    }
}
