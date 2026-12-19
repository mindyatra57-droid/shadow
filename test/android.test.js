const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const android = require("../app/android");

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "shadow-apk-"));

test("a missing toolchain is named, with its size, instead of a vague failure", () => {
  const answer = android.detect({ env: {}, which: () => null });
  assert.equal(answer.ok, false);
  assert.deepEqual(answer.missing, ["jdk", "sdk", "gradle"]);
  assert.ok(answer.lines.some((line) => /JDK/.test(line)));
  assert.ok(answer.lines.some((line) => /MB|GB/.test(line)));
});

test("an installed toolchain is found and nothing is installed twice", () => {
  const dir = temp();
  fs.mkdirSync(path.join(dir, "platform-tools"));
  const answer = android.detect({
    env: { ANDROID_HOME: dir },
    which: (name) => (name === "java" || name === "gradle" ? "/usr/bin/" + name : null),
  });
  assert.equal(answer.ok, true);
  assert.deepEqual(answer.missing, []);
  assert.equal(answer.found.sdk, dir);
});

test("the project it writes is a real Android project", () => {
  const dir = temp();
  const made = android.scaffold({
    dir,
    appName: "Dhairy Site",
    packageName: "app.dhairy.site",
  });
  assert.ok(fs.existsSync(path.join(dir, "settings.gradle")));
  assert.ok(fs.existsSync(path.join(dir, "app", "build.gradle")));
  assert.ok(fs.existsSync(path.join(dir, "app", "src", "main", "AndroidManifest.xml")));
  assert.ok(fs.existsSync(made.index));
  const java = path.join(
    dir,
    "app",
    "src",
    "main",
    "java",
    "app",
    "dhairy",
    "site",
    "MainActivity.java",
  );
  assert.ok(fs.existsSync(java));
  assert.match(fs.readFileSync(java, "utf8"), /package app\.dhairy\.site;/);
  const manifest = fs.readFileSync(
    path.join(dir, "app", "src", "main", "AndroidManifest.xml"),
    "utf8",
  );
  assert.match(manifest, /android:label="Dhairy Site"/);
  assert.match(manifest, /MainActivity/);
  assert.match(manifest, /android\.permission\.INTERNET/);
  const gradle = fs.readFileSync(path.join(dir, "app", "build.gradle"), "utf8");
  assert.match(gradle, /applicationId 'app\.dhairy\.site'/);
  assert.match(gradle, /signingConfig signingConfigs\.release/);
});

test("a package name that is not a package name is refused", () => {
  assert.throws(
    () => android.scaffold({ dir: temp(), packageName: "Not A Package" }),
    /package name/,
  );
});

test("an app name with an ampersand does not break the manifest", () => {
  const dir = temp();
  android.scaffold({ dir, appName: "R&D notes", packageName: "app.rnd" });
  const manifest = fs.readFileSync(
    path.join(dir, "app", "src", "main", "AndroidManifest.xml"),
    "utf8",
  );
  assert.match(manifest, /R&amp;D notes/);
});

test("the keystore command signs with the alias and password it is given", () => {
  const made = android.keystore({ file: "C:\\shadow\\app.keystore", password: "pw" });
  assert.equal(made.tool, "keytool");
  assert.ok(made.args.includes("-genkeypair"));
  assert.equal(made.args[made.args.indexOf("-alias") + 1], "shadow");
  assert.equal(made.args[made.args.indexOf("-storepass") + 1], "pw");
});

test("the build asks for a release APK and does not run as a daemon", () => {
  const args = android.build({ dir: "C:\\work\\app", release: true });
  assert.equal(args.tool, "gradle");
  assert.equal(args.args[0], "assembleRelease");
  assert.ok(args.args.includes("--no-daemon"));
  assert.equal(args.args[args.args.indexOf("-p") + 1], "C:\\work\\app");
});

test("the APK is found where Gradle puts it, or reported missing", () => {
  const dir = temp();
  assert.equal(android.findApk(dir), null);
  const out = path.join(dir, "app", "build", "outputs", "apk", "release");
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "app-release.apk"), "zip");
  assert.equal(android.findApk(dir), path.join(out, "app-release.apk"));
});
