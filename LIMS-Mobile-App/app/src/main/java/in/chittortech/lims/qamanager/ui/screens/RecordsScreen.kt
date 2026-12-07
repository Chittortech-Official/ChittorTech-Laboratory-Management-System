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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import `in`.chittortech.lims.qamanager.network.ApprovalTimelineEventItem
import `in`.chittortech.lims.qamanager.network.LabRecordSummary
import `in`.chittortech.lims.qamanager.ui.components.CtEmptyState
import `in`.chittortech.lims.qamanager.ui.components.CtErrorBanner
import `in`.chittortech.lims.qamanager.ui.components.CtSectionHeader
import `in`.chittortech.lims.qamanager.ui.components.CtSkeletonCard
import `in`.chittortech.lims.qamanager.ui.components.CtStatusBadge
import `in`.chittortech.lims.qamanager.ui.theme.CtColors
import `in`.chittortech.lims.qamanager.ui.theme.CtSpacing

@Composable
fun RecordsScreen(
    loading: Boolean,
    error: String?,
    searchQuery: String,
    total: Int,
    records: List<LabRecordSummary>,
    onSearchChange: (String) -> Unit,
    onSearchSubmit: () -> Unit,
    onSelectRecord: (LabRecordSummary) -> Unit,
) {
    val focusManager = LocalFocusManager.current
    var statusFilter by remember { mutableStateOf("all") }

    val filtered = remember(records, statusFilter) {
        if (statusFilter == "all") records
        else records.filter { it.workflowStatus.equals(statusFilter, ignoreCase = true) }
    }

    val statusFilters = listOf(
        "all" to "All",
        "pending_qa_approval" to "Pending QA",
        "returned_for_correction" to "Returned",
        "finalized" to "Finalized",
    )

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(CtSpacing.md),
        verticalArrangement = Arrangement.spacedBy(CtSpacing.sm),
    ) {
        item {
            OutlinedTextField(
                value = searchQuery,
                onValueChange = onSearchChange,
                placeholder = { Text("Search ref, sample, or category", maxLines = 1) },
                leadingIcon = {
                    IconButton(onClick = {
                        focusManager.clearFocus()
                        onSearchSubmit()
                    }) {
                        Icon(Icons.Outlined.Search, contentDescription = "Search")
                    }
                },
                trailingIcon = {
                    if (searchQuery.isNotEmpty()) {
                        IconButton(onClick = {
                            onSearchChange("")
                            onSearchSubmit()
                        }) {
                            Icon(Icons.Outlined.Close, contentDescription = "Clear search")
                        }
                    }
                },
                singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(
                    onSearch = {
                        focusManager.clearFocus()
                        onSearchSubmit()
                    }
                ),
                modifier = Modifier.fillMaxWidth(),
                shape = MaterialTheme.shapes.small,
            )
        }

        item {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(CtSpacing.xs),
            ) {
                statusFilters.forEach { (key, label) ->
                    FilterChip(
                        selected = statusFilter == key,
                        onClick = { statusFilter = key },
                        label = { Text(label, style = MaterialTheme.typography.labelMedium) },
                    )
                }
            }
        }

        item {
            CtSectionHeader(
                title = "Laboratory Records",
                trailing = "Showing ${filtered.size} of $total",
            )
        }

        if (!error.isNullOrBlank()) {
            item { CtErrorBanner(message = error, onRetry = onSearchSubmit) }
        }

        if (loading && records.isEmpty()) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(CtSpacing.xs)) {
                    CtSkeletonCard(96)
                    CtSkeletonCard(96)
                    CtSkeletonCard(96)
                }
            }
        } else if (filtered.isEmpty()) {
            item { CtEmptyState("No laboratory records match the current filter.") }
        } else {
            items(filtered, key = { it.id }) { rec ->
                StructuredRecordCard(record = rec, onClick = { onSelectRecord(rec) })
            }
        }
    }
}

@Composable
fun RecordDetailDialog(
    record: LabRecordSummary,
    events: List<ApprovalTimelineEventItem>,
    loading: Boolean,
    error: String?,
    onDismiss: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Text(record.applicationRef, style = MaterialTheme.typography.titleMedium)
                        Surface(
                            color = MaterialTheme.colorScheme.surfaceVariant,
                            shape = MaterialTheme.shapes.extraSmall,
                        ) {
                            Text(
                                text = "Rev ${record.revisionNumber}",
                                style = MaterialTheme.typography.labelSmall,
                                modifier = Modifier.padding(horizontal = 5.dp, vertical = 1.dp),
                            )
                        }
                    }
                    Text(
                        text = "${record.sampleId} • ${record.category}",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                IconButton(onClick = onDismiss) {
                    Icon(Icons.Outlined.Close, contentDescription = "Close")
                }
            }
        },
        text = {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                item {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("Workflow Status", style = MaterialTheme.typography.bodySmall)
                        CtStatusBadge(record.workflowStatus)
                    }
                    KeyValueLine("Test Date", record.testDate)
                    KeyValueLine("Shift", record.shift)
                    KeyValueLine("Submitted By", record.submittedByName)
                }

                if (!record.returnRemarks.isNullOrBlank()) {
                    item {
                        Surface(
                            color = CtColors.ErrorBg,
                            shape = MaterialTheme.shapes.small,
                            border = BorderStroke(1.dp, CtColors.ErrorBorder),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text(
                                text = "Return Reason: ${record.returnRemarks}",
                                style = MaterialTheme.typography.bodySmall,
                                color = CtColors.ErrorText,
                                modifier = Modifier.padding(8.dp),
                            )
                        }
                    }
                }

                item {
                    HorizontalDivider()
                    Text("Chemical Parameters", style = MaterialTheme.typography.titleSmall)
                    val params = listOf(
                        "LOI (%)" to record.loi?.let { "%.2f".format(it) },
                        "SO₃ (%)" to record.so3?.let { "%.2f".format(it) },
                        "SiO₂ (%)" to record.silica?.let { "%.2f".format(it) },
                        "Al₂O₃ (%)" to record.alumina?.let { "%.2f".format(it) },
                        "Fe₂O₃ (%)" to record.iron?.let { "%.2f".format(it) },
                        "CaO (%)" to record.lime?.let { "%.2f".format(it) },
                        "MgO (%)" to record.magnesia?.let { "%.2f".format(it) },
                        "Cl⁻ (%)" to record.chloride?.let { "%.4f".format(it) },
                    ).filter { it.second != null }

                    if (params.isEmpty()) {
                        Text("No scalar chemical measurements recorded.", style = MaterialTheme.typography.bodySmall)
                    } else {
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            params.forEach { (k, v) -> KeyValueLine(k, v ?: "—") }
                        }
                    }
                }

                item {
                    HorizontalDivider()
                    Text("Approval & Revision Timeline", style = MaterialTheme.typography.titleSmall)
                }

                if (loading) {
                    item {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                            Text("Loading revision events...", style = MaterialTheme.typography.bodySmall)
                        }
                    }
                } else if (!error.isNullOrBlank()) {
                    item { Text(error, style = MaterialTheme.typography.bodySmall, color = CtColors.ErrorText) }
                } else if (events.isEmpty()) {
                    item { Text("No workflow events recorded.", style = MaterialTheme.typography.bodySmall) }
                } else {
                    items(events, key = { it.id }) { evt ->
                        Surface(
                            color = MaterialTheme.colorScheme.surfaceVariant,
                            shape = MaterialTheme.shapes.small,
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Column(
                                modifier = Modifier.padding(8.dp),
                                verticalArrangement = Arrangement.spacedBy(2.dp),
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                ) {
                                    Text(
                                        text = evt.eventType.replace('_', ' '),
                                        style = MaterialTheme.typography.labelSmall,
                                        fontWeight = FontWeight.Bold,
                                    )
                                    Text(
                                        text = "Rev ${evt.revisionNumber}",
                                        style = MaterialTheme.typography.labelSmall,
                                    )
                                }
                                Text(
                                    text = "${evt.actorName} (${evt.actorRole.replace('_', ' ')})",
                                    style = MaterialTheme.typography.bodySmall,
                                )
                                if (!evt.remarks.isNullOrBlank()) {
                                    Text(
                                        text = "\"${evt.remarks}\"",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) { Text("Close") }
        },
    )
}

@Composable
private fun KeyValueLine(label: String, value: String) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 2.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.SemiBold)
    }
}

