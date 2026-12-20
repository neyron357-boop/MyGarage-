package com.mygarage.scannersync.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

// MyGarage's calm look (docs/design/DESIGN.md): graphite accent, system greys, colour only where it means something.
private val Light = lightColorScheme(
    primary = Color(0xFF2C2C2E), onPrimary = Color.White,
    secondary = Color(0xFF636366), background = Color(0xFFF2F2F7), surface = Color.White,
    surfaceVariant = Color(0xFFE5E5EA), onSurfaceVariant = Color(0xFF3C3C43), error = Color(0xFFD70015),
)
private val Dark = darkColorScheme(
    primary = Color(0xFFE5E5EA), onPrimary = Color(0xFF1C1C1E),
    secondary = Color(0xFFAEAEB2), background = Color(0xFF000000), surface = Color(0xFF1C1C1E),
    surfaceVariant = Color(0xFF2C2C2E), onSurfaceVariant = Color(0xFFEBEBF5), error = Color(0xFFFF453A),
)

object Tone {
    val ok = Color(0xFF34C759)
    val warn = Color(0xFFFF9500)
    val bad = Color(0xFFFF3B30)
    val info = Color(0xFF0A84FF)
    val idle = Color(0xFF8E8E93)
}

@Composable
fun AppTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = if (isSystemInDarkTheme()) Dark else Light, content = content)
}
