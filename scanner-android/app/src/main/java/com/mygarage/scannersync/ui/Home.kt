package com.mygarage.scannersync.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.mygarage.scannersync.R
import com.mygarage.scannersync.app.Graph
import com.mygarage.scannersync.app.Modes
import com.mygarage.scannersync.app.SyncService
import com.mygarage.scannersync.data.SyncMode
import com.mygarage.scannersync.engine.Engine
import com.mygarage.scannersync.engine.ImportMode
import com.mygarage.scannersync.engine.ImportPolicy
import com.mygarage.scannersync.engine.SyncState
import com.mygarage.scannersync.data.RoomStore
import com.mygarage.scannersync.launch.SnapshotTaker
import com.mygarage.scannersync.app.AndroidOpener
import com.mygarage.scannersync.app.Folders
import com.mygarage.scannersync.engine.workDirOf
import kotlinx.coroutines.launch
import java.time.ZoneId

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun HomeScreen(g: Graph, go: (Screen) -> Unit) {
    val live by g.live.collectAsState()
    val prefs by g.settings.flow.collectAsState(initial = null)
    val counts by g.db.sessions().counts().collectAsState(initial = emptyList())
    val latest by g.db.sessions().latest().collectAsState(initial = null)
    val lastSynced by g.db.sessions().lastSynced().collectAsState(initial = null)
    val ctx = LocalContext.current
    var importOpen by remember { mutableStateOf(false) }
    val wide = LocalConfiguration.current.screenWidthDp >= 840
    val today = stringResource(R.string.today); val yesterday = stringResource(R.string.yesterday)
    val n = counts.associate { it.state to it.n }
    val total = n.values.sum()

    Scaffold { pad ->
        Column(
            Modifier.fillMaxSize().padding(pad).verticalScroll(rememberScrollState()).padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Text(stringResource(R.string.app_title), fontWeight = FontWeight.Bold, fontSize = 22.sp)
            val status: @Composable () -> Unit = {
                Group(stringResource(R.string.status)) {
                    val paired = prefs?.serverUrl?.isNotBlank() == true
                    StatusLine(
                        when { !paired -> Tone.idle; live.serverOk == true -> Tone.ok; live.serverOk == false -> Tone.bad; else -> Tone.idle },
                        when {
                            !paired -> stringResource(R.string.local_mode)
                            live.serverOk == true -> stringResource(R.string.connected)
                            live.serverOk == false -> stringResource(R.string.not_connected, live.serverError)
                            else -> stringResource(R.string.connection_unknown)
                        },
                    )
                    StatusLine(
                        when (live.historyOk) { true -> Tone.ok; false -> Tone.bad; null -> Tone.idle },
                        when (live.historyOk) { true -> stringResource(R.string.db_detected); false -> stringResource(R.string.db_not_found); null -> stringResource(R.string.db_not_checked) },
                    )
                    StatusLine(
                        if (live.serviceRunning) Tone.ok else Tone.idle,
                        when {
                            live.serviceRunning -> stringResource(R.string.service_running)
                            prefs?.mode == SyncMode.ECO -> stringResource(R.string.service_eco)
                            else -> stringResource(R.string.service_stopped)
                        },
                    )
                    Field(stringResource(R.string.scanner), g.scannerName())
                    Field(stringResource(R.string.last_sync), whenText(lastSynced, today, yesterday))
                    Field(stringResource(R.string.last_check), whenText(live.lastCheckAt.takeIf { it > 0 } ?: prefs?.lastCheckAt, today, yesterday))
                    Field("history.db", when (live.historyOk) { true -> stringResource(R.string.ok_connected); false -> stringResource(R.string.missing); null -> "—" })
                    Field("vin_info.db", when (live.vinOk) { true -> stringResource(R.string.ok_connected); false -> stringResource(R.string.missing); null -> "—" })
                }
            }
            val stats: @Composable () -> Unit = {
                Group(stringResource(R.string.statistics)) {
                    Field(stringResource(R.string.total_diagnostics), total.toString())
                    Field(stringResource(R.string.synced), (n[SyncState.SYNCED] ?: 0).toString())
                    Field(stringResource(R.string.pending), (n[SyncState.PENDING] ?: 0).toString())
                    Field(stringResource(R.string.failed), (n[SyncState.FAILED] ?: 0).toString())
                    Field(stringResource(R.string.local_only), (n[SyncState.LOCAL] ?: 0).toString())
                }
                latest?.let { s ->
                    Group(stringResource(R.string.last_vehicle)) {
                        Text(listOfNotNull(s.make, s.model, s.year).joinToString(" ").ifBlank { "—" }.uppercase(), fontWeight = FontWeight.Bold, fontSize = 17.sp)
                        Field("VIN", s.vin ?: s.vinRaw)
                        Field(stringResource(R.string.mileage), s.mileageRaw)
                        Field(stringResource(R.string.systems), s.systems.toString())
                        Field("DTC", s.dtcs.toString())
                        Field(stringResource(R.string.date), s.startedRaw)
                        TextButton(onClick = { go(Screen.Detail(s.key)) }) { Text(stringResource(R.string.open)) }
                    }
                }
            }
            if (wide) {
                Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    Column(Modifier.weight(1f)) { status() }
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(16.dp)) { stats() }
                }
            } else { status(); stats() }

            FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                val btn = Modifier.widthIn(min = 160.dp)
                if (live.serviceRunning) OutlinedButton({ g.scope.launch { g.settings.set { it.mode(SyncMode.MANUAL) } }; SyncService.stop(ctx) }, btn) { Text(stringResource(R.string.stop_sync)) }
                else Button({ g.scope.launch { g.settings.set { it.mode(SyncMode.REALTIME) }; Modes.apply(ctx, SyncMode.REALTIME) } }, btn) { Text(stringResource(R.string.start_sync)) }
                Button({ g.scope.launch { g.cycle(force = true) } }, btn, enabled = !live.working) {
                    Text(if (live.working) stringResource(R.string.working) else stringResource(R.string.sync_now))
                }
                OutlinedButton({ importOpen = true }, btn) { Text(stringResource(R.string.import_history)) }
                OutlinedButton({ go(Screen.List()) }, btn) { Text(stringResource(R.string.diagnostics)) }
                OutlinedButton({ go(Screen.List("queue")) }, btn) { Text(stringResource(R.string.queue)) }
                OutlinedButton({ go(Screen.Logs) }, btn) { Text(stringResource(R.string.view_logs)) }
                OutlinedButton({ go(Screen.Settings) }, btn) { Text(stringResource(R.string.settings)) }
            }
        }
    }
    if (importOpen) ImportDialog(onDismiss = { importOpen = false }) { policy ->
        importOpen = false
        g.scope.launch {
            g.cycle(force = true, send = false)
            val p = g.settings.now()
            val dir = Folders.source(ctx, p.treeUri, p.directPath) ?: return@launch
            val engine = Engine(SnapshotTaker(dir, workDirOf(ctx.noBackupFilesDir)), AndroidOpener, RoomStore(g.db.sessions()), g.settings.memory, { ZoneId.systemDefault() }, g::scannerName)
            val t = System.currentTimeMillis()
            val n2 = engine.queue { policy.takes(it.startedAt, t) }
            g.log("info", "import history: $n2 queued")
            g.cycle()
        }
    }
}

/** Import history: which period of what is already on the scanner goes to the server. */
@Composable
fun ImportDialog(onDismiss: () -> Unit, onPick: (ImportPolicy) -> Unit) {
    var mode by remember { mutableStateOf(ImportMode.DAYS_7) }
    var range by remember { mutableStateOf<Pair<Long?, Long?>>(null to null) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.import_history)) },
        text = {
            Column {
                ImportChoices(mode, { mode = it }, allowNewOnly = false, range = range, onRange = { range = it })
                Text(stringResource(R.string.import_note), color = MaterialTheme.colorScheme.secondary, fontSize = 13.sp, modifier = Modifier.fillMaxWidth().padding(top = 8.dp))
            }
        },
        confirmButton = { Button({ onPick(ImportPolicy(mode, range.first, range.second)) }) { Text(stringResource(R.string.import_go)) } },
        dismissButton = { TextButton(onDismiss) { Text(stringResource(R.string.cancel)) } },
    )
}
