package fr.ewenbarot.takeanote.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val Coral = Color(0xFFE5553A)
val Accent = Color(0xFFC73E25)
val Ink = Color(0xFF1C1B22)

private val Light = lightColorScheme(
    primary = Accent,
    onPrimary = Color.White,
    primaryContainer = Color(0xFFFCE6E0),
    onPrimaryContainer = Color(0xFFA8331D),
    secondary = Ink,
    background = Color(0xFFF7F5F2),
    onBackground = Ink,
    surface = Color.White,
    onSurface = Ink,
    surfaceVariant = Color(0xFFF1EFEB),
    onSurfaceVariant = Color(0xFF5C5D63),
    outline = Color(0xFFE6E4DE),
)

private val Dark = darkColorScheme(
    primary = Accent,
    onPrimary = Color.White,
    primaryContainer = Color(0xFF43271F),
    onPrimaryContainer = Color(0xFFFF9A83),
    secondary = Color(0xFFF2F0ED),
    background = Color(0xFF16151B),
    onBackground = Color(0xFFF2F0ED),
    surface = Color(0xFF211F27),
    onSurface = Color(0xFFF2F0ED),
    surfaceVariant = Color(0xFF2A2831),
    onSurfaceVariant = Color(0xFFB3B1B9),
    outline = Color(0xFF3A3742),
)

/** Couleurs de note (mêmes noms que le web). */
fun noteColor(name: String?, dark: Boolean): Color? = when (name) {
    "coral" -> if (dark) Color(0xFF4A2A24) else Color(0xFFFDE4DC)
    "yellow" -> if (dark) Color(0xFF45401F) else Color(0xFFFBF0C9)
    "green" -> if (dark) Color(0xFF23402C) else Color(0xFFDFF1E2)
    "teal" -> if (dark) Color(0xFF1F3D3A) else Color(0xFFD9EFEC)
    "blue" -> if (dark) Color(0xFF22324D) else Color(0xFFDFE9FB)
    "purple" -> if (dark) Color(0xFF342B4C) else Color(0xFFEBE4FB)
    "pink" -> if (dark) Color(0xFF46283A) else Color(0xFFFBE3EE)
    "gray" -> if (dark) Color(0xFF33313A) else Color(0xFFECEAE6)
    else -> null
}

/** Thème clair / sombre / automatique (réglage du compte, comme sur le web). */
@Composable
fun isDark(theme: String): Boolean = when (theme) {
    "light" -> false
    "dark" -> true
    else -> isSystemInDarkTheme()
}

@Composable
fun TakeANoteTheme(theme: String = "auto", content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = if (isDark(theme)) Dark else Light, content = content)
}
