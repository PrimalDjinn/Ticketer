import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "llc.chiba.tenzi.push"
    compileSdk = 36

    defaultConfig {
        minSdk = 24
        consumerProguardFiles("consumer-rules.pro")
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_1_8
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.9.0")
    // FCM. Firebase starts only when the build has a configuration (scripts/tauri.mjs writes it from
    // TENZI_GOOGLE_SERVICES_JSON); without one the app uses UnifiedPush or no pushes.
    implementation(platform("com.google.firebase:firebase-bom:35.3.0"))
    implementation("com.google.firebase:firebase-messaging")
    // UnifiedPush (ntfy and other distributors), for phones without Google services.
    implementation("org.unifiedpush.android:connector:3.3.6")
    implementation(project(":tauri-android"))
}
