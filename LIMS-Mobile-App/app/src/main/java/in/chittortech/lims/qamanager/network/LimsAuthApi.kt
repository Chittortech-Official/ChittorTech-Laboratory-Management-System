package `in`.chittortech.lims.qamanager.network

import `in`.chittortech.lims.qamanager.BuildConfig
import `in`.chittortech.lims.qamanager.security.SecureSessionStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit

data class QaManagerSessionInfo(
    val userId: String,
    val fullName: String,
    val email: String,
    val role: String,
    val plantName: String,
    val loginAtMillis: Long,
    val expiresAtMillis: Long,
    val remainingMs: Long,
)

data class LoginSecurityConfig(
    val configured: Boolean,
    val turnstileSiteKey: String,
    val maxAttempts: Int,
    val lockoutSeconds: Int,
)

sealed interface AuthCheckResult {
    data class Authenticated(val session: QaManagerSessionInfo) : AuthCheckResult
    data class Unauthenticated(val code: String?, val message: String) : AuthCheckResult
    data class ForbiddenRole(val actualRole: String) : AuthCheckResult
    data class NetworkFailure(val message: String) : AuthCheckResult
}

object SessionContractValidator {
    const val REQUIRED_ROLE = "qa_manager"
    const val MAX_SESSION_MS = 24L * 60L * 60L * 1000L

    fun isQaManagerRole(role: String?): Boolean = role == REQUIRED_ROLE

    fun isWithinStrict24HourWindow(loginAtMillis: Long, expiresAtMillis: Long, nowMillis: Long): Boolean {
        if (loginAtMillis <= 0L || expiresAtMillis <= 0L) return false
        val strictExpiry = minOf(expiresAtMillis, loginAtMillis + MAX_SESSION_MS)
        return nowMillis < strictExpiry
    }

    fun parseSessionResponse(statusCode: Int, bodyText: String): AuthCheckResult {
        val json = runCatching { JSONObject(bodyText) }.getOrNull()
        if (statusCode == 401 || statusCode == 403 || statusCode == 400 || statusCode == 423 || statusCode == 429) {
            val code = json?.optString("code")?.takeIf { it.isNotBlank() }
            val err = json?.optString("error")?.takeIf { it.isNotBlank() }
                ?: if (statusCode == 401) "Session expired or invalid. Please sign in again." else "Authentication failed ($statusCode)."
            return AuthCheckResult.Unauthenticated(code, err)
        }
        if (statusCode !in 200..299 || json == null) {
            return AuthCheckResult.NetworkFailure("Unexpected server response ($statusCode).")
        }
        val authenticated = json.optBoolean("authenticated", false)
        if (!authenticated) {
            val expired = json.optBoolean("expired", false)
            return AuthCheckResult.Unauthenticated(
                if (expired) "SESSION_EXPIRED" else "UNAUTHENTICATED",
                if (expired) "Your 24-hour QA session has expired." else "Please sign in to continue.",
            )
        }
        val userObj = json.optJSONObject("user") ?: return AuthCheckResult.Unauthenticated(
            "INVALID_PAYLOAD",
            "Missing user profile in session response.",
        )
        val role = userObj.optString("role", "")
        if (!isQaManagerRole(role)) {
            return AuthCheckResult.ForbiddenRole(role.ifBlank { "unknown" })
        }
        val info = QaManagerSessionInfo(
            userId = userObj.optString("id", ""),
            fullName = userObj.optString("fullName", "QA Manager"),
            email = userObj.optString("email", ""),
            role = role,
            plantName = userObj.optString("plantName", "").ifBlank {
                userObj.optString("companyName", "ChittorTech QA Laboratory")
            },
            loginAtMillis = json.optLong("loginAt", 0L),
            expiresAtMillis = json.optLong("expiresAt", 0L),
            remainingMs = json.optLong("remainingMs", 0L),
        )
        return AuthCheckResult.Authenticated(info)
    }
}

/**
 * Strictly read-only + authentication PoC client.
 * Uses existing /api/auth/login (with Cloudflare Turnstile) and /api/auth/session.
 */
class LimsAuthApi(private val sessionStore: SecureSessionStore) {

    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .followRedirects(false)
        .build()

    suspend fun fetchLoginConfig(): Result<LoginSecurityConfig> = withContext(Dispatchers.IO) {
        val req = Request.Builder()
            .url("${BuildConfig.LIMS_BASE_URL}/api/auth/login")
            .get()
            .header("Accept", "application/json")
            .build()
        try {
            client.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                val json = JSONObject(body)
                if (!res.isSuccessful || !json.optBoolean("success", false)) {
                    return@withContext Result.failure(IOException("Unable to load login security config (${res.code})."))
                }
                Result.success(
                    LoginSecurityConfig(
                        configured = json.optBoolean("configured", false),
                        turnstileSiteKey = json.optString("turnstileSiteKey", ""),
                        maxAttempts = json.optInt("maxAttempts", 3),
                        lockoutSeconds = json.optInt("lockoutSeconds", 300),
                    )
                )
            }
        } catch (e: Exception) {
            Result.failure(IOException(e.localizedMessage ?: "Network error loading security config."))
        }
    }

    suspend fun signIn(
        email: String,
        password: String,
        captchaToken: String,
    ): AuthCheckResult = withContext(Dispatchers.IO) {
        val payload = JSONObject()
            .put("email", email.trim())
            .put("password", password)
            .put("captchaToken", captchaToken)
            .toString()

        val req = Request.Builder()
            .url("${BuildConfig.LIMS_BASE_URL}/api/auth/login")
            .post(payload.toRequestBody("application/json; charset=utf-8".toMediaType()))
            .header("Accept", "application/json")
            .build()

        try {
            client.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                val parsed = SessionContractValidator.parseSessionResponse(res.code, body)
                if (parsed is AuthCheckResult.Authenticated) {
                    val setCookies = res.headers("Set-Cookie")
                    val sessionCookie = setCookies
                        .asSequence()
                        .map { it.substringBefore(";") }
                        .firstOrNull { it.startsWith("${SecureSessionStore.SESSION_COOKIE_NAME}=") }
                        ?.substringAfter("${SecureSessionStore.SESSION_COOKIE_NAME}=")

                    if (sessionCookie.isNullOrBlank()) {
                        return@withContext AuthCheckResult.NetworkFailure("Server did not return a session cookie.")
                    }
                    val exp = if (parsed.session.expiresAtMillis > 0L) {
                        parsed.session.expiresAtMillis
                    } else {
                        System.currentTimeMillis() + SessionContractValidator.MAX_SESSION_MS
                    }
                    sessionStore.saveSessionCookie(sessionCookie, exp)
                } else if (parsed is AuthCheckResult.ForbiddenRole) {
                    // Immediately revoke if a non-QA Manager logged in
                    val setCookies = res.headers("Set-Cookie")
                    val tempCookie = setCookies
                        .asSequence()
                        .map { it.substringBefore(";") }
                        .firstOrNull { it.startsWith("${SecureSessionStore.SESSION_COOKIE_NAME}=") }
                        ?.substringAfter("${SecureSessionStore.SESSION_COOKIE_NAME}=")
                    if (!tempCookie.isNullOrBlank()) {
                        val delReq = Request.Builder()
                            .url("${BuildConfig.LIMS_BASE_URL}/api/auth/session")
                            .delete()
                            .header("Cookie", "${SecureSessionStore.SESSION_COOKIE_NAME}=$tempCookie")
                            .build()
                        runCatching { client.newCall(delReq).execute().close() }
                    }
                    sessionStore.clear()
                }
                parsed
            }
        } catch (e: IOException) {
            AuthCheckResult.NetworkFailure("Network error: ${e.localizedMessage ?: "Unable to reach server."}")
        }
    }

    suspend fun verifySession(): AuthCheckResult = withContext(Dispatchers.IO) {
        val cookieVal = sessionStore.getSessionCookie()
            ?: return@withContext AuthCheckResult.Unauthenticated(null, "No active QA Manager session.")

        val req = Request.Builder()
            .url("${BuildConfig.LIMS_BASE_URL}/api/auth/session")
            .get()
            .header("Cookie", "${SecureSessionStore.SESSION_COOKIE_NAME}=$cookieVal")
            .header("Accept", "application/json")
            .build()

        try {
            client.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                val parsed = SessionContractValidator.parseSessionResponse(res.code, body)
                if (parsed is AuthCheckResult.Unauthenticated || parsed is AuthCheckResult.ForbiddenRole) {
                    sessionStore.clear()
                } else if (parsed is AuthCheckResult.Authenticated && parsed.session.expiresAtMillis > 0L) {
                    sessionStore.saveSessionCookie(cookieVal, parsed.session.expiresAtMillis)
                }
                parsed
            }
        } catch (e: IOException) {
            AuthCheckResult.NetworkFailure("Network error: ${e.localizedMessage ?: "Unable to reach server."}")
        }
    }

    suspend fun signOut(): Unit = withContext(Dispatchers.IO) {
        val cookieVal = sessionStore.getSessionCookie()
        if (cookieVal != null) {
            val req = Request.Builder()
                .url("${BuildConfig.LIMS_BASE_URL}/api/auth/session")
                .delete()
                .header("Cookie", "${SecureSessionStore.SESSION_COOKIE_NAME}=$cookieVal")
                .build()
            runCatching { client.newCall(req).execute().close() }
        }
        sessionStore.clear()
    }
}
