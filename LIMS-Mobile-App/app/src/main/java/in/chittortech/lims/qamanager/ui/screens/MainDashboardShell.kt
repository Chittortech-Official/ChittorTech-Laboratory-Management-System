package `in`.chittortech.lims.qamanager.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Assignment
import androidx.compose.material.icons.outlined.Analytics
import androidx.compose.material.icons.outlined.Dashboard
import androidx.compose.material.icons.outlined.FolderOpen
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.NavigationRail
import androidx.compose.material3.NavigationRailItem
import androidx.compose.material3.NavigationRailItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.VerticalDivider
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import `in`.chittortech.lims.qamanager.network.ApiResult
import `in`.chittortech.lims.qamanager.network.ApprovalSummaryCounts
import `in`.chittortech.lims.qamanager.network.ApprovalTimelineEventItem
import `in`.chittortech.lims.qamanager.network.LabRecordSummary
import `in`.chittortech.lims.qamanager.network.LimsDataApi
import `in`.chittortech.lims.qamanager.network.QaManagerSessionInfo
import `in`.chittortech.lims.qamanager.network.RequestSummaryCounts
import `in`.chittortech.lims.qamanager.network.ServiceRequestItem
import `in`.chittortech.lims.qamanager.ui.components.CtTopBar
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private enum class QaNavTab(val label: String, val icon: ImageVector) {
    DASHBOARD("Dashboard", Icons.Outlined.Dashboard),
    REQUESTS("Requests", Icons.AutoMirrored.Outlined.Assignment),
    RECORDS("Records", Icons.Outlined.FolderOpen),
    ANALYTICS("Analytics", Icons.Outlined.Analytics),
    PROFILE("Profile", Icons.Outlined.Person),
}

@Composable
fun MainDashboardShell(
    session: QaManagerSessionInfo,
    dataApi: LimsDataApi,
    onSessionInvalid: (String) -> Unit,
    onSignOut: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var activeTab by remember { mutableStateOf(QaNavTab.DASHBOARD) }
    var refreshNonce by remember { mutableIntStateOf(0) }
    var lastRefreshedText by remember { mutableStateOf("—") }

    // Dashboard state
    var dashLoading by remember { mutableStateOf(true) }
    var dashError by remember { mutableStateOf<String?>(null) }
    var approvalCounts by remember { mutableStateOf(ApprovalSummaryCounts()) }
    var requestCounts by remember { mutableStateOf(RequestSummaryCounts()) }
    var recentRecords by remember { mutableStateOf<List<LabRecordSummary>>(emptyList()) }

    // Requests state
    var reqLoading by remember { mutableStateOf(false) }
    var reqError by remember { mutableStateOf<String?>(null) }
    var reqFilter by remember { mutableStateOf("all") }
    var requestsList by remember { mutableStateOf<List<ServiceRequestItem>>(emptyList()) }

    // Records state
    var recLoading by remember { mutableStateOf(false) }
    var recError by remember { mutableStateOf<String?>(null) }
    var recSearch by remember { mutableStateOf("") }
    var recordsList by remember { mutableStateOf<List<LabRecordSummary>>(emptyList()) }
    var recordsTotal by remember { mutableIntStateOf(0) }

    // Analytics state
    var anaLoading by remember { mutableStateOf(false) }
    var anaError by remember { mutableStateOf<String?>(null) }
    var anaApprovalCounts by remember { mutableStateOf(ApprovalSummaryCounts()) }
    var anaRecords by remember { mutableStateOf<List<LabRecordSummary>>(emptyList()) }

    // Record detail modal state
    var detailLoading by remember { mutableStateOf(false) }
    var detailRecord by remember { mutableStateOf<LabRecordSummary?>(null) }
    var detailEvents by remember { mutableStateOf<List<ApprovalTimelineEventItem>>(emptyList()) }
    var detailError by remember { mutableStateOf<String?>(null) }

    fun markRefreshed() {
        val fmt = SimpleDateFormat("hh:mm a", Locale.getDefault())
        lastRefreshedText = fmt.format(Date())
    }

    fun loadDashboard() {
        scope.launch {
            dashLoading = true
            dashError = null
            val appDef = async { dataApi.fetchApprovalsSummary() }
            val reqDef = async { dataApi.fetchRequestsSummary() }
            val recDef = async { dataApi.fetchRecords(page = 1, pageSize = 8) }

            val appRes = appDef.await()
            val reqRes = reqDef.await()
            val recRes = recDef.await()

            listOf(appRes, reqRes, recRes).firstOrNull { it is ApiResult.SessionInvalid }?.let {
                onSessionInvalid((it as ApiResult.SessionInvalid).message)
                dashLoading = false
                return@launch
            }

            if (appRes is ApiResult.Success) approvalCounts = appRes.data
            if (reqRes is ApiResult.Success) requestCounts = reqRes.data
            if (recRes is ApiResult.Success) {
                recentRecords = recRes.data.first
            } else if (recRes is ApiResult.Error) {
                dashError = recRes.message
            }
            markRefreshed()
            dashLoading = false
        }
    }

    fun loadRequests(statusFilter: String = reqFilter) {
        scope.launch {
            reqLoading = true
            reqError = null
            when (val res = dataApi.fetchRequests(page = 1, pageSize = 25, status = statusFilter)) {
                is ApiResult.Success -> {
                    requestsList = res.data
                    markRefreshed()
                }
                is ApiResult.SessionInvalid -> onSessionInvalid(res.message)
                is ApiResult.Error -> reqError = res.message
            }
            reqLoading = false
        }
    }

    fun loadRecords(query: String = recSearch) {
        scope.launch {
            recLoading = true
            recError = null
            when (val res = dataApi.fetchRecords(page = 1, pageSize = 25, search = query)) {
                is ApiResult.Success -> {
                    recordsList = res.data.first
                    recordsTotal = res.data.second
                    markRefreshed()
                }
                is ApiResult.SessionInvalid -> onSessionInvalid(res.message)
                is ApiResult.Error -> recError = res.message
            }
            recLoading = false
        }
    }

    fun loadAnalytics() {
        scope.launch {
            anaLoading = true
            anaError = null
            val appDef = async { dataApi.fetchApprovalsSummary() }
            val recDef = async { dataApi.fetchRecords(page = 1, pageSize = 100) }

            val appRes = appDef.await()
            val recRes = recDef.await()

            listOf(appRes, recRes).firstOrNull { it is ApiResult.SessionInvalid }?.let {
                onSessionInvalid((it as ApiResult.SessionInvalid).message)
                anaLoading = false
                return@launch
            }

            if (appRes is ApiResult.Success) anaApprovalCounts = appRes.data
            if (recRes is ApiResult.Success) {
                anaRecords = recRes.data.first
            } else if (recRes is ApiResult.Error) {
                anaError = recRes.message
            }
            markRefreshed()
            anaLoading = false
        }
    }

    fun openRecordDetail(rec: LabRecordSummary) {
        detailRecord = rec
        detailEvents = emptyList()
        detailError = null
        detailLoading = true
        scope.launch {
            when (val res = dataApi.fetchRecordTimeline(rec.id)) {
                is ApiResult.Success -> {
                    detailRecord = res.data.first
                    detailEvents = res.data.second
                }
                is ApiResult.SessionInvalid -> {
                    detailRecord = null
                    onSessionInvalid(res.message)
                }
                is ApiResult.Error -> detailError = res.message
            }
            detailLoading = false
        }
    }

    LaunchedEffect(refreshNonce) {
        loadDashboard()
    }

    LaunchedEffect(activeTab, reqFilter, refreshNonce) {
        when (activeTab) {
            QaNavTab.REQUESTS -> loadRequests(reqFilter)
            QaNavTab.RECORDS -> loadRecords(recSearch)
            QaNavTab.ANALYTICS -> loadAnalytics()
            else -> Unit
        }
    }

    BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
        val isWide = maxWidth >= 600.dp

        Scaffold(
            containerColor = MaterialTheme.colorScheme.background,
            topBar = {
                CtTopBar(
                    userName = session.fullName.ifBlank { session.email },
                    onRefresh = { refreshNonce++ },
                )
            },
            bottomBar = {
                if (!isWide) {
                    Surface(
                        color = MaterialTheme.colorScheme.surface,
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                    ) {
                        NavigationBar(
                            containerColor = MaterialTheme.colorScheme.surface,
                            tonalElevation = 0.dp,
                        ) {
                            val navItemColors = NavigationBarItemDefaults.colors(
                                selectedIconColor = MaterialTheme.colorScheme.onSecondaryContainer,
                                selectedTextColor = MaterialTheme.colorScheme.onSecondaryContainer,
                                indicatorColor = MaterialTheme.colorScheme.secondaryContainer,
                                unselectedIconColor = MaterialTheme.colorScheme.onSurfaceVariant,
                                unselectedTextColor = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            QaNavTab.entries.forEach { tab ->
                                NavigationBarItem(
                                    selected = activeTab == tab,
                                    onClick = { activeTab = tab },
                                    colors = navItemColors,
                                    icon = { Icon(tab.icon, contentDescription = tab.label) },
                                    label = {
                                        Text(
                                            text = tab.label,
                                            style = MaterialTheme.typography.labelSmall,
                                            fontWeight = if (activeTab == tab) FontWeight.Bold else FontWeight.Medium,
                                            maxLines = 1,
                                            softWrap = false,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                    },
                                )
                            }
                        }
                    }
                }
            },
        ) { innerPadding ->
            Row(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding),
            ) {
                if (isWide) {
                    NavigationRail(
                        containerColor = MaterialTheme.colorScheme.surface,
                        modifier = Modifier.fillMaxHeight(),
                    ) {
                        val railColors = NavigationRailItemDefaults.colors(
                            selectedIconColor = MaterialTheme.colorScheme.onSecondaryContainer,
                            selectedTextColor = MaterialTheme.colorScheme.onSecondaryContainer,
                            indicatorColor = MaterialTheme.colorScheme.secondaryContainer,
                            unselectedIconColor = MaterialTheme.colorScheme.onSurfaceVariant,
                            unselectedTextColor = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        QaNavTab.entries.forEach { tab ->
                            NavigationRailItem(
                                selected = activeTab == tab,
                                onClick = { activeTab = tab },
                                colors = railColors,
                                icon = { Icon(tab.icon, contentDescription = tab.label) },
                                label = {
                                    Text(
                                        text = tab.label,
                                        style = MaterialTheme.typography.labelSmall,
                                        maxLines = 1,
                                        softWrap = false,
                                    )
                                },
                            )
                        }
                    }
                    VerticalDivider(color = MaterialTheme.colorScheme.outline)
                }

                Box(modifier = Modifier.fillMaxSize()) {
                    when (activeTab) {
                        QaNavTab.DASHBOARD -> DashboardScreen(
                            loading = dashLoading,
                            error = dashError,
                            lastRefreshed = lastRefreshedText,
                            approvalCounts = approvalCounts,
                            requestCounts = requestCounts,
                            recentRecords = recentRecords,
                            onRetry = { loadDashboard() },
                            onNavigateRequests = { activeTab = QaNavTab.REQUESTS },
                            onNavigateRecords = { activeTab = QaNavTab.RECORDS },
                            onNavigateAnalytics = { activeTab = QaNavTab.ANALYTICS },
                            onSelectRecord = { openRecordDetail(it) },
                        )

                        QaNavTab.REQUESTS -> RequestsScreen(
                            loading = reqLoading,
                            error = reqError,
                            activeFilter = reqFilter,
                            requests = requestsList,
                            onFilterChange = { reqFilter = it },
                            onRetry = { loadRequests(reqFilter) },
                        )

                        QaNavTab.RECORDS -> RecordsScreen(
                            loading = recLoading,
                            error = recError,
                            searchQuery = recSearch,
                            total = recordsTotal,
                            records = recordsList,
                            onSearchChange = { recSearch = it },
                            onSearchSubmit = { loadRecords(recSearch) },
                            onSelectRecord = { openRecordDetail(it) },
                        )

                        QaNavTab.ANALYTICS -> AnalyticsScreen(
                            loading = anaLoading,
                            error = anaError,
                            approvalCounts = anaApprovalCounts,
                            records = anaRecords,
                            onRetry = { loadAnalytics() },
                        )

                        QaNavTab.PROFILE -> ProfileScreen(
                            session = session,
                            onSignOut = onSignOut,
                        )
                    }
                }
            }
        }
    }

    detailRecord?.let { rec ->
        RecordDetailDialog(
            record = rec,
            events = detailEvents,
            loading = detailLoading,
            error = detailError,
            onDismiss = { detailRecord = null },
        )
    }
}
