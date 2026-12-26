// Changes that joined the fixes of the December 2026 audit together.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fetchJson } from "../src/core/upstream.ts";
import { imfFiscalYearOf } from "../src/core/imf-year-basis.ts";
import { TOOLS } from "../src/tools.ts";
import { handleRest } from "../src/rest.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

for (const [name, bad] of [["the wrong shape", "[]"], ["not JSON", "<html>"]] as const) {
  test(`a 200 reply that is ${name} is asked for again past the edge cache`, async () => {
    const seen: Array<{ cache?: string; cf?: unknown }> = [];
    globalThis.fetch = (async (_url: unknown, init: { cache?: string; cf?: unknown }) => {
      seen.push({ cache: init.cache, cf: init.cf });
      return new Response(seen.length === 1 ? bad : '{"ok":1}', { status: 200 });
    }) as unknown as typeof fetch;
    const data = await fetchJson(`https://example.test/cross/${encodeURIComponent(name)}`, { validate: (d) => !Array.isArray(d) });
    assert.deepEqual(data, { ok: 1 });
    assert.equal(seen[0].cache, undefined);
    assert.ok(seen[0].cf, "the first request uses the edge cache");
    assert.equal(seen[1].cache, "no-store");
    assert.equal(seen[1].cf, undefined, "a cache lifetime and no-store must not be sent together");
  });
}

test("a retry after an outage still uses the edge cache", async () => {
  const seen: Array<string | undefined> = [];
  globalThis.fetch = (async (_url: unknown, init: { cache?: string }) => {
    seen.push(init.cache);
    return seen.length === 1 ? new Response("", { status: 503 }) : new Response('{"ok":1}', { status: 200 });
  }) as unknown as typeof fetch;
  await fetchJson("https://example.test/cross/busy", {});
  assert.deepEqual(seen, [undefined, undefined]);
});

test("IMF inflation names the fiscal year where the IMF files it by fiscal year", () => {
  assert.equal(imfFiscalYearOf("imf/PCPIPCH", "IND", "2025"), "FY2025/26");
  assert.equal(imfFiscalYearOf("imf/PCPIPCH", "PAK", "2025"), "FY2024/25");
  assert.equal(imfFiscalYearOf("imf/PCPIPCH", "ETH", "2025"), undefined);
  assert.equal(imfFiscalYearOf("imf/PCPIPCH", "BRB", "2025"), undefined);
  assert.equal(imfFiscalYearOf("imf/NGDP_RPCH", "ETH", "2025"), "FY2024/25", "growth is unchanged");
});

test("both verify tools state that a tolerance cannot be negative", () => {
  const schema = JSON.stringify(TOOLS.filter((t) => t.name === "verify_stat" || t.name === "verify_claims").map((t) => t.inputSchema));
  assert.equal(schema.match(/"tolerance_(abs|pct)":\{"type":"number","minimum":0/g)?.length, 4);
});

test("GET /v1/search says when no indicator covers the topic", async () => {
  globalThis.fetch = (async () => new Response('{"results":{"docs":[]}}', { status: 200 })) as unknown as typeof fetch;
  const read = async (q: string) => (await (await handleRest(new Request(`https://statcite.com/v1/search?q=${encodeURIComponent(q)}`), {})).json()) as { note?: string };
  assert.match((await read("beekeeping hives")).note ?? "", /No curated indicator matched this query.*GET \/v1\/series\?id=worldbank/);
  assert.equal((await read("unemployment rate")).note?.includes("No curated indicator") ?? false, false);
});
