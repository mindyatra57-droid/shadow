const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

const web = require("../app/web");

const RESULTS = `
<div class="result results_links results_links_deep web-result">
  <h2 class="result__title">
    <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Flease&amp;rut=abc">Lease rules in Rajasthan</a>
  </h2>
  <a class="result__snippet" href="#">A lease must be <b>registered</b> &amp; stamped.</a>
</div>
<div class="result results_links">
  <h2><a class="result__a" href="https://second.example/page">Second page</a></h2>
  <div class="result__snippet">Another <i>answer</i>.</div>
</div>
<div class="result results_links">
  <h2><a class="result__a" href="https://second.example/page">Second page again</a></h2>
</div>
`;

test("a results page becomes a list of pages with a snippet each", () => {
  const out = web.parseResults(RESULTS);
  assert.equal(out.length, 2, "the repeated result is dropped");
  assert.equal(out[0].url, "https://example.com/lease");
  assert.equal(out[0].title, "Lease rules in Rajasthan");
  assert.match(out[0].snippet, /registered & stamped/);
  assert.equal(out[1].url, "https://second.example/page");
  assert.equal(out[1].snippet, "Another answer.");
});

test("the lite page is read too", () => {
  const lite = `<table><tr><td><a rel="nofollow" class="result-link" href="https://a.example/x">A page</a></td></tr></table>`;
  const out = web.parseResults(lite);
  assert.equal(out.length, 1);
  assert.equal(out[0].url, "https://a.example/x");
});

test("a page becomes words, with scripts and markup gone", () => {
  const html = `<html><head><title>  Lease &amp; rent </title><style>body{color:red}</style></head>
  <body><script>var x = 1;</script><h1>Rules</h1><p>Pay <b>rent</b> monthly.</p><p>Keep a copy.</p></body></html>`;
  assert.equal(web.titleOf(html), "Lease & rent");
  const text = web.toText(html);
  assert.match(text, /Rules/);
  assert.match(text, /Pay rent monthly\./);
  assert.doesNotMatch(text, /var x/);
  assert.doesNotMatch(text, /color:red/);
});

test("a search posts the query and returns the results it found", async () => {
  const seen = [];
  const fetchImpl = async (url, options = {}) => {
    seen.push({ url: String(url), method: options.method || "GET", body: options.body });
    return { ok: true, status: 200, text: async () => RESULTS };
  };
  const out = await web.search("rajasthan lease rules", { fetchImpl });
  assert.equal(out.count, 2);
  assert.match(seen[0].url, /html\.duckduckgo\.com/);
  assert.equal(seen[0].method, "POST");
  assert.match(String(seen[0].body), /q=rajasthan\+lease\+rules/);
});

test("an empty first answer falls back to the lite page", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    const lite = String(url).includes("lite");
    return {
      ok: true,
      status: 200,
      text: async () =>
        lite
          ? `<a class="result-link" href="https://b.example/y">B</a>`
          : "<html>nothing here</html>",
    };
  };
  const out = await web.search("anything", { fetchImpl });
  assert.equal(out.results[0].url, "https://b.example/y");
  assert.equal(calls.length, 2);
});

test("an empty search says so instead of pretending", async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, text: async () => "<html></html>" });
  await assert.rejects(() => web.search("nothing", { fetchImpl }), /came back empty/);
  await assert.rejects(() => web.search("  ", { fetchImpl }), /Say what to look for/);
});

test("a page is fetched and clipped, and a bad address is refused", async () => {
  const server = http.createServer((request, response) => {
    response.writeHead(200, { "Content-Type": "text/html" });
    response.end("<html><head><title>Local</title></head><body><p>" + "word ".repeat(50) + "</p></body></html>");
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address();
  try {
    await assert.rejects(() => web.page("http://127.0.0.1:" + port + "/"), /own addresses/);
    await assert.rejects(() => web.page("file:///etc/passwd"), /http and https/);
    await assert.rejects(() => web.page("not a url"), /not a web address/);
    // The refusal above is what a local page gets; a real address goes out.
    const out = await web.page("https://example.com/", {
      maxChars: 20,
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        text: async () => "<title>T</title><p>" + "x".repeat(200) + "</p>",
      }),
    });
    assert.equal(out.truncated, true);
    assert.equal(out.text.length, 20);
    assert.equal(out.title, "T");
  } finally {
    await new Promise((done) => server.close(done));
  }
});

test("a page that answers with an error is reported as one", async () => {
  await assert.rejects(
    () =>
      web.page("https://example.com/", {
        fetchImpl: async () => ({ ok: false, status: 404, text: async () => "" }),
      }),
    /answered 404/,
  );
});

test("the second search endpoint gets its own deadline", async () => {
  const web = require("../app/web");
  // The first endpoint times out; the lite fallback must still be tried, and
  // must not be handed an already-aborted signal.
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, aborted: options.signal?.aborted === true });
    if (calls.length === 1) {
      const error = Error("timed out");
      error.name = "TimeoutError";
      throw error;
    }
    return {
      ok: true,
      text: async () =>
        '<div class="result"><a class="result__a" href="https://example.com/x">Example</a>' +
        '<a class="result__snippet">A page.</a></div>',
    };
  };
  const found = await web.search("something", { fetchImpl });
  assert.equal(found.results.length, 1);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].aborted, false);
});

test("every way of writing this computer's own address is refused", () => {
  const web = require("../app/web");
  for (const host of [
    "localhost",
    "127.0.0.1",
    "[::1]",
    "10.1.2.3",
    "192.168.0.1",
    "172.16.5.4",
    "169.254.169.254",
    "[::ffff:127.0.0.1]",
    "100.64.0.1",
    "fd00::1",
  ])
    assert.equal(web.isOwnAddress(host), true, host);
  for (const host of ["example.com", "8.8.8.8", "172.32.0.1", "172.15.0.1"])
    assert.equal(web.isOwnAddress(host), false, host);
});

test("every spelling of a local address is refused, not just the dotted one", () => {
  // The resolver reads all of these as this computer; the old guard read only
  // the four-part dotted form, so the rest walked past it.
  for (const host of [
    "2130706433",
    "0x7f000001",
    "0177.0.0.1",
    "127.1",
    "127.0.1",
    "3232235777",
    "[::ffff:7f00:1]",
    "0:0:0:0:0:0:0:1",
  ])
    assert.equal(web.isOwnAddress(host), true, host);
  for (const host of ["[::ffff:8.8.8.8]", "[2606:4700::1111]", "example.com", "8.8.8.8"])
    assert.equal(web.isOwnAddress(host), false, host);
});

test("a page that redirects onto this computer is stopped at the hop", async () => {
  const hops = [];
  const fetchImpl = async (url) => {
    hops.push(String(url));
    return {
      ok: false,
      status: 302,
      headers: {
        get: (name) => (name === "location" ? "http://2130706433/admin" : null),
      },
      text: async () => "",
    };
  };
  await assert.rejects(
    () => web.page("https://example.com/", { fetchImpl }),
    /own addresses/,
  );
  assert.equal(hops.length, 1, "nothing past the refusal is fetched");
});

test("a redirect to a public page is followed, and a loop is refused", async () => {
  const hops = [];
  const fetchImpl = async (url) => {
    hops.push(String(url));
    if (hops.length === 1)
      return {
        ok: false,
        status: 301,
        headers: { get: () => "/moved" },
        text: async () => "",
      };
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      text: async () => "<title>Moved</title><p>here</p>",
    };
  };
  const out = await web.page("https://example.com/start", { fetchImpl });
  assert.equal(out.title, "Moved");
  assert.deepEqual(hops, ["https://example.com/start", "https://example.com/moved"]);

  const round = async (url) => ({
    ok: false,
    status: 302,
    headers: { get: () => String(url).endsWith("/a") ? "/b" : "/a" },
    text: async () => "",
  });
  await assert.rejects(
    () => web.page("https://example.com/a", { fetchImpl: round }),
    /kept sending me/,
  );
});
