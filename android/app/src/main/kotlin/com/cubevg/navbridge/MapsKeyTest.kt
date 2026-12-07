package com.cubevg.navbridge

import android.os.Handler
import android.os.Looper
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import kotlin.concurrent.thread

/**
 * Tests a user's Google Maps key the way the app really uses it: one Static Maps image (the watch's map pictures) and
 * one Routes API call (the blue route line). Google's own error text is turned into one concrete fix, because the
 * difference between "billing isn't on", "the API isn't enabled" and "the key is restricted" is invisible on a watch.
 */
object MapsKeyTest {
    private const val STATIC_URL = "https://maps.googleapis.com/maps/api/staticmap"
    private const val ROUTES_URL = "https://routes.googleapis.com/directions/v2:computeRoutes"
    private const val BILLING_URL = "https://console.cloud.google.com/billing/linkedaccount"
    private const val STATIC_API_URL = "https://console.cloud.google.com/apis/library/static-maps-backend.googleapis.com"
    private const val ROUTES_API_URL = "https://console.cloud.google.com/apis/library/routes.googleapis.com"
    private const val CREDENTIALS_URL = "https://console.cloud.google.com/google/maps-apis/credentials"
    private const val START_URL = "https://console.cloud.google.com/google/maps-apis/start"

    data class KeyCheck(
        val staticOk: Boolean,
        val routesOk: Boolean,
        val summary: String,
        val fixLabel: String? = null,
        val fixUrl: String? = null,
        val warn: String? = null,
        val networkError: Boolean = false,
    ) {
        val ok get() = staticOk && routesOk
    }

    private data class Part(val ok: Boolean, val message: String, val fixLabel: String?, val fixUrl: String?)

    fun test(key: String, callback: (KeyCheck) -> Unit) {
        thread(name = "maps-key-test") {
            val static = testStatic(key)
            val routes = testRoutes(key)
            val check = when {
                static.ok && routes.ok -> KeyCheck(
                    staticOk = true,
                    routesOk = true,
                    summary = "✅ Maps Static API\n✅ Routes API\nBilling and both APIs look good.",
                    warn = "If the watch still says “Map key issue”, set this key’s Application restrictions to None. " +
                        "The watch’s map requests go through Garmin Connect, not through NavBridge.",
                )
                !static.ok -> KeyCheck(false, routes.ok, static.message, static.fixLabel, static.fixUrl)
                else -> KeyCheck(true, false, routes.message, routes.fixLabel, routes.fixUrl)
            }
            Handler(Looper.getMainLooper()).post { callback(check) }
        }
    }

    fun startUrl() = START_URL
    fun credentialsUrl() = CREDENTIALS_URL
    fun billingUrl() = BILLING_URL
    fun staticApiUrl() = STATIC_API_URL
    fun routesApiUrl() = ROUTES_API_URL

    private fun testStatic(key: String): Part {
        val url = "$STATIC_URL?center=12.9716,77.5946&zoom=12&size=10x10&key=" + URLEncoder.encode(key, "UTF-8")
        return try {
            val (code, body) = get(url)
            if (code == 200) return Part(true, "", null, null)
            val (status, message) = googleError(body)
            val text = when {
                status == "REQUEST_DENIED" && message.contains("billing", true) ->
                    "❌ Billing isn’t enabled on this key’s project."
                message.contains("billing", true) ->
                    "❌ Billing isn’t enabled on this key’s project."
                message.contains("not authorized", true) || message.contains("enable", true) ->
                    "❌ Maps Static API isn’t enabled on this key’s project."
                status == "OVER_DAILY_LIMIT" || status == "OVER_QUERY_LIMIT" ->
                    "❌ This key has hit its daily or per-second limit."
                status == "REQUEST_DENIED" ->
                    "❌ Google rejected the key: ${message.ifBlank { "request denied" }}"
                else -> "❌ Maps Static API failed (HTTP $code): ${message.ifBlank { status }}"
            }
            val fix = fixFor(message, status, "Maps Static API", STATIC_API_URL)
            Part(false, text, fix.first, fix.second)
        } catch (e: Exception) {
            Part(false, "❌ Couldn’t reach Google Maps. Check the phone’s internet connection.", null, null)
        }
    }

    private fun testRoutes(key: String): Part {
        val body = JSONObject(
            mapOf(
                "origin" to mapOf("location" to mapOf("latLng" to mapOf("latitude" to 12.9716, "longitude" to 77.5946))),
                "destination" to mapOf("location" to mapOf("latLng" to mapOf("latitude" to 12.9750, "longitude" to 77.6000))),
                "travelMode" to "DRIVE",
            ),
        ).toString()
        return try {
            val (code, response) = post(
                ROUTES_URL,
                body,
                mapOf("X-Goog-Api-Key" to key, "X-Goog-FieldMask" to "routes.duration", "Content-Type" to "application/json"),
            )
            if (code == 200) return Part(true, "", null, null)
            val (status, message) = routesError(response)
            val text = when {
                message.contains("billing", true) -> "❌ Billing isn’t enabled on this key’s project."
                message.contains("not been used", true) || message.contains("disabled", true) ||
                    message.contains("not authorized", true) || message.contains("enable", true) ->
                    "❌ Routes API isn’t enabled on this key’s project."
                message.contains("API key not valid", true) || status == "INVALID_ARGUMENT" ->
                    "❌ Google rejected the key: ${message.ifBlank { "invalid key" }}"
                message.contains("not authorized", true) || message.contains("referer", true) ->
                    "❌ This key’s restrictions don’t allow the request."
                else -> "❌ Routes API failed (HTTP $code): ${message.ifBlank { status }}"
            }
            val fix = fixFor(message, status, "Routes API", ROUTES_API_URL)
            Part(false, text, fix.first, fix.second)
        } catch (e: Exception) {
            Part(false, "❌ Couldn’t reach Google Routes. Check the phone’s internet connection.", null, null)
        }
    }

    private fun fixFor(message: String, status: String, api: String, apiUrl: String): Pair<String?, String?> {
        val m = message.lowercase()
        return when {
            m.contains("billing") -> "Open billing" to BILLING_URL
            // An app/IP restriction also says "not authorized", but it is about the key, not the API.
            m.contains("ip, site") || m.contains("referer") || m.contains("application restrictions") ||
                (m.contains("not authorized") && m.contains("api key")) ->
                "Remove key restrictions" to CREDENTIALS_URL
            m.contains("api key not valid") || m.contains("invalid api key") || m.contains("key is invalid") ||
                m.contains("api_key_invalid") || status == "INVALID_ARGUMENT" ->
                "Create or copy a key" to CREDENTIALS_URL
            m.contains("not been used") || m.contains("is disabled") || m.contains("has been disabled") ||
                m.contains("api project is not authorized") || m.contains("not authorized to use this api") ||
                m.contains("not enabled") || (m.contains("not authorized") && m.contains("enable")) ->
                "Enable $api" to apiUrl
            else -> "Open Google Cloud" to CREDENTIALS_URL
        }
    }

    private fun googleError(body: String): Pair<String, String> {
        val json = runCatching { JSONObject(body) }.getOrNull() ?: return "" to body.trim().take(300)
        return json.optString("status") to json.optString("error_message").ifBlank { body.trim().take(300) }
    }

    private fun routesError(body: String): Pair<String, String> {
        val json = runCatching { JSONObject(body) }.getOrNull() ?: return "" to body.trim().take(300)
        val error = json.optJSONObject("error")
        return (error?.optString("status") ?: "") to
            (error?.optString("message") ?: "").ifBlank { body.trim().take(300) }
    }

    private fun get(url: String): Pair<Int, String> {
        val connection = URL(url).openConnection() as HttpURLConnection
        connection.connectTimeout = 10_000
        connection.readTimeout = 10_000
        connection.requestMethod = "GET"
        return try {
            val code = connection.responseCode
            val stream = if (code in 200..299) connection.inputStream else connection.errorStream
            code to (stream?.bufferedReader()?.use { it.readText() } ?: "")
        } finally {
            connection.disconnect()
        }
    }

    private fun post(url: String, body: String, headers: Map<String, String>): Pair<Int, String> {
        val connection = URL(url).openConnection() as HttpURLConnection
        connection.connectTimeout = 10_000
        connection.readTimeout = 10_000
        connection.requestMethod = "POST"
        connection.doOutput = true
        for ((name, value) in headers) connection.setRequestProperty(name, value)
        return try {
            connection.outputStream.use { it.write(body.toByteArray()) }
            val code = connection.responseCode
            val stream = if (code in 200..299) connection.inputStream else connection.errorStream
            code to (stream?.bufferedReader()?.use { it.readText() } ?: "")
        } finally {
            connection.disconnect()
        }
    }
}
