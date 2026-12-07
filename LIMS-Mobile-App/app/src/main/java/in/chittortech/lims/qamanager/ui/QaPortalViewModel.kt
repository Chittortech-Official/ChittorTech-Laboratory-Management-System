package `in`.chittortech.lims.qamanager.ui

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import `in`.chittortech.lims.qamanager.data.LimsRepository
import `in`.chittortech.lims.qamanager.network.ApiResult
import `in`.chittortech.lims.qamanager.network.ApprovalSummaryCounts
import `in`.chittortech.lims.qamanager.network.ApprovalTimelineEventItem
import `in`.chittortech.lims.qamanager.network.AuthCheckResult
import `in`.chittortech.lims.qamanager.network.LabRecordSummary
import `in`.chittortech.lims.qamanager.network.LimsAuthApi
import `in`.chittortech.lims.qamanager.network.LimsDataApi
import `in`.chittortech.lims.qamanager.network.NetworkMetricsSnapshot
import `in`.chittortech.lims.qamanager.network.QaManagerSessionInfo
import `in`.chittortech.lims.qamanager.network.RequestSummaryCounts
import `in`.chittortech.lims.qamanager.network.ServiceRequestItem
import `in`.chittortech.lims.qamanager.security.SecureSessionStore
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

enum class QaNavTab(val label: String) {
    DASHBOARD("Dashboard"),
    REQUESTS("Requests"),
    RECORDS("Records"),
    ANALYTICS("Analytics"),
    PROFILE("Profile"),
}

data class QaPortalUiState(
    val checkingStartupSession: Boolean = true,
    val session: QaManagerSessionInfo? = null,
    val turnstileSiteKey: String? = null,
    val configError: String? = null,
    val bannerMessage: String? = null,
    val isSigningIn: Boolean = false,
    val turnstileResetKey: Int = 0,

    val activeTab: QaNavTab = QaNavTab.DASHBOARD,
    val lastRefreshed: String = "—",

    // Dashboard
    val dashLoading: Boolean = false,
    val dashError: String? = null,
    val approvalCounts: ApprovalSummaryCounts = ApprovalSummaryCounts(),
    val requestCounts: RequestSummaryCounts = RequestSummaryCounts(),
    val recentActivities: List<LabRecordSummary> = emptyList(),

    // Requests
    val reqLoading: Boolean = false,
    val reqError: String? = null,
    val reqFilter: String = "all",
    val requests: List<ServiceRequestItem> = emptyList(),

    // Records
    val recLoading: Boolean = false,
    val recError: String? = null,
    val recSearch: String = "",
    val records: List<LabRecordSummary> = emptyList(),
    val recordsTotal: Int = 0,

    // Analytics
    val anaLoading: Boolean = false,
    val anaError: String? = null,
    val anaApprovalCounts: ApprovalSummaryCounts = ApprovalSummaryCounts(),
    val anaRecords: List<LabRecordSummary> = emptyList(),

    // Record Detail Viewer
    val detailRecord: LabRecordSummary? = null,
    val detailEvents: List<ApprovalTimelineEventItem> = emptyList(),
    val detailLoading: Boolean = false,
    val detailError: String? = null,
)

class QaPortalViewModel(
    private val sessionStore: SecureSessionStore,
    private val authApi: LimsAuthApi,
    private val dataApi: LimsDataApi,
    private val repository: LimsRepository,
) : ViewModel() {

    private val _uiState = MutableStateFlow(
        QaPortalUiState(checkingStartupSession = sessionStore.getSessionCookie() != null)
    )
    val uiState: StateFlow<QaPortalUiState> = _uiState.asStateFlow()

    private var searchDebounceJob: Job? = null
    private var detailJob: Job? = null
    private var dashJob: Job? = null
    private var reqJob: Job? = null
    private var recJob: Job? = null
    private var anaJob: Job? = null

    init {
        bootstrapSession()
    }

    private fun formatTime(millis: Long): String =
        SimpleDateFormat("hh:mm a", Locale.getDefault()).format(Date(millis))

    private fun bootstrapSession() {
        viewModelScope.launch {
            if (sessionStore.getSessionCookie() != null) {
                when (val res = authApi.verifySession()) {
                    is AuthCheckResult.Authenticated -> {
                        repository.bindAccount(res.session.userId)
                        _uiState.update {
                            it.copy(
                                checkingStartupSession = false,
                                session = res.session,
                                bannerMessage = null,
                            )
                        }
                        loadDashboard(forceRefresh = false)
                        return@launch
                    }
                    is AuthCheckResult.ForbiddenRole -> {
                        repository.clear()
                        _uiState.update {
                            it.copy(
                                checkingStartupSession = false,
                                session = null,
                                bannerMessage = "Access restricted: QA Manager account required.",
                            )
                        }
                    }
                    is AuthCheckResult.Unauthenticated -> {
                        repository.clear()
                        _uiState.update {
                            it.copy(
                                checkingStartupSession = false,
                                session = null,
                                bannerMessage = if (res.code != null) res.message else null,
                            )
                        }
                    }
                    is AuthCheckResult.NetworkFailure -> {
                        _uiState.update {
                            it.copy(
                                checkingStartupSession = false,
                                session = null,
                                bannerMessage = res.message,
                            )
                        }
                    }
                }
            } else {
                _uiState.update { it.copy(checkingStartupSession = false) }
            }
            loadSecurityConfig()
        }
    }

    fun loadSecurityConfig() {
        viewModelScope.launch {
            _uiState.update { it.copy(configError = null) }
            authApi.fetchLoginConfig()
                .onSuccess { cfg ->
                    if (cfg.configured && cfg.turnstileSiteKey.isNotBlank()) {
                        _uiState.update { it.copy(turnstileSiteKey = cfg.turnstileSiteKey) }
                    } else {
                        _uiState.update {
                            it.copy(configError = "Security verification is not configured on the server.")
                        }
                    }
                }
                .onFailure { err ->
                    _uiState.update {
                        it.copy(configError = err.message ?: "Unable to connect to ChittorTech LIMS.")
                    }
                }
        }
    }

    fun signIn(email: String, password: String, captchaToken: String) {
        if (_uiState.value.isSigningIn) return
        viewModelScope.launch {
            _uiState.update { it.copy(isSigningIn = true, bannerMessage = null) }
            when (val res = authApi.signIn(email, password, captchaToken)) {
                is AuthCheckResult.Authenticated -> {
                    repository.bindAccount(res.session.userId)
                    _uiState.update {
                        it.copy(
                            isSigningIn = false,
                            session = res.session,
                            bannerMessage = null,
                            activeTab = QaNavTab.DASHBOARD,
                        )
                    }
                    loadDashboard(forceRefresh = true)
                }
                is AuthCheckResult.ForbiddenRole -> {
                    repository.clear()
                    _uiState.update {
                        it.copy(
                            isSigningIn = false,
                            session = null,
                            bannerMessage = "Access restricted: '${res.actualRole}' is not permitted. QA Manager account required.",
                            turnstileResetKey = it.turnstileResetKey + 1,
                        )
                    }
                }
                is AuthCheckResult.Unauthenticated -> {
                    repository.clear()
                    _uiState.update {
                        it.copy(
                            isSigningIn = false,
                            session = null,
                            bannerMessage = res.message,
                            turnstileResetKey = it.turnstileResetKey + 1,
                        )
                    }
                }
                is AuthCheckResult.NetworkFailure -> {
                    _uiState.update {
                        it.copy(
                            isSigningIn = false,
                            bannerMessage = res.message,
                            turnstileResetKey = it.turnstileResetKey + 1,
                        )
                    }
                }
            }
        }
    }

    fun signOut() {
        viewModelScope.launch {
            authApi.signOut()
            repository.clear()
            _uiState.update {
                QaPortalUiState(
                    checkingStartupSession = false,
                    session = null,
                    turnstileSiteKey = it.turnstileSiteKey,
                    bannerMessage = "Signed out securely.",
                    turnstileResetKey = it.turnstileResetKey + 1,
                )
            }
            if (_uiState.value.turnstileSiteKey == null) {
                loadSecurityConfig()
            }
        }
    }

    private suspend fun handleSessionInvalid(message: String) {
        repository.clear()
        _uiState.update {
            QaPortalUiState(
                checkingStartupSession = false,
                session = null,
                turnstileSiteKey = it.turnstileSiteKey,
                bannerMessage = message,
                turnstileResetKey = it.turnstileResetKey + 1,
            )
        }
        if (_uiState.value.turnstileSiteKey == null) {
            loadSecurityConfig()
        }
    }

    fun selectTab(tab: QaNavTab) {
        if (_uiState.value.activeTab == tab) return
        _uiState.update { it.copy(activeTab = tab) }
        when (tab) {
            QaNavTab.DASHBOARD -> loadDashboard(forceRefresh = false)
            QaNavTab.REQUESTS -> loadRequests(_uiState.value.reqFilter, forceRefresh = false)
            QaNavTab.RECORDS -> loadRecords(_uiState.value.recSearch, forceRefresh = false)
            QaNavTab.ANALYTICS -> loadAnalytics(forceRefresh = false)
            QaNavTab.PROFILE -> Unit
        }
    }

    fun refreshCurrentTab() {
        when (_uiState.value.activeTab) {
            QaNavTab.DASHBOARD -> loadDashboard(forceRefresh = true)
            QaNavTab.REQUESTS -> loadRequests(_uiState.value.reqFilter, forceRefresh = true)
            QaNavTab.RECORDS -> loadRecords(_uiState.value.recSearch, forceRefresh = true)
            QaNavTab.ANALYTICS -> loadAnalytics(forceRefresh = true)
            QaNavTab.PROFILE -> loadDashboard(forceRefresh = true)
        }
    }

    fun loadDashboard(forceRefresh: Boolean = false) {
        dashJob?.cancel()
        dashJob = viewModelScope.launch {
            _uiState.update {
                it.copy(
                    dashLoading = forceRefresh || it.recentActivities.isEmpty(),
                    dashError = null,
                )
            }
            when (val res = repository.getDashboard(forceRefresh)) {
                is ApiResult.Success -> {
                    _uiState.update {
                        it.copy(
                            dashLoading = false,
                            dashError = null,
                            approvalCounts = res.data.approvalCounts,
                            requestCounts = res.data.requestCounts,
                            recentActivities = res.data.recentActivities,
                            lastRefreshed = formatTime(res.data.fetchedAtMillis),
                        )
                    }
                }
                is ApiResult.SessionInvalid -> handleSessionInvalid(res.message)
                is ApiResult.Error -> _uiState.update {
                    it.copy(dashLoading = false, dashError = res.message)
                }
            }
        }
    }

    fun setRequestFilter(statusFilter: String) {
        if (_uiState.value.reqFilter == statusFilter) return
        _uiState.update { it.copy(reqFilter = statusFilter) }
        loadRequests(statusFilter, forceRefresh = false)
    }

    fun loadRequests(statusFilter: String = _uiState.value.reqFilter, forceRefresh: Boolean = false) {
        reqJob?.cancel()
        reqJob = viewModelScope.launch {
            _uiState.update {
                it.copy(reqLoading = forceRefresh || it.requests.isEmpty(), reqError = null)
            }
            when (val res = repository.getRequests(statusFilter, forceRefresh)) {
                is ApiResult.Success -> _uiState.update {
                    it.copy(
                        reqLoading = false,
                        reqError = null,
                        requests = res.data,
                        lastRefreshed = formatTime(System.currentTimeMillis()),
                    )
                }
                is ApiResult.SessionInvalid -> handleSessionInvalid(res.message)
                is ApiResult.Error -> _uiState.update {
                    it.copy(reqLoading = false, reqError = res.message)
                }
            }
        }
    }

    fun onSearchQueryChange(query: String) {
        _uiState.update { it.copy(recSearch = query) }
        searchDebounceJob?.cancel()
        searchDebounceJob = viewModelScope.launch {
            delay(350L)
            loadRecords(query, forceRefresh = false)
        }
    }

    fun submitSearch() {
        searchDebounceJob?.cancel()
        loadRecords(_uiState.value.recSearch, forceRefresh = true)
    }

    fun loadRecords(query: String = _uiState.value.recSearch, forceRefresh: Boolean = false) {
        recJob?.cancel()
        recJob = viewModelScope.launch {
            _uiState.update {
                it.copy(recLoading = forceRefresh || it.records.isEmpty(), recError = null)
            }
            when (val res = repository.getRecords(query, forceRefresh)) {
                is ApiResult.Success -> _uiState.update {
                    it.copy(
                        recLoading = false,
                        recError = null,
                        records = res.data.first,
                        recordsTotal = res.data.second,
                        lastRefreshed = formatTime(System.currentTimeMillis()),
                    )
                }
                is ApiResult.SessionInvalid -> handleSessionInvalid(res.message)
                is ApiResult.Error -> _uiState.update {
                    it.copy(recLoading = false, recError = res.message)
                }
            }
        }
    }

    fun loadAnalytics(forceRefresh: Boolean = false) {
        anaJob?.cancel()
        anaJob = viewModelScope.launch {
            _uiState.update {
                it.copy(anaLoading = forceRefresh || it.anaRecords.isEmpty(), anaError = null)
            }
            when (val res = repository.getAnalytics(forceRefresh)) {
                is ApiResult.Success -> _uiState.update {
                    it.copy(
                        anaLoading = false,
                        anaError = null,
                        anaApprovalCounts = res.data.approvalCounts,
                        anaRecords = res.data.records,
                        lastRefreshed = formatTime(res.data.fetchedAtMillis),
                    )
                }
                is ApiResult.SessionInvalid -> handleSessionInvalid(res.message)
                is ApiResult.Error -> _uiState.update {
                    it.copy(anaLoading = false, anaError = res.message)
                }
            }
        }
    }

    fun openRecordDetail(record: LabRecordSummary) {
        detailJob?.cancel()
        _uiState.update {
            it.copy(
                detailRecord = record,
                detailEvents = emptyList(),
                detailLoading = true,
                detailError = null,
            )
        }
        detailJob = viewModelScope.launch {
            when (val res = repository.getRecordDetail(record.id, forceRefresh = false)) {
                is ApiResult.Success -> _uiState.update {
                    it.copy(
                        detailRecord = res.data.first,
                        detailEvents = res.data.second,
                        detailLoading = false,
                        detailError = null,
                    )
                }
                is ApiResult.SessionInvalid -> {
                    _uiState.update { it.copy(detailRecord = null, detailLoading = false) }
                    handleSessionInvalid(res.message)
                }
                is ApiResult.Error -> _uiState.update {
                    it.copy(detailLoading = false, detailError = res.message)
                }
            }
        }
    }

    fun dismissRecordDetail() {
        detailJob?.cancel()
        _uiState.update {
            it.copy(
                detailRecord = null,
                detailEvents = emptyList(),
                detailLoading = false,
                detailError = null,
            )
        }
    }

    fun networkMetrics(): NetworkMetricsSnapshot = dataApi.snapshotMetrics()

    class Factory(private val appContext: Context) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            val sessionStore = SecureSessionStore(appContext.applicationContext)
            val authApi = LimsAuthApi(sessionStore)
            val dataApi = LimsDataApi(sessionStore)
            val repository = LimsRepository(dataApi)
            return QaPortalViewModel(sessionStore, authApi, dataApi, repository) as T
        }
    }
}

