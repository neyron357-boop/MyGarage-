package com.mygarage.scannersync.launch

import java.security.MessageDigest

/** What a database lacks to be read (missing tables or columns). Empty — fine. */
data class SchemaCheck(val problems: List<String>) {
    val ok: Boolean get() = problems.isEmpty()
}

data class HistoryCounts(val sessions: Int, val systems: Int, val dtcs: Int, val unknownSystemDtcs: Int)

/**
 * Reads LAUNCH's history.db (and vin_info.db) from a verified private copy. Only SELECT and PRAGMA table_info:
 * nothing here can write, and it is never pointed at LAUNCH's own files.
 */
class LaunchReader(private val history: Sql, private val vinDb: Sql?) {

    /** Vehicle columns in a fixed order; a column an older LAUNCH lacks is read as NULL. */
    private val vehicleCols: String by lazy {
        val have = history.query("PRAGMA table_info(Vehicle)") { it.str(1).orEmpty() }.toSet()
        VEHICLE_COLS.split(",").map { it.trim() }.joinToString(", ") { if (it in have) it else "NULL" }
    }

    fun checkHistory(): SchemaCheck = check(history, HISTORY_SCHEMA)
    fun checkVinInfo(): SchemaCheck = vinDb?.let { check(it, VIN_SCHEMA) } ?: SchemaCheck(listOf("vin_info.db missing"))

    private fun check(db: Sql, schema: Map<String, List<String>>): SchemaCheck {
        val problems = mutableListOf<String>()
        for ((table, cols) in schema) {
            val have = db.query("PRAGMA table_info(\"$table\")") { it.str(1).orEmpty() }.toSet()
            if (have.isEmpty()) problems += "no table $table"
            else cols.filter { it !in have }.forEach { problems += "no column $table.$it" }
        }
        return SchemaCheck(problems)
    }

    fun counts(): HistoryCounts {
        fun one(sql: String) = history.query(sql) { it.long(0) ?: 0 }.firstOrNull()?.toInt() ?: 0
        return HistoryCounts(
            sessions = one("SELECT COUNT(*) FROM Vehicle"),
            systems = one("SELECT COUNT(*) FROM System"),
            dtcs = one("SELECT COUNT(*) FROM DTC"),
            unknownSystemDtcs = one(
                "SELECT COUNT(*) FROM DTC d LEFT JOIN System s ON s.SystemID = d.SystemID AND s.VID = d.VID WHERE s.SystemID IS NULL",
            ),
        )
    }

    /**
     * A short fingerprint of every session — its own row and the size of its systems and codes — in three scans
     * (no per-row subqueries: LAUNCH has no index on VID). A session whose fingerprint changed is read again in full:
     * codes added to an existing VID, a corrected mileage, a session started again under the same VID.
     */
    fun signatures(): Map<Long, String> {
        val sys = HashMap<Long, String>()
        history.query("SELECT VID, COUNT(*), MAX(SystemID), TOTAL(LENGTH(IFNULL(SystemName,''))) FROM System GROUP BY VID") {
            sys[it.long(0) ?: -1] = "${it.long(1)}:${it.long(2)}:${it.str(3)}"
        }
        val dtc = HashMap<Long, String>()
        history.query(
            "SELECT VID, COUNT(*), MAX(DtcID), TOTAL(LENGTH(IFNULL(DTC,''))+LENGTH(IFNULL(Description,''))+LENGTH(IFNULL(Status,''))), " +
                "GROUP_CONCAT(SystemID) FROM DTC GROUP BY VID",
        ) { dtc[it.long(0) ?: -1] = "${it.long(1)}:${it.long(2)}:${it.str(3)}:${sha(it.str(4).orEmpty())}" }
        val out = LinkedHashMap<Long, String>()
        history.query("SELECT $vehicleCols FROM Vehicle ORDER BY VID") { r ->
            val v = vehicle(r)
            out[v.vid] = sha("$v|${sys[v.vid]}|${dtc[v.vid]}")
        }
        return out
    }

    /** Whole sessions for these VIDs (in pieces of 300). DTCs whose unit row is missing are kept, marked unknown. */
    fun sessions(vids: Collection<Long>, vinInfo: Map<String, VinInfoRow>): List<Session> {
        val out = ArrayList<Session>(vids.size)
        for (chunk in vids.sorted().chunked(300)) {
            val ids = chunk.joinToString(",")
            val vehicles = history.query("SELECT $vehicleCols FROM Vehicle WHERE VID IN ($ids) ORDER BY VID") { vehicle(it) }
            val systems = history.query(
                "SELECT SystemID, VID, SystemIndex, NameID, SystemUID, SystemName FROM System WHERE VID IN ($ids) ORDER BY VID, SystemIndex, SystemID",
            ) { SystemRow(it.long(0)!!, it.long(1)!!, it.long(2), it.str(3), it.str(4), it.str(5)) }.groupBy { it.vid }
            val dtcs = history.query(
                "SELECT DtcID, VID, SystemID, DTC, Description, Status, TimeStamp, IsShowSystem FROM DTC WHERE VID IN ($ids) ORDER BY VID, DtcID",
            ) { listOf<Any?>(it.long(0), it.long(1), it.long(2), it.str(3), it.str(4), it.str(5), it.str(6), it.long(7)) }
            val byVid = HashMap<Long, MutableList<DtcRow>>()
            for (d in dtcs) {
                val vid = d[1] as Long
                val systemId = d[2] as Long
                val known = systems[vid]?.any { it.systemId == systemId } == true
                byVid.getOrPut(vid) { mutableListOf() } += DtcRow(
                    dtcId = d[0] as Long, vid = vid, systemId = systemId, code = d[3] as String?, description = d[4] as String?,
                    status = d[5] as String?, timeStamp = d[6] as String?, isShowSystem = d[7] as Long?, systemKnown = known,
                )
            }
            for (v in vehicles) {
                val vin = normalizeVin(v.vin).vin
                out += Session(v, systems[v.vid].orEmpty(), byVid[v.vid].orEmpty(), vin?.let { vinInfo[it] })
            }
        }
        return out
    }

    /** vin_info.db by normalized VIN; of several rows for one VIN the fullest (then the newest) is taken. */
    fun vinInfo(): Map<String, VinInfoRow> {
        val db = vinDb ?: return emptyMap()
        val rows = db.query(
            "SELECT ID, VIN, PLATE, PACKAGE_ID, MODEL, DIAGNOSE_MODEL, YEAR, DISPLACEMENT, TRANS, VENDER, REMARK_JSON, CAR_BRAND, ENGINE, CYLINDERS, CAMSHAFT FROM VIN_INFO",
        ) {
            VinInfoRow(
                it.long(0) ?: 0, it.str(1), it.str(2), it.str(3), it.str(4), it.str(5), it.str(6), it.str(7), it.str(8), it.str(9),
                it.str(10), it.str(11), it.str(12), it.str(13), it.str(14),
            )
        }
        val out = HashMap<String, VinInfoRow>()
        for (r in rows) {
            val vin = normalizeVin(r.vin).vin ?: continue
            val have = out[vin]
            if (have == null || r.filled > have.filled || (r.filled == have.filled && r.id > have.id)) out[vin] = r
        }
        return out
    }

    fun vinInfoCount(): Int = vinDb?.query("SELECT COUNT(*) FROM VIN_INFO") { it.long(0) ?: 0 }?.firstOrNull()?.toInt() ?: 0

    private fun vehicle(r: Row) = VehicleRow(
        vid = r.long(0)!!, sn = r.str(1).orEmpty(), vehicleUid = r.str(2), make = r.str(3), model = r.str(4), subModel = r.str(5),
        engine = r.str(6), year = r.str(7), licenseNumber = r.str(8), mileage = r.str(9), color = r.str(10), vin = r.str(11),
        diagSoftVersion = r.str(12), vehicleSoftVersion = r.str(13), vehicleInformation = r.str(14), timeStamp = r.str(15),
        remark = r.str(16), path = r.str(17), vehiclePath = r.str(18), timeStampYearMonth = r.str(19), language = r.long(20),
        quickTest = r.long(21), systemScan = r.long(22),
    )

    companion object {
        const val VEHICLE_COLS = "VID, SN, VehicleUID, Make, Model, SubModel, Engine, Year, LicenseNumber, Mileage, Color, VIN, " +
            "DiagSoftVersion, VehicleSoftVersion, VehicleInformation, TimeStamp, Remark, Path, VehiclePath, TimeStampYearMonth, " +
            "Language, QuickTest, SystemScan"
        val HISTORY_SCHEMA = mapOf(
            "Vehicle" to listOf("VID", "SN", "Make", "Model", "Year", "Mileage", "VIN", "TimeStamp", "Path"),
            "System" to listOf("SystemID", "SystemIndex", "NameID", "SystemUID", "SystemName", "VID"),
            "DTC" to listOf("DtcID", "DTC", "Description", "Status", "SystemID", "TimeStamp", "VID"),
        )
        val VIN_SCHEMA = mapOf("VIN_INFO" to listOf("ID", "VIN", "MODEL", "YEAR", "CAR_BRAND"))
        fun sha(s: String): String = MessageDigest.getInstance("SHA-256").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }
    }
}
