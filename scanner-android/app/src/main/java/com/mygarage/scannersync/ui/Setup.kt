package com.mygarage.scannersync.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DateRangePicker
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDateRangePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.mygarage.scannersync.R
import com.mygarage.scannersync.app.AndroidSql
import com.mygarage.scannersync.app.Folders
import com.mygarage.scannersync.app.Graph
import com.mygarage.scannersync.app.Modes
import com.mygarage.scannersync.data.SyncMode
import com.mygarage.scannersync.engine.Engine
import com.mygarage.scannersync.engine.ImportMode
import com.mygarage.scannersync.engine.workDirOf
import com.mygarage.scannersync.launch.LaunchReader
import com.mygarage.scannersync.launch.Snapshot
import com.mygarage.scannersync.launch.SnapshotTaker
import com.mygarage.scannersync.net.ServerClient
import com.mygarage.scannersync.app.AndroidOpener
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** What the folder check found — counts and the newest session, read from a verified copy. */
data class FolderCheck(val ok: Boolean, val lines: List<String>, val latest: String?)

suspend fun checkFolder(g: Graph): FolderCheck = withContext(Dispatchers.IO) {
    val p = g.settings.now()
    val dir = Folders.source(g.ctx, p.treeUri, p.directPath) ?: return@withContext FolderCheck(false, listOf("no access to the folder"), null)
    val lines = mutableListOf<String>()
    val taker = SnapshotTaker(dir, workDirOf(g.ctx.noBackupFilesDir))
    try {
        val h = taker.take(Engine.HISTORY) { AndroidOpener.quickCheck(it) }
        if (h !is Snapshot.Ok) return@withContext FolderCheck(false, listOf("history.db: ${h.javaClass.simpleName} ${(h as? Snapshot.Busy)?.reason ?: (h as? Snapshot.Bad)?.reason ?: ""}"), null)
        lines += "history.db: SQLite ✓ (${h.fingerprint.size / 1024} KB)"
        val v = taker.take(Engine.VIN) { AndroidOpener.quickCheck(it) }
        lines += if (v is Snapshot.Ok) "vin_info.db: SQLite ✓" else "vin_info.db: —"
        AndroidSql(h.file).use { hs ->
            val vs = (v as? Snapshot.Ok)?.let { AndroidSql(it.file) }
            try {
                val r = LaunchReader(hs, vs)
                val schema = r.checkHistory()
                if (!schema.ok) return@withContext FolderCheck(false, lines + schema.problems, null)
                val c = r.counts()
                lines += "sessions ${c.sessions} · systems ${c.systems} · DTC ${c.dtcs} (${c.unknownSystemDtcs} unknown system)"
                if (vs != null) lines += "VIN_INFO ${r.vinInfoCount()}" + (r.checkVinInfo().problems.takeIf { it.isNotEmpty() }?.joinToString(prefix = " · ") ?: "")
                val last = hs.query("SELECT VID, Make, VIN, TimeStamp FROM Vehicle ORDER BY VID DESC LIMIT 1") {
                    "#${it.long(0)} ${it.str(1).orEmpty()} ${it.str(2).orEmpty()} · ${it.str(3).orEmpty()}"
                }.firstOrNull()
                FolderCheck(true, lines, last)
            } finally { vs?.close() }
        }
    } catch (e: Exception) {
        FolderCheck(false, lines + (e.message ?: "error"), null)
    } finally {
        taker.clean()
    }
}

@Composable
fun SetupScreen(g: Graph, act: MainActivity, onDone: () -> Unit) {
    var step by remember { mutableIntStateOf(1) }
    val scope = rememberCoroutineScope()
    var url by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var pairMsg by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var folderMsg by remember { mutableStateOf("") }
    var check by remember { mutableStateOf<FolderCheck?>(null) }
    var import by remember { mutableStateOf(ImportMode.NEW_ONLY) }
    var range by remember { mutableStateOf<Pair<Long?, Long?>>(null to null) }
    var mode by remember { mutableStateOf(SyncMode.REALTIME) }
    var finishMsg by remember { mutableStateOf("") }

    Scaffold { pad ->
        Column(
            Modifier.fillMaxSize().padding(pad).verticalScroll(rememberScrollState()).padding(24.dp).widthIn(max = 720.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Text(stringResource(R.string.step_of, step, 7), color = MaterialTheme.colorScheme.secondary)
            LinearProgressIndicator(progress = { step / 7f }, modifier = Modifier.fillMaxWidth())
            when (step) {
                1 -> {
                    Text(stringResource(R.string.welcome_title), fontWeight = FontWeight.Bold, fontSize = 24.sp)
                    Text(stringResource(R.string.welcome_text))
                    Button({ step = 2 }) { Text(stringResource(R.string.next)) }
                }
                2 -> {
                    Text(stringResource(R.string.connect_title), fontWeight = FontWeight.Bold, fontSize = 22.sp)
                    Text(stringResource(R.string.connect_text))
                    OutlinedTextField(url, { url = it }, label = { Text(stringResource(R.string.server_address)) }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri))
                    OutlinedTextField(code, { code = it.filter(Char::isDigit).take(6) }, label = { Text(stringResource(R.string.pair_code)) }, singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword))
                    if (pairMsg.isNotBlank()) Text(pairMsg, color = MaterialTheme.colorScheme.error)
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Button(enabled = !busy && code.length == 6 && url.isNotBlank(), onClick = {
                            busy = true; pairMsg = ""
                            scope.launch {
                                val r = pairNow(g, url, code)
                                busy = false
                                if (r == null) step = 3 else pairMsg = r
                            }
                        }) { Text(if (busy) stringResource(R.string.working) else stringResource(R.string.connect)) }
                        OutlinedButton({ step = 3 }) { Text(stringResource(R.string.skip_local)) }
                    }
                }
                3 -> {
                    Text(stringResource(R.string.folder_title), fontWeight = FontWeight.Bold, fontSize = 22.sp)
                    Text(stringResource(R.string.folder_text))
                    Text("/storage/emulated/0/CNLAUNCH/X431Pro/DIAGNOSTIC/historydata/", fontWeight = FontWeight.Medium)
                    if (folderMsg.isNotBlank()) Text(folderMsg)
                    Button({
                        act.pickFolder { uri ->
                            if (uri == null) folderMsg = act.getString(R.string.folder_none)
                            else scope.launch {
                                g.settings.set { it.folder(uri.toString(), "") }
                                check = checkFolder(g); step = 4
                            }
                        }
                    }) { Text(stringResource(R.string.pick_folder)) }
                    OutlinedButton({
                        act.askStoragePermission { yes ->
                            if (!yes) folderMsg = act.getString(R.string.permission_refused)
                            else scope.launch {
                                g.settings.set { it.folder("", Folders.DEFAULT.path) }
                                check = checkFolder(g); step = 4
                            }
                        }
                    }) { Text(stringResource(R.string.use_path)) }
                    OutlinedButton({
                        act.pickDbFiles { uris ->
                            scope.launch {
                                val dir = withContext(Dispatchers.IO) { act.importFiles(uris) }
                                if (dir == null) folderMsg = act.getString(R.string.files_none)
                                else { g.settings.set { it.folder("", dir.path) }; check = checkFolder(g); step = 4 }
                            }
                        }
                    }) { Text(stringResource(R.string.pick_files)) }
                }
                4 -> {
                    Text(stringResource(R.string.check_title), fontWeight = FontWeight.Bold, fontSize = 22.sp)
                    val c = check
                    if (c == null) Text(stringResource(R.string.working))
                    else {
                        StatusLine(if (c.ok) Tone.ok else Tone.bad, if (c.ok) stringResource(R.string.db_detected) else stringResource(R.string.db_not_found))
                        c.lines.forEach { Text(it) }
                        c.latest?.let { Field(stringResource(R.string.latest_diag), it) }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Button(enabled = c?.ok == true, onClick = { step = 5 }) { Text(stringResource(R.string.next)) }
                        OutlinedButton({ check = null; scope.launch { check = checkFolder(g) } }) { Text(stringResource(R.string.check_again)) }
                        TextButton({ step = 3 }) { Text(stringResource(R.string.back)) }
                    }
                }
                5 -> {
                    Text(stringResource(R.string.import_title), fontWeight = FontWeight.Bold, fontSize = 22.sp)
                    ImportChoices(import, { import = it }, allowNewOnly = true, range = range, onRange = { range = it })
                    Button({ scope.launch { g.settings.set { it.import(import, range.first, range.second) } }; step = 6 }) { Text(stringResource(R.string.next)) }
                }
                6 -> {
                    Text(stringResource(R.string.mode_title), fontWeight = FontWeight.Bold, fontSize = 22.sp)
                    ModeChoices(mode) { mode = it }
                    if (!act.ignoringBattery()) {
                        Text(stringResource(R.string.battery_text), color = MaterialTheme.colorScheme.secondary)
                        OutlinedButton({ act.askBattery() }) { Text(stringResource(R.string.battery_button)) }
                    }
                    Button({ scope.launch { g.settings.set { it.mode(mode) } }; step = 7 }) { Text(stringResource(R.string.next)) }
                }
                7 -> {
                    Text(stringResource(R.string.finish_title), fontWeight = FontWeight.Bold, fontSize = 22.sp)
                    if (finishMsg.isNotBlank()) Text(finishMsg)
                    Button(enabled = !busy, onClick = {
                        busy = true
                        scope.launch {
                            g.cycle(force = true)
                            val live = g.live.value
                            val p = g.settings.now()
                            finishMsg = buildString {
                                append(if (live.historyOk == true) "✓ LAUNCH\n" else "✗ LAUNCH\n")
                                append(
                                    when {
                                        p.serverUrl.isBlank() -> act.getString(R.string.local_mode)
                                        live.serverOk == true -> "✓ " + act.getString(R.string.connected)
                                        else -> "✗ " + act.getString(R.string.not_connected, live.serverError)
                                    },
                                )
                            }
                            g.settings.set { it.setupDone(true) }
                            Modes.apply(act, p.mode)
                            busy = false
                        }
                    }) { Text(if (busy) stringResource(R.string.working) else stringResource(R.string.test_and_finish)) }
                    if (finishMsg.isNotBlank()) Button(onDone) { Text(stringResource(R.string.done)) }
                }
            }
        }
    }
}

/** Pairs with the garage's server by its one-time code; null — paired, else what went wrong. */
suspend fun pairNow(g: Graph, url: String, code: String): String? {
    val clean = ServerClient.cleanUrl(url, com.mygarage.scannersync.BuildConfig.DEBUG) ?: return g.ctx.getString(R.string.https_only)
    return try {
        val p = g.client.pair(clean, code, g.scannerName(), g.settings.installId())
        g.tokens.save(p.token)
        g.settings.set { it.server(clean, p.deviceId, g.scannerName()) }
        g.log("info", "paired with the garage's server")
        null
    } catch (e: Exception) {
        e.message ?: "error"
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ImportChoices(mode: ImportMode, onMode: (ImportMode) -> Unit, allowNewOnly: Boolean, range: Pair<Long?, Long?>, onRange: (Pair<Long?, Long?>) -> Unit) {
    var picking by remember { mutableStateOf(false) }
    val names = mapOf(
        ImportMode.NEW_ONLY to R.string.import_new, ImportMode.TODAY to R.string.import_today, ImportMode.DAYS_7 to R.string.import_7,
        ImportMode.DAYS_30 to R.string.import_30, ImportMode.RANGE to R.string.import_range, ImportMode.ALL to R.string.import_all,
    )
    Column {
        for ((m, label) in names) {
            if (m == ImportMode.NEW_ONLY && !allowNewOnly) continue
            Row(
                Modifier.fillMaxWidth().selectable(mode == m, onClick = { onMode(m); if (m == ImportMode.RANGE) picking = true }).padding(vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                RadioButton(mode == m, null)
                Text(stringResource(label), modifier = Modifier.padding(start = 8.dp))
            }
        }
        if (mode == ImportMode.RANGE && range.first != null) {
            Text(java.text.DateFormat.getDateInstance().let { f -> "${f.format(java.util.Date(range.first!!))} — ${range.second?.let { f.format(java.util.Date(it - 1)) } ?: "…"}" })
        }
    }
    if (picking) {
        val state = rememberDateRangePickerState()
        DatePickerDialog(
            onDismissRequest = { picking = false },
            confirmButton = {
                TextButton({
                    // the picker gives UTC midnights; the end day is taken whole
                    onRange(state.selectedStartDateMillis to state.selectedEndDateMillis?.plus(86_400_000L))
                    picking = false
                }) { Text("OK") }
            },
        ) { DateRangePicker(state, modifier = Modifier.weight(1f)) }
    }
}

@Composable
fun ModeChoices(mode: SyncMode, onMode: (SyncMode) -> Unit) {
    val items = listOf(
        SyncMode.REALTIME to (R.string.mode_realtime to R.string.mode_realtime_text),
        SyncMode.ECO to (R.string.mode_eco to R.string.mode_eco_text),
        SyncMode.MANUAL to (R.string.mode_manual to R.string.mode_manual_text),
    )
    Column {
        for ((m, t) in items) {
            Row(Modifier.fillMaxWidth().selectable(mode == m, onClick = { onMode(m) }).padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                RadioButton(mode == m, null)
                Column(Modifier.padding(start = 8.dp)) {
                    Text(stringResource(t.first), fontWeight = FontWeight.Medium)
                    Text(stringResource(t.second), color = MaterialTheme.colorScheme.secondary, fontSize = 13.sp)
                }
            }
        }
    }
}
