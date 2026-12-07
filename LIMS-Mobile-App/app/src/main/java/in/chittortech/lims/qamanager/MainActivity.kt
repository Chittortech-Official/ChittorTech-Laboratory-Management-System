package `in`.chittortech.lims.qamanager

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import `in`.chittortech.lims.qamanager.network.AuthCheckResult
import `in`.chittortech.lims.qamanager.network.LimsAuthApi
import `in`.chittortech.lims.qamanager.network.LimsDataApi
import `in`.chittortech.lims.qamanager.network.QaManagerSessionInfo
import `in`.chittortech.lims.qamanager.security.SecureSessionStore
import `in`.chittortech.lims.qamanager.ui.screens.LoginScreen
import `in`.chittortech.lims.qamanager.ui.screens.MainDashboardShell
import `in`.chittortech.lims.qamanager.ui.theme.ChittorTechTheme
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        val sessionStore = SecureSessionStore(applicationContext)
        val authApi = LimsAuthApi(sessionStore)
        val dataApi = LimsDataApi(sessionStore)

        setContent {
            ChittorTechTheme {
                val scope = rememberCoroutineScope()
                var session by remember { mutableStateOf<QaManagerSessionInfo?>(null) }
                var checkingStartupSession by remember {
                    mutableStateOf(sessionStore.getSessionCookie() != null)
                }
                var bannerMessage by remember { mutableStateOf<String?>(null) }
                var isBusy by remember { mutableStateOf(false) }
                var turnstileSiteKey by remember { mutableStateOf<String?>(null) }
                var configError by remember { mutableStateOf<String?>(null) }
                var turnstileResetKey by remember { mutableIntStateOf(0) }

                fun loadSecurityConfig() {
                    scope.launch {
                        configError = null
                        authApi.fetchLoginConfig()
                            .onSuccess { cfg ->
                                if (cfg.configured && cfg.turnstileSiteKey.isNotBlank()) {
                                    turnstileSiteKey = cfg.turnstileSiteKey
                                } else {
                                    configError = "Security verification is not configured on the server."
                                }
                            }
                            .onFailure { err ->
                                configError = err.message ?: "Unable to connect to ChittorTech LIMS."
                            }
                    }
                }

                LaunchedEffect(Unit) {
                    if (sessionStore.getSessionCookie() != null) {
                        when (val res = authApi.verifySession()) {
                            is AuthCheckResult.Authenticated -> {
                                session = res.session
                                bannerMessage = null
                            }
                            is AuthCheckResult.ForbiddenRole -> {
                                session = null
                                bannerMessage = "Access restricted: QA Manager account required."
                            }
                            is AuthCheckResult.Unauthenticated -> {
                                session = null
                                if (res.code != null) bannerMessage = res.message
                            }
                            is AuthCheckResult.NetworkFailure -> {
                                session = null
                                bannerMessage = res.message
                            }
                        }
                        checkingStartupSession = false
                    }
                    loadSecurityConfig()
                }

                if (checkingStartupSession) {
                    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator()
                    }
                } else {
                    val current = session
                    if (current == null) {
                        LoginScreen(
                            turnstileSiteKey = turnstileSiteKey,
                            configError = configError,
                            bannerMessage = bannerMessage,
                            isBusy = isBusy,
                            turnstileResetKey = turnstileResetKey,
                            onRetryConfig = { loadSecurityConfig() },
                            onSignIn = { email, password, captchaToken ->
                                if (isBusy) return@LoginScreen
                                scope.launch {
                                    isBusy = true
                                    bannerMessage = null
                                    when (val res = authApi.signIn(email, password, captchaToken)) {
                                        is AuthCheckResult.Authenticated -> {
                                            session = res.session
                                            bannerMessage = null
                                        }
                                        is AuthCheckResult.ForbiddenRole -> {
                                            session = null
                                            bannerMessage = "Access restricted: '${res.actualRole}' is not permitted. QA Manager account required."
                                            turnstileResetKey++
                                        }
                                        is AuthCheckResult.Unauthenticated -> {
                                            session = null
                                            bannerMessage = res.message
                                            turnstileResetKey++
                                        }
                                        is AuthCheckResult.NetworkFailure -> {
                                            bannerMessage = res.message
                                            turnstileResetKey++
                                        }
                                    }
                                    isBusy = false
                                }
                            },
                        )
                    } else {
                        MainDashboardShell(
                            session = current,
                            dataApi = dataApi,
                            onSessionInvalid = { msg ->
                                session = null
                                bannerMessage = msg
                                turnstileResetKey++
                            },
                            onSignOut = {
                                scope.launch {
                                    authApi.signOut()
                                    session = null
                                    bannerMessage = "Signed out securely."
                                    turnstileResetKey++
                                }
                            },
                        )
                    }
                }
            }
        }
    }
}
