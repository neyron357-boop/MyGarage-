package com.mygarage.scannersync.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.mygarage.scannersync.R
import com.mygarage.scannersync.app.Graph
import com.mygarage.scannersync.data.SessionEntity
import com.mygarage.scannersync.data.SessionLine
import com.mygarage.scannersync.engine.SyncState
import com.mygarage.scannersync.launch.DtcRow
import com.mygarage.scannersync.launch.Session
import com.mygarage.scannersync.launch.compareSessions
import com.mygarage.scannersync.launch.normalizeMileage
import com.mygarage.scannersync.launch.normalizeVin
import com.mygarage.scannersync.launch.normalizeYear
import com.mygarage.scannersync.launch.sessionFromJson
import com.mygarage.scannersync.launch.MileageUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Bar(title: String, back: () -> Unit) {
    TopAppBar(title = { Text(title, fontWeight = FontWeight.Bold) }, navigationIcon = {
        IconButton(back) { Icon(Icons.AutoMirrored.Filled.ArrowBack, stringResource(R.string.back)) }
    })
}

fun stateColor(s: SyncState) = when (s) {
    SyncState.SYNCED -> Tone.ok
    SyncState.PENDING -> Tone.warn
    SyncState.FAILED -> Tone.bad
    SyncState.LOCAL -> Tone.idle
}

@Composable
fun stateName(s: SyncState) = stringResource(
    when (s) { SyncState.SYNCED -> R.string.synced; SyncState.PENDING -> R.string.pending; SyncState.FAILED -> R.string.failed; SyncState.LOCAL -> R.string.local_only },
)

@Composable
fun DiagnosticsScreen(g: Graph, filter: String, go: (Screen) -> Unit, back: () -> Unit) {
    var q by remember { mutableStateOf("") }
    var state by remember { mutableStateOf(if (filter == "queue") "PENDING" else "") }
    val lines by g.db.sessions().lines(q.trim().uppercase(), state, 500).collectAsState(initial = emptyList())
    val wide = LocalConfiguration.current.screenWidthDp >= 840
    var selected by remember { mutableStateOf<String?>(null) }
    Scaffold(topBar = { Bar(stringResource(if (filter == "queue") R.string.queue else R.string.diagnostics), back) }) { pad ->
        Row(Modifier.fillMaxSize().padding(pad)) {
            Column(Modifier.weight(1f).padding(horizontal = 16.dp)) {
                OutlinedTextField(q, { q = it }, singleLine = true, modifier = Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.search_hint)) })
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(vertical = 8.dp)) {
                    listOf("" to R.string.all, "PENDING" to R.string.pending, "FAILED" to R.string.failed, "SYNCED" to R.string.synced, "LOCAL" to R.string.local_only).forEach { (k, l) ->
                        FilterChip(state == k, { state = k }, label = { Text(stringResource(l)) })
                    }
                }
                if (filter == "queue" || state == "FAILED") OutlinedButton({
                    g.scope.launch {
                        val dao = g.db.sessions()
                        dao.all().filter { it.state == SyncState.FAILED || (it.state == SyncState.PENDING && it.nextTryAt > 0) }
                            .forEach { dao.upsert(listOf(it.copy(state = SyncState.PENDING, nextTryAt = 0, attempts = 0))) }
                        g.cycle()
                    }
                }) { Text(stringResource(R.string.retry_all)) }
                LazyColumn(Modifier.fillMaxSize()) {
                    items(lines, key = { it.key }) { s ->
                        LineRow(s) { if (wide) selected = s.key else go(Screen.Detail(s.key)) }
                        HorizontalDivider()
                    }
                }
            }
            if (wide) Column(Modifier.weight(1.2f)) {
                selected?.let { DetailBody(g, it, go) } ?: Text(stringResource(R.string.pick_one), Modifier.padding(24.dp), color = MaterialTheme.colorScheme.secondary)
            }
        }
    }
}

@Composable
fun LineRow(s: SessionLine, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Dot(stateColor(s.state))
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(listOfNotNull(s.make, s.model, s.year).joinToString(" ").ifBlank { "—" }.uppercase(), fontWeight = FontWeight.SemiBold)
            Text("${s.vin ?: stringResource(R.string.no_vin)} · ${s.startedRaw.orEmpty()}", color = MaterialTheme.colorScheme.secondary, fontSize = 13.sp)
            if (s.lastError != null && s.state != SyncState.SYNCED) Text(s.lastError, color = Tone.bad, fontSize = 12.sp)
        }
        Column(horizontalAlignment = Alignment.End) {
            Text("DTC ${s.dtcs}", fontWeight = FontWeight.Medium, color = if (s.dtcs > 0) Tone.bad else Tone.ok)
            Text("#${s.vid}", color = MaterialTheme.colorScheme.secondary, fontSize = 12.sp)
        }
    }
}

@Composable
fun DetailScreen(g: Graph, key: String, go: (Screen) -> Unit, back: () -> Unit) {
    Scaffold(topBar = { Bar(stringResource(R.string.diagnostic), back) }) { pad -> Column(Modifier.padding(pad)) { DetailBody(g, key, go) } }
}

@Composable
fun DetailBody(g: Graph, key: String, go: (Screen) -> Unit) {
    val row by g.db.sessions().watch(key).collectAsState(initial = null)
    var previous by remember(key) { mutableStateOf<List<SessionEntity>>(emptyList()) }
    val clip = LocalClipboardManager.current
    val act = LocalContext.current as MainActivity
    val prefs by g.settings.flow.collectAsState(initial = null)
    val r = row ?: return
    val s = remember(r.hash) { sessionFromJson(JSONObject(r.payload)) }
    LaunchedEffect(r.vin, key) { previous = r.vin?.let { g.db.sessions().sameCar(it, key) }.orEmpty() }
    val v = s.vehicle
    val info = s.vinInfo
    val vin = normalizeVin(v.vin)
    val year = normalizeYear(v.year ?: info?.year)
    val mileage = normalizeMileage(v.mileage, runCatching { MileageUnit.valueOf(prefs?.mileageUnit ?: "UNKNOWN") }.getOrDefault(MileageUnit.UNKNOWN))
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Group {
            Text(listOfNotNull(v.make ?: info?.carBrand, info?.model ?: v.model, year.raw).joinToString(" ").uppercase(), fontWeight = FontWeight.Bold, fontSize = 20.sp)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("VIN ", color = MaterialTheme.colorScheme.secondary)
                Text(vin.vin ?: (v.vin?.ifBlank { null } ?: stringResource(R.string.no_vin)), fontFamily = FontFamily.Monospace, modifier = Modifier.weight(1f))
                if (vin.vin != null) OutlinedButton({ clip.setText(AnnotatedString(vin.vin)) }) { Text(stringResource(R.string.copy)) }
            }
            if (vin.vin == null && !v.vin.isNullOrBlank()) Text(stringResource(R.string.vin_doubtful, vin.problem.orEmpty()), color = Tone.warn, fontSize = 13.sp)
            Field(stringResource(R.string.make), v.make ?: info?.carBrand)
            Field(stringResource(R.string.model), info?.model ?: v.model)
            Field(stringResource(R.string.year), year.raw)
            Field(stringResource(R.string.engine), v.engine ?: info?.engine)
            Field(stringResource(R.string.displacement), info?.displacement)
            Field(stringResource(R.string.cylinders), info?.cylinders)
            Field(stringResource(R.string.mileage), mileage.raw?.let { m -> m + if (mileage.unit != MileageUnit.UNKNOWN) " ${mileage.unit}" else "" })
            mileage.suspicious?.takeIf { mileage.raw != null }?.let { Text(stringResource(R.string.mileage_suspicious, it), color = Tone.warn, fontSize = 13.sp) }
            Field(stringResource(R.string.date), v.timeStamp)
            Field(stringResource(R.string.plate), v.licenseNumber ?: info?.plate)
            Field(stringResource(R.string.systems), s.systems.size.toString())
            Field("DTC", s.dtcs.size.toString())
            Field(stringResource(R.string.sync_state), stateName(r.state))
            v.path?.let { Text(it, color = MaterialTheme.colorScheme.secondary, fontSize = 12.sp) }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton({ clip.setText(AnnotatedString(dtcText(s))) }) { Text(stringResource(R.string.copy_dtc)) }
            OutlinedButton({
                g.scope.launch {
                    val f = withContext(Dispatchers.IO) { File(act.cacheDir, "share").apply { mkdirs() }.let { File(it, "diagnostic-${v.vid}.json") }.apply { writeText(JSONObject(r.payload).toString(2)) } }
                    act.share(f, "application/json")
                }
            }) { Text(stringResource(R.string.export_json)) }
            pairFor(r, previous)?.let { (b, a) -> Button({ go(Screen.Compare(b, a)) }) { Text(stringResource(R.string.compare)) } }
        }
        Group(stringResource(R.string.units_and_codes)) {
            val bySystem = s.dtcs.groupBy { it.systemId }
            for (u in s.systems) {
                val codes = bySystem[u.systemId].orEmpty()
                Text("${u.name ?: u.nameId ?: "#${u.systemId}"}  ·  ${codes.size}", fontWeight = FontWeight.SemiBold, color = if (codes.isEmpty()) Tone.ok else MaterialTheme.colorScheme.onSurface)
                codes.forEach { DtcLine(it) }
            }
            val unknown = s.dtcs.filter { !it.systemKnown }
            if (unknown.isNotEmpty()) {
                Text(stringResource(R.string.unknown_system), fontWeight = FontWeight.SemiBold, color = Tone.warn)
                unknown.forEach { DtcLine(it, showSystemId = true) }
            }
        }
        if (previous.isNotEmpty()) Group(stringResource(R.string.previous)) {
            previous.take(20).forEach { p ->
                Row(Modifier.fillMaxWidth().clickable { go(if ((p.startedAt ?: 0) <= (r.startedAt ?: 0)) Screen.Compare(p.key, key) else Screen.Compare(key, p.key)) }.padding(vertical = 4.dp)) {
                    Text(p.startedRaw.orEmpty(), Modifier.weight(1f))
                    Text("DTC ${p.dtcs} · ${stringResource(R.string.compare)}", color = Tone.info)
                }
            }
        }
    }
}

@Composable
fun DtcLine(d: DtcRow, showSystemId: Boolean = false) {
    Column(Modifier.padding(start = 12.dp)) {
        Row {
            Text(d.code.orEmpty(), fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, color = Tone.bad)
            Spacer(Modifier.width(10.dp))
            Text(d.description?.trim().orEmpty(), Modifier.weight(1f))
        }
        val status = d.status?.trim().orEmpty()
        Text(
            listOfNotNull(status.ifEmpty { null }?.replace("\n", " · "), if (showSystemId) "SystemID ${d.systemId}" else null).joinToString(" · ").ifEmpty { "—" },
            color = MaterialTheme.colorScheme.secondary, fontSize = 12.sp,
        )
    }
}

fun dtcText(s: Session): String = buildString {
    val v = s.vehicle
    appendLine(listOfNotNull(v.make ?: s.vinInfo?.carBrand, s.vinInfo?.model ?: v.model, v.year ?: s.vinInfo?.year).joinToString(" "))
    normalizeVin(v.vin).vin?.let { appendLine("VIN $it") }
    appendLine(v.timeStamp.orEmpty())
    val units = s.systems.associateBy { it.systemId }
    for (d in s.dtcs) appendLine("${d.code} — ${d.description?.trim().orEmpty()}${d.status?.trim()?.takeIf { it.isNotEmpty() && it != "0" }?.let { " ($it)" } ?: ""} [${units[d.systemId]?.name ?: "Unknown system"}]")
}

@Composable
fun CompareScreen(g: Graph, beforeKey: String, afterKey: String, back: () -> Unit) {
    var before by remember { mutableStateOf<SessionEntity?>(null) }
    var after by remember { mutableStateOf<SessionEntity?>(null) }
    var others by remember { mutableStateOf<List<SessionEntity>>(emptyList()) }
    var bKey by remember { mutableStateOf(beforeKey) }
    var aKey by remember { mutableStateOf(afterKey) }
    LaunchedEffect(bKey, aKey) {
        before = g.db.sessions().get(bKey); after = g.db.sessions().get(aKey)
        others = after?.vin?.let { g.db.sessions().sameCar(it, "") }.orEmpty()
    }
    Scaffold(topBar = { Bar(stringResource(R.string.compare), back) }) { pad ->
        val b = before; val a = after
        if (b == null || a == null) return@Scaffold
        val cmp = remember(b.hash, a.hash) { compareSessions(sessionFromJson(JSONObject(b.payload)), sessionFromJson(JSONObject(a.payload))) }
        Column(Modifier.padding(pad).verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Group {
                Field(stringResource(R.string.before), b.startedRaw)
                Field(stringResource(R.string.after), a.startedRaw)
                Text(stringResource(R.string.pick_before_after), color = MaterialTheme.colorScheme.secondary, fontSize = 13.sp)
                others.forEach { o ->
                    Row(Modifier.fillMaxWidth().padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text("${o.startedRaw} · DTC ${o.dtcs}", Modifier.weight(1f), fontSize = 13.sp)
                        FilterChip(o.key == bKey, { bKey = o.key }, label = { Text(stringResource(R.string.before)) })
                        Spacer(Modifier.width(6.dp))
                        FilterChip(o.key == aKey, { aKey = o.key }, label = { Text(stringResource(R.string.after)) })
                    }
                }
            }
            CmpGroup("🔴 " + stringResource(R.string.cmp_new), Tone.bad, cmp.new.map { it.code + " — " + it.description?.trim() })
            CmpGroup("🟠 " + stringResource(R.string.cmp_persistent), Tone.warn, cmp.persistent.map { it.second.code + " — " + it.second.description?.trim() })
            CmpGroup("🔵 " + stringResource(R.string.cmp_status), Tone.info, cmp.statusChanged.map { "${it.second.code}: ${it.first.status?.trim()} → ${it.second.status?.trim()}" })
            CmpGroup("🟢 " + stringResource(R.string.cmp_gone), Tone.ok, cmp.noLongerDetected.map { it.code + " — " + it.description?.trim() })
            CmpGroup("⚪ " + stringResource(R.string.cmp_not_tested), Tone.idle, cmp.notTested.map { it.code + " — " + it.description?.trim() } + cmp.unitsNotTested.map { "[${it.name}]" })
            Text(stringResource(R.string.cmp_note), color = MaterialTheme.colorScheme.secondary, fontSize = 12.sp)
        }
    }
}

@Composable
fun CmpGroup(title: String, color: Color, items: List<String>) {
    Group("$title · ${items.size}") {
        if (items.isEmpty()) Text("—", color = MaterialTheme.colorScheme.secondary)
        items.forEach { Text(it, color = color) }
    }
}

/** Before is always the earlier one: the nearest earlier diagnostic of the car, else this one before the next. */
fun pairFor(r: SessionEntity, others: List<SessionEntity>): Pair<String, String>? {
    val t = r.startedAt ?: 0
    others.filter { (it.startedAt ?: 0) <= t }.maxByOrNull { it.startedAt ?: 0 }?.let { return it.key to r.key }
    others.filter { (it.startedAt ?: 0) > t }.minByOrNull { it.startedAt ?: 0 }?.let { return r.key to it.key }
    return null
}
