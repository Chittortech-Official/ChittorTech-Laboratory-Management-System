package `in`.chittortech.lims.qamanager

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.tween
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import `in`.chittortech.lims.qamanager.ui.QaPortalViewModel
import `in`.chittortech.lims.qamanager.ui.screens.BrandedSplashScreen
import `in`.chittortech.lims.qamanager.ui.screens.LoginScreen
import `in`.chittortech.lims.qamanager.ui.screens.MainDashboardShell
import `in`.chittortech.lims.qamanager.ui.theme.ChittorTechTheme

private enum class RootRoute {
    SPLASH,
    LOGIN,
    DASHBOARD,
}

class MainActivity : ComponentActivity() {

    private val viewModel: QaPortalViewModel by viewModels {
        QaPortalViewModel.Factory(applicationContext)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        setContent {
            ChittorTechTheme {
                val state by viewModel.uiState.collectAsState()

                val route = when {
                    state.checkingStartupSession -> RootRoute.SPLASH
                    state.session == null -> RootRoute.LOGIN
                    else -> RootRoute.DASHBOARD
                }

                Crossfade(
                    targetState = route,
                    animationSpec = tween(durationMillis = 220),
                    label = "rootRouteTransition",
                ) { target ->
                    when (target) {
                        RootRoute.SPLASH -> BrandedSplashScreen()
                        RootRoute.LOGIN -> LoginScreen(
                            turnstileSiteKey = state.turnstileSiteKey,
                            configError = state.configError,
                            bannerMessage = state.bannerMessage,
                            isBusy = state.isSigningIn,
                            turnstileResetKey = state.turnstileResetKey,
                            onRetryConfig = { viewModel.loadSecurityConfig() },
                            onSignIn = { email, password, captchaToken ->
                                viewModel.signIn(email, password, captchaToken)
                            },
                        )
                        RootRoute.DASHBOARD -> {
                            val current = state.session
                            if (current != null) {
                                MainDashboardShell(
                                    session = current,
                                    state = state,
                                    onSelectTab = viewModel::selectTab,
                                    onRefresh = viewModel::refreshCurrentTab,
                                    onRetryDashboard = { viewModel.loadDashboard(forceRefresh = true) },
                                    onRequestFilterChange = viewModel::setRequestFilter,
                                    onRetryRequests = { viewModel.loadRequests(forceRefresh = true) },
                                    onSearchChange = viewModel::onSearchQueryChange,
                                    onSearchSubmit = viewModel::submitSearch,
                                    onRetryAnalytics = { viewModel.loadAnalytics(forceRefresh = true) },
                                    onSelectRecord = viewModel::openRecordDetail,
                                    onDismissDetail = viewModel::dismissRecordDetail,
                                    onSignOut = viewModel::signOut,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
