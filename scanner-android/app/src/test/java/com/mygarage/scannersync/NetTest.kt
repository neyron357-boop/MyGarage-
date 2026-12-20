package com.mygarage.scannersync

import com.mygarage.scannersync.engine.NetworkException
import com.mygarage.scannersync.engine.NotPairedException
import com.mygarage.scannersync.engine.ServerException
import com.mygarage.scannersync.net.Relay
import com.mygarage.scannersync.net.ServerClient
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class NetTest {
    @Test fun relayOpensWhatTheServerSealed() {
        // made by server/src/relay.mjs for a made-up key
        val ch = Relay.channelOf("test-device-key-not-real")
        assertEquals("7MKZlwF0WYLrK-oPtodNNbRU", ch.topic)
        val left = Relay.open(ch, "mg1.C0WQlEtB-SoAXtjw.1_vIZrLgiqRbnSd7pQZp_lFrPNx36XWvul3Ov7SE6OfUkGT5gamLt2BAAUtrGIMcq9UPtaEjCdBYK1iLH9SjUr0awHOhfCgVtLN0ajQbJI4")
        assertEquals("https://example-test.trycloudflare.com", left?.url)
        assertNull(Relay.open(Relay.channelOf("another key"), "mg1.C0WQlEtB-SoAXtjw.1_vIZrLgiqRbnSd7pQZp_lFrPNx36XWvul3Ov7SE6OfUkGT5gamLt2BAAUtrGIMcq9UPtaEjCdBYK1iLH9SjUr0awHOhfCgVtLN0ajQbJI4"))
    }

    @Test fun httpsOnly() {
        assertEquals("https://abc.trycloudflare.com", ServerClient.cleanUrl("abc.trycloudflare.com/"))
        assertEquals("https://abc.trycloudflare.com", ServerClient.cleanUrl("https://abc.trycloudflare.com/api/x"))
        assertNull(ServerClient.cleanUrl("http://abc.trycloudflare.com"))
        assertNull(ServerClient.cleanUrl("http://10.0.2.2:8899"))
        assertEquals("http://10.0.2.2:8899", ServerClient.cleanUrl("http://10.0.2.2:8899", allowLocal = true))
    }

    @Test fun batchSendsKeyAndReadsAcks() = runTest {
        MockWebServer().use { srv ->
            srv.enqueue(MockResponse().setBody("""{"ok":true,"acks":[{"key":"sn:1:t","hash":"${"a".repeat(64)}","ok":true,"state":"stored"},{"key":"sn:2:t","ok":false,"error":"bad vin"}]}"""))
            val c = ServerClient({ srv.url("/").toString() }, { "secret" })
            val acks = c.batch(listOf(JSONObject().put("key", "sn:1:t"), JSONObject().put("key", "sn:2:t")))
            assertEquals(2, acks.size); assertTrue(acks[0].ok); assertEquals("bad vin", acks[1].error)
            val req = srv.takeRequest()
            assertEquals("/api/diagnostics/batch", req.path)
            assertEquals("Bearer secret", req.getHeader("Authorization"))
            assertEquals("2", req.getHeader("X-Sync"))
            assertEquals(2, JSONObject(req.body.readUtf8()).getJSONArray("items").length())
        }
    }

    @Test fun errorsAreTold() = runTest {
        MockWebServer().use { srv ->
            srv.enqueue(MockResponse().setResponseCode(401).setBody("""{"error":"not paired"}"""))
            srv.enqueue(MockResponse().setResponseCode(503).setBody("busy"))
            val c = ServerClient({ srv.url("/").toString() }, { "k" })
            try { c.batch(listOf(JSONObject())); fail() } catch (_: NotPairedException) {}
            try { c.batch(listOf(JSONObject())); fail() } catch (e: ServerException) { assertEquals(503, e.status) }
        }
        val dead = ServerClient({ "http://127.0.0.1:9" }, { "k" })
        try { dead.batch(listOf(JSONObject())); fail() } catch (_: NetworkException) {}
    }
}
