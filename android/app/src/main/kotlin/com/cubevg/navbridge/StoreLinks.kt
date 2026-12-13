package com.cubevg.navbridge

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build

/** The Connect IQ listing and the support address: the two places every trial reminder points at. */
object StoreLinks {
    const val APP_ID = "f18fe040-5bb7-41a0-afb0-f61edf418dab"
    const val APP_URL = "https://apps.garmin.com/apps/$APP_ID"
    const val SUPPORT_EMAIL = "support@navmap.download"
    const val PRIVACY_URL = "https://navmap.download/privacy.html"

    /**
     * Whether this copy of NavBridge may name a price and link to the checkout. One installed from Google Play may
     * not: Play allows only its own billing for anything sold from inside an app, and NavMap is sold by Garmin.
     */
    fun canSell(context: Context): Boolean = try {
        Build.VERSION.SDK_INT < 30 || context.packageManager.getInstallSourceInfo(context.packageName).installingPackageName != "com.android.vending"
    } catch (e: Exception) {
        true
    }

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

    fun support(context: Context, paid: Boolean = true) {
        val body = buildString {
            if (paid) {
                appendLine("NavMap is still locked after I paid.")
                appendLine()
            }
            appendLine("Watch / phone: ")
            appendLine("NavBridge version: ${BuildConfig.VERSION_NAME}")
            appendLine("Trial: ${TrialState.describe(context)}")
            appendLine("Map error: ${MapIssue.code ?: "none"}")
            appendLine("Paired watch: ${CiqBridge.connectedWatch()?.friendlyName ?: "none"}")
            appendLine()
            appendLine("What happened:")
        }
        val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:$SUPPORT_EMAIL")).apply {
            putExtra(Intent.EXTRA_SUBJECT, if (paid) "NavMap paid but still locked" else "NavBridge help")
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
