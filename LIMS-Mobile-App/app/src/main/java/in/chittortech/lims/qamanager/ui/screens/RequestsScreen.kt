package `in`.chittortech.lims.qamanager.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import `in`.chittortech.lims.qamanager.network.ServiceRequestItem
import `in`.chittortech.lims.qamanager.ui.components.CtEmptyState
import `in`.chittortech.lims.qamanager.ui.components.CtErrorBanner
import `in`.chittortech.lims.qamanager.ui.components.CtSkeletonCard
import `in`.chittortech.lims.qamanager.ui.components.CtStatusBadge
import `in`.chittortech.lims.qamanager.ui.theme.CtSpacing

@Composable
fun RequestsScreen(
    loading: Boolean,
    error: String?,
    activeFilter: String,
    requests: List<ServiceRequestItem>,
    onFilterChange: (String) -> Unit,
    onRetry: () -> Unit,
) {
    val filters = listOf(
        "all" to "All Requests",
        "review_queue" to "Pending Review",
        "returned_tests" to "Returned Tests",
        "completed" to "Completed",
    )

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(CtSpacing.md),
        verticalArrangement = Arrangement.spacedBy(CtSpacing.sm),
    ) {
        item {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(CtSpacing.xs),
            ) {
                filters.forEach { (key, label) ->
                    FilterChip(
                        selected = activeFilter == key,
                        onClick = { onFilterChange(key) },
                        label = { Text(label, style = MaterialTheme.typography.labelMedium) },
                    )
                }
            }
        }

        if (!error.isNullOrBlank()) {
            item { CtErrorBanner(message = error, onRetry = onRetry) }
        }

        if (loading && requests.isEmpty()) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(CtSpacing.xs)) {
                    CtSkeletonCard(120)
                    CtSkeletonCard(120)
                }
            }
        } else if (requests.isEmpty()) {
            item { CtEmptyState("No laboratory service requests match this filter.") }
        } else {
            items(requests, key = { it.id }) { req ->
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
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = req.requestNumber,
                                style = MaterialTheme.typography.titleSmall,
                                color = MaterialTheme.colorScheme.onSurface,
                                fontWeight = FontWeight.Bold,
                            )
                            CtStatusBadge(req.status)
                        }
                        Text(
                            text = "${req.customerName} (${req.department}) • ${req.requestDate}",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )

                        req.samples.forEach { s ->
                            HorizontalDivider(color = MaterialTheme.colorScheme.outline)
                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text(
                                    text = "${s.sampleCode} — ${s.productType}",
                                    style = MaterialTheme.typography.labelMedium,
                                    color = MaterialTheme.colorScheme.onSurface,
                                )
                                StreamScheduleRow(
                                    streamName = "Chemical",
                                    status = s.chemicalStatus,
                                    tester = s.chemicalTesterName,
                                    startDate = s.chemicalStartDate,
                                    dueDate = s.chemicalDueDate,
                                )
                                StreamScheduleRow(
                                    streamName = "Mechanical",
                                    status = s.mechanicalStatus,
                                    tester = s.mechanicalTesterName,
                                    startDate = s.mechanicalStartDate,
                                    dueDate = s.mechanicalDueDate,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun StreamScheduleRow(
    streamName: String,
    status: String,
    tester: String?,
    startDate: String?,
    dueDate: String?,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = "$streamName • ${tester ?: "Unassigned"}",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurface,
            )
            val dateLine = if (startDate != null && dueDate != null) "$startDate → $dueDate" else "Schedule not assigned"
            Text(
                text = dateLine,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        CtStatusBadge(status)
    }
}

