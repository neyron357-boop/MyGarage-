package com.mygarage.scannersync.data

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Index
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.TypeConverter
import androidx.room.TypeConverters
import androidx.room.Upsert
import com.mygarage.scannersync.engine.SessionStore
import com.mygarage.scannersync.engine.StoredSession
import com.mygarage.scannersync.engine.SyncState
import kotlinx.coroutines.flow.Flow

/** This app's own database (not LAUNCH's): sessions seen, their queue state, and the log. */
@Entity(tableName = "sessions", indices = [Index("vid"), Index("state"), Index("vin"), Index("startedAt")])
data class SessionEntity(
    @PrimaryKey val key: String,
    val sn: String,
    val vid: Long,
    val startedRaw: String?,
    val startedAt: Long?,
    val vin: String?,
    val vinRaw: String?,
    val make: String?,
    val model: String?,
    val year: String?,
    val mileageRaw: String?,
    val systems: Int,
    val dtcs: Int,
    val signature: String,
    val hash: String,
    val sentHash: String?,
    val state: SyncState,
    val attempts: Int,
    val nextTryAt: Long,
    val lastError: String?,
    val payload: String,
    val firstSeenAt: Long,
    val updatedAt: Long,
    val syncedAt: Long?,
)

@Entity(tableName = "log", indices = [Index("at")])
data class LogEntity(@PrimaryKey(autoGenerate = true) val id: Long = 0, val at: Long, val level: String, val text: String)

/** A session in lists: without its payload. */
data class SessionLine(
    val key: String, val vid: Long, val startedRaw: String?, val startedAt: Long?, val vin: String?, val make: String?,
    val model: String?, val year: String?, val mileageRaw: String?, val systems: Int, val dtcs: Int, val state: SyncState,
    val lastError: String?, val attempts: Int, val nextTryAt: Long, val syncedAt: Long?,
)

data class StateCount(val state: SyncState, val n: Int)

class Converters {
    @TypeConverter fun fromState(s: SyncState): String = s.name
    @TypeConverter fun toState(s: String): SyncState = SyncState.valueOf(s)
}

@Dao
interface SessionDao {
    @Query("SELECT * FROM sessions") suspend fun all(): List<SessionEntity>
    @Query("SELECT * FROM sessions WHERE `key` = :key") suspend fun get(key: String): SessionEntity?
    @Upsert suspend fun upsert(rows: List<SessionEntity>)
    @Query("SELECT * FROM sessions WHERE state = 'PENDING' AND nextTryAt <= :now ORDER BY startedAt LIMIT :limit")
    suspend fun due(now: Long, limit: Int): List<SessionEntity>

    @Query(
        "SELECT `key`, vid, startedRaw, startedAt, vin, make, model, year, mileageRaw, systems, dtcs, state, lastError, attempts, nextTryAt, syncedAt " +
            "FROM sessions WHERE (:q = '' OR vin LIKE '%' || :q || '%' OR make LIKE '%' || :q || '%' OR model LIKE '%' || :q || '%' " +
            "OR payload LIKE '%\"code\":\"' || :q || '%') AND (:state = '' OR state = :state) " +
            "ORDER BY COALESCE(startedAt, 0) DESC, vid DESC LIMIT :limit",
    )
    fun lines(q: String, state: String, limit: Int): Flow<List<SessionLine>>

    @Query("SELECT state, COUNT(*) AS n FROM sessions GROUP BY state") fun counts(): Flow<List<StateCount>>
    @Query("SELECT state, COUNT(*) AS n FROM sessions GROUP BY state") suspend fun countsNow(): List<StateCount>
    @Query("SELECT * FROM sessions ORDER BY COALESCE(startedAt, 0) DESC, vid DESC LIMIT 1") fun latest(): Flow<SessionEntity?>
    @Query("SELECT * FROM sessions WHERE `key` = :key") fun watch(key: String): Flow<SessionEntity?>
    @Query("SELECT * FROM sessions WHERE vin = :vin AND `key` <> :except ORDER BY COALESCE(startedAt, 0) DESC")
    suspend fun sameCar(vin: String, except: String): List<SessionEntity>
    @Query("SELECT MAX(syncedAt) FROM sessions") fun lastSynced(): Flow<Long?>
}

@Dao
interface LogDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun add(row: LogEntity)
    @Query("SELECT * FROM log ORDER BY at DESC LIMIT 300") fun recent(): Flow<List<LogEntity>>
    @Query("DELETE FROM log WHERE at < :before") suspend fun trim(before: Long)
}

@Database(entities = [SessionEntity::class, LogEntity::class], version = 1, exportSchema = true)
@TypeConverters(Converters::class)
abstract class AppDb : RoomDatabase() {
    abstract fun sessions(): SessionDao
    abstract fun log(): LogDao

    companion object {
        @Volatile private var one: AppDb? = null
        // Updates keep this database: later versions add migrations, never fallbackToDestructiveMigration.
        fun of(ctx: Context): AppDb = one ?: synchronized(this) {
            one ?: Room.databaseBuilder(ctx.applicationContext, AppDb::class.java, "scanner-sync.db").build().also { one = it }
        }
    }
}

fun SessionEntity.toStored() = StoredSession(
    key, sn, vid, startedRaw, startedAt, vin, vinRaw, make, model, year, mileageRaw, systems, dtcs, signature, hash, sentHash,
    state, attempts, nextTryAt, lastError, payload, firstSeenAt, updatedAt, syncedAt,
)

fun StoredSession.toEntity() = SessionEntity(
    key, sn, vid, startedRaw, startedAt, vin, vinRaw, make, model, year, mileageRaw, systems, dtcs, signature, hash, sentHash,
    state, attempts, nextTryAt, lastError, payload, firstSeenAt, updatedAt, syncedAt,
)

class RoomStore(private val dao: SessionDao) : SessionStore {
    override suspend fun all() = dao.all().map { it.toStored() }
    override suspend fun get(key: String) = dao.get(key)?.toStored()
    override suspend fun upsert(rows: List<StoredSession>) = rows.chunked(200).forEach { c -> dao.upsert(c.map { it.toEntity() }) }
    override suspend fun due(now: Long, limit: Int) = dao.due(now, limit).map { it.toStored() }
    override suspend fun update(row: StoredSession) = dao.upsert(listOf(row.toEntity()))
}
