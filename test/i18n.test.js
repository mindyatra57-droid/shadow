const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { language, translate, translateDocument } = require("../app/i18n");

test("Korean regional variants select Korean and unsupported UI locales fall back to English", () => {
  for (const locale of ["ko", "ko-KR", "ko_KR", "KO-kp"])
    assert.equal(language(locale), "ko");
  for (const locale of ["en", "ja-JP", "kok", undefined])
    assert.equal(language(locale), "en");
  assert.equal(translate("en", "Start listening"), "Start listening");
  assert.equal(translate("ko", "Start listening"), "듣기 시작");
  assert.equal(translate("ko", "External diagnostic"), "External diagnostic");
});

test("Chinese UI honors the script before the region and survives a second lookup", () => {
  for (const locale of [
    "zh",
    "zh-CN",
    "zh_SG",
    "zh-MY",
    "ZH-hans-TW",
    "zh-Hans-HK",
  ])
    assert.equal(language(locale), "zh-Hans");
  for (const locale of ["zh-TW", "zh_hk", "ZH-MO", "zh_Hant_CN", "zh-Hant-TW"])
    assert.equal(language(locale), "zh-Hant");
  for (const locale of ["zh-Hans", "zh-Hant"])
    assert.equal(language(language(locale)), locale);
  for (const locale of ["zhx", "en-ZH", "en-HK", "ja-TW", null])
    assert.equal(language(locale), "en");
});

test("privacy notices name who receives what, and keep a diagnostic as it is", () => {
  const notice =
    "Your voice and screen go to {service} until you stop. This can cost money.";
  for (const [locale, privacy, allow] of [
    ["ko", /중지할 때까지 음성과 화면.*Google.*요금/, "허용"],
    ["zh-Hans", /停止之前，声音和屏幕.*Google.*费用/, "允许"],
    ["zh-Hant", /停止之前，聲音和螢幕.*Google.*費用/, "允許"],
  ]) {
    assert.match(translate(locale, notice, { service: "Google" }), privacy);
    assert.equal(translate(locale, "Allow"), allow);
    // A value is never read as another gap to fill in.
    assert.match(
      translate(locale, "{service} didn’t accept your key", {
        service: "NotAllowedError {service}",
      }),
      /NotAllowedError \{service\}/,
    );
    assert.equal(
      translate(locale, "External diagnostic"),
      "External diagnostic",
    );
  }
});

test("static localization updates text and ARIA, but not option values or scripts", () => {
  const label = { parentElement: { closest: () => null } };
  const script = { data: "Stop", parentElement: { closest: () => true } };
  const attrs = new Map([["value", "Settings"]]);
  const element = {
    hasAttribute: (name) => attrs.has(name),
    setAttribute: (name, value) => attrs.set(name, value),
    getAttribute: (name) => attrs.get(name),
  };
  const doc = {
    documentElement: {},
    body: {},
    createTreeWalker: () => {
      const nodes = [label, script];
      return { nextNode: () => nodes.shift() };
    },
    querySelectorAll: () => [element],
  };
  for (const [locale, settings, voice] of [
    ["ko", "설정", "듣기 시작"],
    ["zh-Hans", "设置", "开始聆听"],
    ["zh-Hant", "設定", "開始聆聽"],
  ]) {
    label.data = "  Settings\n";
    attrs.set("aria-label", "Start listening");
    attrs.set("title", "Settings");
    attrs.set("placeholder", "Settings");
    translateDocument(doc, locale);
    assert.equal(doc.documentElement.lang, locale);
    assert.equal(label.data, settings);
    assert.equal(script.data, "Stop");
    assert.equal(attrs.get("aria-label"), voice);
    assert.equal(attrs.get("title"), settings);
    assert.equal(attrs.get("placeholder"), settings);
    assert.equal(attrs.get("value"), "Settings");
  }
});

// Words that stay the same in every language.
const names = /^(?:Opensky|Dock|ChatGPT|[^\p{L}]*)$/u;
test("everything the app says is translated, and nothing else is kept", () => {
  const { translated, written } = require("./fixtures/ui-strings");
  const { tables } = require("../app/i18n");
  const used = written();
  for (const [locale, table] of Object.entries(tables)) {
    const missing = [...translated()]
      .filter(([text]) => !Object.hasOwn(table, text) && !names.test(text))
      .map(([text, file]) => file + ": " + text);
    assert.deepEqual(missing, [], locale + " is missing these");
    assert.deepEqual(
      Object.keys(table).filter((text) => !used.has(text)),
      [],
      locale + " has translations the app no longer uses",
    );
  }
});
test("the name is rewritten in the app's words, never in a value", () => {
  // A host name, a folder or a file the person chose is their own text. An old
  // app name inside it is not the app's name and must survive as it is.
  assert.equal(
    translate("en", "On {computer}", { computer: "Opensky-laptop" }),
    "On Opensky-laptop",
  );
  assert.equal(
    translate("ko", "On {computer}", { computer: "Jiwa-PC" }),
    "Jiwa-PC에서 실행",
  );
  // The app's own words still carry the name it has now.
  assert.match(translate("ko", "Opensky is up to date"), /^Shadow/);
  assert.match(
    translate("en", "Opensky starts with Windows now. Settings can turn it off."),
    /^Shadow /,
  );
});
test("the name itself is read from the brand file, never copied into the code", () => {
  const brand = require("../app/brand-data");
  const source = fs.readFileSync(
    path.join(__dirname, "..", "app", "i18n.js"),
    "utf8",
  );
  // The main process has no window.BRAND, so it reads the same generated file a
  // page does. A name typed here would survive a rebrand and split the two.
  assert.ok(!source.includes(brand.name), "i18n.js keeps its own copy of the name");
  assert.equal(translate("en", "Opensky is ready"), brand.name + " is ready");
});

test("no message hardcodes the name, so a rebrand reaches every language", () => {
  const brand = require("../app/brand-data");
  const { tables } = require("../app/i18n");
  for (const [locale, table] of Object.entries(tables))
    for (const [text, translation] of Object.entries(table)) {
      assert.ok(!text.includes(brand.name), locale + " names it: " + text);
      assert.ok(
        !translation.includes(brand.name),
        locale + " names it: " + text,
      );
    }
});
test("translations keep the same gaps to fill in", () => {
  const { tables } = require("../app/i18n");
  const gaps = (text) => (text.match(/\{\w+\}/g) || []).sort();
  for (const table of Object.values(tables))
    for (const [text, translation] of Object.entries(table))
      assert.deepEqual(gaps(translation), gaps(text), text);
});
test("data that is shown later is translated too", () => {
  const { tables } = require("../app/i18n");
  const { services, chatModels } = require("../app/ai");
  const { trouble } = require("../app/trouble");
  const { examples } = require("../app/examples");
  const shown = [
    ...[...services.flatMap((s) => s.models), ...chatModels].map(
      (m) => m.detail,
    ),
    ...examples.flatMap(([title, text]) => [title, text]),
  ];
  const messages = [];
  const tr = (text) => (messages.includes(text) || shown.push(text), text);
  for (const message of [
    "microphone",
    "Allow Accessibility in Settings to control apps.",
    "Windows blocked input",
    "Sign in with ChatGPT",
    "usage limit",
    "Check your API key.",
    "fetch failed",
  ])
    for (const connection of ["chatgpt", "openai", "custom", "ollama"])
      trouble((messages.push(message), message), {
        connection,
        platform: "darwin",
        tr,
      });
  for (const message of ["local server", "still downloading"])
    trouble((messages.push(message), message), {
      connection: "here",
      platform: "win32",
      tr,
    });
  for (const [locale, table] of Object.entries(tables))
    for (const text of shown)
      assert.ok(Object.hasOwn(table, text), locale + ": " + text);
});

test("a message is compared as it is written, never against a translation", () => {
  // A raw message from the main process is English. Comparing it with tr(...)
  // is true only in English, so the branch that helps the person disappears in
  // every other language.
  const app = path.join(__dirname, "../app");
  const files = [
    ...fs.readdirSync(app).filter((name) => name.endsWith(".js")),
    ...fs
      .readdirSync(path.join(app, "controls"))
      .filter((name) => name.endsWith(".js"))
      .map((name) => "controls/" + name),
  ];
  for (const name of files) {
    const source = fs.readFileSync(path.join(app, name), "utf8");
    assert.ok(
      !/(?:===|!==)\s*tr\(/.test(source),
      name + " compares a message with its translation",
    );
  }
});
