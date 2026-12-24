// The environment names carry the app's brand, and a machine that still has a
// variable under an old name keeps working.
const test = require("node:test");
const assert = require("node:assert/strict");
const vars = require("../app/env");
const brand = require("../app/brand-data");

const upper = (name) => String(name).toUpperCase().replace(/\W+/g, "_") + "_";

test("the prefix is the brand's slug", () => {
  assert.equal(vars.PREFIX, upper(brand.slug));
  assert.deepEqual(vars.names("MODEL")[0], vars.PREFIX + "MODEL");
});

test("the current name wins and an old name is still read", () => {
  const current = { [vars.PREFIX + "MODEL"]: "new" };
  assert.equal(vars.get("MODEL", current), "new");
  for (const old of brand.legacyNames || []) {
    const legacy = { [upper(old) + "MODEL"]: "old" };
    assert.equal(vars.get("MODEL", legacy), "old", old);
    assert.equal(
      vars.get("MODEL", { ...legacy, [vars.PREFIX + "MODEL"]: "new" }),
      "new",
      old + " must not beat the current name",
    );
  }
});

test("a setting nobody set is undefined, not empty", () => {
  assert.equal(vars.get("NOT_SET_ANYWHERE", {}), undefined);
});
