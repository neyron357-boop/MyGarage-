package com.mygarage.scannersync.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.mygarage.scannersync.R
import com.mygarage.scannersync.app.Graph
import com.mygarage.scannersync.app.Modes
import com.mygarage.scannersync.data.SyncMode
import kotlinx.coroutines.launch
import java.text.DateFormat
import java.util.Date

@Composable
fun LogsScreen(g: Graph, back: () -> Unit) {
    val rows by g.db.log().recent().collectAsState(initial = emptyList())
    Scaffold(topBar = { Bar(stringResource(R.string.view_logs), back) }) { pad ->
        LazyColumn(Modifier.fillMaxSize().padding(pad).padding(horizontal = 16.dp)) {
            items(rows, key = { it.id }) { r ->
                Row(Modifier.padding(vertical = 6.dp)) {
                    Text(DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.MEDIUM).format(Date(r.at)), fontSize = 12.sp, color = MaterialTheme.colorScheme.secondary, modifier = Modifier.padding(end = 10.dp))
                    Text(r.text, fontSize = 13.sp, fontFamily = FontFamily.Monospace, color = if (r.level == "error") Tone.bad else MaterialTheme.colorScheme.onSurface)
                }
            }
        }
    }
}

@Composable
fun SettingsScreen(g: Graph, act: MainActivity, go: (Screen) -> Unit, back: () -> Unit) {
    val p by g.settings.flow.collectAsState(initial = null)
    val scope = rememberCoroutineScope()
    var url by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var msg by remember { mutableStateOf("") }
    val prefs = p ?: return
    Scaffold(topBar = { Bar(stringResource(R.string.settings), back) }) { pad ->
        Column(Modifier.padding(pad).verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Group(stringResource(R.string.server)) {
                Field(stringResource(R.string.server_address), prefs.serverUrl.ifBlank { stringResource(R.string.local_mode) })
                Field(stringResource(R.string.paired_as), prefs.pairedAs)
                OutlinedTextField(url, { url = it }, label = { Text(stringResource(R.string.server_address)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(code, { code = it.filter(Char::isDigit).take(6) }, label = { Text(stringResource(R.string.pair_code)) }, singleLine = true)
                if (msg.isNotBlank()) Text(msg)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(enabled = code.length == 6 && url.isNotBlank(), onClick = {
                        scope.launch { msg = pairNow(g, url, code) ?: act.getString(R.string.connected); g.cycle() }
                    }) { Text(stringResource(R.string.connect)) }
                    if (prefs.serverUrl.isNotBlank()) OutlinedButton({
                        scope.launch { g.tokens.clear(); g.settings.set { it.unpair() }; msg = act.getString(R.string.local_mode) }
                    }) { Text(stringResource(R.string.disconnect)) }
                }
            }
            Group(stringResource(R.string.folder_title)) {
                Field(stringResource(R.string.folder), prefs.treeUri.ifBlank { prefs.directPath }.ifBlank { "—" })
                Button({ go(Screen.Setup) }) { Text(stringResource(R.string.change_folder)) }
            }
            Group(stringResource(R.string.mode_title)) {
                ModeChoices(prefs.mode) { m -> scope.launch { g.settings.set { it.mode(m) }; Modes.apply(act, m) } }
                if (!act.ignoringBattery()) OutlinedButton({ act.askBattery() }) { Text(stringResource(R.string.battery_button)) }
                Text(stringResource(R.string.battery_help), color = MaterialTheme.colorScheme.secondary, fontSize = 13.sp)
            }
            Group(stringResource(R.string.mileage_unit)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("UNKNOWN" to R.string.unit_unknown, "KM" to R.string.unit_km, "MI" to R.string.unit_mi).forEach { (k, l) ->
                        FilterChip(prefs.mileageUnit == k, { scope.launch { g.settings.set { it.unit(k) } } }, label = { Text(stringResource(l)) })
                    }
                }
            }
            Group(stringResource(R.string.language)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(false, { act.setLanguage("en") }, label = { Text("English") })
                    FilterChip(false, { act.setLanguage("ru") }, label = { Text("Русский") })
                }
            }
            Text("MyGarage Scanner Sync 1.0.0", color = MaterialTheme.colorScheme.secondary, fontSize = 12.sp)
        }
    }
}

@Suppress("unused")
private val modes = SyncMode.entries
