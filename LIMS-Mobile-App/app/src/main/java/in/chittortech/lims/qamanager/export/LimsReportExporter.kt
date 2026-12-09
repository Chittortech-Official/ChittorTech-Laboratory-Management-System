package `in`.chittortech.lims.qamanager.export

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.core.content.FileProvider
import `in`.chittortech.lims.qamanager.network.LabRecordSummary
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

data class ExportedFileResult(
    val fileName: String,
    val mimeType: String,
    val uri: Uri,
    val recordCount: Int,
)

/**
 * Generates authentic PDF, Excel (.xlsx), and CSV laboratory reports
 * from already-authorized read-only records and writes them to Android Downloads.
 */
object LimsReportExporter {

    private fun stamp(): String =
        SimpleDateFormat("yyyyMMdd_HHmm", Locale.US).format(Date())

    private fun displayDate(): String =
        SimpleDateFormat("dd MMM yyyy, hh:mm a", Locale.getDefault()).format(Date())

    suspend fun exportCsv(
        context: Context,
        records: List<LabRecordSummary>,
    ): Result<ExportedFileResult> = withContext(Dispatchers.IO) {
        runCatching {
            val fileName = "ChittorTech_LIMS_Records_${stamp()}.csv"
            val headers = listOf(
                "Application Ref", "Sample ID", "Category", "Test Date", "Shift",
                "Workflow Status", "Revision", "Submitted By",
                "LOI (%)", "IR (%)", "SO3 (%)", "SiO2 (%)", "Al2O3 (%)", "Fe2O3 (%)",
                "CaO (%)", "MgO (%)", "K2O (%)", "Na2O (%)", "Na2O Eq (%)",
                "Cl (%)", "Free Lime (%)", "CV", "LV", "Total Oxides (%)", "Return Remarks",
            )
            val sb = StringBuilder()
            sb.append('\uFEFF') // UTF-8 BOM for clean Excel compatibility
            sb.appendLine(headers.joinToString(",") { csvEscape(it) })
            records.forEach { r ->
                val row = listOf(
                    r.applicationRef,
                    r.sampleId,
                    r.category,
                    r.testDate,
                    r.shift,
                    r.workflowStatus,
                    r.revisionNumber.toString(),
                    r.submittedByName,
                    fmtOrBlank(r.loi, 2),
                    fmtOrBlank(r.ir, 2),
                    fmtOrBlank(r.so3, 2),
                    fmtOrBlank(r.silica, 2),
                    fmtOrBlank(r.alumina, 2),
                    fmtOrBlank(r.iron, 2),
                    fmtOrBlank(r.lime, 2),
                    fmtOrBlank(r.magnesia, 2),
                    fmtOrBlank(r.k2o, 3),
                    fmtOrBlank(r.na2o, 3),
                    fmtOrBlank(r.calculated.na2oEq, 3),
                    fmtOrBlank(r.chloride, 4),
                    fmtOrBlank(r.freeLime, 2),
                    fmtOrBlank(r.calculated.cv, 2),
                    fmtOrBlank(r.calculated.lv, 2),
                    fmtOrBlank(r.calculated.totalOxides, 2),
                    r.returnRemarks.orEmpty(),
                )
                sb.appendLine(row.joinToString(",") { csvEscape(it) })
            }
            val bytes = sb.toString().toByteArray(Charsets.UTF_8)
            val uri = saveToDownloads(context, fileName, "text/csv", bytes)
            ExportedFileResult(fileName, "text/csv", uri, records.size)
        }
    }

    suspend fun exportXlsx(
        context: Context,
        records: List<LabRecordSummary>,
    ): Result<ExportedFileResult> = withContext(Dispatchers.IO) {
        runCatching {
            val fileName = "ChittorTech_LIMS_Records_${stamp()}.xlsx"
            val mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            val bytes = buildXlsxBytes(records)
            val uri = saveToDownloads(context, fileName, mime, bytes)
            ExportedFileResult(fileName, mime, uri, records.size)
        }
    }

    suspend fun exportSummaryPdf(
        context: Context,
        records: List<LabRecordSummary>,
        qaManagerName: String,
        plantName: String,
    ): Result<ExportedFileResult> = withContext(Dispatchers.IO) {
        runCatching {
            val fileName = "ChittorTech_LIMS_Report_${stamp()}.pdf"
            val bytes = buildSummaryPdfBytes(records, qaManagerName, plantName)
            val uri = saveToDownloads(context, fileName, "application/pdf", bytes)
            ExportedFileResult(fileName, "application/pdf", uri, records.size)
        }
    }

    suspend fun exportSingleRecordPdf(
        context: Context,
        record: LabRecordSummary,
        qaManagerName: String,
    ): Result<ExportedFileResult> = withContext(Dispatchers.IO) {
        runCatching {
            val safeRef = record.applicationRef.replace(Regex("[^A-Za-z0-9_-]"), "_")
            val fileName = "ChittorTech_Certificate_${safeRef}.pdf"
            val bytes = buildSingleRecordPdfBytes(record, qaManagerName)
            val uri = saveToDownloads(context, fileName, "application/pdf", bytes)
            ExportedFileResult(fileName, "application/pdf", uri, 1)
        }
    }

    fun openFile(context: Context, result: ExportedFileResult): Boolean {
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(result.uri, result.mimeType)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            context.startActivity(Intent.createChooser(intent, "Open ${result.fileName}").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            true
        }.getOrDefault(false)
    }

    fun shareFile(context: Context, result: ExportedFileResult) {
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = result.mimeType
            putExtra(Intent.EXTRA_STREAM, result.uri)
            putExtra(Intent.EXTRA_SUBJECT, result.fileName)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(Intent.createChooser(intent, "Share ${result.fileName}").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    private fun saveToDownloads(
        context: Context,
        fileName: String,
        mimeType: String,
        bytes: ByteArray,
    ): Uri {
        // Also write to internal cache/exports so FileProvider URI works cleanly across all viewers
        val cacheExports = File(context.cacheDir, "exports").apply { mkdirs() }
        val localCopy = File(cacheExports, fileName)
        localCopy.writeBytes(bytes)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, fileName)
                put(MediaStore.Downloads.MIME_TYPE, mimeType)
                put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/ChittorTech-LIMS")
                put(MediaStore.Downloads.IS_PENDING, 1)
            }
            val resolver = context.contentResolver
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
            if (uri != null) {
                resolver.openOutputStream(uri)?.use { it.write(bytes) }
                values.clear()
                values.put(MediaStore.Downloads.IS_PENDING, 0)
                resolver.update(uri, values, null, null)
                return uri
            }
        }
        return FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", localCopy)
    }

    private fun buildSummaryPdfBytes(
        records: List<LabRecordSummary>,
        qaManagerName: String,
        plantName: String,
    ): ByteArray {
        // A4 Landscape (842 x 595 pt)
        val pageW = 842
        val pageH = 595
        val margin = 28f
        val doc = PdfDocument()

        val navyPaint = Paint().apply { color = Color.rgb(11, 37, 69); style = Paint.Style.FILL }
        val tealPaint = Paint().apply { color = Color.rgb(13, 148, 136); style = Paint.Style.FILL }
        val rowAltPaint = Paint().apply { color = Color.rgb(244, 246, 249); style = Paint.Style.FILL }
        val borderPaint = Paint().apply { color = Color.rgb(203, 213, 225); strokeWidth = 0.7f; style = Paint.Style.STROKE }

        val titlePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE; textSize = 14f; typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        }
        val subTitlePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.rgb(203, 213, 225); textSize = 9.5f
        }
        val thPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE; textSize = 8.5f; typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        }
        val tdPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.rgb(17, 24, 39); textSize = 8f
        }
        val footPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.rgb(100, 116, 139); textSize = 8f
        }

        val cols = listOf(
            "Ref No." to 92f,
            "Sample" to 68f,
            "Category" to 112f,
            "Date" to 60f,
            "Status" to 68f,
            "LOI" to 42f,
            "SO3" to 42f,
            "SiO2" to 46f,
            "Al2O3" to 46f,
            "Fe2O3" to 46f,
            "CaO" to 46f,
            "MgO" to 42f,
            "Cl-" to 46f,
            "Na2O Eq" to 50f,
        )

        val rowsPerPage = 18
        val chunks = if (records.isEmpty()) listOf(emptyList()) else records.chunked(rowsPerPage)

        chunks.forEachIndexed { pageIdx, chunk ->
            val pageInfo = PdfDocument.PageInfo.Builder(pageW, pageH, pageIdx + 1).create()
            val page = doc.startPage(pageInfo)
            val c = page.canvas

            // Header banner
            c.drawRect(0f, 0f, pageW.toFloat(), 58f, navyPaint)
            c.drawRect(0f, 58f, pageW.toFloat(), 61f, tealPaint)
            c.drawText("ChittorTech LIMS — Laboratory Quality Assurance Report", margin, 26f, titlePaint)
            c.drawText(
                "Prepared by: $qaManagerName ($plantName)   |   Generated: ${displayDate()}   |   Total Records: ${records.size}",
                margin,
                44f,
                subTitlePaint,
            )

            // Table header
            var y = 78f
            c.drawRect(margin, y, pageW - margin, y + 22f, navyPaint)
            var x = margin + 4f
            cols.forEach { (title, w) ->
                c.drawText(title, x, y + 14.5f, thPaint)
                x += w
            }
            y += 22f

            chunk.forEachIndexed { rowIdx, r ->
                val rowH = 22f
                if (rowIdx % 2 == 1) {
                    c.drawRect(margin, y, pageW - margin, y + rowH, rowAltPaint)
                }
                c.drawRect(margin, y, pageW - margin, y + rowH, borderPaint)
                val vals = listOf(
                    r.applicationRef.take(18),
                    r.sampleId.take(13),
                    r.category.take(22),
                    r.testDate.take(10),
                    shortStatus(r.workflowStatus),
                    fmtOrDash(r.loi, 2),
                    fmtOrDash(r.so3, 2),
                    fmtOrDash(r.silica, 2),
                    fmtOrDash(r.alumina, 2),
                    fmtOrDash(r.iron, 2),
                    fmtOrDash(r.lime, 2),
                    fmtOrDash(r.magnesia, 2),
                    fmtOrDash(r.chloride, 4),
                    fmtOrDash(r.calculated.na2oEq, 3),
                )
                var cx = margin + 4f
                vals.forEachIndexed { i, text ->
                    c.drawText(text, cx, y + 14.5f, tdPaint)
                    cx += cols[i].second
                }
                y += rowH
            }

            c.drawText(
                "Page ${pageIdx + 1} of ${chunks.size}  •  Read-Only Authorized Export from ChittorTech LIMS",
                margin,
                pageH - 16f,
                footPaint,
            )
            doc.finishPage(page)
        }

        return ByteArrayOutputStream().use { out ->
            doc.writeTo(out)
            doc.close()
            out.toByteArray()
        }
    }

    private fun buildSingleRecordPdfBytes(
        r: LabRecordSummary,
        qaManagerName: String,
    ): ByteArray {
        val pageW = 595
        val pageH = 842
        val margin = 36f
        val doc = PdfDocument()

        val navyPaint = Paint().apply { color = Color.rgb(11, 37, 69); style = Paint.Style.FILL }
        val tealPaint = Paint().apply { color = Color.rgb(13, 148, 136); style = Paint.Style.FILL }
        val borderPaint = Paint().apply { color = Color.rgb(203, 213, 225); strokeWidth = 0.8f; style = Paint.Style.STROKE }
        val titlePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE; textSize = 15f; typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        }
        val subPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.rgb(203, 213, 225); textSize = 10f }
        val secPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.rgb(11, 37, 69); textSize = 11.5f; typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        }
        val labelPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.rgb(71, 85, 105); textSize = 10f }
        val valPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.rgb(17, 24, 39); textSize = 10f; typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        }

        val page = doc.startPage(PdfDocument.PageInfo.Builder(pageW, pageH, 1).create())
        val c = page.canvas

        c.drawRect(0f, 0f, pageW.toFloat(), 66f, navyPaint)
        c.drawRect(0f, 66f, pageW.toFloat(), 70f, tealPaint)
        c.drawText("ChittorTech LIMS — Test Certificate", margin, 28f, titlePaint)
        c.drawText("${r.applicationRef}  |  Sample: ${r.sampleId}  |  Rev ${r.revisionNumber}", margin, 48f, subPaint)

        var y = 96f
        fun drawSection(title: String, rows: List<Pair<String, String>>) {
            if (rows.isEmpty()) return
            c.drawText(title, margin, y, secPaint)
            y += 8f
            c.drawLine(margin, y, pageW - margin, y, borderPaint)
            y += 16f
            rows.forEach { (k, v) ->
                c.drawText(k, margin, y, labelPaint)
                c.drawText(v, margin + 220f, y, valPaint)
                y += 17f
            }
            y += 10f
        }

        drawSection(
            "Record Overview",
            listOf(
                "Reference Number" to r.applicationRef,
                "Sample Identification" to r.sampleId,
                "Category" to r.category,
                "Test Date & Shift" to "${r.testDate} (${r.shift})",
                "Workflow Status" to shortStatus(r.workflowStatus),
                "Submitted By" to r.submittedByName,
            ),
        )

        val chemRows = listOfNotNull(
            r.loi?.let { "Loss on Ignition (LOI)" to "${fmtOrDash(it, 2)} %" },
            r.ir?.let { "Insoluble Residue (IR)" to "${fmtOrDash(it, 2)} %" },
            r.so3?.let { "Sulphur Trioxide (SO3)" to "${fmtOrDash(it, 2)} %" },
            r.silica?.let { "Silica (SiO2)" to "${fmtOrDash(it, 2)} %" },
            r.alumina?.let { "Alumina (Al2O3)" to "${fmtOrDash(it, 2)} %" },
            r.iron?.let { "Iron Oxide (Fe2O3)" to "${fmtOrDash(it, 2)} %" },
            r.lime?.let { "Lime (CaO)" to "${fmtOrDash(it, 2)} %" },
            r.magnesia?.let { "Magnesia (MgO)" to "${fmtOrDash(it, 2)} %" },
            r.k2o?.let { "Potassium Oxide (K2O)" to "${fmtOrDash(it, 3)} %" },
            r.na2o?.let { "Sodium Oxide (Na2O)" to "${fmtOrDash(it, 3)} %" },
            r.chloride?.let { "Chloride (Cl-)" to "${fmtOrDash(it, 4)} %" },
            r.freeLime?.let { "Free Lime" to "${fmtOrDash(it, 2)} %" },
        )
        drawSection("Chemical Testing Parameters", chemRows)

        val calcRows = listOfNotNull(
            r.calculated.lsf?.let { "LSF" to fmtOrDash(it, 2) },
            r.calculated.sm?.let { "Silica Modulus (SM)" to fmtOrDash(it, 2) },
            r.calculated.am?.let { "Alumina Modulus (AM)" to fmtOrDash(it, 2) },
            r.calculated.na2oEq?.let { "Na2O Equivalent" to "${fmtOrDash(it, 3)} %" },
            r.calculated.cv?.let { "Coating Value (CV)" to fmtOrDash(it, 2) },
            r.calculated.lv?.let { "Liquid Value (LV)" to fmtOrDash(it, 2) },
            r.calculated.totalOxides?.let { "Total Oxides" to "${fmtOrDash(it, 2)} %" },
        )
        drawSection("Calculated Parameters", calcRows)

        c.drawText("Exported by $qaManagerName on ${displayDate()}", margin, pageH - 24f, labelPaint)
        doc.finishPage(page)

        return ByteArrayOutputStream().use { out ->
            doc.writeTo(out)
            doc.close()
            out.toByteArray()
        }
    }

    private fun buildXlsxBytes(records: List<LabRecordSummary>): ByteArray {
        val headers = listOf(
            "Application Ref", "Sample ID", "Category", "Test Date", "Shift",
            "Status", "Revision", "Submitted By",
            "LOI (%)", "IR (%)", "SO3 (%)", "SiO2 (%)", "Al2O3 (%)", "Fe2O3 (%)",
            "CaO (%)", "MgO (%)", "K2O (%)", "Na2O (%)", "Na2O Eq (%)",
            "Cl (%)", "Free Lime (%)", "CV", "LV", "Total Oxides (%)",
        )

        val sheetXml = buildString {
            append("""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>""")
            append("""<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>""")
            append("""<row r="1">""")
            headers.forEachIndexed { cIdx, h ->
                append(inlineStrCell(colRef(cIdx, 1), h, styleIdx = 1))
            }
            append("""</row>""")
            records.forEachIndexed { idx, r ->
                val rowNum = idx + 2
                append("""<row r="$rowNum">""")
                val cells: List<Any?> = listOf(
                    r.applicationRef, r.sampleId, r.category, r.testDate, r.shift,
                    shortStatus(r.workflowStatus), r.revisionNumber, r.submittedByName,
                    r.loi, r.ir, r.so3, r.silica, r.alumina, r.iron,
                    r.lime, r.magnesia, r.k2o, r.na2o, r.calculated.na2oEq,
                    r.chloride, r.freeLime, r.calculated.cv, r.calculated.lv, r.calculated.totalOxides,
                )
                cells.forEachIndexed { cIdx, v ->
                    val ref = colRef(cIdx, rowNum)
                    when (v) {
                        is Number -> append("""<c r="$ref"><v>$v</v></c>""")
                        is String -> append(inlineStrCell(ref, v, styleIdx = 0))
                        else -> Unit
                    }
                }
                append("""</row>""")
            }
            append("""</sheetData></worksheet>""")
        }

        val contentTypes = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>"""

        val rootRels = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>"""

        val workbook = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="Lab Records" sheetId="1" r:id="rId1"/></sheets>
</workbook>"""

        val wbRels = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>"""

        val styles = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="10"/><name val="Calibri"/></font>
    <font><b/><color rgb="FFFFFFFF"/><sz val="10"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0B2545"/></patternFill></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
  </cellXfs>
</styleSheet>"""

        val bos = ByteArrayOutputStream()
        ZipOutputStream(bos).use { zos ->
            fun add(path: String, xml: String) {
                zos.putNextEntry(ZipEntry(path))
                zos.write(xml.toByteArray(Charsets.UTF_8))
                zos.closeEntry()
            }
            add("[Content_Types].xml", contentTypes)
            add("_rels/.rels", rootRels)
            add("xl/workbook.xml", workbook)
            add("xl/_rels/workbook.xml.rels", wbRels)
            add("xl/styles.xml", styles)
            add("xl/worksheets/sheet1.xml", sheetXml)
        }
        return bos.toByteArray()
    }

    private fun colRef(colIdx: Int, rowNum: Int): String {
        val letters = StringBuilder()
        var c = colIdx
        while (c >= 0) {
            letters.insert(0, ('A' + (c % 26)))
            c = (c / 26) - 1
        }
        return "$letters$rowNum"
    }

    private fun inlineStrCell(ref: String, value: String, styleIdx: Int): String {
        val escaped = value
            .replace("&", "&amp;")
            .replace("<", "&lt;")
            .replace(">", "&gt;")
            .replace("\"", "&quot;")
        val sAttr = if (styleIdx > 0) """ s="$styleIdx"""" else ""
        return """<c r="$ref" t="inlineStr"$sAttr><is><t>$escaped</t></is></c>"""
    }

    private fun csvEscape(v: String): String {
        val needsQuotes = v.contains(',') || v.contains('"') || v.contains('\n') || v.contains('\r')
        return if (needsQuotes) "\"${v.replace("\"", "\"\"")}\"" else v
    }

    private fun fmtOrBlank(v: Double?, decimals: Int): String =
        v?.let { "%.${decimals}f".format(Locale.US, it) } ?: ""

    private fun fmtOrDash(v: Double?, decimals: Int): String =
        v?.let { "%.${decimals}f".format(Locale.US, it) } ?: "—"

    private fun shortStatus(raw: String): String = when (raw.lowercase(Locale.US)) {
        "pending_qa_approval" -> "Pending QA"
        "pending_technical_review" -> "Tech Review"
        "returned_for_correction" -> "Returned"
        "finalized" -> "Finalized"
        else -> raw
    }
}

