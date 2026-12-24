// The environment variables this app reads, named after the brand.
//
// brand.json holds the name and brand-data.js is the copy the app loads, so a
// rename moves these with it. A machine that already has a variable under a
// name the app used before keeps working: every read looks for the current name
// first and then for the old ones.
const brand = require("./brand-data");

const PREFIX =
  String(brand.slug || "shadow")
    .toUpperCase()
    .replace(/\W+/g, "_") + "_";
const LEGACY = (brand.legacyNames || []).map(
  (name) =>
    String(name)
      .toUpperCase()
      .replace(/\W+/g, "_") + "_",
);

// Every full name a setting answers to, the current one first.
function names(name) {
  return [PREFIX + name, ...LEGACY.map((old) => old + name)];
}

// The value of a setting, from the current name or an old one.
function get(name, source = process.env) {
  for (const key of names(name)) {
    const value = source[key];
    if (value !== undefined) return value;
  }
  return undefined;
}

module.exports = { PREFIX, LEGACY, names, get };
