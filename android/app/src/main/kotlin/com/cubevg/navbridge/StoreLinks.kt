package com.cubevg.navbridge

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri

/** The Connect IQ listing and the support address: the two places every trial reminder points at. */
object StoreLinks {
    const val APP_ID = "f18fe040-5bb7-41a0-afb0-f61edf418dab"
    const val APP_URL = "https://apps.garmin.com/apps/$APP_ID"
    const val SUPPORT_EMAIL = "support@navmap.download"

    /** Opens the listing; with [browser], Chrome first, for when the Connect IQ app has no Unlock button. */
    fun openStore(context: Context, browser: Boolean = false) {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(APP_URL)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (browser) {
            val chrome = Intent(intent).setPackage("com.android.chrome")
            val ok = try {
                context.startActivity(chrome)
                true
            } catch (e: ActivityNotFoundException) {
                false
            }
            if (ok) return
        }
        try {
            context.startActivity(intent)
        } catch (e: ActivityNotFoundException) {
            DebugLog.log("Couldn't open the Connect IQ listing: $e")
        }
    }

    fun support(context: Context) {
        val body = buildString {
            appendLine("NavMap is still locked after I paid.")
            appendLine()
            appendLine("Watch / phone: ")
            appendLine("NavBridge version: ${BuildConfig.VERSION_NAME}")
            appendLine("Trial: ${TrialState.describe(context)}")
            appendLine("Map error: ${MapIssue.code ?: "none"}")
            appendLine("Paired watch: ${CiqBridge.connectedWatch()?.friendlyName ?: "none"}")
            appendLine()
            appendLine("What happened:")
        }
        val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:$SUPPORT_EMAIL")).apply {
            putExtra(Intent.EXTRA_SUBJECT, "NavMap paid but still locked")
            putExtra(Intent.EXTRA_TEXT, body)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            context.startActivity(intent)
        } catch (e: ActivityNotFoundException) {
            DebugLog.log("No email app for support: $e")
        }
    }
}
