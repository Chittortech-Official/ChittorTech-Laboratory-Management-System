package `in`.chittortech.lims.qamanager.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Analytics
import androidx.compose.material.icons.outlined.Verified
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import `in`.chittortech.lims.qamanager.network.ApprovalSummaryCounts
import `in`.chittortech.lims.qamanager.network.LabRecordSummary
import `in`.chittortech.lims.qamanager.ui.components.CtEmptyState
import `in`.chittortech.lims.qamanager.ui.components.CtErrorBanner
import `in`.chittortech.lims.qamanager.ui.components.CtMetricTile
import `in`.chittortech.lims.qamanager.ui.components.CtSectionHeader
import `in`.chittortech.lims.qamanager.ui.components.CtSkeletonCard
import `in`.chittortech.lims.qamanager.ui.theme.CtColors
import `in`.chittortech.lims.qamanager.ui.theme.CtSpacing

@Composable
fun AnalyticsScreen(
    loading: Boolean,
    error: String?,
    approvalCounts: ApprovalSummaryCounts,
    records: List<LabRecordSummary>,
    onRetry: () -> Unit,
) {
    val categoryBreakdown = remember(records) {
        records.groupingBy { it.category.ifBlank { "Uncategorized" } }
            .eachCount()
            .entries
            .sortedByDescending { it.value }
            .take(6)
    }

    val oxideAverages = remember(records) {
        fun avg(selector: (LabRecordSummary) -> Double?): Double? {
            val vals = records.mapNotNull(selector)
            return if (vals.isEmpty()) null else vals.average()
        }
        listOf(
            "Loss on Ignition (LOI)" to avg { it.loi },
            "Sulphur Trioxide (SO₃)" to avg { it.so3 },
            "Silicon Dioxide (SiO₂)" to avg { it.silica },
            "Aluminium Oxide (Al₂O₃)" to avg { it.alumina },
            "Iron Oxide (Fe₂O₃)" to avg { it.iron },
            "Calcium Oxide (CaO)" to avg { it.lime },
            "Magnesium Oxide (MgO)" to avg { it.magnesia },
        ).filter { it.second != null }
    }

    val totalSub = approvalCounts.totalSubmitted.coerceAtLeast(1)
    val finalRate = ((approvalCounts.finalized.toFloat() / totalSub) * 100).toInt()
    val returnRate = ((approvalCounts.historicalReturns.toFloat() / totalSub) * 100).toInt()

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(CtSpacing.md),
        verticalArrangement = Arrangement.spacedBy(CtSpacing.sm),
    ) {
        if (!error.isNullOrBlank()) {
            item { CtErrorBanner(message = error, onRetry = onRetry) }
        }

        item {
            CtSectionHeader(
                title = "Quality Control Metrics",
                trailing = "Sample: ${records.size} records",
            )
        }

        if (loading && records.isEmpty()) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(CtSpacing.xs)) {
                    CtSkeletonCard(72)
                    CtSkeletonCard(140)
                }
            }
        } else if (records.isEmpty()) {
            item { CtEmptyState("No records available for quality analytics.") }
        } else {
            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(CtSpacing.xs),
                ) {
                    CtMetricTile(
                        label = "Finalization Rate",
                        value = "$finalRate%",
                        accent = CtColors.SuccessText,
                        icon = Icons.Outlined.Verified,
                        modifier = Modifier.weight(1f),
                    )
                    CtMetricTile(
                        label = "Historical Returns",
                        value = "$returnRate%",
                        accent = CtColors.WarningText,
                        icon = Icons.Outlined.Analytics,
                        modifier = Modifier.weight(1f),
                    )
                }
            }

            item { CtSectionHeader(title = "Category Distribution") }
            item {
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    color = MaterialTheme.colorScheme.surface,
                    shape = MaterialTheme.shapes.medium,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                ) {
                    Column(
                        modifier = Modifier.padding(CtSpacing.sm),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        val maxCount = (categoryBreakdown.maxOfOrNull { it.value } ?: 1).coerceAtLeast(1)
                        categoryBreakdown.forEach { (cat, cnt) ->
                            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                ) {
                                    Text(cat, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.Medium)
                                    Text("$cnt", style = MaterialTheme.typography.labelSmall, color = CtColors.IndustrialBlue)
                                }
                                LinearProgressIndicator(
                                    progress = { cnt.toFloat() / maxCount.toFloat() },
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(6.dp),
                                    color = CtColors.IndustrialBlue,
                                    trackColor = MaterialTheme.colorScheme.surfaceVariant,
                                )
                            }
                        }
                    }
                }
            }

            item { CtSectionHeader(title = "Mean Chemical Oxide Profile") }
            item {
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    color = MaterialTheme.colorScheme.surface,
                    shape = MaterialTheme.shapes.medium,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                ) {
                    Column(
                        modifier = Modifier.padding(CtSpacing.sm),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        oxideAverages.forEachIndexed { idx, (label, avgVal) ->
                            if (idx > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outline)
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 2.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text(label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Text(
                                    text = "${"%.2f".format(avgVal)}%",
                                    style = MaterialTheme.typography.labelMedium,
                                    color = MaterialTheme.colorScheme.onSurface,
                                    fontWeight = FontWeight.Bold,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

