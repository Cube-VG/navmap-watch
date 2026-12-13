package com.cubevg.navbridge

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import com.cubevg.navmap.core.Destination
import com.cubevg.navmap.core.MapsNotificationParser
import com.cubevg.navmap.core.ShareParser
import kotlin.concurrent.thread

/**
 * Google Maps → Share → NavBridge. Starts Google Maps navigation to the shared place and works out the route line
 * for the watch. Shows "Getting directions…" until Maps takes over.
 */
class ShareActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        NavBridgeService.start(this)
        val shared = ShareParser.fromShareText(intent.getStringExtra(Intent.EXTRA_TEXT), intent.getStringExtra(Intent.EXTRA_SUBJECT))
        if (shared.url == null && shared.lines.isEmpty()) {
            done(R.string.share_nothing)
            return
        }
        // A NavMap that said hello can pair now: the user has NavBridge on screen.
        NavServer.pairing.openWindow()
        // On screen for as long as the lookup takes, so a slow network doesn't look like a frozen phone.
        setContentView(R.layout.activity_share)
        thread(name = "share") {
            val read = runCatching { destinationOf(shared.url, shared.name, shared.lines) }
            val destination = read.getOrElse { e ->
                DebugLog.log("Couldn't read the shared link: $e")
                // A place's name and address can still be searched for. A single line is only a label, like
                // "Shared route" for directions.
                shared.lines.takeIf { it.size > 1 }?.let { Destination.Address(it.joinToString(", "), shared.name) }
            }
            runOnUiThread {
                when {
                    destination != null -> {
                        NavSession.setDestination(destination)
                        startNavigation(destination)
                    }
                    read.isFailure -> done(R.string.share_no_answer)
                    else -> done(R.string.share_no_place)
                }
            }
        }
    }

    private fun destinationOf(url: String?, name: String?, lines: List<String>): Destination? {
        if (url != null) {
            val full = if (ShareParser.isShortLink(url)) RoutesClient.resolveShortLink(url) else url
            DebugLog.log("Shared link: $full")
            ShareParser.destination(full, name)?.let { return it }
        }
        // Text only, e.g. an address: Google geocodes it.
        return lines.takeIf { it.isNotEmpty() }?.let { Destination.Address(it.joinToString(", "), name) }
    }

    private fun startNavigation(destination: Destination) {
        val mode = Prefs.travelMode(this)
        val modeParam = mode.maps?.let { "&mode=$it" }.orEmpty()
        val urlParam = mode.urlMode?.let { "&travelmode=$it" }.orEmpty()
        val uri = when (destination) {
            is Destination.Point -> Uri.parse("google.navigation:q=${destination.lat},${destination.lng}$modeParam")
            is Destination.Address -> Uri.parse("google.navigation:q=${Uri.encode(destination.query)}$modeParam")
            is Destination.Place -> Uri.parse(
                "https://www.google.com/maps/dir/?api=1&destination=${Uri.encode(destination.name.orEmpty())}" +
                    "&destination_place_id=${Uri.encode(destination.placeId)}$urlParam&dir_action=navigate",
            )
        }
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri).setPackage(MapsNotificationParser.MAPS_PACKAGE))
            done(null)
        } catch (e: ActivityNotFoundException) {
            done(R.string.share_no_maps)
        }
    }

    private fun done(message: Int?) {
        message?.let {
            DebugLog.log(getString(it))
            Toast.makeText(applicationContext, it, Toast.LENGTH_LONG).show()
        }
        finish()
    }
}
