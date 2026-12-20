package com.mygarage.scannersync.launch

/**
 * Two sessions of one car, before and after. A code is matched by its unit (NameID, else the unit's name) and its code —
 * never by description alone. A code gone from a unit that was checked again is "no longer detected" (not "repaired");
 * a unit not checked again leaves its codes "not tested".
 */
data class Comparison(
    val new: List<DtcRow>,
    val persistent: List<Pair<DtcRow, DtcRow>>,
    val statusChanged: List<Pair<DtcRow, DtcRow>>,
    val noLongerDetected: List<DtcRow>,
    val notTested: List<DtcRow>,
    val unitsNotTested: List<SystemRow>,
)

fun unitKey(s: SystemRow?): String =
    s?.nameId?.trim()?.lowercase()?.takeIf { it.isNotEmpty() } ?: s?.name?.trim()?.lowercase()?.replace(Regex("\\s+"), " ") ?: "?"

fun compareSessions(before: Session, after: Session): Comparison {
    val unitB = before.systems.associateBy { it.systemId }
    val unitA = after.systems.associateBy { it.systemId }
    fun key(d: DtcRow, units: Map<Long, SystemRow>) =
        (if (d.systemKnown) unitKey(units[d.systemId]) else "?") + "|" + d.code?.trim()?.uppercase().orEmpty()
    val testedAgain = after.systems.map { unitKey(it) }.toSet()
    val beforeByKey = before.dtcs.associateBy { key(it, unitB) }
    val afterByKey = after.dtcs.associateBy { key(it, unitA) }
    val new = mutableListOf<DtcRow>()
    val persistent = mutableListOf<Pair<DtcRow, DtcRow>>()
    val changed = mutableListOf<Pair<DtcRow, DtcRow>>()
    for ((k, a) in afterByKey) {
        val b = beforeByKey[k]
        if (b == null) new += a
        else if (b.status?.trim().orEmpty() != a.status?.trim().orEmpty()) changed += b to a
        else persistent += b to a
    }
    val gone = mutableListOf<DtcRow>()
    val notTested = mutableListOf<DtcRow>()
    for ((k, b) in beforeByKey) {
        if (k in afterByKey) continue
        val unit = k.substringBefore('|')
        if (unit != "?" && unit in testedAgain) gone += b else notTested += b
    }
    val unitsNot = before.systems.filter { unitKey(it) !in testedAgain }
    return Comparison(new, persistent, changed, gone, notTested, unitsNot)
}
