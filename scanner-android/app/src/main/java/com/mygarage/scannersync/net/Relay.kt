package com.mygarage.scannersync.net

import java.security.MessageDigest
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * The server's address when its free tunnel changed it (server/src/relay.mjs, the app's services/sync/relay.ts): the
 * server leaves it sealed (AES-256-GCM) on ntfy.sh under a topic made from this device's own key. Only the address
 * travels there — never a diagnostic.
 */
object Relay {
    const val BASE = "https://ntfy.sh"

    data class Channel(val topic: String, val key: ByteArray)
    data class Left(val url: String, val t: Long)

    private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }
    private fun hmac(key: ByteArray, text: String): ByteArray =
        Mac.getInstance("HmacSHA256").apply { init(SecretKeySpec(key, "HmacSHA256")) }.doFinal(text.toByteArray())
    private val b64url = Base64.getUrlEncoder().withoutPadding()

    fun channelOf(token: String): Channel {
        val hash = hex(MessageDigest.getInstance("SHA-256").digest(token.toByteArray())).toByteArray()
        return Channel(b64url.encodeToString(hmac(hash, "mygarage relay topic")).take(24), hmac(hash, "mygarage relay key"))
    }

    /** `mg1.<iv>.<ciphertext+tag>` → the address, or null (another key or topic, changed on the way). */
    fun open(ch: Channel, text: String): Left? = try {
        val parts = text.trim().split('.')
        if (parts.size != 3 || parts[0] != "mg1") null
        else {
            val dec = Base64.getUrlDecoder()
            val c = Cipher.getInstance("AES/GCM/NoPadding")
            c.init(Cipher.DECRYPT_MODE, SecretKeySpec(ch.key, "AES"), GCMParameterSpec(128, dec.decode(parts[1])))
            c.updateAAD(ch.topic.toByteArray())
            val o = org.json.JSONObject(String(c.doFinal(dec.decode(parts[2]))))
            val u = o.optString("u"); val t = o.optLong("t", -1)
            if (u.startsWith("https://") && t > 0) Left(u, t) else null
        }
    } catch (_: Exception) {
        null
    }
}
