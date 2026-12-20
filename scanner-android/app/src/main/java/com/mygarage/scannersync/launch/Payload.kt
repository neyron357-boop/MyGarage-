package com.mygarage.scannersync.launch

import org.json.JSONArray
import org.json.JSONObject
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** The content hash of a session: every value read, in a fixed order. Changes when anything in the session changes. */
fun contentHash(s: Session): String = LaunchReader.sha(s.toString())

/**
 * What goes to the garage's server for one session: the raw values as LAUNCH wrote them, plus the parsed time in the
 * tablet's own zone and the normalized VIN. Never the database itself.
 */
fun sessionJson(s: Session, hash: String, zone: ZoneId, scanner: String): JSONObject {
    val v = s.vehicle
    val at = launchInstant(v.timeStamp, zone)
    val vin = normalizeVin(v.vin)
    return JSONObject().apply {
        put("key", s.key)
        put("hash", hash)
        put("scanner", scanner)
        put("sn", v.sn)
        put("vid", v.vid)
        put("startedRaw", v.timeStamp ?: JSONObject.NULL)
        put("startedAt", at?.format(DateTimeFormatter.ISO_OFFSET_DATE_TIME) ?: JSONObject.NULL)
        put("zone", zone.id)
        put("vin", vin.vin ?: JSONObject.NULL)
        put("vehicle", JSONObject().apply {
            put("vehicleUid", v.vehicleUid.orNull()); put("make", v.make.orNull()); put("model", v.model.orNull())
            put("subModel", v.subModel.orNull()); put("engine", v.engine.orNull()); put("year", v.year.orNull())
            put("licenseNumber", v.licenseNumber.orNull()); put("mileage", v.mileage.orNull()); put("color", v.color.orNull())
            put("vin", v.vin.orNull()); put("diagSoftVersion", v.diagSoftVersion.orNull())
            put("vehicleSoftVersion", v.vehicleSoftVersion.orNull()); put("vehicleInformation", v.vehicleInformation.orNull())
            put("remark", v.remark.orNull()); put("path", v.path.orNull()); put("vehiclePath", v.vehiclePath.orNull())
            put("yearMonth", v.timeStampYearMonth.orNull()); put("language", v.language ?: JSONObject.NULL)
            put("quickTest", v.quickTest ?: JSONObject.NULL); put("systemScan", v.systemScan ?: JSONObject.NULL)
        })
        put("vinInfo", s.vinInfo?.let { i ->
            JSONObject().apply {
                put("id", i.id); put("vin", i.vin.orNull()); put("plate", i.plate.orNull()); put("packageId", i.packageId.orNull())
                put("model", i.model.orNull()); put("diagnoseModel", i.diagnoseModel.orNull()); put("year", i.year.orNull())
                put("displacement", i.displacement.orNull()); put("trans", i.trans.orNull()); put("vender", i.vender.orNull())
                put("remarkJson", i.remarkJson.orNull()); put("carBrand", i.carBrand.orNull()); put("engine", i.engine.orNull())
                put("cylinders", i.cylinders.orNull()); put("camshaft", i.camshaft.orNull())
            }
        } ?: JSONObject.NULL)
        put("systems", JSONArray().apply {
            s.systems.forEach { u ->
                put(JSONObject().apply {
                    put("id", u.systemId); put("index", u.index ?: JSONObject.NULL); put("nameId", u.nameId.orNull())
                    put("uid", u.uid.orNull()); put("name", u.name.orNull())
                })
            }
        })
        put("dtcs", JSONArray().apply {
            s.dtcs.forEach { d ->
                put(JSONObject().apply {
                    put("id", d.dtcId); put("systemId", d.systemId); put("code", d.code.orNull())
                    put("description", d.description.orNull()); put("status", d.status.orNull()); put("at", d.timeStamp.orNull())
                    put("show", d.isShowSystem ?: JSONObject.NULL); put("unknownSystem", !d.systemKnown)
                })
            }
        })
    }
}

private fun String?.orNull(): Any = this ?: JSONObject.NULL

/** VIN shown in logs: never whole. */
fun maskVin(vin: String?): String = when {
    vin.isNullOrBlank() -> "—"
    vin.length <= 6 -> "***"
    else -> vin.take(3) + "*".repeat(vin.length - 7) + vin.takeLast(4)
}

/** The session back from what this app keeps (its payload): for the detail screen, comparison and JSON export. */
fun sessionFromJson(j: JSONObject): Session {
    fun JSONObject.s(k: String): String? = if (isNull(k) || !has(k)) null else optString(k)
    fun JSONObject.l(k: String): Long? = if (isNull(k) || !has(k)) null else optLong(k)
    val v = j.getJSONObject("vehicle")
    val vehicle = VehicleRow(
        vid = j.getLong("vid"), sn = j.optString("sn"), vehicleUid = v.s("vehicleUid"), make = v.s("make"), model = v.s("model"),
        subModel = v.s("subModel"), engine = v.s("engine"), year = v.s("year"), licenseNumber = v.s("licenseNumber"),
        mileage = v.s("mileage"), color = v.s("color"), vin = v.s("vin"), diagSoftVersion = v.s("diagSoftVersion"),
        vehicleSoftVersion = v.s("vehicleSoftVersion"), vehicleInformation = v.s("vehicleInformation"), timeStamp = j.s("startedRaw"),
        remark = v.s("remark"), path = v.s("path"), vehiclePath = v.s("vehiclePath"), timeStampYearMonth = v.s("yearMonth"),
        language = v.l("language"), quickTest = v.l("quickTest"), systemScan = v.l("systemScan"),
    )
    val vid = vehicle.vid
    val systems = j.optJSONArray("systems")?.let { a ->
        (0 until a.length()).map { i -> a.getJSONObject(i).let { SystemRow(it.getLong("id"), vid, it.l("index"), it.s("nameId"), it.s("uid"), it.s("name")) } }
    }.orEmpty()
    val dtcs = j.optJSONArray("dtcs")?.let { a ->
        (0 until a.length()).map { i ->
            a.getJSONObject(i).let {
                DtcRow(it.getLong("id"), vid, it.getLong("systemId"), it.s("code"), it.s("description"), it.s("status"), it.s("at"), it.l("show"), !it.optBoolean("unknownSystem"))
            }
        }
    }.orEmpty()
    val info = j.optJSONObject("vinInfo")?.let { i ->
        VinInfoRow(
            i.optLong("id"), i.s("vin"), i.s("plate"), i.s("packageId"), i.s("model"), i.s("diagnoseModel"), i.s("year"), i.s("displacement"),
            i.s("trans"), i.s("vender"), i.s("remarkJson"), i.s("carBrand"), i.s("engine"), i.s("cylinders"), i.s("camshaft"),
        )
    }
    return Session(vehicle, systems, dtcs, info)
}
