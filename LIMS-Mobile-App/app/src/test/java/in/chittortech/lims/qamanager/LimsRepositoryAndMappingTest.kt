package `in`.chittortech.lims.qamanager

import `in`.chittortech.lims.qamanager.network.CalculatedLabParams
import `in`.chittortech.lims.qamanager.network.LabRecordSummary
import `in`.chittortech.lims.qamanager.network.MechanicalTestParams
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LimsRepositoryAndMappingTest {

    @Test
    fun `missing chemical mechanical and calculated values remain null never zero`() {
        val rec = LabRecordSummary(
            id = "rec-1",
            applicationRef = "CT-2026-001",
            sampleId = "Sample-12",
            category = "OPC 53",
            testDate = "2026-12-07",
            shift = "General",
            workflowStatus = "pending_qa_approval",
            revisionNumber = 1,
            isLocked = false,
            submittedByName = "Tester A",
        )
        assertNull(rec.loi)
        assertNull(rec.ir)
        assertNull(rec.so3)
        assertNull(rec.silica)
        assertNull(rec.chloride)
        assertFalse(rec.mechanical.hasAny())
        assertFalse(rec.calculated.hasAny())
    }

    @Test
    fun `genuine zero and populated mechanical or calculated params report hasAny true`() {
        val mech = MechanicalTestParams(blaine = 310.0, autoclave = 0.0)
        val calc = CalculatedLabParams(lsf = 0.94, sm = 2.45, am = 1.62)
        assertTrue(mech.hasAny())
        assertTrue(calc.hasAny())
    }
}

