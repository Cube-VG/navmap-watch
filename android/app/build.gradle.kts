import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("com.google.gms.google-services")
    id("com.google.firebase.crashlytics")
}

// Signing details come from -P properties or the environment, never from the repo. No keys are built in: the user's
// Google Maps key is set at runtime (Prefs.mapsKey) and the watch pairs itself (WatchPairing), so one APK fits everyone.
fun setting(name: String): String? =
    (findProperty(name) as String?)?.takeIf { it.isNotBlank() } ?: System.getenv(name)?.takeIf { it.isNotBlank() }

val keystore = setting("NAVBRIDGE_KEYSTORE")

android {
    namespace = "com.cubevg.navbridge"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.cubevg.navbridge"
        minSdk = 26
        targetSdk = 36
        versionCode = (setting("NAVBRIDGE_VERSION_CODE") ?: "21").toInt()
        versionName = setting("NAVBRIDGE_VERSION_NAME") ?: "0.21"
        // Must match the id in watch/manifest.xml.
        buildConfigField("String", "WATCH_APP_ID", "\"ab20da3b6a6544eb8cf6feede0824f3f\"")
    }

    signingConfigs {
        if (keystore != null) {
            create("release") {
                storeFile = file(keystore)
                storePassword = setting("NAVBRIDGE_KEYSTORE_PASSWORD")
                keyAlias = setting("NAVBRIDGE_KEY_ALIAS") ?: "navbridge"
                keyPassword = setting("NAVBRIDGE_KEY_PASSWORD") ?: setting("NAVBRIDGE_KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // Without a keystore the release build is signed with the debug key, which is fine for testing.
            signingConfig = signingConfigs.getByName(if (keystore != null) "release" else "debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        buildConfig = true
    }

    testOptions {
        // The screen tests draw the real layouts with the real theme and fonts.
        unitTests.isIncludeAndroidResources = true
    }

    lint {
        // Sideloaded app: no Play Store policy checks.
        disable += setOf("BatteryLife", "QueryAllPackagesPermission")
    }
}

kotlin {
    compilerOptions { jvmTarget.set(JvmTarget.JVM_17) }
}

dependencies {
    implementation(project(":core"))
    implementation("com.garmin.connectiq:ciq-companion-app-sdk:2.4.0@aar")
    implementation("androidx.core:core-ktx:1.17.0")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("com.google.android.material:material:1.13.0")
    implementation(platform("com.google.firebase:firebase-bom:33.7.0"))
    implementation("com.google.firebase:firebase-crashlytics")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.18.1")
    testImplementation("androidx.test:core:1.7.0")
}
