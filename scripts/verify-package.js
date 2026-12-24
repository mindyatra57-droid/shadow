// Cross-packaging needs the destination's optional Koffi dependency too.
const { existsSync } = require("node:fs");
const { join } = require("node:path");
const { verifySources } = require("./verify-sources");
module.exports = async ({
  appOutDir,
  electronPlatformName,
  arch,
  packager,
}) => {
  const cpu = require("builder-util").Arch[arch];
  const root =
    electronPlatformName === "darwin"
      ? join(
          appOutDir,
          packager.appInfo.productFilename + ".app",
          "Contents",
          "Resources",
        )
      : join(appOutDir, "resources");
  const entries = verifySources(
    join(root, "app.asar"),
    packager.projectDir,
    // The Linux package carries one extra resource: the icon. This list used to
    // also name packaging/omarchy/opensky.lua, a file that has never been in
    // this repository, so every Linux build stopped here.
    electronPlatformName === "linux" ? ["assets/icon.png"] : [],
  );
  const extra = entries.find(
    (s) => !/^\/(app|assets|node_modules|package\.json)(\/|$)/.test(s),
  );
  if (extra || !entries.includes("/app/main.js"))
    throw Error(
      "Unexpected package contents: " + (extra || "missing app/main.js"),
    );
  // Build tools must never ship. glob is not on this list any more: it is a
  // runtime dependency now, pulled in by whatsapp-web.js through archiver, so
  // a package without it cannot send a file.
  const buildTool = entries.find((s) =>
    /\/node_modules\/(?:@electron\/asar|electron-builder|electron-winstaller)\/package\.json$/.test(
      s,
    ),
  );
  if (buildTool)
    throw Error("Unexpected build dependency in app: " + buildTool);
  for (const file of [
    "/app/bar-bounds.js",
    "/app/gateway-url.js",
    "/app/chat-stream.js",
    "/app/controls/worker.js",
    "/app/controls/review-preload.js",
    "/app/controls/review.html",
    "/app/controls/review.css",
    "/app/setup.html",
    "/app/setup-preload.js",
    "/app/helper.html",
    "/app/coach.html",
    "/app/menu.html",
    "/app/menu-preload.js",
    "/app/tokens.css",
    "/app/controls/mac.js",
    "/app/controls/linux.js",
    "/app/controls/windows.js",
    "/app/label-worker.js",
    "/node_modules/tesseract-wasm/dist/tesseract-core.wasm",
    "/node_modules/tesseract-wasm/dist/tesseract-core-fallback.wasm",
    "/node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
  ]) {
    if (!entries.includes(file))
      throw Error("Missing application file: " + file);
  }
  // A fix that lives only in the checkout is not a fix. Read the file the way
  // the app will read it: out of the package itself.
  const packed = (name) => {
    try {
      return require("@electron/asar")
        .extractFile(join(root, "app.asar"), name)
        .toString("utf8");
    } catch {
      return "";
    }
  };
  const settings = packed("app/shadow.js");
  if (!settings) throw Error("app/shadow.js is missing from the package.");
  const declared = settings.search(
    /^const \{[^}]*\bshouldRearm\b[^}]*\} = require\("\.\/wake"\);$/m,
  );
  const used = settings.indexOf("shouldRearm(");
  if (declared < 0 || used < declared)
    throw Error(
      "In the packaged app/shadow.js, shouldRearm is used before it is required.",
    );
  if (/^[ \t]+const \{[^}]*\bshouldRearm\b/m.test(settings))
    throw Error(
      "In the packaged app/shadow.js, shouldRearm is destructured inside a function, so it is out of scope where it is used.",
    );
  if (electronPlatformName === "linux") {
    if (!existsSync(join(root, "app.asar.unpacked", "app", "gnome-portal.py")))
      throw Error(
        "The GNOME desktop portal helper must be available to Python.",
      );
    return;
  }
  // Jiwa ships without the bundled whisper and llama servers: voice goes
  // straight to the live AI, and Windows speech handles Hey Jiwa.
  const name = "koffi-" + electronPlatformName + "-" + cpu;
  if (
    !existsSync(
      join(
        root,
        "app.asar.unpacked",
        "node_modules",
        "@koromix",
        name,
        electronPlatformName + "_" + cpu,
        "koffi.node",
      ),
    )
  )
    throw Error(
      "Missing " +
        name +
        ". Install dependencies on the target platform before packaging.",
    );
};
