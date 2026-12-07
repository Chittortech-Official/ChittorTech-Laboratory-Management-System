package `in`.chittortech.lims.qamanager.network

import `in`.chittortech.lims.qamanager.BuildConfig
import `in`.chittortech.lims.qamanager.security.SecureSessionStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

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
    val returnRemarks: String?,
    val loi: Double?,
    val so3: Double?,
    val silica: Double?,
    val lime: Double?,
    val magnesia: Double?,
    val iron: Double?,
    val alumina: Double?,
    val chloride: Double?,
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
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .followRedirects(false)
        .build()

    private suspend fun getJson(pathAndQuery: String): ApiResult<JSONObject> = withContext(Dispatchers.IO) {
        val cookie = sessionStore.getSessionCookie()
            ?: return@withContext ApiResult.SessionInvalid("Session expired. Please sign in again.")

        val req = Request.Builder()
            .url("${BuildConfig.LIMS_BASE_URL}$pathAndQuery")
            .get()
            .header("Cookie", "${SecureSessionStore.SESSION_COOKIE_NAME}=$cookie")
            .header("Accept", "application/json")
            .build()

        try {
            client.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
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
                if (!res.isSuccessful || json == null) {
                    return@withContext ApiResult.Error("Server error (${res.code}).")
                }
                ApiResult.Success(json)
            }
        } catch (e: IOException) {
            ApiResult.Error("Network error: ${e.localizedMessage ?: "Unable to reach server."}")
        }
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
        pageSize: Int = 20,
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
        pageSize: Int = 20,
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
                                        chemicalTesterName = s.optString("chemical_tester_name").takeIf { it.isNotBlank() && it != "null" },
                                        mechanicalTesterName = s.optString("mechanical_tester_name").takeIf { it.isNotBlank() && it != "null" },
                                        chemicalStartDate = s.optString("chemical_start_date").takeIf { it.isNotBlank() && it != "null" },
                                        chemicalDueDate = s.optString("chemical_expected_completion_date").takeIf { it.isNotBlank() && it != "null" },
                                        mechanicalStartDate = s.optString("mechanical_start_date").takeIf { it.isNotBlank() && it != "null" },
                                        mechanicalDueDate = s.optString("mechanical_expected_completion_date").takeIf { it.isNotBlank() && it != "null" },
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
                                remarks = e.optString("remarks").takeIf { it.isNotBlank() && it != "null" },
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

    private fun JSONObject.optNullableDouble(key: String): Double? {
        if (isNull(key)) return null
        val v = optDouble(key, Double.NaN)
        return if (v.isNaN()) null else v
    }

    private fun parseRecord(o: JSONObject): LabRecordSummary {
        return LabRecordSummary(
            id = o.optString("id"),
            applicationRef = o.optString("application_ref").takeIf { it.isNotBlank() && it != "null" }
                ?: "REC-${o.optString("id").take(6).uppercase()}",
            sampleId = o.optString("sample_id").takeIf { it.isNotBlank() && it != "null" } ?: "NA",
            category = o.optString("category", ""),
            testDate = o.optString("test_date", ""),
            shift = o.optString("shift", "General"),
            workflowStatus = o.optString("workflow_status", "draft"),
            revisionNumber = o.optInt("revision_number", 1),
            isLocked = o.optBoolean("is_locked", false),
            submittedByName = o.optString("submitted_by_name").takeIf { it.isNotBlank() && it != "null" } ?: "—",
            returnRemarks = o.optString("return_remarks").takeIf { it.isNotBlank() && it != "null" },
            loi = o.optNullableDouble("loi"),
            so3 = o.optNullableDouble("so3"),
            silica = o.optNullableDouble("silica"),
            lime = o.optNullableDouble("lime"),
            magnesia = o.optNullableDouble("magnesia"),
            iron = o.optNullableDouble("iron"),
            alumina = o.optNullableDouble("alumina"),
            chloride = o.optNullableDouble("chloride"),
        )
    }
}

