package `in`.chittortech.lims.qamanager.ui.screens

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.input.ImeAction
import `in`.chittortech.lims.qamanager.network.LabRecordSummary
import `in`.chittortech.lims.qamanager.ui.components.CtEmptyState
import `in`.chittortech.lims.qamanager.ui.components.CtErrorBanner
import `in`.chittortech.lims.qamanager.ui.components.CtSectionHeader
import `in`.chittortech.lims.qamanager.ui.components.CtSkeletonCard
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

    val statusFilters = remember {
        listOf(
            "all" to "All",
            "pending_qa_approval" to "Pending QA",
            "returned_for_correction" to "Returned",
            "finalized" to "Finalized",
        )
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(CtSpacing.md),
        verticalArrangement = Arrangement.spacedBy(CtSpacing.sm),
    ) {
        item {
            OutlinedTextField(
                value = searchQuery,
                onValueChange = onSearchChange,
                placeholder = { Text("Search ref, sample, category", maxLines = 1) },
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
