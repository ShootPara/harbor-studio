plugins {
  id("com.android.library")
  kotlin("android")
  // The Compose compiler ships with Kotlin (Apache-2.0).
  kotlin("plugin.compose")
  id("com.vanniktech.maven.publish")
}

android {
  namespace = "com.openbone.compose"
  compileSdk = 36
  defaultConfig {
    minSdk = 24
    testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
  }
  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_11
    targetCompatibility = JavaVersion.VERSION_11
  }
  buildFeatures { compose = true }
  sourceSets["main"].java.srcDirs("src/main/kotlin")
  sourceSets["androidTest"].java.srcDirs("src/androidTest/kotlin")
  sourceSets["androidTest"].assets.srcDir(layout.buildDirectory.dir("test-assets").get().asFile)
}

// The example documents the instrumented test plays.
val testAssets = tasks.register<Sync>("testAssets") {
  into(layout.buildDirectory.dir("test-assets"))
  from(rootProject.projectDir.resolve("../../examples")) { include("button.obone", "knight.obone") }
}
tasks.matching { it.name.startsWith("merge") && it.name.contains("AndroidTestAssets") }.configureEach { dependsOn(testAssets) }

kotlin {
  compilerOptions {
    jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_11)
  }
}

dependencies {
  api(project(":openbone-android"))
  // Jetpack Compose (Apache-2.0).
  val bom = platform("androidx.compose:compose-bom:2025.12.00")
  api(bom)
  api("androidx.compose.ui:ui")
  implementation("androidx.compose.runtime:runtime")
  androidTestImplementation(bom)
  androidTestImplementation("androidx.compose.ui:ui-test-junit4")
  androidTestImplementation("androidx.compose.foundation:foundation")
  androidTestImplementation("androidx.activity:activity-compose:1.10.1")
  androidTestImplementation("androidx.test:runner:1.6.2")
  androidTestImplementation("androidx.test.ext:junit:1.2.1")
  debugImplementation("androidx.compose.ui:ui-test-manifest")
}

mavenPublishing {
  coordinates(artifactId = "openbone-compose")
  pom {
    name.set("OpenBone Compose")
    description.set("Jetpack Compose composable for OpenBone skeletons and state machines: inputs, triggers, events, touch listeners, audio.")
  }
}
