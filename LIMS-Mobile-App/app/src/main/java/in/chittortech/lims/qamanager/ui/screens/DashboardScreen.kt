package `in`.chittortech.lims.qamanager.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Assignment
import androidx.compose.material.icons.outlined.FileDownload
import androidx.compose.material.icons.automirrored.outlined.AssignmentReturn
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.FolderOpen
import androidx.compose.material.icons.outlined.HourglassTop
import androidx.compose.material.icons.outlined.NotificationsActive
import androidx.compose.material.icons.outlined.Verified
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import `in`.chittortech.lims.qamanager.network.ApprovalSummaryCounts
import `in`.chittortech.lims.qamanager.network.LabRecordSummary
import `in`.chittortech.lims.qamanager.network.RequestSummaryCounts
import `in`.chittortech.lims.qamanager.ui.components.CtEmptyState
import `in`.chittortech.lims.qamanager.ui.components.CtErrorBanner
import `in`.chittortech.lims.qamanager.ui.components.CtMetricTile
import `in`.chittortech.lims.qamanager.ui.components.CtSectionHeader
import `in`.chittortech.lims.qamanager.ui.components.CtSkeletonCard
import `in`.chittortech.lims.qamanager.ui.components.CtStatusBadge
import `in`.chittortech.lims.qamanager.ui.theme.CtColors
import `in`.chittortech.lims.qamanager.ui.theme.CtSpacing

@Composable
fun DashboardScreen(
    loading: Boolean,
    error: String?,
    lastRefreshed: String,
    approvalCounts: ApprovalSummaryCounts,
    requestCounts: RequestSummaryCounts,
    recentRecords: List<LabRecordSummary>,
    onRetry: () -> Unit,
    onNavigateRequests: () -> Unit,
    onNavigateRecords: () -> Unit,
    onNavigateAnalytics: () -> Unit,
    onSelectRecord: (LabRecordSummary) -> Unit,
) {
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(CtSpacing.md),
        verticalArrangement = Arrangement.spacedBy(CtSpacing.sm),
    ) {
        if (!error.isNullOrBlank()) {
            item { CtErrorBanner(message = error, onRetry = onRetry) }
        }

        // Actionable Attention Banner (only when live counts > 0)
        val attentionTotal = approvalCounts.pendingQa + approvalCounts.returnedForCorrection + requestCounts.returnedTests
        if (!loading && attentionTotal > 0) {
            item {
                Surface(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { onNavigateRecords() },
                    color = CtColors.InfoBg,
                    shape = MaterialTheme.shapes.medium,
                    border = BorderStroke(1.dp, CtColors.InfoBorder),
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = CtSpacing.sm, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(CtSpacing.xs),
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.NotificationsActive,
                            contentDescription = null,
                            tint = CtColors.InfoText,
                            modifier = Modifier.size(18.dp),
                        )
                        Text(
                            text = "${approvalCounts.pendingQa} pending QA approval • ${approvalCounts.returnedForCorrection} returned records • ${requestCounts.returnedTests} returned tests",
                            style = MaterialTheme.typography.bodySmall,
                            color = CtColors.InfoText,
                            fontWeight = FontWeight.Medium,
                        )
                    }
                }
            }
        }

        item {
            CtSectionHeader(
                title = "Approval Pipeline",
                trailing = "Updated $lastRefreshed",
            )
        }

        if (loading && recentRecords.isEmpty()) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(CtSpacing.xs)) {
                    CtSkeletonCard(72)
                    CtSkeletonCard(72)
                    CtSkeletonCard(96)
                }
            }
        } else {
            // 2x2 Clear Non-Truncated KPI Grid
            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(CtSpacing.xs),
                ) {
                    CtMetricTile(
                        label = "Pending QA Approval",
                        value = approvalCounts.pendingQa.toString(),
                        accent = CtColors.IndustrialBlue,
                        icon = Icons.Outlined.HourglassTop,
                        modifier = Modifier.weight(1f),
                    )
                    CtMetricTile(
                        label = "Returned Records",
                        value = approvalCounts.returnedForCorrection.toString(),
                        accent = CtColors.ErrorText,
                        icon = Icons.AutoMirrored.Outlined.AssignmentReturn,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(CtSpacing.xs),
                ) {
                    CtMetricTile(
                        label = "Finalized & Locked",
                        value = approvalCounts.finalized.toString(),
                        accent = CtColors.SuccessText,
                        icon = Icons.Outlined.Verified,
                        modifier = Modifier.weight(1f),
                    )
                    CtMetricTile(
                        label = "Total Submissions",
                        value = approvalCounts.totalSubmitted.toString(),
                        accent = MaterialTheme.colorScheme.primary,
                        icon = Icons.Outlined.CheckCircle,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }

        // Request Operations & Quick Navigation
        item {
            CtSectionHeader(title = "Testing & Request Operations")
        }
        if (loading && recentRecords.isEmpty()) {
            item { CtSkeletonCard(120) }
        } else {
        item {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                color = MaterialTheme.colorScheme.surface,
                shape = MaterialTheme.shapes.medium,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
            ) {
                Column(
                    modifier = Modifier.padding(CtSpacing.sm),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        OpStatColumn("Pending Review", requestCounts.pendingReview.toString(), Modifier.weight(1f))
                        OpStatColumn("Active Assigned", requestCounts.assigned.toString(), Modifier.weight(1f))
                        OpStatColumn("Returned Tests", requestCounts.returnedTests.toString(), Modifier.weight(1f))
                        OpStatColumn("Completed", requestCounts.completed.toString(), Modifier.weight(1f))
                    }

                    val totalSub = approvalCounts.totalSubmitted.coerceAtLeast(1)
                    val progress = (approvalCounts.finalized.toFloat() / totalSub.toFloat()).coerceIn(0f, 1f)
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Text(
                                text = "Approval Completion",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Text(
                                text = "${(progress * 100).toInt()}% (${approvalCounts.finalized}/${approvalCounts.totalSubmitted})",
                                style = MaterialTheme.typography.labelSmall,
                                color = CtColors.SuccessText,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                        LinearProgressIndicator(
                            progress = { progress },
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(6.dp),
                            color = CtColors.TealPrimary,
                            trackColor = MaterialTheme.colorScheme.surfaceVariant,
                        )
                    }

                    HorizontalDivider(color = MaterialTheme.colorScheme.outline)

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(CtSpacing.xs),
                    ) {
                        QuickNavButton(
                            label = "Requests",
                            icon = Icons.AutoMirrored.Outlined.Assignment,
                            onClick = onNavigateRequests,
                            modifier = Modifier.weight(1f),
                        )
                        QuickNavButton(
                            label = "Records",
                            icon = Icons.Outlined.FolderOpen,
                            onClick = onNavigateRecords,
                            modifier = Modifier.weight(1f),
                        )
                        QuickNavButton(
                            label = "Downloads",
                            icon = Icons.Outlined.FileDownload,
                            onClick = onNavigateAnalytics,
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
            }
        }
        }

        item {
            CtSectionHeader(
                title = "Recent Laboratory Activity",
                trailing = "${recentRecords.size} latest",
            )
        }

        if (!loading && recentRecords.isEmpty()) {
            item { CtEmptyState("No recent laboratory records available.") }
        } else {
            items(recentRecords, key = { it.id }) { rec ->
                StructuredRecordCard(record = rec, onClick = { onSelectRecord(rec) })
            }
        }
    }
}

@Composable
private fun OpStatColumn(label: String, value: String, modifier: Modifier = Modifier) {
    Column(modifier = modifier, horizontalAlignment = Alignment.CenterHorizontally) {
        Text(
            text = value,
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurface,
            fontWeight = FontWeight.Bold,
        )
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun QuickNavButton(
    label: String,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    OutlinedButton(
        onClick = onClick,
        modifier = modifier.height(40.dp),
        shape = MaterialTheme.shapes.small,
        contentPadding = PaddingValues(horizontal = 6.dp),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Icon(icon, contentDescription = null, modifier = Modifier.size(15.dp))
        Text(
            text = " $label",
            style = MaterialTheme.typography.labelSmall,
            maxLines = 1,
        )
    }
}

@Composable
fun StructuredRecordCard(
    record: LabRecordSummary,
    onClick: () -> Unit,
) {
    Surface(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick),
        color = MaterialTheme.colorScheme.surface,
        shape = MaterialTheme.shapes.medium,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
    ) {
        Column(
            modifier = Modifier.padding(CtSpacing.sm),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.weight(1f),
                ) {
                    Text(
                        text = record.applicationRef,
                        style = MaterialTheme.typography.titleSmall,
                        color = MaterialTheme.colorScheme.onSurface,
                    )
                    Surface(
                        color = MaterialTheme.colorScheme.surfaceVariant,
                        shape = MaterialTheme.shapes.extraSmall,
                    ) {
                        Text(
                            text = "Rev ${record.revisionNumber}",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(horizontal = 5.dp, vertical = 1.dp),
                        )
                    }
                }
                CtStatusBadge(record.workflowStatus)
            }

            Text(
                text = "${record.sampleId} • ${record.category} • ${record.testDate}",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )

            if (record.loi != null || record.so3 != null || record.lime != null || record.silica != null) {
                HorizontalDivider(color = MaterialTheme.colorScheme.outline)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    OxideCell("LOI", record.loi, Modifier.weight(1f))
                    OxideCell("SO₃", record.so3, Modifier.weight(1f))
                    OxideCell("CaO", record.lime, Modifier.weight(1f))
                    OxideCell("SiO₂", record.silica, Modifier.weight(1f))
                }
            }
        }
    }
}

@Composable
private fun OxideCell(label: String, value: Double?, modifier: Modifier = Modifier) {
    Column(modifier = modifier) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text(
            text = value?.let { "${"%.2f".format(it)}%" } ?: "—",
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurface,
        )
    }
}

