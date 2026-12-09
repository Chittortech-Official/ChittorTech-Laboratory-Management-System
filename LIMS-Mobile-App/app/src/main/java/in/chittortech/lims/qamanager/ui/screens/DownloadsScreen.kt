package `in`.chittortech.lims.qamanager.ui.screens

import android.widget.Toast
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.ArrowForward
import androidx.compose.material.icons.automirrored.outlined.OpenInNew
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.FileDownload
import androidx.compose.material.icons.outlined.FilterAlt
import androidx.compose.material.icons.outlined.GridOn
import androidx.compose.material.icons.outlined.PictureAsPdf
import androidx.compose.material.icons.outlined.RestartAlt
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material.icons.outlined.TableChart
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import `in`.chittortech.lims.qamanager.export.ExportedFileResult
import `in`.chittortech.lims.qamanager.export.LimsReportExporter
import `in`.chittortech.lims.qamanager.network.LabRecordSummary
import `in`.chittortech.lims.qamanager.network.QaManagerSessionInfo
import `in`.chittortech.lims.qamanager.ui.components.CtEmptyState
import `in`.chittortech.lims.qamanager.ui.components.CtErrorBanner
import `in`.chittortech.lims.qamanager.ui.components.CtSectionHeader
import `in`.chittortech.lims.qamanager.ui.components.CtSkeletonCard
import `in`.chittortech.lims.qamanager.ui.components.CtStatusBadge
import `in`.chittortech.lims.qamanager.ui.theme.CtColors
import `in`.chittortech.lims.qamanager.ui.theme.CtSpacing
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.util.Calendar
import java.util.Locale

private enum class WizardStep(val title: String) {
    YEAR("Select Year"),
    MONTH("Select Month"),
    PERIOD("Date Period"),
    CATEGORY("Categories"),
    FORMAT("Export Format"),
    REVIEW("Review & Export"),
}

private enum class PeriodMode(val label: String, val desc: String) {
    ENTIRE_MONTH("Entire Month", "Include all testing dates in the selected month"),
    SPECIFIC_DATE("Specific Date", "Filter records for a single date"),
    CUSTOM_RANGE("Custom Range", "Select start and end dates within the month"),
}

private enum class CategoryMode(val label: String) {
    ALL("All Categories"),
    SINGLE("Single Category"),
    MULTIPLE("Multiple Categories"),
}

private enum class ExportFormat(
    val key: String,
    val label: String,
    val ext: String,
    val desc: String,
    val icon: ImageVector,
) {
    PDF("pdf", "PDF Report", ".pdf", "Formatted A4 landscape quality report with ChittorTech header", Icons.Outlined.PictureAsPdf),
    XLSX("xlsx", "Excel Workbook", ".xlsx", "OpenXML spreadsheet with styled header & numeric oxide columns", Icons.Outlined.GridOn),
    CSV("csv", "CSV Spreadsheet", ".csv", "UTF-8 comma-separated file for Excel, Sheets & ERP tools", Icons.Outlined.TableChart),
}

private val SHORT_MONTHS = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
private val FULL_MONTHS = listOf(
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
)
private val GENERATION_STAGES = listOf(
    "Retrieving authorized laboratory records",
    "Preparing report data",
    "Formatting report layout",
    "Generating downloadable file",
)

@Composable
fun DownloadsScreen(
    loading: Boolean,
    error: String?,
    session: QaManagerSessionInfo,
    records: List<LabRecordSummary>,
    onRetry: () -> Unit,
    onSelectRecord: (LabRecordSummary) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    val currentYear = remember { Calendar.getInstance().get(Calendar.YEAR) }
    val currentMonthIdx = remember { Calendar.getInstance().get(Calendar.MONTH) } // 0..11

    // Wizard navigation + directional animation
    var step by remember { mutableStateOf(WizardStep.YEAR) }
    var goingForward by remember { mutableStateOf(true) }

    // Wizard selections
    var selectedYear by remember { mutableIntStateOf(currentYear) }
    var selectedMonth by remember { mutableStateOf<Int?>(currentMonthIdx) } // null = Entire Year
    var periodMode by remember { mutableStateOf(PeriodMode.ENTIRE_MONTH) }
    var specificDate by remember { mutableStateOf("") }
    var rangeStart by remember { mutableStateOf("") }
    var rangeEnd by remember { mutableStateOf("") }
    var categoryMode by remember { mutableStateOf(CategoryMode.ALL) }
    var selectedCategories by remember { mutableStateOf<Set<String>>(emptySet()) }
    var categorySearch by remember { mutableStateOf("") }
    var exportFormat by remember { mutableStateOf(ExportFormat.PDF) }

    // Staged generation + confirmation state
    var isGenerating by remember { mutableStateOf(false) }
    var stageIndex by remember { mutableIntStateOf(0) }
    var lastExport by remember { mutableStateOf<ExportedFileResult?>(null) }
    var exportError by remember { mutableStateOf<String?>(null) }

    val availableYears = remember(records, currentYear) {
        val fromRecords = records.mapNotNull { it.testDate.take(4).toIntOrNull() }
        (fromRecords + currentYear + (currentYear - 1)).distinct().sortedDescending()
    }

    val yearRecords = remember(records, selectedYear) {
        val prefix = "$selectedYear-"
        records.filter { it.testDate.startsWith(prefix) }
    }

    val monthCounts = remember(yearRecords) {
        (0..11).associateWith { m ->
            val mPrefix = "%04d-%02d".format(Locale.US, selectedYear, m + 1)
            yearRecords.count { it.testDate.startsWith(mPrefix) }
        }
    }

    val monthRecords = remember(yearRecords, selectedMonth, selectedYear) {
        val m = selectedMonth
        if (m == null) yearRecords
        else {
            val prefix = "%04d-%02d".format(Locale.US, selectedYear, m + 1)
            yearRecords.filter { it.testDate.startsWith(prefix) }
        }
    }

    val availableMonthDates = remember(monthRecords) {
        monthRecords.mapNotNull { it.testDate.take(10).takeIf { d -> d.length == 10 } }.distinct().sorted()
    }

    val periodFiltered = remember(monthRecords, selectedMonth, periodMode, specificDate, rangeStart, rangeEnd) {
        if (selectedMonth == null || periodMode == PeriodMode.ENTIRE_MONTH) {
            monthRecords
        } else if (periodMode == PeriodMode.SPECIFIC_DATE) {
            if (specificDate.isBlank()) monthRecords else monthRecords.filter { it.testDate.startsWith(specificDate) }
        } else {
            monthRecords.filter { r ->
                val d = r.testDate.take(10)
                val geStart = rangeStart.isBlank() || d >= rangeStart
                val leEnd = rangeEnd.isBlank() || d <= rangeEnd
                geStart && leEnd
            }
        }
    }

    val availableCategories = remember(periodFiltered) {
        periodFiltered.map { it.category }.filter { it.isNotBlank() }.distinct().sorted()
    }

    val finalFiltered = remember(periodFiltered, categoryMode, selectedCategories) {
        if (categoryMode == CategoryMode.ALL || selectedCategories.isEmpty()) {
            periodFiltered
        } else {
            periodFiltered.filter { it.category in selectedCategories }
        }
    }

    val activeSteps = remember(selectedMonth) {
        if (selectedMonth == null) {
            listOf(WizardStep.YEAR, WizardStep.MONTH, WizardStep.CATEGORY, WizardStep.FORMAT, WizardStep.REVIEW)
        } else {
            WizardStep.entries
        }
    }

    val currentStepPos = activeSteps.indexOf(step).coerceAtLeast(0)
    val animatedProgress by animateFloatAsState(
        targetValue = (currentStepPos + 1).toFloat() / activeSteps.size.toFloat(),
        animationSpec = tween(durationMillis = 320, easing = FastOutSlowInEasing),
        label = "wizardProgress",
    )

    fun goNext() {
        val idx = activeSteps.indexOf(step)
        if (idx in 0 until activeSteps.lastIndex) {
            goingForward = true
            step = activeSteps[idx + 1]
        }
    }

    fun goBack() {
        val idx = activeSteps.indexOf(step)
        if (idx > 0) {
            goingForward = false
            step = activeSteps[idx - 1]
        }
    }

    fun resetWizard() {
        goingForward = false
        step = WizardStep.YEAR
        lastExport = null
        exportError = null
        isGenerating = false
    }

    fun generateReport() {
        if (isGenerating) return
        if (finalFiltered.isEmpty()) {
            exportError = "No records match your selected Year/Month/Category filters."
            return
        }
        scope.launch {
            isGenerating = true
            exportError = null
            lastExport = null

            for (i in GENERATION_STAGES.indices) {
                stageIndex = i
                delay(240L)
            }

            val res = when (exportFormat) {
                ExportFormat.PDF -> LimsReportExporter.exportSummaryPdf(
                    context = context,
                    records = finalFiltered,
                    qaManagerName = session.fullName.ifBlank { session.email },
                    plantName = session.plantName,
                )
                ExportFormat.XLSX -> LimsReportExporter.exportXlsx(context, finalFiltered)
                ExportFormat.CSV -> LimsReportExporter.exportCsv(context, finalFiltered)
            }

            res.onSuccess { exported ->
                lastExport = exported
                Toast.makeText(context, "Saved: ${exported.fileName}", Toast.LENGTH_SHORT).show()
            }.onFailure { err ->
                exportError = err.message ?: "Failed to generate report."
            }
            isGenerating = false
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(CtSpacing.md),
        verticalArrangement = Arrangement.spacedBy(CtSpacing.sm),
    ) {
        item {
            CtSectionHeader(
                title = "Guided Report Downloads",
                trailing = "Step ${currentStepPos + 1} of ${activeSteps.size}",
            )
        }

        if (!error.isNullOrBlank()) {
            item { CtErrorBanner(message = error, onRetry = onRetry) }
        }

        if (loading && records.isEmpty()) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(CtSpacing.xs)) {
                    CtSkeletonCard(96)
                    CtSkeletonCard(180)
                }
            }
        } else {
            // Stepper Header + Animated Progress Bar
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
                            modifier = Modifier
                                .fillMaxWidth()
                                .horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            activeSteps.forEachIndexed { idx, s ->
                                val isActive = s == step
                                val isDone = idx < currentStepPos
                                Surface(
                                    onClick = {
                                        if (!isGenerating) {
                                            goingForward = idx > currentStepPos
                                            step = s
                                        }
                                    },
                                    shape = MaterialTheme.shapes.small,
                                    color = when {
                                        isActive -> MaterialTheme.colorScheme.primary
                                        isDone -> MaterialTheme.colorScheme.secondaryContainer
                                        else -> MaterialTheme.colorScheme.surfaceVariant
                                    },
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                                    ) {
                                        if (isDone) {
                                            Icon(
                                                imageVector = Icons.Outlined.Check,
                                                contentDescription = null,
                                                tint = MaterialTheme.colorScheme.onSecondaryContainer,
                                                modifier = Modifier.size(13.dp),
                                            )
                                        }
                                        Text(
                                            text = "${idx + 1}. ${s.title}",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = when {
                                                isActive -> MaterialTheme.colorScheme.onPrimary
                                                isDone -> MaterialTheme.colorScheme.onSecondaryContainer
                                                else -> MaterialTheme.colorScheme.onSurfaceVariant
                                            },
                                            fontWeight = if (isActive || isDone) FontWeight.Bold else FontWeight.Medium,
                                            maxLines = 1,
                                        )
                                    }
                                }
                            }
                        }

                        LinearProgressIndicator(
                            progress = { animatedProgress },
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(5.dp)
                                .clip(CircleShape),
                            color = CtColors.TealPrimary,
                            trackColor = MaterialTheme.colorScheme.surfaceVariant,
                            strokeCap = StrokeCap.Round,
                        )
                    }
                }
            }

            // Animated Step Body Card (GSAP-equivalent directional slide + fade)
            item {
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    color = MaterialTheme.colorScheme.surface,
                    shape = MaterialTheme.shapes.medium,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                ) {
                    Column(
                        modifier = Modifier.padding(CtSpacing.md),
                        verticalArrangement = Arrangement.spacedBy(CtSpacing.sm),
                    ) {
                        AnimatedContent(
                            targetState = step,
                            transitionSpec = {
                                val enter = slideInHorizontally(
                                    animationSpec = tween(260, easing = FastOutSlowInEasing),
                                    initialOffsetX = { w -> if (goingForward) w / 4 else -w / 4 },
                                ) + fadeIn(tween(220))
                                val exit = slideOutHorizontally(
                                    animationSpec = tween(200, easing = FastOutSlowInEasing),
                                    targetOffsetX = { w -> if (goingForward) -w / 4 else w / 4 },
                                ) + fadeOut(tween(180))
                                enter togetherWith exit
                            },
                            label = "wizardStepTransition",
                        ) { targetStep ->
                            when (targetStep) {
                                WizardStep.YEAR -> Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                    StepHeading(Icons.Outlined.CalendarMonth, "Step 1: Select Reporting Year", "Choose the year for laboratory records")
                                    availableYears.chunked(2).forEach { pair ->
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.spacedBy(CtSpacing.xs),
                                        ) {
                                            pair.forEach { yr ->
                                                val count = records.count { it.testDate.startsWith("$yr-") }
                                                SelectableOptionTile(
                                                    title = yr.toString(),
                                                    subtitle = "$count records",
                                                    selected = selectedYear == yr,
                                                    onClick = { selectedYear = yr },
                                                    modifier = Modifier.weight(1f),
                                                )
                                            }
                                            if (pair.size == 1) Spacer(Modifier.weight(1f))
                                        }
                                    }
                                }

                                WizardStep.MONTH -> Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                    StepHeading(Icons.Outlined.CalendarMonth, "Step 2: Select Month ($selectedYear)", "Select Entire Year or pick a specific month")
                                    SelectableOptionTile(
                                        title = "Entire Year ($selectedYear)",
                                        subtitle = "All 12 months • ${yearRecords.size} records",
                                        selected = selectedMonth == null,
                                        onClick = { selectedMonth = null },
                                        modifier = Modifier.fillMaxWidth(),
                                    )
                                    (0..11).chunked(3).forEach { rowMonths ->
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.spacedBy(CtSpacing.xs),
                                        ) {
                                            rowMonths.forEach { m ->
                                                val c = monthCounts[m] ?: 0
                                                SelectableOptionTile(
                                                    title = SHORT_MONTHS[m],
                                                    subtitle = "$c rec",
                                                    selected = selectedMonth == m,
                                                    onClick = {
                                                        selectedMonth = m
                                                        val first = availableMonthDates.firstOrNull().orEmpty()
                                                        val last = availableMonthDates.lastOrNull().orEmpty()
                                                        if (specificDate.isBlank()) specificDate = last
                                                        if (rangeStart.isBlank()) rangeStart = first
                                                        if (rangeEnd.isBlank()) rangeEnd = last
                                                    },
                                                    modifier = Modifier.weight(1f),
                                                )
                                            }
                                        }
                                    }
                                }

                                WizardStep.PERIOD -> Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                    val mTitle = selectedMonth?.let { FULL_MONTHS[it] } ?: "Month"
                                    StepHeading(Icons.Outlined.CalendarMonth, "Step 3: Date Period ($mTitle $selectedYear)", "Choose full month, a single date, or custom range")
                                    PeriodMode.entries.forEach { mode ->
                                        SelectableOptionTile(
                                            title = mode.label,
                                            subtitle = mode.desc,
                                            selected = periodMode == mode,
                                            onClick = { periodMode = mode },
                                            modifier = Modifier.fillMaxWidth(),
                                        )
                                    }
                                    if (periodMode == PeriodMode.SPECIFIC_DATE && availableMonthDates.isNotEmpty()) {
                                        Text("Available Dates in $mTitle:", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                        Row(
                                            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                                        ) {
                                            availableMonthDates.forEach { d ->
                                                FilterChip(
                                                    selected = specificDate == d,
                                                    onClick = { specificDate = d },
                                                    label = { Text(d, style = MaterialTheme.typography.labelSmall) },
                                                )
                                            }
                                        }
                                    } else if (periodMode == PeriodMode.CUSTOM_RANGE) {
                                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(CtSpacing.xs)) {
                                            OutlinedTextField(
                                                value = rangeStart,
                                                onValueChange = { rangeStart = it },
                                                label = { Text("From (YYYY-MM-DD)") },
                                                singleLine = true,
                                                modifier = Modifier.weight(1f),
                                            )
                                            OutlinedTextField(
                                                value = rangeEnd,
                                                onValueChange = { rangeEnd = it },
                                                label = { Text("To (YYYY-MM-DD)") },
                                                singleLine = true,
                                                modifier = Modifier.weight(1f),
                                            )
                                        }
                                    }
                                }

                                WizardStep.CATEGORY -> Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                    StepHeading(Icons.Outlined.FilterAlt, "Step 4: Testing Categories", "${periodFiltered.size} records in selected date window")
                                    Row(
                                        modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    ) {
                                        CategoryMode.entries.forEach { mode ->
                                            FilterChip(
                                                selected = categoryMode == mode,
                                                onClick = {
                                                    categoryMode = mode
                                                    if (mode == CategoryMode.ALL) selectedCategories = emptySet()
                                                    else if (mode == CategoryMode.SINGLE && selectedCategories.size > 1) {
                                                        selectedCategories = setOf(selectedCategories.first())
                                                    }
                                                },
                                                label = { Text(mode.label, style = MaterialTheme.typography.labelSmall) },
                                            )
                                        }
                                    }
                                    if (categoryMode != CategoryMode.ALL) {
                                        OutlinedTextField(
                                            value = categorySearch,
                                            onValueChange = { categorySearch = it },
                                            placeholder = { Text("Filter categories...", maxLines = 1) },
                                            leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null) },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth(),
                                        )
                                        val shownCats = availableCategories.filter {
                                            categorySearch.isBlank() || it.contains(categorySearch, ignoreCase = true)
                                        }
                                        shownCats.forEach { cat ->
                                            val checked = cat in selectedCategories
                                            Row(
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .clickable {
                                                        selectedCategories = if (categoryMode == CategoryMode.SINGLE) {
                                                            setOf(cat)
                                                        } else {
                                                            if (checked) selectedCategories - cat else selectedCategories + cat
                                                        }
                                                    }
                                                    .padding(vertical = 4.dp),
                                                verticalAlignment = Alignment.CenterVertically,
                                            ) {
                                                Checkbox(
                                                    checked = checked,
                                                    onCheckedChange = null,
                                                )
                                                Text(
                                                    text = cat,
                                                    style = MaterialTheme.typography.bodySmall,
                                                    modifier = Modifier.weight(1f),
                                                )
                                                Text(
                                                    text = "${periodFiltered.count { it.category == cat }}",
                                                    style = MaterialTheme.typography.labelSmall,
                                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                                )
                                            }
                                        }
                                    }
                                }

                                WizardStep.FORMAT -> Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                    StepHeading(Icons.Outlined.FileDownload, "Step 5: Select Export Format", "Choose PDF Report, Excel (.xlsx), or CSV")
                                    ExportFormat.entries.forEach { fmt ->
                                        SelectableOptionTile(
                                            title = "${fmt.label} (${fmt.ext})",
                                            subtitle = fmt.desc,
                                            selected = exportFormat == fmt,
                                            onClick = { exportFormat = fmt },
                                            icon = fmt.icon,
                                            modifier = Modifier.fillMaxWidth(),
                                        )
                                    }
                                }

                                WizardStep.REVIEW -> Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                    StepHeading(Icons.Outlined.CheckCircle, "Step 6: Review & Generate", "Verify parameters before downloading")
                                    SummaryLine("Reporting Period", selectedMonth?.let { "${FULL_MONTHS[it]} $selectedYear" } ?: "Entire Year $selectedYear")
                                    SummaryLine("Date Scope", if (selectedMonth == null) "All dates" else periodMode.label)
                                    SummaryLine(
                                        "Categories",
                                        if (categoryMode == CategoryMode.ALL || selectedCategories.isEmpty()) "All Categories"
                                        else selectedCategories.joinToString(", "),
                                    )
                                    SummaryLine("Export Format", "${exportFormat.label} (${exportFormat.ext})")
                                    SummaryLine("Matched Records", "${finalFiltered.size} authorized records")

                                    if (isGenerating) {
                                        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                            GENERATION_STAGES.forEachIndexed { idx, label ->
                                                val done = idx < stageIndex
                                                val active = idx == stageIndex
                                                Row(
                                                    verticalAlignment = Alignment.CenterVertically,
                                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                                ) {
                                                    when {
                                                        done -> Icon(Icons.Outlined.CheckCircle, contentDescription = null, tint = CtColors.SuccessText, modifier = Modifier.size(16.dp))
                                                        active -> CircularProgressIndicator(modifier = Modifier.size(15.dp), strokeWidth = 2.dp)
                                                        else -> Spacer(modifier = Modifier.size(16.dp))
                                                    }
                                                    Text(
                                                        text = label,
                                                        style = MaterialTheme.typography.bodySmall,
                                                        fontWeight = if (active) FontWeight.Bold else FontWeight.Normal,
                                                        color = if (done) CtColors.SuccessText else MaterialTheme.colorScheme.onSurface,
                                                    )
                                                }
                                            }
                                        }
                                    }

                                    if (!exportError.isNullOrBlank()) {
                                        Text(
                                            text = exportError!!,
                                            style = MaterialTheme.typography.bodySmall,
                                            color = CtColors.ErrorText,
                                        )
                                    }

                                    lastExport?.let { res ->
                                        Surface(
                                            modifier = Modifier.fillMaxWidth(),
                                            color = CtColors.SuccessBg,
                                            shape = MaterialTheme.shapes.small,
                                            border = BorderStroke(1.dp, CtColors.SuccessBorder),
                                        ) {
                                            Column(
                                                modifier = Modifier.padding(CtSpacing.sm),
                                                verticalArrangement = Arrangement.spacedBy(6.dp),
                                            ) {
                                                Text(
                                                    text = "Saved to Downloads/ChittorTech-LIMS",
                                                    style = MaterialTheme.typography.labelMedium,
                                                    color = CtColors.SuccessText,
                                                    fontWeight = FontWeight.Bold,
                                                )
                                                Text(
                                                    text = "${res.fileName} (${res.recordCount} records)",
                                                    style = MaterialTheme.typography.bodySmall,
                                                    color = CtColors.SuccessText,
                                                )
                                                Row(horizontalArrangement = Arrangement.spacedBy(CtSpacing.xs)) {
                                                    OutlinedButton(
                                                        onClick = {
                                                            if (!LimsReportExporter.openFile(context, res)) {
                                                                Toast.makeText(context, "No viewer app installed.", Toast.LENGTH_SHORT).show()
                                                            }
                                                        },
                                                        shape = MaterialTheme.shapes.small,
                                                        border = BorderStroke(1.dp, CtColors.SuccessBorder),
                                                    ) {
                                                        Icon(Icons.AutoMirrored.Outlined.OpenInNew, contentDescription = null, modifier = Modifier.size(15.dp))
                                                        Text(" Open", style = MaterialTheme.typography.labelMedium)
                                                    }
                                                    OutlinedButton(
                                                        onClick = { LimsReportExporter.shareFile(context, res) },
                                                        shape = MaterialTheme.shapes.small,
                                                        border = BorderStroke(1.dp, CtColors.SuccessBorder),
                                                    ) {
                                                        Icon(Icons.Outlined.Share, contentDescription = null, modifier = Modifier.size(15.dp))
                                                        Text(" Share", style = MaterialTheme.typography.labelMedium)
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)

                        // Stepper Back / Next / Generate Footer
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            if (currentStepPos > 0) {
                                OutlinedButton(
                                    onClick = { goBack() },
                                    enabled = !isGenerating,
                                    shape = MaterialTheme.shapes.small,
                                ) {
                                    Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Text(" Back", style = MaterialTheme.typography.labelMedium)
                                }
                            } else {
                                TextButton(onClick = { resetWizard() }, enabled = !isGenerating) {
                                    Icon(Icons.Outlined.RestartAlt, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Text(" Reset", style = MaterialTheme.typography.labelSmall)
                                }
                            }

                            if (step != WizardStep.REVIEW) {
                                Button(
                                    onClick = { goNext() },
                                    shape = MaterialTheme.shapes.small,
                                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.primary),
                                ) {
                                    Text("Next ", style = MaterialTheme.typography.labelMedium)
                                    Icon(Icons.AutoMirrored.Outlined.ArrowForward, contentDescription = null, modifier = Modifier.size(16.dp))
                                }
                            } else {
                                Button(
                                    onClick = { generateReport() },
                                    enabled = !isGenerating && finalFiltered.isNotEmpty(),
                                    shape = MaterialTheme.shapes.small,
                                    colors = ButtonDefaults.buttonColors(containerColor = CtColors.TealPrimary),
                                ) {
                                    Icon(Icons.Outlined.FileDownload, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Text(
                                        text = if (isGenerating) " Generating..." else " Download ${exportFormat.ext.uppercase()}",
                                        style = MaterialTheme.typography.labelMedium,
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // Single-Record PDF Certificates (non-clipped badge layout)
            item {
                CtSectionHeader(
                    title = "Single-Record PDF Certificates",
                    trailing = "${finalFiltered.size} items",
                )
            }

            if (finalFiltered.isEmpty()) {
                item { CtEmptyState("No records match the selected wizard filters.") }
            } else {
                items(finalFiltered, key = { it.id }) { rec ->
                    Surface(
                        modifier = Modifier.fillMaxWidth(),
                        color = MaterialTheme.colorScheme.surface,
                        shape = MaterialTheme.shapes.medium,
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                    ) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(CtSpacing.sm),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Text(
                                    text = rec.applicationRef,
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.Bold,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f),
                                )
                                CtStatusBadge(rec.workflowStatus)
                            }
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text(
                                    text = "${rec.sampleId} • ${rec.category} • ${rec.testDate}",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f),
                                )
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(2.dp),
                                ) {
                                    TextButton(
                                        onClick = { onSelectRecord(rec) },
                                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp),
                                    ) {
                                        Icon(Icons.Outlined.Description, contentDescription = null, modifier = Modifier.size(15.dp))
                                        Text(" View", style = MaterialTheme.typography.labelSmall)
                                    }
                                    IconButton(
                                        onClick = {
                                            scope.launch {
                                                LimsReportExporter.exportSingleRecordPdf(
                                                    context = context,
                                                    record = rec,
                                                    qaManagerName = session.fullName.ifBlank { session.email },
                                                ).onSuccess { res ->
                                                    lastExport = res
                                                    Toast.makeText(context, "Saved: ${res.fileName}", Toast.LENGTH_SHORT).show()
                                                }.onFailure { err ->
                                                    exportError = err.message
                                                }
                                            }
                                        },
                                        modifier = Modifier.size(36.dp),
                                    ) {
                                        Icon(
                                            imageVector = Icons.Outlined.FileDownload,
                                            contentDescription = "Download PDF Certificate",
                                            tint = MaterialTheme.colorScheme.primary,
                                            modifier = Modifier.size(20.dp),
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun StepHeading(icon: ImageVector, title: String, subtitle: String) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(20.dp))
        Column {
            Text(title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun SelectableOptionTile(
    title: String,
    subtitle: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
) {
    Surface(
        modifier = modifier.clickable(onClick = onClick),
        color = if (selected) MaterialTheme.colorScheme.secondaryContainer else MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f),
        shape = MaterialTheme.shapes.small,
        border = BorderStroke(
            width = if (selected) 1.5.dp else 1.dp,
            color = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant,
        ),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (icon != null) {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    tint = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.size(20.dp),
                )
            }
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = title,
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.Bold,
                    color = if (selected) MaterialTheme.colorScheme.onSecondaryContainer else MaterialTheme.colorScheme.onSurface,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = subtitle,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

@Composable
private fun SummaryLine(label: String, value: String) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.SemiBold)
    }
}
