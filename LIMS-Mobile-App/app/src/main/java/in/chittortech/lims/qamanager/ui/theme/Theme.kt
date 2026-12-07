package `in`.chittortech.lims.qamanager.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val LightColorScheme = lightColorScheme(
    primary = CtColors.NavyDeep,
    onPrimary = Color.White,
    primaryContainer = CtColors.InfoBg,
    onPrimaryContainer = CtColors.NavyDeep,
    secondary = CtColors.TealPrimary,
    onSecondary = Color.White,
    secondaryContainer = CtColors.LightNavActive,
    onSecondaryContainer = CtColors.NavyDeep,
    background = CtColors.LightPageBg,
    onBackground = CtColors.LightTextPrimary,
    surface = CtColors.LightSurface,
    onSurface = CtColors.LightTextPrimary,
    surfaceVariant = CtColors.LightSurfaceAlt,
    onSurfaceVariant = CtColors.LightTextSecondary,
    outline = CtColors.LightBorder,
    outlineVariant = CtColors.LightBorderStrong,
    error = CtColors.ErrorText,
    onError = Color.White,
)

private val DarkColorScheme = darkColorScheme(
    primary = CtColors.DarkActionBlue,
    onPrimary = CtColors.DarkPageBg,
    primaryContainer = CtColors.DarkNavActive,
    onPrimaryContainer = CtColors.DarkTextPrimary,
    secondary = CtColors.TealPrimary,
    onSecondary = Color.White,
    secondaryContainer = CtColors.DarkNavActive,
    onSecondaryContainer = CtColors.DarkTextPrimary,
    background = CtColors.DarkPageBg,
    onBackground = CtColors.DarkTextPrimary,
    surface = CtColors.DarkSurface,
    onSurface = CtColors.DarkTextPrimary,
    surfaceVariant = CtColors.DarkSurfaceAlt,
    onSurfaceVariant = CtColors.DarkTextSecondary,
    outline = CtColors.DarkBorder,
    outlineVariant = CtColors.DarkBorderStrong,
    error = CtColors.ErrorText,
    onError = Color.White,
)

@Composable
fun ChittorTechTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    val colorScheme = if (darkTheme) DarkColorScheme else LightColorScheme
    MaterialTheme(
        colorScheme = colorScheme,
        typography = CtTypography,
        shapes = CtShapes,
        content = content,
    )
}
