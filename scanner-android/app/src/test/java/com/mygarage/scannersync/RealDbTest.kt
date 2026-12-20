package com.mygarage.scannersync

import com.mygarage.scannersync.engine.CheckResult
import com.mygarage.scannersync.engine.Engine
import com.mygarage.scannersync.engine.ImportMode
import com.mygarage.scannersync.engine.ImportPolicy
import com.mygarage.scannersync.engine.SyncState
import com.mygarage.scannersync.launch.FileDir
import com.mygarage.scannersync.launch.LaunchReader
import com.mygarage.scannersync.launch.Snapshot
import com.mygarage.scannersync.launch.SnapshotTaker
import com.mygarage.scannersync.launch.compareSessions
import com.mygarage.scannersync.launch.normalizeVin
import com.mygarage.scannersync.launch.normalizeYear
import com.mygarage.scannersync.launch.vinCheckDigitOk
import com.mygarage.scannersync.launch.YearValue
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.time.ZoneId

/**
 * The control test on the garage's real LAUNCH databases (given by path, copied to a temporary folder first).
 * The expected values are only here, never in the app's code.
 */
class RealDbTest {
    @get:Rule val tmp = TemporaryFolder()
    private lateinit var src: File
    private lateinit var work: File

    @Before fun setUp() {
        assumeTrue("set LAUNCH_DB_DIR to the folder with history.db and vin_info.db", RealDbs.dir != null)
        src = RealDbs.copyTo(tmp.newFolder("launch"))
        work = tmp.newFolder("work")
    }

    private fun reader(): Pair<LaunchReader, () -> Unit> {
        val h = JdbcSql(File(src, "history.db")); val v = File(src, "vin_info.db").takeIf { it.isFile }?.let { JdbcSql(it) }
        return LaunchReader(h, v) to { h.close(); v?.close() }
    }

    @Test fun countsAndSchema() {
        val (r, close) = reader()
        try {
            assertTrue(r.checkHistory().ok); assertTrue(r.checkVinInfo().ok)
            val c = r.counts()
            assertEquals(1561, c.sessions); assertEquals(24051, c.systems); assertEquals(19758, c.dtcs)
            assertEquals(213, c.unknownSystemDtcs)
            assertEquals(619, r.vinInfoCount())
            val sigs = r.signatures(); assertEquals(1561, sigs.size)
            val all = r.sessions(sigs.keys, r.vinInfo())
            assertEquals(1561, all.size)
            assertEquals(24051, all.sumOf { it.systems.size })
            assertEquals(19758, all.sumOf { it.dtcs.size })
            assertEquals(213, all.sumOf { s -> s.dtcs.count { !it.systemKnown } })
            assertEquals(496, all.mapNotNull { normalizeVin(it.vehicle.vin).vin }.toSet().size)
            val with17 = all.filter { normalizeVin(it.vehicle.vin).vin != null }
            assertEquals(1480, with17.size)
            assertEquals(1479, with17.count { it.vinInfo != null })
            // sessions without a VIN are kept
            assertTrue(all.count { normalizeVin(it.vehicle.vin).vin == null } > 0)
            // unusual years never become sure ones
            val ranges = all.map { normalizeYear(it.vehicle.year) }.filter { it.kind == YearValue.Kind.RANGE || it.kind == YearValue.Kind.FROM }
            assertTrue(ranges.isNotEmpty()); assertTrue(ranges.all { it.exact == null })
            assertEquals(all.size, all.map { it.key }.toSet().size)
        } finally { close() }
    }

    @Test fun controlNissan() {
        val (r, close) = reader()
        try {
            val s = r.sessions(listOf(2514L, 2515L), r.vinInfo()).associateBy { it.vehicle.vid }
            val a = s.getValue(2514); val b = s.getValue(2515)
            assertEquals(7, a.systems.size); assertEquals(28, a.dtcs.size)
            assertEquals(7, b.systems.size); assertEquals(7, b.dtcs.size)
            assertEquals(a.vehicle.mileage, b.vehicle.mileage)
            val vin = assertNotNullOf(normalizeVin(b.vehicle.vin).vin)
            assertTrue(vinCheckDigitOk(vin))
            val info = assertNotNullOf(b.vinInfo)
            assertEquals("Nissan", info.carBrand)
            // The car's own values (VIN, times, mileage, model) stay out of the public repository: a local file, when given
            System.getenv("LAUNCH_CONTROL")?.let { path ->
                val ctl = java.util.Properties().apply { File(path).reader().use { load(it) } }
                assertEquals(ctl.getProperty("vin"), vin)
                assertEquals(ctl.getProperty("mileage"), b.vehicle.mileage)
                assertEquals(ctl.getProperty("timeBefore"), a.vehicle.timeStamp)
                assertEquals(ctl.getProperty("timeAfter"), b.vehicle.timeStamp)
                assertEquals(ctl.getProperty("model"), info.model)
                assertEquals(ctl.getProperty("year"), info.year)
            }
            assertEquals(
                listOf("B26E9-00" to "Lock Fault", "P0550" to "PW ST P SEN/Circ", "P2101" to "ETC Fnctn/Circ-B1", "P2119" to "ETC Actr-B1",
                    "C1131" to "Engine Signal 2-", "C1104" to "FR LH Sensor-1-", "C1103" to "FR RH Sensor-1-"),
                b.dtcs.map { it.code to it.description?.trim() },
            )
            val cmp = compareSessions(a, b)
            assertEquals(0, cmp.unitsNotTested.size)
            assertEquals(28, cmp.persistent.size + cmp.statusChanged.size + cmp.noLongerDetected.size + cmp.notTested.size)
        } finally { close() }
    }

    private fun <T> assertNotNullOf(v: T?): T { assertNotNull(v); return v!! }

    private fun engine(store: MapStore, mem: Memory, dir: File = src) =
        Engine(SnapshotTaker(FileDir(dir), work, sleep = {}), JdbcOpener, store, mem, { ZoneId.of("Asia/Dubai") }, { "test" })

    @Test fun fullImportIsIdempotent() = runTest {
        val store = MapStore(); val mem = Memory(ImportPolicy(ImportMode.ALL)); val server = FakeServer()
        val r = engine(store, mem).check() as CheckResult.Read
        assertEquals(1561, r.total); assertEquals(1561, r.queued); assertEquals(213, r.unknownSystemDtcs)
        val sent = engine(store, mem).send(server, maxBatches = 1000)
        assertEquals(1561, sent.sent); assertEquals(1561, server.writes)
        assertTrue(store.rows.values.all { it.state == SyncState.SYNCED })
        // nothing changed: nothing read, nothing sent
        assertEquals(CheckResult.NoChange, engine(store, mem).check())
        // forced again: same hashes — nothing new queued, server writes nothing
        val again = engine(store, mem).check(force = true) as CheckResult.Read
        assertEquals(0, again.queued)
        engine(store, mem).send(server); assertEquals(1561, server.writes)
        // the app reinstalled (its store gone): sent again, the server writes nothing new
        val fresh = MapStore(); val mem2 = Memory(ImportPolicy(ImportMode.ALL))
        engine(fresh, mem2).check(); engine(fresh, mem2).send(server, maxBatches = 1000)
        assertEquals(1561, server.writes); assertEquals(1561, server.stored.size)
        // no files of LAUNCH's folder were written
        assertEquals(setOf("history.db", "vin_info.db"), src.list()!!.toSet())
    }

    @Test fun onlyNewThenNewCodesInExistingSession() = runTest {
        val store = MapStore(); val mem = Memory(); val server = FakeServer()
        val first = engine(store, mem).check() as CheckResult.Read
        assertEquals(0, first.queued)
        assertTrue(store.rows.values.all { it.state == SyncState.LOCAL })
        // LAUNCH writes a new session, then adds codes to it later
        JdbcSql(File(src, "history.db"), readOnly = false).use { db ->
            db.exec("INSERT INTO Vehicle (VID, SN, Make, VIN, Mileage, TimeStamp) SELECT 9001, SN, 'NISSAN', '1M8GDM9AXKP042788', '403000', '2026-12-21 09:00:00AM' FROM Vehicle LIMIT 1")
            db.exec("INSERT INTO System (SystemID, SystemIndex, NameID, SystemName, VID) VALUES (99001, 1, 'f9000001', 'Engine Control Module (ECM)', 9001)")
        }
        val second = engine(store, mem).check() as CheckResult.Read
        assertEquals(1, second.newOnes); assertEquals(1, second.queued)
        engine(store, mem).send(server); assertEquals(1, server.writes)
        val key = store.rows.values.single { it.vid == 9001L }.key
        JdbcSql(File(src, "history.db"), readOnly = false).use { db ->
            db.exec("INSERT INTO DTC (DTC, Description, Status, SystemID, TimeStamp, VID) VALUES ('P0550', 'PW ST P SEN/Circ', '0', 99001, '2026-12-21 09:01:00AM', 9001)")
        }
        val third = engine(store, mem).check() as CheckResult.Read
        assertEquals(1, third.changed); assertEquals(SyncState.PENDING, store.rows.getValue(key).state)
        assertEquals(1, store.rows.getValue(key).dtcs)
        // the answer lost after the server wrote it: sent again, nothing doubled
        server.dropAnswer = true
        engine(store, mem).send(server)
        assertEquals(SyncState.PENDING, store.rows.getValue(key).state)
        engine(store, mem).send(server, maxBatches = 1)
        store.rows[key] = store.rows.getValue(key).copy(nextTryAt = 0)
        engine(store, mem).send(server)
        assertEquals(SyncState.SYNCED, store.rows.getValue(key).state)
        assertEquals(2, server.writes); assertEquals(1, server.stored.size)
    }

    @Test fun offlineKeepsQueue() = runTest {
        val store = MapStore(); val mem = Memory(ImportPolicy(ImportMode.DAYS_30)); val server = FakeServer().apply { offline = true }
        engine(store, mem).check()
        val queued = store.rows.values.count { it.state == SyncState.PENDING }
        val r = engine(store, mem).send(server)
        assertNotNull(r.error); assertEquals(0, server.writes)
        assertEquals(queued, store.rows.values.count { it.state == SyncState.PENDING })
        assertTrue(store.rows.values.filter { it.state == SyncState.PENDING }.all { it.nextTryAt > 0 })
        // back online, after the wait
        server.offline = false
        store.rows.replaceAll { _, v -> v.copy(nextTryAt = 0) }
        engine(store, mem).send(server, maxBatches = 1000)
        assertEquals(queued, server.writes)
    }

    @Test fun missingVinInfoStillReads() = runTest {
        File(src, "vin_info.db").delete()
        val store = MapStore(); val mem = Memory(ImportPolicy(ImportMode.ALL))
        val r = engine(store, mem).check() as CheckResult.Read
        assertEquals(1561, r.total)
    }

    @Test fun hotJournalDefers() = runTest {
        // a write in progress: a journal with a live header
        File(src, "history.db-journal").writeBytes(byteArrayOf(0xd9.toByte(), 0xd5.toByte(), 0x05, 0xf9.toByte(), 0x20, 0xa1.toByte(), 0x63, 0xd7.toByte(), 0, 0, 0, 0))
        val r = engine(MapStore(), Memory()).check()
        assertTrue(r is CheckResult.Deferred)
        // a zeroed journal header is not a write in progress
        File(src, "history.db-journal").writeBytes(ByteArray(512))
        assertTrue(engine(MapStore(), Memory()).check() is CheckResult.Read)
    }

    @Test fun changeDuringCopyIsNotTaken() {
        var calls = 0
        val dir = object : com.mygarage.scannersync.launch.SourceDir {
            val real = FileDir(src)
            override val label = "changing"
            override fun stat(name: String) = real.stat(name)?.let { if (name == "history.db") it.copy(modified = it.modified + calls++) else it }
            override fun open(name: String) = real.open(name)
        }
        val snap = SnapshotTaker(dir, work, sleep = {}).take("history.db") { JdbcOpener.quickCheck(it) }
        assertTrue(snap is Snapshot.Busy)
    }

    @Test fun damagedCopyIsRefused() {
        val bad = File(src, "history.db").readBytes().also { for (i in 8192 until 40960) it[i] = 0x5A }
        File(src, "history.db").writeBytes(bad)
        val snap = SnapshotTaker(FileDir(src), work, sleep = {}, tries = 2).take("history.db") { JdbcOpener.quickCheck(it) }
        assertTrue("$snap", snap is Snapshot.Bad)
        assertNull(work.listFiles()?.firstOrNull { it.name.endsWith(".snapshot") })
    }
}
