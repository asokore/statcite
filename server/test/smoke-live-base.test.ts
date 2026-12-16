// The live smoke either reaches statcite.com or it does not, and for the whole
// life of the workflow it did not. ci.yml has run
// `BASE=https://statcite.com npm run smoke` on a schedule, the README badge
// reports that run as proof the service is alive, and nothing read BASE: every
// assertion ran in process against the working tree with a stub ASSETS binding.
// An expired domain, an unrouted Worker, a rolled-back deploy or a release
// nobody deployed would all have left the badge green.
//
// smoke-live.mjs runs its whole suite at import time, so the mode switch lives
// in smoke-call.mjs where a test can reach it.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeCall, makeTally, outageOf, TOO_MANY_DOWN, withRetry } from "../scripts/smoke-call.mjs";

const env = { BASE_URL: "https://statcite.com" };

test("smoke-live sends real HTTP when BASE is set and stays in-process when it is not", async () => {
  const seen: string[] = [];
  const overWire = makeCall(env, "https://example.test", {
    fetch: (async (u: URL) => {
      seen.push(String(u));
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch,
    handleRequest: () => {
      throw new Error("BASE was set: this must not run in process");
    },
  });
  const res = await overWire("/v1/snapshot/Trinidad%20and%20Tobago");
  assert.equal(res.status, 200);
  // The encoding has to survive: a request re-encoded to %2520, or decoded to a
  // literal space, is not the request the in-process mode makes.
  assert.deepEqual(seen, ["https://example.test/v1/snapshot/Trinidad%20and%20Tobago"]);

  const inProcess: string[] = [];
  const local = makeCall(env, undefined, {
    fetch: (() => {
      throw new Error("BASE was unset: this must not hit the network");
    }) as unknown as typeof fetch,
    handleRequest: ((req: Request) => {
      inProcess.push(req.url);
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch,
  });
  assert.equal((await local("/v1/status")).status, 200);
  assert.deepEqual(inProcess, ["https://statcite.com/v1/status"]);
});

test("an origin that cannot be reached at all is reported, not thrown", async () => {
  // A DNS or TLS failure has no Response. Thrown, it escapes the retry wrapper
  // and ends the run in an unhandled rejection: a crash, not a FAILURES line,
  // and precisely the case the badge exists to show.
  const call = makeCall(env, "https://example.test", {
    fetch: (async () => {
      throw new Error("getaddrinfo ENOTFOUND example.test");
    }) as unknown as typeof fetch,
    handleRequest: () => {
      throw new Error("must not fall back to in-process");
    },
  });
  const res = await call("/v1/status");
  assert.equal(res.status, 599);
  const body = (await res.json()) as { error: { code: string; message: string } };
  assert.equal(body.error.code, "unreachable");
  // looksTransient in smoke-call.mjs matches this wording, so a blip retries
  // three times before it is called a failure.
  assert.match(body.error.message, /fetch failed/);
});

test("the smoke asserts the deployed version and fetches the static site", () => {
  // Two assertions that are trivially true in process and load-bearing over the
  // wire. Without the first, a release where `npm run deploy` was never run is
  // invisible (REVIEW-2026-09-12 row 14: production served untagged code as
  // 1.12.0). Without "/", a broken static-asset upload is.
  // Normalised: CRLF in this worktree, LF on the runner.
  const src = readFileSync(new URL("../scripts/smoke-live.mjs", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(src, /deployed version \$\{body\?\.version\} === source \$\{SERVER_VERSION\}/);
  assert.match(src, /const call = makeCall\(env, BASE, \{ fetch, handleRequest \}\);/);
  const restList = src.slice(src.indexOf("// REST\nfor (const path of ["), src.indexOf('"/health",'));
  assert.match(restList, /^\s*"\/",$/m, "the smoke must fetch the site root");
  assert.match(restList, /"\/v1\/status"/, "and the status surface the badge implies it checks");
});

// The error results below follow the scheduled run logs of December 2026 (runs
// 49700544430, 47458149682 and 46795561635). The logs cut each line short, so
// the ends are completed from the shapes mcp.ts, rest.ts and series.ts build.
const WB_DOWN = {
  error: "Upstream data source problem: Failed to reach upstream: The operation was aborted",
  code: "upstream_unavailable",
  upstream_url: "https://api.worldbank.org/v2/country/IND/indicator/SP.POP.TOTL?format=json&per_page=1000",
  hint: "Usually transient, retry shortly.",
};
const ECB_503 = {
  error: "Could not retrieve 'euro_area_hicp' for Euro area: Upstream returned HTTP 503",
  code: "upstream_unavailable",
  details: { indicator: "euro_area_hicp", country: "EMU", sources: [{ source: "ECB Data Portal", reason: "Upstream returned HTTP 503" }] },
};
const DBN_DOWN = { ...WB_DOWN, upstream_url: "https://api.db.nomics.world/v22/series/IMF/WEO%3Alatest/USA.GGXWDG_NGDP?observations=1" };
const withReason = (reason: string) => ({ ...WB_DOWN, error: `Upstream data source problem: ${reason}` });

test("a source's outage is recognised and named, from a tool or from REST", () => {
  assert.deepEqual(outageOf(WB_DOWN), ["World Bank"]);
  assert.deepEqual(outageOf(ECB_503), ["ECB"]);
  assert.deepEqual(outageOf(DBN_DOWN), ["DBnomics"], "the IMF's data, but DBnomics is what was down");
  assert.deepEqual(
    outageOf({ error: { code: "upstream_unavailable", message: "Could not retrieve 'population' for Nigeria: Failed to reach upstream: The operation was aborted", details: { sources: [{ source: "World Bank WDI", reason: "Failed to reach upstream: The operation was aborted" }] } } }),
    ["World Bank"],
  );
  assert.deepEqual(outageOf(withReason("Failed to reach upstream: Network connection lost.")), ["World Bank"]);
  for (const n of [502, 503, 504]) assert.deepEqual(outageOf(withReason(`Upstream returned HTTP ${n}`)), ["World Bank"]);
});

test("upstream_unavailable for any other reason stays a failure", () => {
  // Each of these is served with the same code as a real outage.
  for (const reason of [
    "Upstream returned HTTP 404",
    "Upstream returned HTTP 400: bad key 503",
    "Upstream returned HTTP 404: the page said Upstream returned HTTP 503",
    "Upstream returned HTTP 429", // can be our own flood of requests
    "Upstream returned HTTP 500", // how some sources answer a malformed query
    "Upstream returned HTTP 530", // Cloudflare's answer for a host that does not exist
    "Failed to reach upstream: fetch failed", // the same mistake, in process
    "Failed to reach upstream: Unexpected token 'R', \"Request timed out\" is not valid JSON",
    "Failed to reach upstream: Unexpected token 'T', \"The operation was aborted\" is not valid JSON",
    "Upstream returned a response that failed shape validation. The source answered, but the document did not have the shape it publishes.",
    "Upstream response too large (over 8000000 bytes)",
    "Failed to reach upstream: Too many subrequests.",
    "Failed to reach upstream: Unexpected token '<', \"<!DOCTYPE\"... is not valid JSON",
    "Failed to reach upstream",
  ]) assert.equal(outageOf(withReason(reason)), null, reason);
  assert.equal(outageOf({ ...WB_DOWN, code: "internal_error" }), null);
  assert.equal(outageOf({ ...WB_DOWN, upstream_url: "https://api.worldbnak.org/v2/country/IND" }), null, "a host we do not know");
  assert.equal(outageOf({ ...WB_DOWN, upstream_url: "https://api.db.nomic.world/v22/series/IMF/WEO" }), null, "a mistyped host with a publisher's name in its path");
  assert.equal(outageOf({ ...WB_DOWN, upstream_url: undefined }), null, "no address to judge by");
  assert.equal(outageOf({ error: { code: "unreachable", message: "fetch failed: timeout" } }), null, "StatCite's own origin");
  for (const nothing of [undefined, null, "", "Bad gateway", {}, []]) assert.equal(outageOf(nothing), null);
});

test("beside an outage, only a source StatCite flags as not carrying the series is excused", () => {
  const down = { source: "World Bank WDI", reason: "Failed to reach upstream: The operation was aborted" };
  const two = (second: object) => outageOf({ ...ECB_503, details: { sources: [down, second] } });
  assert.deepEqual(two({ source: "IMF DataMapper API", no_published_data: true, reason: "no series" }), ["World Bank"]);
  assert.deepEqual(two({ source: "IMF WEO (via DBnomics)", reason: "Upstream returned HTTP 502" }), ["World Bank", "DBnomics"]);
  assert.equal(two({ source: "IMF DataMapper API", reason: "Upstream returned a response that failed shape validation" }), null);
  assert.equal(two({ source: "IMF DataMapper API", reason: "Upstream returned HTTP 404" }), null);
  // series.ts flags a 404 that way, and it was only asked because the first was down.
  assert.deepEqual(two({ source: "IMF WEO (via DBnomics)", no_published_data: true, reason: "Upstream returned HTTP 404" }), ["World Bank"]);
});

test("an outage warns and passes, a fault fails, and the words printed match", () => {
  const t = makeTally();
  assert.equal(t.record({ ok: true }), "PASS");
  assert.deepEqual(t.result(), { lines: ["SMOKE: ALL PASS"], exitCode: 0 });
  assert.equal(t.record({ ok: false, payload: WB_DOWN }), "DOWN");
  const warned = t.result();
  assert.equal(warned.exitCode, 0);
  assert.match(warned.lines[0], /^::warning .*1 check\(s\).*: World Bank\./);
  assert.equal(warned.lines.at(-1), "SMOKE: PASS, with 1 check(s) not made");
  assert.equal(t.record({ ok: false, payload: undefined }), "FAIL", "a wrong answer has no error payload");
  const failed = t.result();
  assert.equal(failed.exitCode, 1);
  assert.equal(failed.lines.at(-1), "SMOKE: 1 FAILURES");
});

test("a fault seen on any attempt is still a fault when a source then goes down", async () => {
  const run = async (...answers: object[]) => {
    let asked = 0;
    const r = await withRetry(async () => answers[asked++] as { ok: boolean; detail?: string; payload?: unknown }, 0);
    return { ...r, asked };
  };
  const out = { ok: false, detail: "the operation was aborted", payload: WB_DOWN };
  const edge = { ok: false, detail: "non-JSON 502 body" };
  const wrong = { ok: false, detail: "wrong source, read from upstream", payload: { value: 4.1 } };
  const spent = { ok: false, detail: "Too many subrequests, upstream", payload: withReason("Failed to reach upstream: Too many subrequests.") };
  assert.deepEqual({ ...(await run(out, out, out)), payload: 0 }, { ...out, payload: 0, retried: true, ours: false, asked: 3 });
  for (const fault of [edge, wrong, spent]) {
    assert.equal((await run(fault, out, out)).ours, true, fault.detail);
    assert.equal((await run(out, fault, out)).ours, true, fault.detail);
    assert.equal((await run(out, out, fault)).ours, true, fault.detail);
  }
  // Passing in the end clears it, and a failure that cannot be transient is not asked again.
  assert.deepEqual(await run(edge, { ok: true }), { ok: true, retried: true, ours: false, asked: 2 });
  assert.deepEqual(await run({ ok: true }), { ok: true, retried: false, ours: false, asked: 1 });
  assert.equal((await run({ ok: false, detail: "wrong verdict" })).asked, 1);
});

test("what StatCite answers alone is never excused", () => {
  const t = makeTally();
  assert.equal(t.record({ ok: false, payload: WB_DOWN, strict: true }), "FAIL");
  assert.equal(t.result().exitCode, 1);
});

test("too many sources down at once fails, and one source many times does not", () => {
  const one = makeTally();
  for (let i = 0; i < 10; i++) one.record({ ok: false, payload: WB_DOWN });
  assert.equal(one.result().exitCode, 0);
  const many = makeTally();
  const all = [WB_DOWN, ECB_503, DBN_DOWN];
  assert.equal(all.length, TOO_MANY_DOWN);
  many.record({ ok: false, payload: all[0] });
  many.record({ ok: false, payload: all[1] });
  assert.equal(many.result().exitCode, 0);
  many.record({ ok: false, payload: all[2] });
  assert.equal(many.result().exitCode, 1);
  assert.match(many.result().lines.join("\n"), /::error .*3 sources unreachable at once \(DBnomics, ECB, World Bank\)/);
});

test("every check in the smoke is counted, and StatCite's own surface is strict", () => {
  const src = readFileSync(new URL("../scripts/smoke-live.mjs", import.meta.url), "utf8").replace(/\r\n/g, "\n").replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(src, /\? "PASS" : "FAIL"/, "a word printed without being counted cannot fail the run");
  assert.match(src, /process\.exit\(exitCode\);\s*$/);
  for (const own of ["initialize ->", "server/discover", "header-mismatch", "legacy initialize", "policy_rate(LIC)", "deployed version", "caribstat reviews.json"]) {
    const line = src.split("\n").find((l) => l.includes("console.log") && l.includes(own));
    assert.match(line ?? "", /strict: true/, own);
  }
  for (const own of ["search_indicators", "search", "list_sources"]) {
    const line = src.split("\n").find((l) => l.includes(`await tool("${own}"`));
    assert.match(line ?? "", /\{ strict: true \}\);$/, own);
  }
  assert.match(src, /tally\.record\(\{ ok, payload, strict: strict \|\| ours \}\)/);
  assert.match(src, /tally\.record\(\{ ok, payload, strict: ours \|\| !READS_A_SOURCE\.test\(path\) \}\)/);
  const re = new RegExp(/const READS_A_SOURCE = \/(.*)\/;/.exec(src)![1]);
  for (const own of ["/", "/v1", "/v1/status", "/health"]) assert.equal(re.test(own), false, own);
  for (const read of ["/v1/indicator/x", "/v1/snapshot/x", "/v1/verify?x", "/v1/fx?x"]) assert.equal(re.test(read), true, read);
});

test("ci.yml still passes BASE, which is the point of all of the above", () => {
  const ci = readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  assert.match(ci, /BASE=https:\/\/statcite\.com npm run smoke/);
});
