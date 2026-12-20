package com.mygarage.scannersync

import com.mygarage.scannersync.launch.DtcState
import com.mygarage.scannersync.launch.MileageUnit
import com.mygarage.scannersync.launch.YearValue
import com.mygarage.scannersync.launch.dtcState
import com.mygarage.scannersync.launch.maskVin
import com.mygarage.scannersync.launch.normalizeMileage
import com.mygarage.scannersync.launch.normalizeVin
import com.mygarage.scannersync.launch.normalizeYear
import com.mygarage.scannersync.launch.parseLaunchTime
import com.mygarage.scannersync.launch.vinCheckDigitOk
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDateTime

class NormalizeTest {
    @Test fun launchTime12Hour() {
        assertEquals(LocalDateTime.of(2026, 12, 20, 8, 3, 4), parseLaunchTime("2026-12-20 08:03:04AM"))
        assertEquals(LocalDateTime.of(2026, 12, 20, 20, 3, 4), parseLaunchTime("2026-12-20 08:03:04PM"))
        assertEquals(LocalDateTime.of(2026, 12, 20, 0, 15, 0), parseLaunchTime("2026-12-20 12:15:00AM"))
        assertEquals(LocalDateTime.of(2026, 12, 20, 12, 15, 0), parseLaunchTime("2026-12-20 12:15:00PM"))
        assertEquals(LocalDateTime.of(2026, 12, 20, 18, 3, 4), parseLaunchTime("2026-12-20 18:03:04"))
        assertNull(parseLaunchTime("2026-12-20 13:03:04PM"))
        assertNull(parseLaunchTime("garbage"))
        assertNull(parseLaunchTime(null))
    }

    @Test fun vin() {
        assertEquals("1M8GDM9AXKP042788", normalizeVin(" 1m8gdm9axkp042788 ").vin)
        assertNull(normalizeVin("").vin)
        assertNull(normalizeVin("ABC123").vin)
        assertNull(normalizeVin("1M8GDM9AXKP04278O").vin) // O is never in a VIN
        assertTrue(vinCheckDigitOk("1M8GDM9AXKP042788"))
        assertEquals("1M8**********2788", maskVin("1M8GDM9AXKP042788"))
    }

    @Test fun mileage() {
        val m = normalizeMileage("123456")
        assertEquals(123456L, m.value); assertNull(m.suspicious); assertEquals(MileageUnit.UNKNOWN, m.unit)
        assertNotNull(normalizeMileage("16777215").suspicious)
        assertNotNull(normalizeMileage("0").suspicious)
        assertNotNull(normalizeMileage(null).suspicious)
        assertNull(normalizeMileage("abc").value)
        assertEquals("123456", normalizeMileage("123456").raw)
    }

    @Test fun years() {
        assertEquals(YearValue.Kind.EXACT, normalizeYear("2016").kind)
        assertEquals(2010, normalizeYear("2010.11").exact)
        val from = normalizeYear("2019.08-"); assertEquals(YearValue.Kind.FROM, from.kind); assertNull(from.exact); assertEquals(2019, from.from)
        val r = normalizeYear("2017 - 2022"); assertEquals(YearValue.Kind.RANGE, r.kind); assertNull(r.exact); assertEquals(2022, r.to)
        assertEquals(YearValue.Kind.FROM, normalizeYear("2024.01-").kind)
        assertEquals(YearValue.Kind.UNKNOWN, normalizeYear("").kind)
        assertEquals("2019.08-", normalizeYear("2019.08-").raw)
    }

    @Test fun statusWordsOnly() {
        assertEquals(DtcState.UNKNOWN, dtcState("0"))
        assertEquals(DtcState.UNKNOWN, dtcState(""))
        assertEquals(DtcState.UNKNOWN, dtcState(" "))
        assertEquals(DtcState.ACTIVE, dtcState("CRNT"))
        assertEquals(DtcState.HISTORY, dtcState("History"))
        assertEquals(DtcState.PENDING, dtcState("Pending"))
        assertFalse(dtcState("Not Run\nThis Ignition Cycle: Not Run") == DtcState.ACTIVE)
    }
}
