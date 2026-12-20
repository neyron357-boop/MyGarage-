package com.mygarage.scannersync.launch

import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZonedDateTime

/** VIN: the raw value kept; [vin] only when it is a real 17-character VIN (no I, O, Q). */
data class VinValue(val raw: String?, val vin: String?, val problem: String?)

private val VIN_RE = Regex("^[A-HJ-NPR-Z0-9]{17}$")

fun normalizeVin(raw: String?): VinValue {
    val t = raw?.trim()?.uppercase()
    return when {
        t.isNullOrEmpty() -> VinValue(raw, null, "missing")
        t.length != 17 -> VinValue(raw, null, "length ${t.length}")
        !VIN_RE.matches(t) -> VinValue(raw, null, "characters")
        else -> VinValue(raw, t, null)
    }
}

/** North-American check digit (position 9). Not every market uses it — a hint, never a reason to drop a VIN. */
fun vinCheckDigitOk(vin: String): Boolean {
    if (vin.length != 17) return false
    val values = mapOf(
        'A' to 1, 'B' to 2, 'C' to 3, 'D' to 4, 'E' to 5, 'F' to 6, 'G' to 7, 'H' to 8, 'J' to 1, 'K' to 2, 'L' to 3,
        'M' to 4, 'N' to 5, 'P' to 7, 'R' to 9, 'S' to 2, 'T' to 3, 'U' to 4, 'V' to 5, 'W' to 6, 'X' to 7, 'Y' to 8, 'Z' to 9,
    )
    val weights = intArrayOf(8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2)
    var sum = 0
    for (i in 0 until 17) {
        val c = vin[i]
        val v = if (c.isDigit()) c - '0' else values[c] ?: return false
        sum += v * weights[i]
    }
    val r = sum % 11
    val expected = if (r == 10) 'X' else ('0' + r)
    return vin[8] == expected
}

enum class MileageUnit { KM, MI, UNKNOWN }

/** Mileage: the raw text kept; [value] only a plain number; [suspicious] — never used to update a car by itself. */
data class Mileage(val raw: String?, val value: Long?, val unit: MileageUnit, val suspicious: String?)

/** 0xFFFFFF: what a unit reports when it has no reading. */
const val NO_READING = 16_777_215L

fun normalizeMileage(raw: String?, unit: MileageUnit = MileageUnit.UNKNOWN): Mileage {
    val t = raw?.trim().orEmpty()
    if (t.isEmpty()) return Mileage(raw, null, unit, "empty")
    val n = t.replace(",", "").replace(" ", "").toLongOrNull() ?: return Mileage(raw, null, unit, "not a number")
    val why = when {
        n == NO_READING -> "no reading (16777215)"
        n <= 0 -> "zero"
        n > 2_000_000 -> "too high"
        else -> null
    }
    return Mileage(raw, n, unit, why)
}

/** A model year as LAUNCH writes it: "2016", "2010.11", "2019.08-", "2017 - 2022". Never turned into a sure year. */
data class YearValue(val raw: String?, val from: Int?, val to: Int?, val kind: Kind) {
    enum class Kind { EXACT, MONTH, RANGE, FROM, UNKNOWN }
    /** A single year only when LAUNCH said one. */
    val exact: Int? get() = if (kind == Kind.EXACT || kind == Kind.MONTH) from else null
}

private val Y_EXACT = Regex("^(\\d{4})$")
private val Y_MONTH = Regex("^(\\d{4})\\.(\\d{1,2})$")
private val Y_FROM = Regex("^(\\d{4})(?:\\.(\\d{1,2}))?\\s*-$")
private val Y_RANGE = Regex("^(\\d{4})(?:\\.\\d{1,2})?\\s*-\\s*(\\d{4})(?:\\.\\d{1,2})?$")
private val Y_SLASH_FROM = Regex("^/(\\d{4})\\s*-$")

fun normalizeYear(raw: String?): YearValue {
    val t = raw?.trim().orEmpty()
    fun ok(y: Int) = y in 1950..2100
    Y_EXACT.matchEntire(t)?.let { val y = it.groupValues[1].toInt(); if (ok(y)) return YearValue(raw, y, y, YearValue.Kind.EXACT) }
    Y_MONTH.matchEntire(t)?.let { val y = it.groupValues[1].toInt(); if (ok(y)) return YearValue(raw, y, y, YearValue.Kind.MONTH) }
    Y_RANGE.matchEntire(t)?.let {
        val a = it.groupValues[1].toInt(); val b = it.groupValues[2].toInt()
        if (ok(a) && ok(b)) return YearValue(raw, minOf(a, b), maxOf(a, b), YearValue.Kind.RANGE)
    }
    (Y_FROM.matchEntire(t) ?: Y_SLASH_FROM.matchEntire(t))?.let { val y = it.groupValues[1].toInt(); if (ok(y)) return YearValue(raw, y, null, YearValue.Kind.FROM) }
    return YearValue(raw, null, null, YearValue.Kind.UNKNOWN)
}

private val LAUNCH_TIME = Regex("^(\\d{4})-(\\d{2})-(\\d{2})[ T](\\d{1,2}):(\\d{2})(?::(\\d{2}))?\\s*([AaPp][Mm])?$")

/**
 * LAUNCH's time ("2026-12-20 08:03:04AM"): the scanner's own wall clock, no zone in it. 12 AM is midnight, 12 PM noon.
 * Plain 24-hour text is read too. Anything else — null (the raw text is kept by the caller).
 */
fun parseLaunchTime(raw: String?): LocalDateTime? {
    val m = LAUNCH_TIME.matchEntire(raw?.trim().orEmpty()) ?: return null
    val g = m.groupValues
    var hour = g[4].toInt()
    val ampm = g[7].uppercase()
    if (ampm.isNotEmpty()) {
        if (hour !in 1..12) return null
        hour = when {
            ampm == "AM" && hour == 12 -> 0
            ampm == "PM" && hour != 12 -> hour + 12
            else -> hour
        }
    } else if (hour > 23) return null
    return try {
        LocalDateTime.of(g[1].toInt(), g[2].toInt(), g[3].toInt(), hour, g[5].toInt(), g[6].ifEmpty { "0" }.toInt())
    } catch (_: Exception) {
        null
    }
}

/** The scanner's wall clock in the zone the tablet is set to (its own setting, read on the device). */
fun launchInstant(raw: String?, zone: ZoneId): ZonedDateTime? = parseLaunchTime(raw)?.atZone(zone)

/** What a DTC status says, as far as its words do. "0" and "" say nothing — never "active" by themselves. */
enum class DtcState { ACTIVE, STORED, PENDING, HISTORY, PERMANENT, INTERMITTENT, UNKNOWN }

fun dtcState(raw: String?): DtcState {
    val t = raw?.trim()?.lowercase().orEmpty()
    if (t.isEmpty() || t == "0") return DtcState.UNKNOWN
    return when {
        t.startsWith("not run") -> DtcState.UNKNOWN
        "permanent" in t -> DtcState.PERMANENT
        "pending" in t -> DtcState.PENDING
        t == "crnt" || "current" in t || "active" in t || "present" in t || "confirmed" in t -> DtcState.ACTIVE
        "intermittent" in t -> DtcState.INTERMITTENT
        "history" in t || "past" in t || "hist" == t -> DtcState.HISTORY
        "stored" in t || "memory" in t -> DtcState.STORED
        else -> DtcState.UNKNOWN
    }
}
