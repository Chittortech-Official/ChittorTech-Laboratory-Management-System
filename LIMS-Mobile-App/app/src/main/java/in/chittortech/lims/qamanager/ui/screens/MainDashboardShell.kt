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
import androidx.compose.material.icons.outlined.FileDownload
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
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import `in`.chittortech.lims.qamanager.network.LabRecordSummary
import `in`.chittortech.lims.qamanager.network.QaManagerSessionInfo
import `in`.chittortech.lims.qamanager.ui.QaNavTab
import `in`.chittortech.lims.qamanager.ui.QaPortalUiState
import `in`.chittortech.lims.qamanager.ui.components.CtTopBar

private fun QaNavTab.icon(): ImageVector = when (this) {
    QaNavTab.DASHBOARD -> Icons.Outlined.Dashboard
    QaNavTab.REQUESTS -> Icons.AutoMirrored.Outlined.Assignment
    QaNavTab.RECORDS -> Icons.Outlined.FolderOpen
    QaNavTab.DOWNLOADS -> Icons.Outlined.FileDownload
    QaNavTab.PROFILE -> Icons.Outlined.Person
}

@Composable
fun MainDashboardShell(
    session: QaManagerSessionInfo,
    state: QaPortalUiState,
    onSelectTab: (QaNavTab) -> Unit,
    onRefresh: () -> Unit,
    onRetryDashboard: () -> Unit,
    onRequestFilterChange: (String) -> Unit,
    onRetryRequests: () -> Unit,
    onSearchChange: (String) -> Unit,
    onSearchSubmit: () -> Unit,
    onRetryAnalytics: () -> Unit,
    onSelectRecord: (LabRecordSummary) -> Unit,
    onDismissDetail: () -> Unit,
    onSignOut: () -> Unit,
) {
    BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
        val isWide = maxWidth >= 600.dp

        Scaffold(
            containerColor = MaterialTheme.colorScheme.background,
            topBar = {
                CtTopBar(
                    userName = session.fullName.ifBlank { session.email },
                    onRefresh = onRefresh,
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
                                    selected = state.activeTab == tab,
                                    onClick = { onSelectTab(tab) },
                                    colors = navItemColors,
                                    icon = { Icon(tab.icon(), contentDescription = tab.label) },
                                    label = {
                                        Text(
                                            text = tab.label,
                                            style = MaterialTheme.typography.labelSmall,
                                            fontWeight = if (state.activeTab == tab) FontWeight.Bold else FontWeight.Medium,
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
                                selected = state.activeTab == tab,
                                onClick = { onSelectTab(tab) },
                                colors = railColors,
                                icon = { Icon(tab.icon(), contentDescription = tab.label) },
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
                    when (state.activeTab) {
                        QaNavTab.DASHBOARD -> DashboardScreen(
                            loading = state.dashLoading,
                            error = state.dashError,
                            lastRefreshed = state.lastRefreshed,
                            approvalCounts = state.approvalCounts,
                            requestCounts = state.requestCounts,
                            recentRecords = state.recentActivities,
                            onRetry = onRetryDashboard,
                            onNavigateRequests = { onSelectTab(QaNavTab.REQUESTS) },
                            onNavigateRecords = { onSelectTab(QaNavTab.RECORDS) },
                            onNavigateAnalytics = { onSelectTab(QaNavTab.DOWNLOADS) },
                            onSelectRecord = onSelectRecord,
                        )

                        QaNavTab.REQUESTS -> RequestsScreen(
                            loading = state.reqLoading,
                            error = state.reqError,
                            activeFilter = state.reqFilter,
                            requests = state.requests,
                            onFilterChange = onRequestFilterChange,
                            onRetry = onRetryRequests,
                        )

                        QaNavTab.RECORDS -> RecordsScreen(
                            loading = state.recLoading,
                            error = state.recError,
                            searchQuery = state.recSearch,
                            total = state.recordsTotal,
                            records = state.records,
                            onSearchChange = onSearchChange,
                            onSearchSubmit = onSearchSubmit,
                            onSelectRecord = onSelectRecord,
                        )

                        QaNavTab.DOWNLOADS -> DownloadsScreen(
                            loading = state.anaLoading,
                            error = state.anaError,
                            session = session,
                            records = state.anaRecords,
                            onRetry = onRetryAnalytics,
                            onSelectRecord = onSelectRecord,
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

    state.detailRecord?.let { rec ->
        RecordDetailDialog(
            record = rec,
            events = state.detailEvents,
            loading = state.detailLoading,
            error = state.detailError,
            onDismiss = onDismissDetail,
        )
    }
}
