package `in`.chittortech.lims.qamanager

import `in`.chittortech.lims.qamanager.network.AuthCheckResult
import `in`.chittortech.lims.qamanager.network.SessionContractValidator
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AuthSessionContractTest {

    @Test
    fun `only qa_manager role is accepted`() {
        assertTrue(SessionContractValidator.isQaManagerRole("qa_manager"))
        assertFalse(SessionContractValidator.isQaManagerRole("technical_manager"))
        assertFalse(SessionContractValidator.isQaManagerRole("tester"))
        assertFalse(SessionContractValidator.isQaManagerRole(null))
    }

    @Test
    fun `strict 24 hour session window rejects expired timestamps`() {
        val loginAt = 1_000_000L
        val validExp = loginAt + SessionContractValidator.MAX_SESSION_MS
        assertTrue(SessionContractValidator.isWithinStrict24HourWindow(loginAt, validExp, loginAt + 60_000L))
        assertFalse(SessionContractValidator.isWithinStrict24HourWindow(loginAt, validExp, validExp))
        assertFalse(SessionContractValidator.isWithinStrict24HourWindow(loginAt, validExp + 999_999L, validExp))
    }

    @Test
    fun `non-qa_manager session payload returns ForbiddenRole`() {
        val payload = """
            {
              "authenticated": true,
              "loginAt": 1000,
              "expiresAt": 86401000,
              "remainingMs": 86400000,
              "user": {
                "id": "u1",
                "fullName": "Nitish Jain",
                "email": "tm@chittortech.in",
                "role": "technical_manager"
              }
            }
        """.trimIndent()
        val result = SessionContractValidator.parseSessionResponse(200, payload)
        assertTrue(result is AuthCheckResult.ForbiddenRole)
        assertEquals("technical_manager", (result as AuthCheckResult.ForbiddenRole).actualRole)
    }

    @Test
    fun `qa_manager session payload parses Authenticated`() {
        val payload = """
            {
              "authenticated": true,
              "loginAt": 1000,
              "expiresAt": 86401000,
              "remainingMs": 86400000,
              "user": {
                "id": "u2",
                "fullName": "Rajesh Kumar Sharma",
                "email": "qa@chittortech.in",
                "role": "qa_manager",
                "plantName": "ChittorTech Plant"
              }
            }
        """.trimIndent()
        val result = SessionContractValidator.parseSessionResponse(200, payload)
        assertTrue(result is AuthCheckResult.Authenticated)
        assertEquals("Rajesh Kumar Sharma", (result as AuthCheckResult.Authenticated).session.fullName)
    }
}

