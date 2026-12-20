package com.mygarage.scannersync.ui

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings as SysSettings
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import com.mygarage.scannersync.app.Graph
import com.mygarage.scannersync.app.Modes
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import java.io.File
import java.util.Locale

sealed interface Screen {
    data object Home : Screen
    data object Setup : Screen
    data class List(val filter: String = "") : Screen
    data class Detail(val key: String) : Screen
    data class Compare(val before: String, val after: String) : Screen
    data object Logs : Screen
    data object Settings : Screen
}

class MainActivity : ComponentActivity() {
    private val g by lazy { Graph.of(this) }
    private var stack by mutableStateOf(listOf<Screen>(Screen.Home))
    var folderPicked: ((Uri?) -> Unit)? = null
    var filesPicked: ((List<Uri>) -> Unit)? = null
    var permissionAnswer: ((Boolean) -> Unit)? = null

    private val pickTree = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
        if (uri != null) contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        folderPicked?.invoke(uri)
    }
    private val pickFiles = registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { filesPicked?.invoke(it) }
    private val askStorage = registerForActivityResult(ActivityResultContracts.RequestPermission()) { permissionAnswer?.invoke(it) }
    private val askNotes = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

    override fun attachBaseContext(base: Context) {
        val lang = base.getSharedPreferences("ui", Context.MODE_PRIVATE).getString("lang", "") ?: ""
        if (lang.isBlank()) return super.attachBaseContext(base)
        val conf = Configuration(base.resources.configuration).apply { setLocale(Locale(lang)) }
        super.attachBaseContext(base.createConfigurationContext(conf))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val setupDone = runBlocking { g.settings.now().setupDone }
        if (!setupDone) stack = listOf(Screen.Setup)
        else g.scope.launch { Modes.apply(this@MainActivity, g.settings.now().mode) }
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            askNotes.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        setContent {
            AppTheme {
                val top = stack.last()
                BackHandler(stack.size > 1) { stack = stack.dropLast(1) }
                when (top) {
                    Screen.Home -> HomeScreen(g, ::go)
                    Screen.Setup -> SetupScreen(g, this, onDone = { stack = listOf(Screen.Home) })
                    is Screen.List -> DiagnosticsScreen(g, top.filter, ::go, ::back)
                    is Screen.Detail -> DetailScreen(g, top.key, ::go, ::back)
                    is Screen.Compare -> CompareScreen(g, top.before, top.after, ::back)
                    Screen.Logs -> LogsScreen(g, ::back)
                    Screen.Settings -> SettingsScreen(g, this, ::go, ::back)
                }
            }
        }
    }

    fun go(s: Screen) { stack = if (s == Screen.Home) listOf(Screen.Home) else stack + s }
    fun back() { if (stack.size > 1) stack = stack.dropLast(1) }

    fun pickFolder(done: (Uri?) -> Unit) {
        folderPicked = done
        val start = Uri.parse("content://com.android.externalstorage.documents/document/primary%3ACNLAUNCH%2FX431Pro%2FDIAGNOSTIC%2Fhistorydata")
        pickTree.launch(start)
    }

    fun pickDbFiles(done: (List<Uri>) -> Unit) {
        filesPicked = done
        pickFiles.launch(arrayOf("*/*"))
    }

    fun askStoragePermission(done: (Boolean) -> Unit) {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED) return done(true)
        permissionAnswer = done
        askStorage.launch(Manifest.permission.READ_EXTERNAL_STORAGE)
    }

    /** Copies hand-picked database files into the app's own folder (testing and reserve import); never writes back. */
    fun importFiles(uris: List<Uri>): File? {
        val dir = File(filesDir, "imported").apply { mkdirs() }
        var history = false
        for (u in uris) {
            val name = queryName(u) ?: continue
            val target = when {
                name.startsWith("history") && name.endsWith(".db") -> "history.db"
                name.startsWith("vin_info") && name.endsWith(".db") -> "vin_info.db"
                else -> null
            } ?: continue
            contentResolver.openInputStream(u)?.use { input -> File(dir, target).outputStream().use { input.copyTo(it) } }
            if (target == "history.db") history = true
        }
        return if (history || File(dir, "history.db").exists()) dir else null
    }

    private fun queryName(u: Uri): String? = contentResolver.query(u, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
        if (it.moveToFirst()) it.getString(0) else null
    }

    fun ignoringBattery(): Boolean = getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(packageName)

    /** Android's own "don't optimise battery" question for this app (the user answers it). */
    fun askBattery() {
        try {
            startActivity(Intent(SysSettings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName")))
        } catch (_: Exception) {
            startActivity(Intent(SysSettings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
        }
    }

    fun setLanguage(lang: String) {
        getSharedPreferences("ui", Context.MODE_PRIVATE).edit().putString("lang", lang).apply()
        recreate()
    }

    fun share(file: File, type: String) {
        val uri = androidx.core.content.FileProvider.getUriForFile(this, "$packageName.files", file)
        startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), null))
    }

    fun shareText(text: String) {
        startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null))
    }
}
