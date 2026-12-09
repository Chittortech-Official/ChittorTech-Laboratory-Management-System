package `in`.chittortech.lims.qamanager.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import `in`.chittortech.lims.qamanager.network.ApprovalTimelineEventItem
import `in`.chittortech.lims.qamanager.network.LabRecordSummary
import `in`.chittortech.lims.qamanager.ui.components.CtStatusBadge
import `in`.chittortech.lims.qamanager.ui.theme.CtColors
import `in`.chittortech.lims.qamanager.ui.theme.CtSpacing
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

private data class ParameterCell(
    val label: String,
    val value: String,
    val unit: String = "",
)

@Composable
fun RecordDetailDialog(
    record: LabRecordSummary,
    events: List<ApprovalTimelineEventItem>,
    loading: Boolean,
    error: String?,
    onDismiss: () -> Unit,
) {
    val chemicalParams = remember(record) {
        buildList {
            record.loi?.let { add(ParameterCell("Loss on Ignition (LOI)", fmt(it, 2), "%")) }
            record.ir?.let { add(ParameterCell("Insoluble Residue (IR)", fmt(it, 2), "%")) }
            record.so3?.let { add(ParameterCell("Sulphur Trioxide (SO₃)", fmt(it, 2), "%")) }
            record.silica?.let { add(ParameterCell("Silica (SiO₂)", fmt(it, 2), "%")) }
            record.alumina?.let { add(ParameterCell("Alumina (Al₂O₃)", fmt(it, 2), "%")) }
            record.iron?.let { add(ParameterCell("Iron Oxide (Fe₂O₃)", fmt(it, 2), "%")) }
            record.lime?.let { add(ParameterCell("Lime (CaO)", fmt(it, 2), "%")) }
            record.magnesia?.let { add(ParameterCell("Magnesia (MgO)", fmt(it, 2), "%")) }
            record.k2o?.let { add(ParameterCell("Potassium Oxide (K₂O)", fmt(it, 3), "%")) }
            record.na2o?.let { add(ParameterCell("Sodium Oxide (Na₂O)", fmt(it, 3), "%")) }
            record.chloride?.let { add(ParameterCell("Chloride (Cl⁻)", fmt(it, 4), "%")) }
            record.freeLime?.let { add(ParameterCell("Free Lime", fmt(it, 2), "%")) }
        }
    }

    val mechanicalParams = remember(record) {
        val m = record.mechanical
        buildList {
            m.blaine?.let { add(ParameterCell("Blaine Fineness", fmt(it, 0), "m²/kg")) }
            m.consistency?.let { add(ParameterCell("Std. Consistency", fmt(it, 1), "%")) }
            m.initialSettingTime?.let { add(ParameterCell("Initial Setting", fmt(it, 0), "min")) }
            m.finalSettingTime?.let { add(ParameterCell("Final Setting", fmt(it, 0), "min")) }
            m.leChatelier?.let { add(ParameterCell("Le Chatelier", fmt(it, 1), "mm")) }
            m.autoclave?.let { add(ParameterCell("Autoclave Exp.", fmt(it, 2), "%")) }
            m.strength1d?.let { add(ParameterCell("1-Day Strength", fmt(it, 1), "MPa")) }
            m.strength3d?.let { add(ParameterCell("3-Day Strength", fmt(it, 1), "MPa")) }
            m.strength7d?.let { add(ParameterCell("7-Day Strength", fmt(it, 1), "MPa")) }
            m.strength28d?.let { add(ParameterCell("28-Day Strength", fmt(it, 1), "MPa")) }
        }
    }

    val calculatedParams = remember(record) {
        val c = record.calculated
        buildList {
            c.lsf?.let { add(ParameterCell("LSF", fmt(it, 2))) }
            c.sm?.let { add(ParameterCell("Silica Modulus (SM)", fmt(it, 2))) }
            c.am?.let { add(ParameterCell("Alumina Modulus (AM)", fmt(it, 2))) }
            c.na2oEq?.let { add(ParameterCell("Na₂O Equivalent", fmt(it, 3), "%")) }
            c.cv?.let { add(ParameterCell("Coating Value (CV)", fmt(it, 2))) }
            c.lv?.let { add(ParameterCell("Liquid Value (LV)", fmt(it, 2))) }
            c.totalOxides?.let { add(ParameterCell("Total Oxides", fmt(it, 2), "%")) }
            c.c3s?.let { add(ParameterCell("C₃S", fmt(it, 2), "%")) }
            c.c2s?.let { add(ParameterCell("C₂S", fmt(it, 2), "%")) }
            c.c3a?.let { add(ParameterCell("C₃A", fmt(it, 2), "%")) }
            c.c4af?.let { add(ParameterCell("C₄AF", fmt(it, 2), "%")) }
        }
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(
            usePlatformDefaultWidth = false,
            decorFitsSystemWindows = false,
        ),
    ) {
        Scaffold(
            containerColor = MaterialTheme.colorScheme.background,
            topBar = {
                Surface(
                    color = MaterialTheme.colorScheme.surface,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .statusBarsPadding()
                            .padding(horizontal = CtSpacing.xs, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        IconButton(onClick = onDismiss) {
                            Icon(
                                imageVector = Icons.AutoMirrored.Outlined.ArrowBack,
                                contentDescription = "Back",
                            )
                        }
                        Column(modifier = Modifier.weight(1f)) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                Text(
                                    text = record.applicationRef,
                                    style = MaterialTheme.typography.titleMedium,
                                    fontWeight = FontWeight.Bold,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f, fill = false),
                                )
                                Surface(
                                    color = MaterialTheme.colorScheme.surfaceVariant,
                                    shape = MaterialTheme.shapes.extraSmall,
                                ) {
                                    Text(
                                        text = "Rev ${record.revisionNumber}",
                                        style = MaterialTheme.typography.labelSmall,
                                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
                                    )
                                }
                                if (record.isLocked) {
                                    Icon(
                                        imageVector = Icons.Outlined.Lock,
                                        contentDescription = "Locked",
                                        tint = CtColors.SuccessText,
                                        modifier = Modifier.size(14.dp),
                                    )
                                }
                            }
                            Text(
                                text = "Sample ${record.sampleId} • ${record.category}",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        CtStatusBadge(record.workflowStatus)
                        Spacer(modifier = Modifier.width(CtSpacing.xs))
                    }
                }
            },
        ) { innerPadding ->
            LazyColumn(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding)
                    .navigationBarsPadding(),
                contentPadding = PaddingValues(CtSpacing.md),
                verticalArrangement = Arrangement.spacedBy(CtSpacing.sm),
            ) {
                // Return Reason Callout (if present)
                if (!record.returnRemarks.isNullOrBlank()) {
                    item {
                        Surface(
                            color = CtColors.ErrorBg,
                            shape = MaterialTheme.shapes.medium,
                            border = BorderStroke(1.dp, CtColors.ErrorBorder),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Row(
                                modifier = Modifier.padding(CtSpacing.sm),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.Top,
                            ) {
                                Icon(
                                    imageVector = Icons.Outlined.WarningAmber,
                                    contentDescription = null,
                                    tint = CtColors.ErrorText,
                                    modifier = Modifier.size(18.dp),
                                )
                                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(
                                        text = "Returned for Correction" +
                                            (record.returnedByName?.let { " by $it" } ?: ""),
                                        style = MaterialTheme.typography.labelMedium,
                                        color = CtColors.ErrorText,
                                        fontWeight = FontWeight.Bold,
                                    )
                                    Text(
                                        text = record.returnRemarks,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = CtColors.ErrorText,
                                    )
                                }
                            }
                        }
                    }
                }

                // 1. Record Overview
                item {
                    DetailSectionCard(title = "Record Overview") {
                        DetailKeyValueRow("Reference Number", record.applicationRef)
                        DetailKeyValueRow("Sample Identification", record.sampleId)
                        DetailKeyValueRow("Laboratory Category", record.category)
                        DetailKeyValueRow("Sample Test Date", record.testDate.ifBlank { "—" })
                        DetailKeyValueRow("Shift", record.shift)
                        DetailKeyValueRow("Revision", "Revision ${record.revisionNumber}")
                        DetailKeyValueRow("Record Lock", if (record.isLocked) "Finalized & Locked" else "Active")
                    }
                }

                // 2. Sample & Assignment Information
                item {
                    DetailSectionCard(title = "Sample & Assignment Information") {
                        record.benchFormType?.let {
                            DetailKeyValueRow("Testing Protocol", formatBenchFormType(it))
                        }
                        DetailKeyValueRow("Submitted By", record.submittedByName)
                        record.submittedAt?.let { DetailKeyValueRow("Submitted At", formatIsoTimestamp(it)) }
                        record.techReviewedByName?.let { DetailKeyValueRow("Technical Reviewer", it) }
                        record.techReviewedAt?.let { DetailKeyValueRow("Tech Reviewed At", formatIsoTimestamp(it)) }
                        record.qaReviewedByName?.let { DetailKeyValueRow("QA Reviewer", it) }
                        record.qaReviewedAt?.let { DetailKeyValueRow("QA Reviewed At", formatIsoTimestamp(it)) }
                        record.testingStartDate?.let { DetailKeyValueRow("Testing Started", it) }
                        record.testingCompletedDate?.let { DetailKeyValueRow("Testing Completed", it) }
                        record.notes?.let {
                            HorizontalDivider(
                                color = MaterialTheme.colorScheme.outlineVariant,
                                modifier = Modifier.padding(vertical = 4.dp),
                            )
                            Text(
                                text = "Laboratory Notes",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Text(
                                text = it,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurface,
                            )
                        }
                    }
                }

                // 3. Chemical Testing
                if (chemicalParams.isNotEmpty()) {
                    item {
                        DetailSectionCard(title = "Chemical Testing") {
                            ParameterGrid(chemicalParams)
                        }
                    }
                }

                // 4. Mechanical Testing
                if (mechanicalParams.isNotEmpty()) {
                    item {
                        DetailSectionCard(title = "Mechanical Testing") {
                            ParameterGrid(mechanicalParams)
                        }
                    }
                }

                // 5. Calculated Parameters
                if (calculatedParams.isNotEmpty()) {
                    item {
                        DetailSectionCard(title = "Calculated Parameters") {
                            ParameterGrid(calculatedParams)
                        }
                    }
                }

                // Flagged Parameter Defects (if any)
                if (record.defectDetails.isNotEmpty()) {
                    item {
                        DetailSectionCard(title = "Flagged Parameter Remarks (${record.defectDetails.size})") {
                            record.defectDetails.forEachIndexed { idx, d ->
                                if (idx > 0) {
                                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                                }
                                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                    ) {
                                        Text(
                                            text = "${d.label}${if (d.unit.isNotBlank()) " (${d.unit})" else ""}",
                                            style = MaterialTheme.typography.labelMedium,
                                            fontWeight = FontWeight.SemiBold,
                                        )
                                        d.originalValue?.let {
                                            Text(
                                                text = "Recorded: $it",
                                                style = MaterialTheme.typography.labelSmall,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            )
                                        }
                                    }
                                    Text(
                                        text = d.remark,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = CtColors.ErrorText,
                                    )
                                }
                            }
                        }
                    }
                }

                // 6. Approval & Revision Information
                item {
                    DetailSectionCard(title = "Approval & Revision History") {
                        when {
                            loading -> {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    modifier = Modifier.padding(vertical = 4.dp),
                                ) {
                                    CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                                    Text(
                                        text = "Loading revision timeline...",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                            }
                            !error.isNullOrBlank() -> {
                                Text(
                                    text = error,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = CtColors.ErrorText,
                                )
                            }
                            events.isEmpty() -> {
                                Text(
                                    text = "No approval workflow events recorded yet.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    }
                }

                if (!loading && error.isNullOrBlank() && events.isNotEmpty()) {
                    items(events, key = { it.id }) { evt ->
                        TimelineEventCard(evt)
                    }
                }
            }
        }
    }
}

@Composable
private fun DetailSectionCard(
    title: String,
    content: @Composable () -> Unit,
) {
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
            Text(
                text = title,
                style = MaterialTheme.typography.titleSmall,
                color = MaterialTheme.colorScheme.onSurface,
                fontWeight = FontWeight.Bold,
            )
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            content()
        }
    }
}

@Composable
private fun DetailKeyValueRow(label: String, value: String) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 2.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.Top,
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.weight(0.46f),
        )
        Text(
            text = value,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurface,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.weight(0.54f),
        )
    }
}

@Composable
private fun ParameterGrid(params: List<ParameterCell>) {
    val rows = remember(params) { params.chunked(2) }
    Column(verticalArrangement = Arrangement.spacedBy(CtSpacing.xs)) {
        rows.forEach { pair ->
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(CtSpacing.xs),
            ) {
                pair.forEach { cell ->
                    Surface(
                        modifier = Modifier.weight(1f),
                        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f),
                        shape = MaterialTheme.shapes.small,
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    ) {
                        Column(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                            verticalArrangement = Arrangement.spacedBy(2.dp),
                        ) {
                            Text(
                                text = cell.label,
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                text = if (cell.unit.isNotBlank()) "${cell.value} ${cell.unit}" else cell.value,
                                style = MaterialTheme.typography.titleSmall,
                                color = MaterialTheme.colorScheme.onSurface,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                    }
                }
                if (pair.size == 1) {
                    Spacer(modifier = Modifier.weight(1f))
                }
            }
        }
    }
}

@Composable
private fun TimelineEventCard(evt: ApprovalTimelineEventItem) {
    val dotColor: Color = when {
        evt.eventType.contains("RETURNED", ignoreCase = true) -> CtColors.ErrorText
        evt.eventType.contains("APPROVED", ignoreCase = true) ||
            evt.eventType.contains("FINALIZED", ignoreCase = true) -> CtColors.SuccessText
        else -> MaterialTheme.colorScheme.primary
    }

    Surface(
        modifier = Modifier.fillMaxWidth(),
        color = MaterialTheme.colorScheme.surface,
        shape = MaterialTheme.shapes.medium,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
    ) {
        Row(
            modifier = Modifier.padding(CtSpacing.sm),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.Top,
        ) {
            Box(
                modifier = Modifier
                    .padding(top = 4.dp)
                    .size(10.dp)
                    .clip(CircleShape)
                    .background(dotColor),
            )
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(3.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = formatEventType(evt.eventType),
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurface,
                        fontWeight = FontWeight.Bold,
                    )
                    Text(
                        text = "Rev ${evt.revisionNumber}",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Text(
                    text = "${evt.actorName} (${formatRole(evt.actorRole)})",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurface,
                )
                if (evt.createdAt.isNotBlank()) {
                    Text(
                        text = formatIsoTimestamp(evt.createdAt),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                if (!evt.remarks.isNullOrBlank()) {
                    Spacer(modifier = Modifier.height(2.dp))
                    Surface(
                        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f),
                        shape = MaterialTheme.shapes.extraSmall,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text(
                            text = evt.remarks,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp),
                        )
                    }
                }
            }
        }
    }
}

private fun fmt(v: Double, decimals: Int): String = "%.${decimals}f".format(Locale.US, v)

private fun formatBenchFormType(raw: String): String = when (raw.lowercase(Locale.US)) {
    "chemical_opc" -> "Chemical Analysis (OPC)"
    "chemical_ppc" -> "Chemical Analysis (PPC)"
    "mechanical" -> "Mechanical Testing"
    else -> raw.replace('_', ' ').replaceFirstChar { it.uppercase() }
}

private fun formatEventType(raw: String): String =
    raw.lowercase(Locale.US)
        .split('_')
        .joinToString(" ") { w -> w.replaceFirstChar { it.uppercase() } }

private fun formatRole(raw: String): String = when (raw.lowercase(Locale.US)) {
    "qa_manager" -> "QA Manager"
    "technical_manager" -> "Technical Manager"
    "tester" -> "Lab Tester"
    else -> raw.replace('_', ' ').replaceFirstChar { it.uppercase() }
}

private fun formatIsoTimestamp(raw: String): String {
    val patterns = listOf(
        "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
        "yyyy-MM-dd'T'HH:mm:ss'Z'",
        "yyyy-MM-dd'T'HH:mm:ss.SSSXXX",
        "yyyy-MM-dd'T'HH:mm:ssXXX",
    )
    for (p in patterns) {
        try {
            val inFmt = SimpleDateFormat(p, Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }
            val d = inFmt.parse(raw) ?: continue
            val outFmt = SimpleDateFormat("dd MMM yyyy, hh:mm a", Locale.getDefault())
            return outFmt.format(d)
        } catch (_: Exception) {
        }
    }
    return raw
}

