// What is tried again, what is not, and that every request to a bank goes
// through it. globalThis.fetch is replaced in each test, nothing touches the
// network, and the waits are zeroed except in the one test that measures them.

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fetchWithRetry, isNetworkError, HOST_GIVES_UP_AFTER, _resetRetry } from "./retry.mjs";
import { openTableSession, fetchGeography } from "./eccb/fetch.mjs";
import { openListing, fetchPage, resolveAttachment, downloadAttachment } from "./cbb/fetch.mjs";

beforeEach(() => _resetRetry({ wait: false }));

/** What Node's fetch really throws when a connection drops. */
const dropped = (code = "ECONNRESET") => new TypeError("fetch failed", { cause: Object.assign(new Error("read " + code), { code }) });
const timedOut = () => new DOMException("The operation was aborted due to timeout", "TimeoutError");

/** Replace fetch with a list of answers, one per call. The last one repeats. */
async function withAnswers(answers, fn) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const a = answers[Math.min(calls.length, answers.length - 1)];
    calls.push({ url: String(url), init });
    if (a instanceof Error) throw a;
    return a();
  };
  try {
    return { value: await fn(), calls };
  } catch (error) {
    return { error, calls };
  } finally {
    globalThis.fetch = real;
  }
}
const ok = (text = "fine") => () => new Response(text, { status: 200 });
const status = (n) => () => new Response("no", { status: n });
const URL1 = "https://bank.test/a";
const plain = () => fetchWithRetry(URL1, { timeoutMs: 1000 });

test("two dropped connections and then an answer is an answer", async () => {
  for (const fault of [dropped(), dropped("ECONNREFUSED"), dropped("ENOTFOUND"), dropped("EHOSTUNREACH"), dropped("EHOSTDOWN"), dropped("ENETDOWN"), dropped("ENETRESET"), dropped("ENOBUFS"), dropped("UND_ERR_CONNECT_TIMEOUT"), timedOut()]) {
    const r = await withAnswers([fault, fault, ok("page")], plain);
    assert.equal(r.value.body, "page");
    assert.equal(r.calls.length, 3);
  }
});

test("a connection lost while the page is being read is tried again", async () => {
  const half = () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode("<table>")); c.error(new TypeError("terminated", { cause: Object.assign(new Error("other side closed"), { code: "UND_ERR_SOCKET" }) })); } }), { status: 200 });
  const r = await withAnswers([half, ok("<table></table>")], plain);
  assert.equal(r.value.body, "<table></table>", "never the half page");
  assert.equal(r.calls.length, 2);
});

test("three dropped connections fail, saying it was the network and which fault", async () => {
  const r = await withAnswers([dropped()], plain);
  assert.equal(r.calls.length, 3);
  assert.equal(r.error.message, "network error after 3 attempts: fetch failed (ECONNRESET)");
});

test("502, 503 and 504 are tried again, and the last one is handed to the caller", async () => {
  for (const n of [502, 503, 504]) {
    _resetRetry({ wait: false });
    const good = await withAnswers([status(n), ok()], plain);
    assert.equal(good.value.res.status, 200);
    const bad = await withAnswers([status(n)], plain);
    assert.equal(bad.value.res.status, n);
    assert.equal(bad.calls.length, 3);
  }
});

test("a refusal is asked for once", async () => {
  // 500 is here on purpose: it is how the ECCB answers a malformed form.
  for (const n of [400, 403, 404, 419, 422, 429, 500]) {
    const r = await withAnswers([status(n)], plain);
    assert.equal(r.value.res.status, n);
    assert.equal(r.calls.length, 1, `HTTP ${n}`);
  }
});

test("our own mistakes and parse failures are not network errors", async () => {
  for (const e of [new Error("boom"), new SyntaxError("Unexpected token"), new TypeError("x is not a function"), new TypeError("Failed to parse URL from nope")]) {
    assert.equal(isNetworkError(e), false, e.message);
    const r = await withAnswers([e], plain);
    assert.equal(r.calls.length, 1);
    assert.equal(r.error, e);
  }
});

test("a change at the source that Node also calls 'fetch failed' is asked for once, and says what it was", async () => {
  // The causes Node 24 really gives, seen against a local server.
  const cause = (message, code) => Object.assign(new Error(message), code ? { code } : {});
  for (const [e, says] of [
    [new TypeError("fetch failed", { cause: cause("redirect count exceeded") }), "fetch failed: redirect count exceeded"],
    [new TypeError("fetch failed", { cause: cause("certificate has expired", "CERT_HAS_EXPIRED") }), "fetch failed: certificate has expired"],
    [new TypeError("fetch failed", { cause: cause("Response does not match the HTTP/1.1 protocol", "HPE_INVALID_CONSTANT") }), "fetch failed: Response does not match the HTTP/1.1 protocol"],
    [new TypeError("terminated", { cause: cause("incorrect header check", "Z_DATA_ERROR") }), "terminated: incorrect header check"],
  ]) {
    const r = await withAnswers([e], plain);
    assert.equal(r.calls.length, 1, says);
    assert.equal(r.error.message, says);
  }
});

test("each attempt gets its own deadline", async () => {
  const r = await withAnswers([dropped(), dropped(), ok()], plain);
  const signals = r.calls.map((c) => c.init.signal);
  assert.equal(new Set(signals).size, 3);
  assert.ok(signals.every((s) => s instanceof AbortSignal));
  assert.ok(!("timeoutMs" in r.calls[0].init));
});

test("a host that is down stops costing three attempts, and an answer restores them", async () => {
  for (let i = 0; i < HOST_GIVES_UP_AFTER; i++) assert.equal((await withAnswers([dropped()], plain)).calls.length, 3);
  const down = await withAnswers([dropped()], plain);
  assert.equal(down.calls.length, 1);
  assert.match(down.error.message, /^network error after 1 attempt: /);
  // Another bank is not punished for it.
  assert.equal((await withAnswers([dropped()], () => fetchWithRetry("https://other.test/", { timeoutMs: 1000 }))).calls.length, 3);
  await withAnswers([ok()], plain);
  assert.equal((await withAnswers([dropped()], plain)).calls.length, 3);
});

test("pages that load do not hide a form that is down", async () => {
  const post = () => fetchWithRetry(URL1, { method: "POST", body: "x", timeoutMs: 1000 });
  for (let i = 0; i < HOST_GIVES_UP_AFTER; i++) {
    await withAnswers([ok()], plain);
    assert.equal((await withAnswers([dropped()], post)).calls.length, 3);
  }
  await withAnswers([ok()], plain);
  assert.equal((await withAnswers([dropped()], post)).calls.length, 1);
});

test("the waits are real in production: 5 seconds, then 20", async (t) => {
  _resetRetry();
  const seen = [];
  t.mock.method(globalThis, "setTimeout", (fn, ms) => { seen.push(ms); queueMicrotask(fn); });
  await withAnswers([dropped()], plain);
  assert.deepEqual(seen, [5000, 20000]);
});

// Every reader the two ingests use, driven through its real function, so one put
// back to a bare fetch fails here. The watch's own page read is not exported and
// is covered only by the source scan at the foot of this file.
const SESSION = { token: "tok", cookies: "s=1" };
const tokenPage = ok('<meta name="csrf-token" content="tok">');
const SITES = {
  "ECCB page": [() => openTableSession("https://eccb.test/t", "a"), tokenPage],
  "ECCB country read": [() => fetchGeography("https://eccb.test/t", SESSION, { countryCode: "1" }), ok("<table></table>")],
  "CBB listing": [() => openListing("/news"), tokenPage],
  "CBB item page": [() => resolveAttachment("https://cbb.test/news/x"), ok("<h1>x</h1>")],
  "CBB further page": [() => fetchPage(SESSION, 2, "/news"), ok('{"html":"cards"}')],
  "CBB workbook": [() => downloadAttachment("https://cdn.test/x.xlsx"), ok("PK")],
};
for (const [name, [call, good]] of Object.entries(SITES)) {
  test(`${name}: survives two drops, fails after three, asks once on a 419`, async () => {
    const saved = await withAnswers([dropped(), dropped(), good], call);
    assert.equal(saved.error, undefined);
    assert.equal(saved.calls.length, 3);
    const lost = await withAnswers([dropped()], call);
    assert.match(lost.error.message, /^network error after 3 attempts/);
    const refused = await withAnswers([status(419)], call);
    assert.match(refused.error.message, /419/);
    assert.equal(refused.calls.length, 1);
  });
}

test("a fragment that is not JSON fails once, as a parse error", async () => {
  const r = await withAnswers([ok("<html>maintenance</html>")], SITES["CBB further page"][0]);
  assert.ok(r.error instanceof SyntaxError);
  assert.equal(r.calls.length, 1);
});

test("a downloaded workbook is the bytes that were sent", async () => {
  const bytes = Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0x80]);
  const r = await withAnswers([dropped(), () => new Response(bytes, { status: 200 })], () => downloadAttachment("https://cdn.test/x.xlsx"));
  assert.ok(Buffer.isBuffer(r.value));
  assert.deepEqual([...r.value], [...bytes]);
});

test("no scheduled reader calls fetch directly", () => {
  for (const f of ["./eccb/fetch.mjs", "./eccb/ingest.mjs", "./cbb/fetch.mjs", "./cbb/ingest.mjs", "./watch.mjs"]) {
    const code = readFileSync(new URL(f, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    assert.doesNotMatch(code, /(?<!\w)fetch\(/, f);
  }
});
