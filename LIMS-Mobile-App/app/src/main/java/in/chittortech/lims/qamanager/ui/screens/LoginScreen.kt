package `in`.chittortech.lims.qamanager.ui.screens

import android.annotation.SuppressLint
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.draw.clip
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Email
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import `in`.chittortech.lims.qamanager.BuildConfig
import `in`.chittortech.lims.qamanager.R
import `in`.chittortech.lims.qamanager.ui.theme.CtColors
import `in`.chittortech.lims.qamanager.ui.theme.CtSpacing

private class TurnstileBridge(
    private val onToken: (String) -> Unit,
    private val onExpired: () -> Unit,
    private val onError: () -> Unit,
) {
    @JavascriptInterface
    fun postToken(token: String) = onToken(token)

    @JavascriptInterface
    fun postExpired() = onExpired()

    @JavascriptInterface
    fun postError() = onError()
}

private fun buildTurnstileHtml(siteKey: String): String {
    val safeKey = siteKey.replace("\"", "").replace("'", "")
    return """
        <!DOCTYPE html>
        <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
          <script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
          <style>
            html, body {
              margin: 0;
              padding: 0;
              background: #FFFFFF;
              display: flex;
              align-items: center;
              justify-content: center;
              min-height: 70px;
              overflow: hidden;
            }
          </style>
        </head>
        <body>
          <div class="cf-turnstile"
               data-sitekey="$safeKey"
               data-theme="light"
               data-callback="onSuccess"
               data-expired-callback="onExpired"
               data-error-callback="onError"></div>
          <script>
            function onSuccess(token) { if (window.CtTurnstile) window.CtTurnstile.postToken(token); }
            function onExpired() { if (window.CtTurnstile) window.CtTurnstile.postExpired(); }
            function onError() { if (window.CtTurnstile) window.CtTurnstile.postError(); }
          </script>
        </body>
        </html>
    """.trimIndent()
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun LoginScreen(
    turnstileSiteKey: String?,
    configError: String?,
    bannerMessage: String?,
    isBusy: Boolean,
    turnstileResetKey: Int,
    onRetryConfig: () -> Unit,
    onSignIn: (email: String, password: String, captchaToken: String) -> Unit,
) {
    val focusManager = LocalFocusManager.current
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var passwordVisible by remember { mutableStateOf(false) }
    var captchaToken by remember(turnstileResetKey) { mutableStateOf<String?>(null) }
    var turnstileStatus by remember(turnstileResetKey) { mutableStateOf<String?>(null) }
    var localWidgetNonce by remember(turnstileResetKey) { mutableIntStateOf(0) }

    val canSubmit = !isBusy && email.isNotBlank() && password.isNotBlank() && !captchaToken.isNullOrBlank()

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .systemBarsPadding()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = CtSpacing.md, vertical = CtSpacing.lg),
        verticalArrangement = Arrangement.spacedBy(CtSpacing.md),
    ) {
        // Authentic ChittorTech Industrial Brand Header
        Surface(
            modifier = Modifier.fillMaxWidth(),
            color = MaterialTheme.colorScheme.surface,
            shape = MaterialTheme.shapes.medium,
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(CtSpacing.md),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(CtSpacing.sm),
            ) {
                Image(
                    painter = painterResource(id = R.drawable.ct_lims_logo),
                    contentDescription = "ChittorTech LIMS Official Logo",
                    contentScale = ContentScale.Crop,
                    modifier = Modifier
                        .size(52.dp)
                        .clip(CircleShape),
                )
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        text = "ChittorTech LIMS",
                        fontSize = 18.sp,
                        fontWeight = FontWeight.ExtraBold,
                        color = MaterialTheme.colorScheme.onSurface,
                        letterSpacing = 0.2.sp,
                        maxLines = 1,
                    )
                    Text(
                        text = "Cement QA Laboratory",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                    )
                    Surface(
                        color = MaterialTheme.colorScheme.secondaryContainer,
                        shape = MaterialTheme.shapes.extraSmall,
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary.copy(alpha = 0.25f)),
                    ) {
                        Text(
                            text = "QA MANAGER",
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.onSecondaryContainer,
                            maxLines = 1,
                            softWrap = false,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
                        )
                    }
                }
            }
        }

        if (!bannerMessage.isNullOrBlank()) {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                color = CtColors.ErrorBg,
                shape = MaterialTheme.shapes.small,
                border = BorderStroke(1.dp, CtColors.ErrorText.copy(alpha = 0.4f)),
            ) {
                Row(
                    modifier = Modifier.padding(CtSpacing.sm),
                    horizontalArrangement = Arrangement.spacedBy(CtSpacing.xs),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(
                        imageVector = Icons.Outlined.WarningAmber,
                        contentDescription = null,
                        tint = CtColors.ErrorText,
                        modifier = Modifier.size(18.dp),
                    )
                    Text(
                        text = bannerMessage,
                        style = MaterialTheme.typography.bodySmall,
                        color = CtColors.ErrorText,
                        fontWeight = FontWeight.Medium,
                    )
                }
            }
        }

        // Native Enterprise Sign-In Form
        Surface(
            modifier = Modifier.fillMaxWidth(),
            color = MaterialTheme.colorScheme.surface,
            shape = MaterialTheme.shapes.medium,
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        ) {
            Column(
                modifier = Modifier.padding(CtSpacing.md),
                verticalArrangement = Arrangement.spacedBy(CtSpacing.sm),
            ) {
                Text(
                    text = "QA Manager Sign In",
                    style = MaterialTheme.typography.headlineSmall,
                    color = MaterialTheme.colorScheme.onSurface,
                )
                Text(
                    text = "Authorized QA Manager Portal",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                HorizontalDivider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.5f))

                OutlinedTextField(
                    value = email,
                    onValueChange = { email = it },
                    label = { Text("QA Manager Email") },
                    leadingIcon = { Icon(Icons.Outlined.Email, contentDescription = null) },
                    singleLine = true,
                    enabled = !isBusy,
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Email,
                        imeAction = ImeAction.Next,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                    shape = MaterialTheme.shapes.small,
                )

                OutlinedTextField(
                    value = password,
                    onValueChange = { password = it },
                    label = { Text("Password") },
                    leadingIcon = { Icon(Icons.Outlined.Lock, contentDescription = null) },
                    trailingIcon = {
                        IconButton(onClick = { passwordVisible = !passwordVisible }) {
                            Icon(
                                imageVector = if (passwordVisible) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility,
                                contentDescription = if (passwordVisible) "Hide password" else "Show password",
                            )
                        }
                    },
                    visualTransformation = if (passwordVisible) VisualTransformation.None else PasswordVisualTransformation(),
                    singleLine = true,
                    enabled = !isBusy,
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Password,
                        imeAction = ImeAction.Done,
                    ),
                    keyboardActions = KeyboardActions(
                        onDone = {
                            focusManager.clearFocus()
                            val tok = captchaToken
                            if (canSubmit && tok != null) onSignIn(email, password, tok)
                        }
                    ),
                    modifier = Modifier.fillMaxWidth(),
                    shape = MaterialTheme.shapes.small,
                )

                // Compact Cloudflare Turnstile Verification Strip
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = "Security Verification (Cloudflare Turnstile)",
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        if (turnstileSiteKey != null) {
                            IconButton(
                                onClick = {
                                    captchaToken = null
                                    turnstileStatus = null
                                    localWidgetNonce++
                                },
                                modifier = Modifier.size(28.dp),
                            ) {
                                Icon(
                                    imageVector = Icons.Outlined.Refresh,
                                    contentDescription = "Reload verification",
                                    modifier = Modifier.size(16.dp),
                                )
                            }
                        }
                    }

                    if (!configError.isNullOrBlank()) {
                        Surface(
                            color = CtColors.WarningBg,
                            shape = MaterialTheme.shapes.small,
                            border = BorderStroke(1.dp, CtColors.WarningText.copy(alpha = 0.4f)),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Row(
                                modifier = Modifier.padding(CtSpacing.xs),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    text = configError,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = CtColors.WarningText,
                                    modifier = Modifier.weight(1f),
                                )
                                IconButton(onClick = onRetryConfig) {
                                    Icon(Icons.Outlined.Refresh, contentDescription = "Retry")
                                }
                            }
                        }
                    } else if (turnstileSiteKey.isNullOrBlank()) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(72.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.Center,
                        ) {
                            CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                            Spacer(modifier = Modifier.size(CtSpacing.xs))
                            Text("Loading security challenge...", style = MaterialTheme.typography.bodySmall)
                        }
                    } else {
                        Surface(
                            shape = MaterialTheme.shapes.small,
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                            color = androidx.compose.ui.graphics.Color.White,
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(76.dp),
                        ) {
                            key(turnstileResetKey, localWidgetNonce, turnstileSiteKey) {
                                AndroidView(
                                    factory = { ctx ->
                                        WebView(ctx).apply {
                                            layoutParams = ViewGroup.LayoutParams(
                                                ViewGroup.LayoutParams.MATCH_PARENT,
                                                ViewGroup.LayoutParams.MATCH_PARENT,
                                            )
                                            settings.javaScriptEnabled = true
                                            settings.domStorageEnabled = true
                                            settings.cacheMode = WebSettings.LOAD_DEFAULT
                                            webViewClient = WebViewClient()
                                            addJavascriptInterface(
                                                TurnstileBridge(
                                                    onToken = { tok ->
                                                        post {
                                                            captchaToken = tok
                                                            turnstileStatus = null
                                                        }
                                                    },
                                                    onExpired = {
                                                        post {
                                                            captchaToken = null
                                                            turnstileStatus = "Verification expired. Please verify again."
                                                        }
                                                    },
                                                    onError = {
                                                        post {
                                                            captchaToken = null
                                                            turnstileStatus = "Verification failed to load. Tap refresh."
                                                        }
                                                    },
                                                ),
                                                "CtTurnstile",
                                            )
                                            loadDataWithBaseURL(
                                                "${BuildConfig.LIMS_BASE_URL}/",
                                                buildTurnstileHtml(turnstileSiteKey),
                                                "text/html",
                                                "UTF-8",
                                                null,
                                            )
                                        }
                                    },
                                    modifier = Modifier.fillMaxSize(),
                                )
                            }
                        }
                    }

                    if (!turnstileStatus.isNullOrBlank()) {
                        Text(
                            text = turnstileStatus ?: "",
                            style = MaterialTheme.typography.bodySmall,
                            color = CtColors.WarningText,
                        )
                    }
                }

                Button(
                    onClick = {
                        focusManager.clearFocus()
                        val tok = captchaToken
                        if (tok != null) onSignIn(email, password, tok)
                    },
                    enabled = canSubmit,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(CtSpacing.minTouchTarget),
                    shape = MaterialTheme.shapes.small,
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.primary),
                ) {
                    if (isBusy) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(18.dp),
                            strokeWidth = 2.dp,
                            color = androidx.compose.ui.graphics.Color.White,
                        )
                        Spacer(modifier = Modifier.size(CtSpacing.xs))
                        Text("Authenticating...", style = MaterialTheme.typography.labelMedium)
                    } else {
                        Text("Sign In to QA Portal", style = MaterialTheme.typography.labelMedium)
                    }
                }
            }
        }
    }
}
