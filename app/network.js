// Is this PC on the internet, and has that just changed?
//
// Shadow never dead-ends because the connection dropped: this watches the
// connection, and the app moves to the model on this PC when it goes and back
// when it returns. A single failed check is not an outage; two in a row are.
const CHECK = "https://www.gstatic.com/generate_204";

async function reachable({ fetchImpl = fetch, timeout = 4000, url = CHECK } = {}) {
  try {
    const answer = await fetchImpl(url, {
      method: "HEAD",
      redirect: "manual",
      signal: AbortSignal.timeout(timeout),
      headers: { "cache-control": "no-cache" },
    });
    // Any answer at all means something answered; a 5xx does not count.
    return answer.status < 500;
  } catch {
    return false;
  }
}

class Watch {
  constructor({ check = reachable, onOffline = () => {}, onOnline = () => {}, every = 20000, misses = 2 } = {}) {
    this.check = check;
    this.onOffline = onOffline;
    this.onOnline = onOnline;
    this.every = Math.max(5000, Number(every) || 20000);
    this.misses = Math.max(1, Number(misses) || 2);
    this.online = null;
    this.failures = 0;
    this.timer = null;
    this.running = false;
  }

  // One look, without the timer: what a test drives by hand.
  async look() {
    const ok = Boolean(await this.check());
    if (ok) {
      this.failures = 0;
      if (this.online === false) {
        this.online = true;
        this.onOnline();
      } else this.online = true;
      return this.online;
    }
    this.failures++;
    if (this.failures >= this.misses) {
      if (this.online !== false) {
        this.online = false;
        this.onOffline();
      } else this.online = false;
    }
    return this.online;
  }

  start() {
    if (this.running) return this;
    this.running = true;
    const tick = async () => {
      if (!this.running) return;
      try {
        await this.look();
      } catch {}
      if (this.running) this.timer = setTimeout(tick, this.every);
      if (this.timer && this.timer.unref) this.timer.unref();
    };
    tick();
    return this;
  }

  stop() {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    return this;
  }
}

module.exports = { reachable, Watch, CHECK };
