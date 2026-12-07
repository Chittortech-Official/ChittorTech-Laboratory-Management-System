package `in`.chittortech.lims.qamanager

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import `in`.chittortech.lims.qamanager.ui.QaPortalViewModel
import `in`.chittortech.lims.qamanager.ui.screens.LoginScreen
import `in`.chittortech.lims.qamanager.ui.screens.MainDashboardShell
import `in`.chittortech.lims.qamanager.ui.theme.ChittorTechTheme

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

                if (state.checkingStartupSession) {
                    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator()
                    }
                } else {
                    val current = state.session
                    if (current == null) {
                        LoginScreen(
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
                    } else {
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
