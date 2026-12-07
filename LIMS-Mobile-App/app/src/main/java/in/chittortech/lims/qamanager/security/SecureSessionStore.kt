package `in`.chittortech.lims.qamanager.security

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

/**
 * Android Keystore-backed encrypted persistence for the `ct_qa_session` HttpOnly cookie
 * and non-sensitive session metadata. Never stores passwords or server secrets.
 */
class SecureSessionStore(context: Context) {

    private val prefs: SharedPreferences

    init {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()

        prefs = EncryptedSharedPreferences.create(
            context,
            PREFS_FILE,
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    fun saveSessionCookie(cookieValue: String, expiresAtMillis: Long) {
        prefs.edit()
            .putString(KEY_SESSION_COOKIE, cookieValue)
            .putLong(KEY_EXPIRES_AT, expiresAtMillis)
            .apply()
    }

    fun getSessionCookie(): String? {
        val value = prefs.getString(KEY_SESSION_COOKIE, null) ?: return null
        val expiresAt = prefs.getLong(KEY_EXPIRES_AT, 0L)
        if (expiresAt > 0L && System.currentTimeMillis() >= expiresAt) {
            clear()
            return null
        }
        return value
    }

    fun clear() {
        prefs.edit().clear().apply()
    }

    companion object {
        private const val PREFS_FILE = "ct_qa_secure_session"
        private const val KEY_SESSION_COOKIE = "ct_qa_session"
        private const val KEY_EXPIRES_AT = "ct_qa_expires_at"
        const val SESSION_COOKIE_NAME = "ct_qa_session"
    }
}

