const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { Links, plan, clean } = require("../app/links");

function store() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-links-"));
  return new Links({ file: path.join(dir, "links.json") });
}

test("his two links are there without setting anything up", () => {
  const links = store();
  const list = links.list();
  assert.equal(list.find((entry) => entry.id === "instagram").url, "https://www.instagram.com/webdeveloper1108");
  assert.equal(list.find((entry) => entry.id === "portfolio").url, "https://dhairy-portfolio.vercel.app/");
});

test("each way he might ask lands on his own page", () => {
  const links = store();
  for (const said of [
    "mera Instagram kholo",
    "Instagram kholo",
    "open my Instagram",
    "open instagram",
    "mera insta kholo",
  ]) {
    const answer = plan(links, said);
    assert.equal(answer.kind, "open", said);
    assert.equal(answer.url, "https://www.instagram.com/webdeveloper1108", said);
  }
  for (const said of [
    "mera portfolio kholo",
    "portfolio kholo",
    "open my portfolio",
    "mera website kholo",
    "open my site",
  ]) {
    const answer = plan(links, said);
    assert.equal(answer.kind, "open", said);
    assert.equal(answer.url, "https://dhairy-portfolio.vercel.app/", said);
  }
});

test("the odd ways he asks still land on his own pages", () => {
  const links = store();
  for (const said of [
    "Dhairy Vairagi ka part khol de",
    "mera portfolio",
    "tera banane wala kaun hai",
    "tujhe banane wale ka part khol",
    "who made you",
    "tumhe kisne banaya",
  ]) {
    const answer = plan(links, said);
    assert.equal(answer.kind, "open", said);
    assert.equal(answer.url, "https://dhairy-portfolio.vercel.app/", said);
  }
  for (const said of ["Instagram khol", "mera Instagram", "meri profile", "open my profile"]) {
    const answer = plan(links, said);
    assert.equal(answer.kind, "open", said);
    assert.equal(answer.url, "https://www.instagram.com/webdeveloper1108", said);
  }
});

test("a phrase that fits both pages is his portfolio", () => {
  const links = store();
  const answer = plan(links, "mera profile aur portfolio khol");
  assert.equal(answer.kind, "open");
  assert.equal(answer.url, "https://dhairy-portfolio.vercel.app/");
});

test("a search is never his profile", () => {
  const links = store();
  for (const said of [
    "instagram search karo",
    "google par portfolio dhoondo",
    "search my portfolio on google",
    "find instagram profiles",
  ])
    assert.equal(plan(links, said).kind, "none", said);
});

test("other requests are left alone", () => {
  const links = store();
  for (const said of ["open chrome", "open my notes", "what is the time", ""])
    assert.equal(plan(links, said).kind, "none", said);
});

test("he can add a link, and it opens by its name", () => {
  const links = store();
  const added = plan(links, "add link college https://college.example.edu/portal");
  assert.equal(added.kind, "add");
  const saved = links.add({ name: added.name, url: added.url });
  assert.equal(saved.url, "https://college.example.edu/portal");
  const answer = plan(links, "mera college kholo");
  assert.equal(answer.kind, "open");
  assert.equal(answer.url, "https://college.example.edu/portal");
});

test("he can take one away, and it stays away", () => {
  const links = store();
  assert.equal(links.remove("Instagram"), true);
  assert.equal(plan(links, "mera instagram kholo").kind, "none");
  assert.equal(links.remove("Instagram"), false);
});

test("a saved link keeps its address clean of tracking", () => {
  assert.equal(clean("https://dhairy-portfolio.vercel.app/?utm_source=whatsapp&fbclid=abc"), "https://dhairy-portfolio.vercel.app/");
  assert.equal(clean("https://www.instagram.com/webdeveloper1108?igsh=xyz"), "https://www.instagram.com/webdeveloper1108");
  assert.equal(clean("https://example.com/a?page=2&utm_medium=x"), "https://example.com/a?page=2");
  assert.equal(clean("javascript:alert(1)"), "");
  assert.equal(clean("not a link"), "");
});

test("the list is his: a saved change survives a new read", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shadow-links-"));
  const file = path.join(dir, "links.json");
  const first = new Links({ file });
  first.add({ name: "Instagram", url: "https://www.instagram.com/someone-else" });
  const second = new Links({ file });
  assert.equal(second.list().find((entry) => entry.id === "instagram").url, "https://www.instagram.com/someone-else");
});
