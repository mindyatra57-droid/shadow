// An Android app, built on his own PC.
//
// Three parts: find the toolchain that is already installed (or say exactly what
// is missing and how big it is), write a small real project, and run the build
// that produces a signed APK. The scaffold is a WebView app: the page he is
// building on the laptop becomes the app's screen, which is the honest way to
// turn a site into an APK without pretending to be Android Studio.
const fs = require("node:fs");
const path = require("node:path");

const TOOLS = [
  {
    id: "jdk",
    name: "a JDK",
    winget: "EclipseAdoptium.Temurin.21.JDK",
    size: "about 180 MB",
    check: "java",
  },
  {
    id: "sdk",
    name: "the Android SDK command-line tools",
    winget: "Google.AndroidStudio",
    size: "about 1 GB with Android Studio, or 150 MB for the command-line tools alone",
    check: "sdkmanager",
  },
  {
    id: "gradle",
    name: "Gradle",
    winget: "Gradle.Gradle",
    size: "about 130 MB",
    check: "gradle",
  },
];

// What is on this PC already. Nothing is installed here; this only looks.
function detect({ env = process.env, which = () => null } = {}) {
  const sdkRoots = [
    env.ANDROID_HOME,
    env.ANDROID_SDK_ROOT,
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, "Android", "Sdk"),
    env.HOME && path.join(env.HOME, "Android", "Sdk"),
  ].filter(Boolean);
  const sdk = sdkRoots.find((root) => {
    try {
      return fs.existsSync(path.join(root, "platform-tools")) || fs.existsSync(path.join(root, "cmdline-tools"));
    } catch {
      return false;
    }
  });
  const found = {
    jdk: which("java"),
    gradle: which("gradle"),
    sdkmanager: which("sdkmanager"),
    sdk: sdk || null,
  };
  const missing = [];
  if (!found.jdk) missing.push("jdk");
  if (!found.sdk && !found.sdkmanager) missing.push("sdk");
  if (!found.gradle) missing.push("gradle");
  return {
    ok: missing.length === 0,
    found,
    missing,
    lines: missing.map((id) => {
      const tool = TOOLS.find((t) => t.id === id);
      return tool.name + " (" + tool.size + ")";
    }),
  };
}

function escapeXml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function packagePath(name) {
  return String(name).split(".").join("/");
}

// A small, real project: one activity, one WebView, one page that ships inside
// the APK. Enough to install, open and show his site.
function scaffold({ dir, appName = "Shadow App", packageName = "app.shadow.web", title }) {
  if (!dir) throw Error("A project needs a folder.");
  if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(packageName))
    throw Error("The package name must look like app.shadow.web");
  const src = path.join(dir, "app", "src", "main");
  const javaDir = path.join(src, "java", packagePath(packageName));
  fs.mkdirSync(javaDir, { recursive: true });
  fs.mkdirSync(path.join(src, "res", "values"), { recursive: true });
  fs.mkdirSync(path.join(src, "assets"), { recursive: true });

  const files = {
    "settings.gradle": [
      "rootProject.name = '" + String(appName).replace(/'/g, "") + "'",
      "include ':app'",
      "",
    ].join("\n"),
    "build.gradle": [
      "buildscript {",
      "  repositories { google(); mavenCentral() }",
      "  dependencies { classpath 'com.android.tools.build:gradle:8.5.2' }",
      "}",
      "allprojects { repositories { google(); mavenCentral() } }",
      "",
    ].join("\n"),
    "app/build.gradle": [
      "apply plugin: 'com.android.application'",
      "",
      "android {",
      "  namespace '" + packageName + "'",
      "  compileSdk 34",
      "  defaultConfig {",
      "    applicationId '" + packageName + "'",
      "    minSdk 24",
      "    targetSdk 34",
      "    versionCode 1",
      "    versionName '1.0'",
      "  }",
      "  signingConfigs {",
      "    release {",
      "      storeFile file(System.getenv('SHADOW_KEYSTORE') ?: 'shadow.keystore')",
      "      storePassword System.getenv('SHADOW_KEYSTORE_PASSWORD') ?: ''",
      "      keyAlias System.getenv('SHADOW_KEY_ALIAS') ?: 'shadow'",
      "      keyPassword System.getenv('SHADOW_KEYSTORE_PASSWORD') ?: ''",
      "    }",
      "  }",
      "  buildTypes {",
      "    release {",
      "      signingConfig signingConfigs.release",
      "      minifyEnabled false",
      "    }",
      "  }",
      "}",
      "",
      "dependencies { }",
      "",
    ].join("\n"),
    "app/src/main/AndroidManifest.xml": [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<manifest xmlns:android="http://schemas.android.com/apk/res/android">',
      '  <uses-permission android:name="android.permission.INTERNET" />',
      '  <application android:label="' +
        escapeXml(appName) +
        '" android:usesCleartextTraffic="true">',
      '    <activity android:name=".MainActivity" android:exported="true">',
      "      <intent-filter>",
      '        <action android:name="android.intent.action.MAIN" />',
      '        <category android:name="android.intent.category.LAUNCHER" />',
      "      </intent-filter>",
      "    </activity>",
      "  </application>",
      "</manifest>",
      "",
    ].join("\n"),
    ["app/src/main/java/" + packagePath(packageName) + "/MainActivity.java"]: [
      "package " + packageName + ";",
      "",
      "import android.app.Activity;",
      "import android.os.Bundle;",
      "import android.webkit.WebView;",
      "import android.webkit.WebViewClient;",
      "",
      "public class MainActivity extends Activity {",
      "  @Override",
      "  protected void onCreate(Bundle state) {",
      "    super.onCreate(state);",
      "    WebView view = new WebView(this);",
      "    view.getSettings().setJavaScriptEnabled(true);",
      "    view.setWebViewClient(new WebViewClient());",
      "    view.loadUrl(\"file:///android_asset/index.html\");",
      "    setContentView(view);",
      "  }",
      "}",
      "",
    ].join("\n"),
    "app/src/main/res/values/strings.xml": [
      '<?xml version="1.0" encoding="utf-8"?>',
      "<resources>",
      '  <string name="app_name">' + escapeXml(appName) + "</string>",
      "</resources>",
      "",
    ].join("\n"),
  };
  for (const [name, body] of Object.entries(files))
    fs.writeFileSync(path.join(dir, name), body);
  const index = path.join(src, "assets", "index.html");
  if (!fs.existsSync(index))
    fs.writeFileSync(
      index,
      "<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'>" +
        "<title>" +
        escapeXml(title || appName) +
        "</title><body style='font-family:system-ui;padding:24px'>" +
        "<h1>" +
        escapeXml(title || appName) +
        "</h1><p>Built on this PC.</p></body>",
    );
  return { dir, packageName, index, manifest: path.join(src, "AndroidManifest.xml") };
}

// The keystore is made once, in Shadow's own folder, and reused: an APK signed
// with a different key cannot update the one installed from it.
function keystore({ file, alias = "shadow", password, keytool = "keytool" }) {
  if (!file || !password) throw Error("A keystore needs a path and a password.");
  return {
    tool: keytool,
    args: [
      "-genkeypair",
      "-v",
      "-keystore",
      file,
      "-alias",
      alias,
      "-keyalg",
      "RSA",
      "-keysize",
      "2048",
      "-validity",
      "10000",
      "-storepass",
      password,
      "-keypass",
      password,
      "-dname",
      "CN=Shadow, OU=Shadow, O=Shadow, L=Jaipur, S=RJ, C=IN",
    ],
  };
}

// Two builds: debug is quick and installs anywhere; release is signed with the
// keystore above.
function build({ dir, release = true, gradle = "gradle" }) {
  return {
    tool: gradle,
    args: [
      release ? "assembleRelease" : "assembleDebug",
      "--no-daemon",
      "--console=plain",
      "-p",
      dir,
    ],
  };
}

function findApk(dir, release = true) {
  const wanted = release ? "release" : "debug";
  const candidates = [
    path.join(dir, "app", "build", "outputs", "apk", wanted, "app-" + wanted + ".apk"),
    path.join(dir, "app", "build", "outputs", "apk", wanted, "app-" + wanted + "-unsigned.apk"),
  ];
  for (const file of candidates) if (fs.existsSync(file)) return file;
  const folder = path.join(dir, "app", "build", "outputs", "apk", wanted);
  try {
    const found = fs
      .readdirSync(folder)
      .filter((name) => name.endsWith(".apk"))
      .map((name) => path.join(folder, name));
    return found[0] || null;
  } catch {
    return null;
  }
}

module.exports = { TOOLS, detect, scaffold, keystore, build, findApk, packagePath };
