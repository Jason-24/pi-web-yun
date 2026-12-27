import groovy.json.JsonSlurper

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// The desktop archives and APK belong to the same PI-YUN release.
val metadata = JsonSlurper().parse(rootProject.file("../../package.json")) as Map<*, *>
val appVersion = metadata["version"] as String
val parts = appVersion.split('.').map { it.toInt() }
require(parts.size == 3 && parts[0] in 0..2099 && parts.drop(1).all { it in 0..999 })

android {
    namespace = "io.github.jason24.piyun"
    compileSdk = 35
    buildToolsVersion = "35.0.0"
    defaultConfig {
        applicationId = "io.github.jason24.piyun"
        minSdk = 29
        targetSdk = 35
        versionCode = parts[0] * 1_000_000 + parts[1] * 1_000 + parts[2]
        versionName = appVersion
        ndk { abiFilters += "arm64-v8a" }
    }
    // Only the release job signs this APK. Never fall back to a debug key.
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    packaging { jniLibs { useLegacyPackaging = true } }
}

// Gradle would otherwise silently ship an APK that crashes on the first scan.
val checkEasyTier by tasks.registering {
    val library = layout.projectDirectory.file("src/main/jniLibs/arm64-v8a/libeasytier_android_jni.so")
    doLast {
        check(library.asFile.length() > 0) { "Build EasyTier first with bash scripts/build-native.sh" }
    }
}
tasks.matching { it.name == "packageDebug" || it.name == "packageRelease" }.configureEach {
    dependsOn(checkEasyTier)
}

dependencies {
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
