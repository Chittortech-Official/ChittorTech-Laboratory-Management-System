package `in`.chittortech.lims.qamanager.data

import `in`.chittortech.lims.qamanager.network.ApiResult
import `in`.chittortech.lims.qamanager.network.ApprovalSummaryCounts
import `in`.chittortech.lims.qamanager.network.ApprovalTimelineEventItem
import `in`.chittortech.lims.qamanager.network.LabRecordSummary
import `in`.chittortech.lims.qamanager.network.LimsDataApi
import `in`.chittortech.lims.qamanager.network.RequestSummaryCounts
import `in`.chittortech.lims.qamanager.network.ServiceRequestItem
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

data class DashboardPayload(
    val approvalCounts: ApprovalSummaryCounts,
    val requestCounts: RequestSummaryCounts,
    val recentActivities: List<LabRecordSummary>,
    val fetchedAtMillis: Long,
)

data class AnalyticsPayload(
    val approvalCounts: ApprovalSummaryCounts,
    val records: List<LabRecordSummary>,
    val fetchedAtMillis: Long,
)

/**
 * In-memory TTL + in-flight request deduplicating repository for the QA Manager app.
 * - Eliminates duplicate requests on tab switching & Compose recomposition.
 * - Strictly cleared on sign-out / session invalidation so cached records never leak across accounts.
 */
class LimsRepository(private val dataApi: LimsDataApi) {

    companion object {
        private const val SUMMARY_TTL_MS = 45_000L
        private const val LIST_TTL_MS = 45_000L
        private const val DETAIL_TTL_MS = 120_000L
    }

    private data class CacheEntry<T>(val value: T, val storedAtMs: Long)

    private val mutex = Mutex()
    private var activeAccountKey: String? = null

    private var dashboardCache: CacheEntry<DashboardPayload>? = null
    private var analyticsCache: CacheEntry<AnalyticsPayload>? = null
    private val requestsCache = mutableMapOf<String, CacheEntry<List<ServiceRequestItem>>>()
    private val recordsCache = mutableMapOf<String, CacheEntry<Pair<List<LabRecordSummary>, Int>>>()
    private val detailCache = mutableMapOf<String, CacheEntry<Pair<LabRecordSummary, List<ApprovalTimelineEventItem>>>>()

    private val inFlight = mutableMapOf<String, CompletableDeferred<Any>>()

    suspend fun bindAccount(accountKey: String) {
        mutex.withLock {
            if (activeAccountKey != null && activeAccountKey != accountKey) {
                clearLocked()
            }
            activeAccountKey = accountKey
        }
    }

    suspend fun clear() {
        mutex.withLock {
            clearLocked()
            activeAccountKey = null
        }
    }

    private fun clearLocked() {
        dashboardCache = null
        analyticsCache = null
        requestsCache.clear()
        recordsCache.clear()
        detailCache.clear()
        inFlight.values.forEach { it.cancel() }
        inFlight.clear()
    }

    private fun <T> CacheEntry<T>?.isFresh(ttlMs: Long): Boolean {
        if (this == null) return false
        return (System.currentTimeMillis() - storedAtMs) < ttlMs
    }

    @Suppress("UNCHECKED_CAST")
    private suspend fun <T> deduplicate(
        key: String,
        loader: suspend () -> ApiResult<T>,
    ): ApiResult<T> {
        val existing: CompletableDeferred<Any>?
        val created: CompletableDeferred<Any>?
        mutex.withLock {
            val cur = inFlight[key]
            if (cur != null && !cur.isCancelled && !cur.isCompleted) {
                existing = cur
                created = null
            } else {
                existing = null
                created = CompletableDeferred()
                inFlight[key] = created
            }
        }

        if (existing != null) {
            dataApi.recordDedupHit()
            return existing.await() as ApiResult<T>
        }

        return try {
            val result = loader()
            created!!.complete(result as Any)
            result
        } catch (t: Throwable) {
            created!!.completeExceptionally(t)
            throw t
        } finally {
            mutex.withLock {
                if (inFlight[key] === created) {
                    inFlight.remove(key)
                }
            }
        }
    }

    suspend fun getDashboard(forceRefresh: Boolean = false): ApiResult<DashboardPayload> {
        if (!forceRefresh) {
            val cached = mutex.withLock { dashboardCache.takeIf { it.isFresh(SUMMARY_TTL_MS) } }
            if (cached != null) {
                dataApi.recordCacheHit()
                return ApiResult.Success(cached.value)
            }
        }

        return deduplicate("dashboard") {
            // 2 lightweight calls instead of 3: /api/approvals?page=1&pageSize=8 returns BOTH counts + recent non-draft activities!
            val recentRes = dataApi.fetchRecentActivities(page = 1, pageSize = 8)
            if (recentRes is ApiResult.SessionInvalid) return@deduplicate recentRes

            val reqRes = dataApi.fetchRequestsSummary()
            if (reqRes is ApiResult.SessionInvalid) return@deduplicate reqRes

            if (recentRes is ApiResult.Error) return@deduplicate recentRes

            val (activities, approvalCounts) = (recentRes as ApiResult.Success).data
            val reqCounts = (reqRes as? ApiResult.Success)?.data ?: RequestSummaryCounts()

            val payload = DashboardPayload(
                approvalCounts = approvalCounts,
                requestCounts = reqCounts,
                recentActivities = activities,
                fetchedAtMillis = System.currentTimeMillis(),
            )
            mutex.withLock {
                dashboardCache = CacheEntry(payload, payload.fetchedAtMillis)
            }
            ApiResult.Success(payload)
        }
    }

    suspend fun getRequests(
        status: String,
        forceRefresh: Boolean = false,
    ): ApiResult<List<ServiceRequestItem>> {
        if (!forceRefresh) {
            val cached = mutex.withLock { requestsCache[status].takeIf { it.isFresh(LIST_TTL_MS) } }
            if (cached != null) {
                dataApi.recordCacheHit()
                return ApiResult.Success(cached.value)
            }
        }
        return deduplicate("requests:$status") {
            val res = dataApi.fetchRequests(page = 1, pageSize = 25, status = status)
            if (res is ApiResult.Success) {
                mutex.withLock {
                    requestsCache[status] = CacheEntry(res.data, System.currentTimeMillis())
                }
            }
            res
        }
    }

    suspend fun getRecords(
        search: String,
        forceRefresh: Boolean = false,
    ): ApiResult<Pair<List<LabRecordSummary>, Int>> {
        val normalized = search.trim()
        if (!forceRefresh) {
            val cached = mutex.withLock { recordsCache[normalized].takeIf { it.isFresh(LIST_TTL_MS) } }
            if (cached != null) {
                dataApi.recordCacheHit()
                return ApiResult.Success(cached.value)
            }
        }
        return deduplicate("records:$normalized") {
            val res = dataApi.fetchRecords(page = 1, pageSize = 25, search = normalized)
            if (res is ApiResult.Success) {
                mutex.withLock {
                    recordsCache[normalized] = CacheEntry(res.data, System.currentTimeMillis())
                }
            }
            res
        }
    }

    suspend fun getAnalytics(forceRefresh: Boolean = false): ApiResult<AnalyticsPayload> {
        if (!forceRefresh) {
            val cached = mutex.withLock { analyticsCache.takeIf { it.isFresh(LIST_TTL_MS) } }
            if (cached != null) {
                dataApi.recordCacheHit()
                return ApiResult.Success(cached.value)
            }
        }
        return deduplicate("analytics") {
            val appRes = dataApi.fetchApprovalsSummary()
            if (appRes is ApiResult.SessionInvalid) return@deduplicate appRes
            val recRes = dataApi.fetchRecords(page = 1, pageSize = 100)
            if (recRes is ApiResult.SessionInvalid) return@deduplicate recRes

            if (recRes is ApiResult.Error) return@deduplicate recRes
            val counts = (appRes as? ApiResult.Success)?.data
                ?: mutex.withLock { dashboardCache?.value?.approvalCounts }
                ?: ApprovalSummaryCounts()

            val payload = AnalyticsPayload(
                approvalCounts = counts,
                records = (recRes as ApiResult.Success).data.first,
                fetchedAtMillis = System.currentTimeMillis(),
            )
            mutex.withLock {
                analyticsCache = CacheEntry(payload, payload.fetchedAtMillis)
            }
            ApiResult.Success(payload)
        }
    }

    suspend fun getRecordDetail(
        recordId: String,
        forceRefresh: Boolean = false,
    ): ApiResult<Pair<LabRecordSummary, List<ApprovalTimelineEventItem>>> {
        if (!forceRefresh) {
            val cached = mutex.withLock { detailCache[recordId].takeIf { it.isFresh(DETAIL_TTL_MS) } }
            if (cached != null) {
                dataApi.recordCacheHit()
                return ApiResult.Success(cached.value)
            }
        }
        return deduplicate("detail:$recordId") {
            val res = dataApi.fetchRecordTimeline(recordId)
            if (res is ApiResult.Success) {
                mutex.withLock {
                    detailCache[recordId] = CacheEntry(res.data, System.currentTimeMillis())
                }
            }
            res
        }
    }
}

