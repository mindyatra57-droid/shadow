const test = require("node:test");
const assert = require("node:assert/strict");
const { reachable, Watch } = require("../app/network");

const answer = (status) => async () => ({ status });

test("an answer below 500 is online, a failure or a 5xx is not", async () => {
  assert.equal(await reachable({ fetchImpl: answer(204) }), true);
  assert.equal(await reachable({ fetchImpl: answer(200) }), true);
  assert.equal(await reachable({ fetchImpl: answer(503) }), false);
  assert.equal(
    await reachable({
      fetchImpl: async () => {
        throw Error("offline");
      },
    }),
    false,
  );
});

test("two misses in a row are an outage, one is not", async () => {
  const said = [];
  const watch = new Watch({
    check: async () => false,
    onOffline: () => said.push("offline"),
    onOnline: () => said.push("online"),
    misses: 2,
  });
  await watch.look();
  assert.deepEqual(said, [], "one miss is not an outage");
  await watch.look();
  assert.deepEqual(said, ["offline"]);
  await watch.look();
  assert.deepEqual(said, ["offline"], "it only says so once");
});

test("coming back is said once, and the next outage is said again", async () => {
  let up = false;
  const said = [];
  const watch = new Watch({
    check: async () => up,
    onOffline: () => said.push("offline"),
    onOnline: () => said.push("online"),
    misses: 1,
  });
  await watch.look();
  up = true;
  await watch.look();
  await watch.look();
  up = false;
  await watch.look();
  assert.deepEqual(said, ["offline", "online", "offline"]);
});

test("a stop stops the timer", async () => {
  const watch = new Watch({ check: async () => true, every: 5000 });
  watch.start();
  watch.stop();
  assert.equal(watch.running, false);
  assert.equal(watch.timer, null);
});
