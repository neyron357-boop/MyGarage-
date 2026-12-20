package com.mygarage.scannersync.launch

/** A row of LAUNCH's `Vehicle` table: one diagnostic session (VID). Every value exactly as stored. */
data class VehicleRow(
    val vid: Long,
    val sn: String,
    val vehicleUid: String?,
    val make: String?,
    val model: String?,
    val subModel: String?,
    val engine: String?,
    val year: String?,
    val licenseNumber: String?,
    val mileage: String?,
    val color: String?,
    val vin: String?,
    val diagSoftVersion: String?,
    val vehicleSoftVersion: String?,
    val vehicleInformation: String?,
    val timeStamp: String?,
    val remark: String?,
    val path: String?,
    val vehiclePath: String?,
    val timeStampYearMonth: String?,
    val language: Long?,
    val quickTest: Long?,
    val systemScan: Long?,
)

/** A row of `System`: one control unit checked in a session. */
data class SystemRow(
    val systemId: Long,
    val vid: Long,
    val index: Long?,
    val nameId: String?,
    val uid: String?,
    val name: String?,
)

/** A row of `DTC`. [systemKnown] false — its SystemID has no `System` row of the same VID ("Unknown system"). */
data class DtcRow(
    val dtcId: Long,
    val vid: Long,
    val systemId: Long,
    val code: String?,
    val description: String?,
    val status: String?,
    val timeStamp: String?,
    val isShowSystem: Long?,
    val systemKnown: Boolean,
)

/** A row of `VIN_INFO` (vin_info.db). */
data class VinInfoRow(
    val id: Long,
    val vin: String?,
    val plate: String?,
    val packageId: String?,
    val model: String?,
    val diagnoseModel: String?,
    val year: String?,
    val displacement: String?,
    val trans: String?,
    val vender: String?,
    val remarkJson: String?,
    val carBrand: String?,
    val engine: String?,
    val cylinders: String?,
    val camshaft: String?,
) {
    /** How many fields say something: the fuller row wins when one VIN has several. */
    val filled: Int
        get() = listOf(plate, model, diagnoseModel, year, displacement, trans, vender, carBrand, engine, cylinders, camshaft)
            .count { !it.isNullOrBlank() }
}

/** One whole diagnostic session as read from a consistent snapshot. */
data class Session(
    val vehicle: VehicleRow,
    val systems: List<SystemRow>,
    val dtcs: List<DtcRow>,
    val vinInfo: VinInfoRow?,
) {
    /**
     * Its identity across reads: the scanner's serial, the session id and the time it was written. A database restored
     * from a backup or with ids started again cannot make two different sessions one.
     */
    val key: String get() = sessionKey(vehicle.sn, vehicle.vid, vehicle.timeStamp)
}

fun sessionKey(sn: String, vid: Long, timeStamp: String?): String = "$sn:$vid:${timeStamp?.trim().orEmpty()}"
