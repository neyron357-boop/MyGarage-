package com.mygarage.scannersync.net

import com.mygarage.scannersync.engine.Ack
import com.mygarage.scannersync.engine.DiagnosticsApi
import com.mygarage.scannersync.engine.NetworkException
import com.mygarage.scannersync.engine.NotPairedException
import com.mygarage.scannersync.engine.ServerException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit

data class Paired(val token: String, val deviceId: String, val serverVersion: String?)
data class ServerStatus(val version: String?, val device: String?, val scannerApi: Boolean)

/**
 * The garage's own server (server/ in the MyGarage repository): pairing with its one-time code, the diagnostics
 * batch, the heartbeat. HTTPS only (its Cloudflare tunnel); the device key goes in the Authorization header.
 */
class ServerClient(
    private val base: () -> String,
    private val token: () -> String?,
    private val http: OkHttpClient = defaultHttp(),
    /** Debug builds only: the PC host seen from the emulator (http://10.0.2.2) for end-to-end tests. */
    private val allowLocal: Boolean = false,
) : DiagnosticsApi {

    suspend fun pair(url: String, code: String, name: String, install: String): Paired {
        val u = cleanUrl(url, allowLocal) ?: throw ServerException(0, "address must start with https://")
        val body = JSONObject().put("code", code.filter(Char::isDigit)).put("name", name).put("install", install)
        val j = call(u, "/api/pair", body, auth = null)
        return Paired(j.getString("token"), j.optString("deviceId"), j.optString("version").ifEmpty { null })
    }

    suspend fun status(): ServerStatus {
        val j = call(base(), "/api/scanners/status", null, auth = token())
        return ServerStatus(j.optString("version").ifEmpty { null }, j.optString("device").ifEmpty { null }, true)
    }

    suspend fun heartbeat(info: JSONObject) { call(base(), "/api/scanners/heartbeat", info, auth = token()) }

    override suspend fun batch(items: List<JSONObject>): List<Ack> {
        val j = call(base(), "/api/diagnostics/batch", JSONObject().put("items", JSONArray(items)), auth = token())
        val acks = j.optJSONArray("acks") ?: throw ServerException(500, "no acknowledgements")
        return (0 until acks.length()).map { i ->
            val a = acks.getJSONObject(i)
            Ack(a.getString("key"), a.optString("hash").ifEmpty { null }, a.optBoolean("ok"), a.optString("error").ifEmpty { null })
        }
    }

    /** The newest address the server left on the relay for this device. */
    suspend fun findOnRelay(): String? = withContext(Dispatchers.IO) {
        val t = token() ?: return@withContext null
        val ch = Relay.channelOf(t)
        try {
            http.newCall(Request.Builder().url("${Relay.BASE}/${ch.topic}/json?poll=1&since=all").build()).execute().use { r ->
                if (!r.isSuccessful) return@withContext null
                r.body?.string().orEmpty().lines().mapNotNull { line ->
                    runCatching { JSONObject(line) }.getOrNull()?.takeIf { it.optString("event") == "message" }
                        ?.let { Relay.open(ch, it.optString("message")) }
                }.maxByOrNull { it.t }?.url
            }
        } catch (_: IOException) {
            null
        }
    }

    private suspend fun call(base: String, path: String, body: JSONObject?, auth: String?): JSONObject = withContext(Dispatchers.IO) {
        if (base.isBlank()) throw NotPairedException("no server")
        val req = Request.Builder().url(base.trimEnd('/') + path).header("X-Sync", "2").header("Accept", "application/json")
        if (auth != null) req.header("Authorization", "Bearer $auth")
        if (body != null) req.post(body.toString().toRequestBody(JSON)) else req.get()
        try {
            http.newCall(req.build()).execute().use { r ->
                val text = r.body?.string().orEmpty()
                val j = runCatching { JSONObject(text) }.getOrNull()
                when {
                    r.code == 401 -> throw NotPairedException(j?.optString("error")?.ifEmpty { null } ?: "not paired")
                    !r.isSuccessful -> throw ServerException(r.code, j?.optString("error")?.ifEmpty { null } ?: "server answered ${r.code}")
                    j == null -> throw ServerException(r.code, "not the garage's server")
                    else -> j
                }
            }
        } catch (e: IOException) {
            throw NetworkException(e.message ?: "no connection", e)
        }
    }

    companion object {
        private val JSON = "application/json; charset=utf-8".toMediaType()
        fun defaultHttp(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS).readTimeout(60, TimeUnit.SECONDS).writeTimeout(60, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true).build()

        /** Only https:// (the server's tunnel); the path is dropped. */
        fun cleanUrl(raw: String, allowLocal: Boolean = false): String? {
            var u = raw.trim().trimEnd('/')
            if (allowLocal && Regex("^http://10\\.0\\.2\\.2(:\\d+)?$").matches(u)) return u
            if (!u.contains("://")) u = "https://$u"
            if (!u.startsWith("https://")) return null
            val host = u.removePrefix("https://").substringBefore('/')
            return if (host.isBlank() || host.contains(' ')) null else "https://$host"
        }
    }
}
