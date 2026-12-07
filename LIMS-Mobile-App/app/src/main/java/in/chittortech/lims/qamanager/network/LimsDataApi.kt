package `in`.chittortech.lims.qamanager.network

import `in`.chittortech.lims.qamanager.BuildConfig
import `in`.chittortech.lims.qamanager.security.SecureSessionStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.URLEncoder
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong

data class ApprovalSummaryCounts(
    val pendingTech: Int = 0,
    val pendingQa: Int = 0,
    val returnedForCorrection: Int = 0,
    val finalized: Int = 0,
    val totalSubmitted: Int = 0,
    val historicalReturns: Int = 0,
)

data class RequestSummaryCounts(
    val pendingReview: Int = 0,
    val approved: Int = 0,
    val assigned: Int = 0,
    val completed: Int = 0,
    val returnedTests: Int = 0,
)

data class LabDefectItem(
    val parameter: String,
    val label: String,
    val unit: String,
    val section: String,
    val originalValue: String?,
    val remark: String,
    val revisionNumber: Int,
)

data class MechanicalTestParams(
    val blaine: Double? = null,
    val consistency: Double? = null,
    val initialSettingTime: Double? = null,
    val finalSettingTime: Double? = null,
    val leChatelier: Double? = null,
    val autoclave: Double? = null,
    val strength1d: Double? = null,
    val strength3d: Double? = null,
    val strength7d: Double? = null,
    val strength28d: Double? = null,
    val extraObservations: List<Pair<String, String>> = emptyList(),
) {
    fun hasAny(): Boolean = listOf(
        blaine, consistency, initialSettingTime, finalSettingTime,
        leChatelier, autoclave, strength1d, strength3d, strength7d, strength28d,
    ).any { it != null } || extraObservations.isNotEmpty()
}

data class CalculatedLabParams(
    val lsf: Double? = null,
    val sm: Double? = null,
    val am: Double? = null,
    val na2oEq: Double? = null,
    val cv: Double? = null,
    val lv: Double? = null,
    val totalOxides: Double? = null,
    val c3s: Double? = null,
    val c2s: Double? = null,
    val c3a: Double? = null,
    val c4af: Double? = null,
) {
    fun hasAny(): Boolean = listOf(
        lsf, sm, am, na2oEq, cv, lv, totalOxides, c3s, c2s, c3a, c4af,
    ).any { it != null }
}

data class LabRecordSummary(
    val id: String,
    val applicationRef: String,
    val sampleId: String,
    val category: String,
    val testDate: String,
    val shift: String,
    val workflowStatus: String,
    val revisionNumber: Int,
    val isLocked: Boolean,
    val submittedByName: String,
    val submittedAt: String? = null,
    val techReviewedByName: String? = null,
    val techReviewedAt: String? = null,
    val techRemarks: String? = null,
    val qaReviewedByName: String? = null,
    val qaReviewedAt: String? = null,
    val qaRemarks: String? = null,
    val returnedByName: String? = null,
    val returnedByRole: String? = null,
    val returnedAt: String? = null,
    val returnRemarks: String? = null,
    val finalizedAt: String? = null,
    val benchFormType: String? = null,
    val testingStartDate: String? = null,
    val testingCompletedDate: String? = null,
    val notes: String? = null,
    val defectDetails: List<LabDefectItem> = emptyList(),
    // Chemical measurements (%)
    val loi: Double? = null,
    val ir: Double? = null,
    val so3: Double? = null,
    val silica: Double? = null,
    val alumina: Double? = null,
    val iron: Double? = null,
    val lime: Double? = null,
    val magnesia: Double? = null,
    val k2o: Double? = null,
    val na2o: Double? = null,
    val chloride: Double? = null,
    val freeLime: Double? = null,
    val mechanical: MechanicalTestParams = MechanicalTestParams(),
    val calculated: CalculatedLabParams = CalculatedLabParams(),
)

data class ApprovalTimelineEventItem(
    val id: String,
    val eventType: String,
    val revisionNumber: Int,
    val actorName: String,
    val actorRole: String,
    val previousStatus: String,
    val newStatus: String,
    val remarks: String?,
    val createdAt: String,
)

data class RequestSampleItem(
    val id: String,
    val sampleCode: String,
    val productType: String,
    val chemicalStatus: String,
    val mechanicalStatus: String,
    val chemicalTesterName: String?,
    val mechanicalTesterName: String?,
    val chemicalStartDate: String?,
    val chemicalDueDate: String?,
    val mechanicalStartDate: String?,
    val mechanicalDueDate: String?,
)

data class ServiceRequestItem(
    val id: String,
    val requestNumber: String,
    val customerName: String,
    val department: String,
    val status: String,
    val requestDate: String,
    val samples: List<RequestSampleItem>,
)

data class NetworkMetricsSnapshot(
    val totalNetworkCalls: Int,
    val totalCacheHits: Int,
    val totalDeduplicatedCalls: Int,
    val totalBytesReceived: Long,
    val avgLatencyMs: Long,
)

sealed interface ApiResult<out T> {
    data class Success<T>(val data: T) : ApiResult<T>
    data class SessionInvalid(val message: String) : ApiResult<Nothing>
    data class Error(val message: String) : ApiResult<Nothing>
}

/**
 * Strictly READ-ONLY QA Manager data client.
 * Only executes HTTP GET requests against existing authorized Next.js endpoints.
 */
class LimsDataApi(private val sessionStore: SecureSessionStore) {

    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .callTimeout(25, TimeUnit.SECONDS)
        .followRedirects(false)
        .build()

    private val networkCallCount = AtomicInteger(0)
    private val cacheHitCount = AtomicInteger(0)
    private val dedupHitCount = AtomicInteger(0)
    private val totalBytes = AtomicLong(0L)
    private val totalLatencyMs = AtomicLong(0L)

    fun recordCacheHit() {
        cacheHitCount.incrementAndGet()
    }

    fun recordDedupHit() {
        dedupHitCount.incrementAndGet()
    }

    fun snapshotMetrics(): NetworkMetricsSnapshot {
        val calls = networkCallCount.get()
        return NetworkMetricsSnapshot(
            totalNetworkCalls = calls,
            totalCacheHits = cacheHitCount.get(),
            totalDeduplicatedCalls = dedupHitCount.get(),
            totalBytesReceived = totalBytes.get(),
            avgLatencyMs = if (calls > 0) totalLatencyMs.get() / calls else 0L,
        )
    }

    private suspend fun getJson(pathAndQuery: String): ApiResult<JSONObject> = withContext(Dispatchers.IO) {
        val cookie = sessionStore.getSessionCookie()
            ?: return@withContext ApiResult.SessionInvalid("Session expired. Please sign in again.")

        val req = Request.Builder()
            .url("${BuildConfig.LIMS_BASE_URL}$pathAndQuery")
            .get()
            .header("Cookie", "${SecureSessionStore.SESSION_COOKIE_NAME}=$cookie")
            .header("Accept", "application/json")
            .build()

        var lastIoError: IOException? = null
        // Controlled retry with backoff (max 2 attempts total) only for transient network / 502-504
        for (attempt in 0..1) {
            if (attempt > 0) delay(450L * attempt)
            val t0 = System.nanoTime()
            try {
                networkCallCount.incrementAndGet()
                client.newCall(req).execute().use { res ->
                    val body = res.body?.string().orEmpty()
                    val elapsedMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - t0)
                    totalLatencyMs.addAndGet(elapsedMs)
                    totalBytes.addAndGet(body.toByteArray().size.toLong())

                    val json = runCatching { JSONObject(body) }.getOrNull()
                    if (res.code == 401 || res.code == 403) {
                        val code = json?.optString("code").orEmpty()
                        if (res.code == 401 || code == "ACCOUNT_DEACTIVATED" || code == "SESSION_REVOKED") {
                            sessionStore.clear()
                            return@withContext ApiResult.SessionInvalid(
                                json?.optString("error")?.ifBlank { null } ?: "Your session is no longer valid."
                            )
                        }
                        return@withContext ApiResult.Error(
                            json?.optString("error")?.ifBlank { null } ?: "Access denied (${res.code})."
                        )
                    }
                    if (res.code !in 502..504 || attempt > 0) {
                        if (!res.isSuccessful || json == null) {
                            return@withContext ApiResult.Error("Server error (${res.code}).")
                        }
                        return@withContext ApiResult.Success(json)
                    }
                }
            } catch (e: IOException) {
                val elapsedMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - t0)
                totalLatencyMs.addAndGet(elapsedMs)
                lastIoError = e
            }
        }
        ApiResult.Error("Network error: ${lastIoError?.localizedMessage ?: "Unable to reach server."}")
    }

    suspend fun fetchApprovalsSummary(): ApiResult<ApprovalSummaryCounts> {
        return when (val res = getJson("/api/approvals?summaryOnly=true")) {
            is ApiResult.Success -> {
                val c = res.data.optJSONObject("counts") ?: JSONObject()
                ApiResult.Success(
                    ApprovalSummaryCounts(
                        pendingTech = c.optInt("pending_technical_review", 0),
                        pendingQa = c.optInt("pending_qa_approval", 0),
                        returnedForCorrection = c.optInt("returned_for_correction", 0),
                        finalized = c.optInt("finalized", 0),
                        totalSubmitted = c.optInt("total_submitted", 0),
                        historicalReturns = c.optInt("historical_returns", 0),
                    )
                )
            }
            is ApiResult.SessionInvalid -> res
            is ApiResult.Error -> res
        }
    }

    suspend fun fetchRecentActivities(
        page: Int = 1,
        pageSize: Int = 8,
    ): ApiResult<Pair<List<LabRecordSummary>, ApprovalSummaryCounts>> {
        return when (val res = getJson("/api/approvals?page=$page&pageSize=$pageSize")) {
            is ApiResult.Success -> {
                val c = res.data.optJSONObject("counts") ?: JSONObject()
                val counts = ApprovalSummaryCounts(
                    pendingTech = c.optInt("pending_technical_review", 0),
                    pendingQa = c.optInt("pending_qa_approval", 0),
                    returnedForCorrection = c.optInt("returned_for_correction", 0),
                    finalized = c.optInt("finalized", 0),
                    totalSubmitted = c.optInt("total_submitted", 0),
                    historicalReturns = c.optInt("historical_returns", 0),
                )
                val arr = res.data.optJSONArray("records") ?: JSONArray()
                val list = buildList {
                    for (i in 0 until arr.length()) {
                        val o = arr.optJSONObject(i) ?: continue
                        add(parseRecord(o))
                    }
                }
                ApiResult.Success(list to counts)
            }
            is ApiResult.SessionInvalid -> res
            is ApiResult.Error -> res
        }
    }

    suspend fun fetchRequestsSummary(): ApiResult<RequestSummaryCounts> {
        return when (val res = getJson("/api/laboratory-requests?summaryOnly=true")) {
            is ApiResult.Success -> {
                val c = res.data.optJSONObject("counts") ?: JSONObject()
                ApiResult.Success(
                    RequestSummaryCounts(
                        pendingReview = c.optInt("pending_review", 0),
                        approved = c.optInt("approved", 0),
                        assigned = c.optInt("assigned", 0),
                        completed = c.optInt("completed", 0),
                        returnedTests = c.optInt("returned_tests", 0),
                    )
                )
            }
            is ApiResult.SessionInvalid -> res
            is ApiResult.Error -> res
        }
    }

    suspend fun fetchRecords(
        page: Int = 1,
        pageSize: Int = 25,
        search: String = "",
    ): ApiResult<Pair<List<LabRecordSummary>, Int>> {
        val q = buildString {
            append("/api/records?page=").append(page)
            append("&pageSize=").append(pageSize)
            if (search.isNotBlank()) {
                append("&search=").append(URLEncoder.encode(search.trim(), "UTF-8"))
            }
        }
        return when (val res = getJson(q)) {
            is ApiResult.Success -> {
                val arr = res.data.optJSONArray("records") ?: JSONArray()
                val total = res.data.optJSONObject("pagination")?.optInt("total", arr.length()) ?: arr.length()
                val list = buildList {
                    for (i in 0 until arr.length()) {
                        val o = arr.optJSONObject(i) ?: continue
                        add(parseRecord(o))
                    }
                }
                ApiResult.Success(list to total)
            }
            is ApiResult.SessionInvalid -> res
            is ApiResult.Error -> res
        }
    }

    suspend fun fetchRequests(
        page: Int = 1,
        pageSize: Int = 25,
        status: String = "all",
    ): ApiResult<List<ServiceRequestItem>> {
        val q = "/api/laboratory-requests?page=$page&pageSize=$pageSize&status=${URLEncoder.encode(status, "UTF-8")}"
        return when (val res = getJson(q)) {
            is ApiResult.Success -> {
                val arr = res.data.optJSONArray("requests") ?: JSONArray()
                val list = buildList {
                    for (i in 0 until arr.length()) {
                        val o = arr.optJSONObject(i) ?: continue
                        val sArr = o.optJSONArray("samples") ?: JSONArray()
                        val samples = buildList {
                            for (j in 0 until sArr.length()) {
                                val s = sArr.optJSONObject(j) ?: continue
                                add(
                                    RequestSampleItem(
                                        id = s.optString("id"),
                                        sampleCode = s.optString("sample_code_no").ifBlank { s.optString("sample_lab_id", "Sample") },
                                        productType = s.optString("product_type", ""),
                                        chemicalStatus = s.optString("chemical_testing_status", "pending"),
                                        mechanicalStatus = s.optString("mechanical_testing_status", "pending"),
                                        chemicalTesterName = s.optString("chemical_tester_name").optCleanString(),
                                        mechanicalTesterName = s.optString("mechanical_tester_name").optCleanString(),
                                        chemicalStartDate = s.optString("chemical_start_date").optCleanString(),
                                        chemicalDueDate = s.optString("chemical_expected_completion_date").optCleanString(),
                                        mechanicalStartDate = s.optString("mechanical_start_date").optCleanString(),
                                        mechanicalDueDate = s.optString("mechanical_expected_completion_date").optCleanString(),
                                    )
                                )
                            }
                        }
                        add(
                            ServiceRequestItem(
                                id = o.optString("id"),
                                requestNumber = o.optString("request_number"),
                                customerName = o.optString("customer_name", ""),
                                department = o.optString("department", ""),
                                status = o.optString("status", "pending_review"),
                                requestDate = o.optString("request_date", ""),
                                samples = samples,
                            )
                        )
                    }
                }
                ApiResult.Success(list)
            }
            is ApiResult.SessionInvalid -> res
            is ApiResult.Error -> res
        }
    }

    suspend fun fetchRecordTimeline(recordId: String): ApiResult<Pair<LabRecordSummary, List<ApprovalTimelineEventItem>>> {
        return when (val res = getJson("/api/approvals?recordId=${URLEncoder.encode(recordId, "UTF-8")}")) {
            is ApiResult.Success -> {
                val recObj = res.data.optJSONObject("record") ?: return ApiResult.Error("Record details unavailable.")
                val evArr = res.data.optJSONArray("events") ?: JSONArray()
                val events = buildList {
                    for (i in 0 until evArr.length()) {
                        val e = evArr.optJSONObject(i) ?: continue
                        add(
                            ApprovalTimelineEventItem(
                                id = e.optString("id"),
                                eventType = e.optString("event_type"),
                                revisionNumber = e.optInt("revision_number", 1),
                                actorName = e.optString("actor_name", "User"),
                                actorRole = e.optString("actor_role", ""),
                                previousStatus = e.optString("previous_status", ""),
                                newStatus = e.optString("new_status", ""),
                                remarks = e.optString("remarks").optCleanString(),
                                createdAt = e.optString("created_at", ""),
                            )
                        )
                    }
                }
                ApiResult.Success(parseRecord(recObj) to events)
            }
            is ApiResult.SessionInvalid -> res
            is ApiResult.Error -> res
        }
    }

    private fun String?.optCleanString(): String? {
        if (this == null) return null
        val t = trim()
        return if (t.isEmpty() || t.equals("null", ignoreCase = true)) null else t
    }

    private fun JSONObject.optNullableDouble(vararg keys: String): Double? {
        for (key in keys) {
            if (!has(key) || isNull(key)) continue
            val raw = opt(key)
            val d = when (raw) {
                is Number -> raw.toDouble()
                is String -> raw.trim().toDoubleOrNull()
                else -> null
            }
            if (d != null && !d.isNaN() && !d.isInfinite()) return d
        }
        return null
    }

    private fun parseRecord(o: JSONObject): LabRecordSummary {
        val obs = o.optJSONObject("bench_observations")

        val mechanical = MechanicalTestParams(
            blaine = obs?.optNullableDouble("blaine", "blaine_fineness", "fineness"),
            consistency = obs?.optNullableDouble("consistency", "standard_consistency", "nc"),
            initialSettingTime = obs?.optNullableDouble("initial_setting_time", "ist"),
            finalSettingTime = obs?.optNullableDouble("final_setting_time", "fst"),
            leChatelier = obs?.optNullableDouble("le_chatelier", "soundness_le_chatelier"),
            autoclave = obs?.optNullableDouble("autoclave", "autoclave_expansion"),
            strength1d = obs?.optNullableDouble("strength_1d", "cs_1d", "compressive_strength_1d"),
            strength3d = obs?.optNullableDouble("strength_3d", "cs_3d", "compressive_strength_3d"),
            strength7d = obs?.optNullableDouble("strength_7d", "cs_7d", "compressive_strength_7d"),
            strength28d = obs?.optNullableDouble("strength_28d", "cs_28d", "compressive_strength_28d"),
        )

        val calculated = CalculatedLabParams(
            lsf = obs?.optNullableDouble("lsf") ?: o.optNullableDouble("lsf"),
            sm = obs?.optNullableDouble("sm", "silica_modulus") ?: o.optNullableDouble("sm"),
            am = obs?.optNullableDouble("am", "alumina_modulus") ?: o.optNullableDouble("am"),
            na2oEq = o.optNullableDouble("na2o_eq") ?: obs?.optNullableDouble("na2o_eq"),
            cv = o.optNullableDouble("cv") ?: obs?.optNullableDouble("cv"),
            lv = o.optNullableDouble("lv") ?: obs?.optNullableDouble("lv"),
            totalOxides = o.optNullableDouble("total_oxides") ?: obs?.optNullableDouble("total_oxides"),
            c3s = obs?.optNullableDouble("c3s"),
            c2s = obs?.optNullableDouble("c2s"),
            c3a = obs?.optNullableDouble("c3a"),
            c4af = obs?.optNullableDouble("c4af"),
        )

        val defects = buildList {
            val arr = o.optJSONArray("defect_details")
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val d = arr.optJSONObject(i) ?: continue
                    val remark = d.optString("remark").optCleanString() ?: continue
                    add(
                        LabDefectItem(
                            parameter = d.optString("parameter", ""),
                            label = d.optString("label", d.optString("parameter", "Parameter")),
                            unit = d.optString("unit", ""),
                            section = d.optString("section", ""),
                            originalValue = d.optString("original_value").optCleanString(),
                            remark = remark,
                            revisionNumber = d.optInt("revision_number", 1),
                        )
                    )
                }
            }
        }

        return LabRecordSummary(
            id = o.optString("id"),
            applicationRef = o.optString("application_ref").optCleanString()
                ?: "REC-${o.optString("id").take(6).uppercase()}",
            sampleId = o.optString("sample_id").optCleanString() ?: "—",
            category = o.optString("category", "").ifBlank { "Uncategorized" },
            testDate = o.optString("test_date", ""),
            shift = o.optString("shift", "").ifBlank { "General" },
            workflowStatus = o.optString("workflow_status", "draft"),
            revisionNumber = o.optInt("revision_number", 1),
            isLocked = o.optBoolean("is_locked", false),
            submittedByName = o.optString("submitted_by_name").optCleanString() ?: "—",
            submittedAt = o.optString("submitted_at").optCleanString(),
            techReviewedByName = o.optString("tech_reviewed_by_name").optCleanString(),
            techReviewedAt = o.optString("tech_reviewed_at").optCleanString(),
            techRemarks = o.optString("tech_remarks").optCleanString(),
            qaReviewedByName = o.optString("qa_reviewed_by_name").optCleanString(),
            qaReviewedAt = o.optString("qa_reviewed_at").optCleanString(),
            qaRemarks = o.optString("qa_remarks").optCleanString(),
            returnedByName = o.optString("returned_by_name").optCleanString(),
            returnedByRole = o.optString("returned_by_role").optCleanString(),
            returnedAt = o.optString("returned_at").optCleanString(),
            returnRemarks = o.optString("return_remarks").optCleanString(),
            finalizedAt = o.optString("finalized_at").optCleanString(),
            benchFormType = o.optString("bench_form_type").optCleanString(),
            testingStartDate = o.optString("testing_start_date").optCleanString(),
            testingCompletedDate = o.optString("testing_completed_date").optCleanString(),
            notes = o.optString("notes").optCleanString(),
            defectDetails = defects,
            loi = o.optNullableDouble("loi"),
            ir = o.optNullableDouble("ir"),
            so3 = o.optNullableDouble("so3"),
            silica = o.optNullableDouble("silica"),
            alumina = o.optNullableDouble("alumina"),
            iron = o.optNullableDouble("iron"),
            lime = o.optNullableDouble("lime"),
            magnesia = o.optNullableDouble("magnesia"),
            k2o = o.optNullableDouble("k2o"),
            na2o = o.optNullableDouble("na2o"),
            chloride = o.optNullableDouble("chloride"),
            freeLime = o.optNullableDouble("free_lime"),
            mechanical = mechanical,
            calculated = calculated,
        )
    }
}
